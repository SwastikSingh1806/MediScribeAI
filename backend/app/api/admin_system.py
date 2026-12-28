"""
Administrator System Control & Governance API for MediScribe AI.

Extends /api/v1/admin (all endpoints strictly admin-only via require_role(["admin"])) with:
- Aggregate platform analytics (zero patient PHI)
- Granular admin_permissions management (list / grant / revoke with reason & optional TTL)
- Expanded AI model performance monitoring (offline benchmarks + live job/feedback telemetry)
- Read-only database & storage health monitoring (sizes, row counts, RLS status, connections, Alembic head)
- Non-PHI governance & database health snapshot export (SHA-256 verified JSON download)
"""

import hashlib
import json
import os
import time
import uuid
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, List, Optional

from fastapi import APIRouter, Depends, HTTPException, Request, Response, status
from pydantic import BaseModel, Field
from sqlalchemy import func, text
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.observability import get_metrics_summary
from app.core.security import (
    ACTIVE_REFRESH_TOKENS,
    LOGIN_ATTEMPTS,
    REVOKED_ACCESS_TOKENS,
    record_audit,
    require_role,
)
from app.db.models import (
    AdminPermission,
    Appointment,
    AuditLog,
    ClinicalNote,
    DoctorFeedbackSample,
    Document,
    Encounter,
    FamilyMemberProfile,
    FollowUpReminder,
    Patient,
    PortalMessage,
    Prescription,
    TranscriptionJob,
    User,
)
from app.db.session import get_db
from app.services.storage import get_storage_service

router = APIRouter(prefix="/admin", tags=["Admin System Control & Governance"])

VALID_PERMISSION_KEYS: List[str] = [
    "clinical_records.read",
    "users.manage",
    "doctors.approve",
    "patients.manage",
    "audit_logs.read",
    "settings.manage",
]


class GrantPermissionRequest(BaseModel):
    admin_user_id: uuid.UUID
    permission_key: str = Field(..., min_length=3, max_length=64)
    reason: str = Field(..., min_length=5, max_length=500)
    expires_in_hours: Optional[int] = Field(None, ge=1, le=24 * 365)


def _load_json_safe(rel_path: str) -> Optional[Dict[str, Any]]:
    base = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "..", ".."))
    full = os.path.join(base, rel_path)
    if not os.path.exists(full):
        return None
    try:
        with open(full, "r", encoding="utf-8") as f:
            return json.load(f)
    except Exception:
        return None


def _count_by_column(db: Session, column) -> Dict[str, int]:
    rows = db.query(column, func.count()).group_by(column).all()
    return {str(k or "unknown"): int(v) for k, v in rows}


def _collect_database_health(db: Session) -> Dict[str, Any]:
    start = time.perf_counter()
    db.execute(text("SELECT 1"))
    ping_ms = round((time.perf_counter() - start) * 1000, 2)

    dialect = db.bind.dialect.name if db.bind is not None else "unknown"
    is_postgres = dialect == "postgresql"

    pg_version: Optional[str] = None
    db_size_bytes: Optional[int] = None
    active_connections: Optional[int] = None
    alembic_revision: Optional[str] = None
    tables: List[Dict[str, Any]] = []

    if is_postgres:
        pg_version = db.execute(text("SELECT version()")).scalar()
        db_size_bytes = int(db.execute(text("SELECT pg_database_size(current_database())")).scalar() or 0)
        active_connections = int(
            db.execute(text("SELECT count(*) FROM pg_stat_activity WHERE datname = current_database()")).scalar() or 0
        )

        for rev_sql in (
            "SELECT version_num FROM mediscribe.alembic_version LIMIT 1",
            "SELECT version_num FROM alembic_version LIMIT 1",
        ):
            try:
                val = db.execute(text(rev_sql)).scalar()
                if val:
                    alembic_revision = str(val)
                    break
            except Exception:
                db.rollback()

        tbl_rows = db.execute(
            text(
                """
                SELECT
                    t.tablename,
                    t.rowsecurity,
                    pg_total_relation_size(quote_ident(t.schemaname) || '.' || quote_ident(t.tablename)) AS total_bytes,
                    pg_size_pretty(pg_total_relation_size(quote_ident(t.schemaname) || '.' || quote_ident(t.tablename))) AS size_pretty
                FROM pg_tables t
                WHERE t.schemaname = 'mediscribe'
                  AND t.tablename <> 'alembic_version'
                ORDER BY t.tablename ASC
                """
            )
        ).fetchall()

        for tablename, rowsecurity, total_bytes, size_pretty in tbl_rows:
            safe_tbl = str(tablename).replace('"', '""')
            try:
                row_count = int(db.execute(text(f'SELECT count(*) FROM mediscribe."{safe_tbl}"')).scalar() or 0)
            except Exception:
                db.rollback()
                row_count = -1
            tables.append(
                {
                    "table": str(tablename),
                    "row_count": row_count,
                    "size_bytes": int(total_bytes or 0),
                    "size_pretty": str(size_pretty or "0 bytes"),
                    "rls_enabled": bool(rowsecurity),
                }
            )

    rls_protected = sum(1 for t in tables if t["rls_enabled"])
    storage_health: Dict[str, Any]
    try:
        storage_health = get_storage_service().health_check()
    except Exception:
        storage_health = {"status": "unreachable"}

    return {
        "status": "connected",
        "dialect": dialect,
        "is_supabase_db": settings.is_supabase_db,
        "ping_ms": ping_ms,
        "server_version": pg_version,
        "alembic_revision": alembic_revision,
        "database_size_bytes": db_size_bytes,
        "database_size_mb": round(db_size_bytes / (1024 * 1024), 2) if db_size_bytes is not None else None,
        "active_connections": active_connections,
        "table_count": len(tables),
        "rls_protected_tables": rls_protected,
        "rls_all_enabled": len(tables) > 0 and rls_protected == len(tables),
        "tables": tables,
        "storage_backend": settings.STORAGE_BACKEND,
        "storage_health": storage_health,
        "backup_policy": {
            "mode": "on_demand_governance_snapshot",
            "automated_pitr": bool(settings.is_supabase_db),
            "note": (
                "Supabase managed PITR applies when connected to Supabase Postgres. "
                "Local snapshots export non-PHI schema, RLS, and aggregate telemetry with SHA-256 verification."
            ),
        },
        "checked_at": datetime.now(timezone.utc).isoformat(),
    }


# ------------------------------------------------------------------
# 1. Platform Analytics (Aggregate Only — Zero PHI)
# ------------------------------------------------------------------

@router.get("/analytics", response_model=Dict[str, Any])
def get_admin_analytics(
    current_admin: User = Depends(require_role(["admin"])),
    db: Session = Depends(get_db),
):
    now = datetime.now(timezone.utc)
    cutoff_14d = now - timedelta(days=13)

    total_patients = db.query(Patient).count()
    portal_patients = db.query(Patient).filter(Patient.hashed_password.isnot(None)).count()
    doctors = db.query(User).filter(User.role == "doctor").all()
    admins = db.query(User).filter(User.role == "admin").all()

    enc_dates = (
        db.query(Encounter.created_at)
        .filter(Encounter.created_at >= cutoff_14d)
        .all()
    )
    daily_buckets: Dict[str, int] = {}
    for i in range(14):
        day = (cutoff_14d + timedelta(days=i)).date().isoformat()
        daily_buckets[day] = 0
    for (created_at,) in enc_dates:
        if created_at is not None:
            dkey = created_at.date().isoformat()
            if dkey in daily_buckets:
                daily_buckets[dkey] += 1

    top_actions_rows = (
        db.query(AuditLog.action, func.count(AuditLog.id))
        .group_by(AuditLog.action)
        .order_by(func.count(AuditLog.id).desc())
        .limit(10)
        .all()
    )

    return {
        "accounts": {
            "doctors_total": len(doctors),
            "doctors_approved": sum(1 for d in doctors if d.approval_status == "approved"),
            "doctors_pending": sum(1 for d in doctors if d.approval_status == "pending"),
            "doctors_rejected": sum(1 for d in doctors if d.approval_status == "rejected"),
            "doctors_verified": sum(1 for d in doctors if d.is_verified),
            "doctors_suspended": sum(1 for d in doctors if not d.is_active),
            "admins_total": len(admins),
            "admins_active": sum(1 for a in admins if a.is_active),
            "admins_with_clinical_access": sum(1 for a in admins if a.can_access_clinical_records),
            "patients_total": total_patients,
            "patients_with_portal_login": portal_patients,
            "patients_mrn_only": max(0, total_patients - portal_patients),
        },
        "clinical_activity": {
            "encounters_by_status": _count_by_column(db, Encounter.status),
            "notes_by_status": _count_by_column(db, ClinicalNote.status),
            "prescriptions_by_status": _count_by_column(db, Prescription.status),
            "appointments_by_status": _count_by_column(db, Appointment.status),
            "documents_total": db.query(Document).count(),
            "portal_messages_total": db.query(PortalMessage).count(),
            "family_members_total": db.query(FamilyMemberProfile).count(),
            "follow_up_reminders_open": db.query(FollowUpReminder).filter(FollowUpReminder.is_completed == False).count(),
        },
        "daily_encounters_14d": [
            {"date": day, "count": count} for day, count in daily_buckets.items()
        ],
        "top_audit_actions": [
            {"action": str(action), "count": int(count)} for action, count in top_actions_rows
        ],
        "runtime_security": {
            "active_refresh_tokens": len(ACTIVE_REFRESH_TOKENS),
            "revoked_access_tokens": len(REVOKED_ACCESS_TOKENS),
            "tracked_lockout_entries": len(LOGIN_ATTEMPTS),
        },
        "system_metrics": get_metrics_summary(),
    }


# ------------------------------------------------------------------
# 2. Granular Administrator Permission Management
# ------------------------------------------------------------------

@router.get("/permissions", response_model=Dict[str, Any])
def list_admin_permissions(
    current_admin: User = Depends(require_role(["admin"])),
    db: Session = Depends(get_db),
):
    rows = db.query(AdminPermission).order_by(AdminPermission.created_at.desc()).all()
    user_map = {u.id: u for u in db.query(User).all()}
    items = []
    for p in rows:
        target = user_map.get(p.admin_user_id)
        granter = user_map.get(p.granted_by_id) if p.granted_by_id else None
        items.append(
            {
                "id": str(p.id),
                "admin_user_id": str(p.admin_user_id),
                "admin_name": target.full_name if target else "Unknown",
                "admin_email": target.email if target else "Unknown",
                "permission_key": p.permission_key,
                "reason": p.reason,
                "granted_by_name": granter.full_name if granter else "System / CLI",
                "is_active": p.is_active,
                "expires_at": p.expires_at.isoformat() if p.expires_at else None,
                "revoked_at": p.revoked_at.isoformat() if p.revoked_at else None,
                "created_at": p.created_at.isoformat() if p.created_at else None,
            }
        )
    return {"valid_keys": VALID_PERMISSION_KEYS, "grants": items}


@router.post("/permissions", response_model=Dict[str, Any], status_code=status.HTTP_201_CREATED)
def grant_admin_permission(
    payload: GrantPermissionRequest,
    request: Request,
    current_admin: User = Depends(require_role(["admin"])),
    db: Session = Depends(get_db),
):
    if payload.permission_key not in VALID_PERMISSION_KEYS:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Invalid permission_key. Allowed: {', '.join(VALID_PERMISSION_KEYS)}",
        )

    target = db.query(User).filter(User.id == payload.admin_user_id).first()
    if not target:
        raise HTTPException(status_code=404, detail="Target user not found.")

    existing = (
        db.query(AdminPermission)
        .filter(
            AdminPermission.admin_user_id == target.id,
            AdminPermission.permission_key == payload.permission_key,
            AdminPermission.is_active == True,
            AdminPermission.revoked_at.is_(None),
        )
        .first()
    )
    if existing:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="An active grant for this permission already exists for this user.",
        )

    expires_at = (
        datetime.now(timezone.utc) + timedelta(hours=payload.expires_in_hours)
        if payload.expires_in_hours
        else None
    )
    grant = AdminPermission(
        id=uuid.uuid4(),
        admin_user_id=target.id,
        permission_key=payload.permission_key,
        granted_by_id=current_admin.id,
        reason=payload.reason.strip(),
        is_active=True,
        expires_at=expires_at,
    )
    db.add(grant)

    if payload.permission_key == "clinical_records.read":
        target.can_access_clinical_records = True

    db.commit()
    db.refresh(grant)

    record_audit(
        db=db,
        user=current_admin,
        action="ADMIN_PERMISSION_GRANTED",
        resource_type="ADMIN_PERMISSION",
        resource_id=str(grant.id),
        request=request,
        details={
            "target_email": target.email,
            "permission_key": grant.permission_key,
            "reason": grant.reason,
            "expires_at": expires_at.isoformat() if expires_at else None,
        },
    )
    return {
        "id": str(grant.id),
        "admin_user_id": str(target.id),
        "permission_key": grant.permission_key,
        "is_active": grant.is_active,
        "expires_at": grant.expires_at.isoformat() if grant.expires_at else None,
    }


@router.post("/permissions/{permission_id}/revoke", response_model=Dict[str, Any])
def revoke_admin_permission(
    permission_id: uuid.UUID,
    request: Request,
    current_admin: User = Depends(require_role(["admin"])),
    db: Session = Depends(get_db),
):
    grant = db.query(AdminPermission).filter(AdminPermission.id == permission_id).first()
    if not grant:
        raise HTTPException(status_code=404, detail="Permission grant not found.")
    if not grant.is_active:
        return {"id": str(grant.id), "is_active": False, "revoked_at": grant.revoked_at.isoformat() if grant.revoked_at else None}

    grant.is_active = False
    grant.revoked_at = datetime.now(timezone.utc)

    if grant.permission_key == "clinical_records.read":
        remaining = (
            db.query(AdminPermission)
            .filter(
                AdminPermission.admin_user_id == grant.admin_user_id,
                AdminPermission.permission_key == "clinical_records.read",
                AdminPermission.is_active == True,
                AdminPermission.id != grant.id,
            )
            .count()
        )
        if remaining == 0:
            target = db.query(User).filter(User.id == grant.admin_user_id).first()
            if target:
                target.can_access_clinical_records = False

    db.commit()
    db.refresh(grant)

    record_audit(
        db=db,
        user=current_admin,
        action="ADMIN_PERMISSION_REVOKED",
        resource_type="ADMIN_PERMISSION",
        resource_id=str(grant.id),
        request=request,
        details={
            "admin_user_id": str(grant.admin_user_id),
            "permission_key": grant.permission_key,
        },
    )
    return {
        "id": str(grant.id),
        "is_active": grant.is_active,
        "revoked_at": grant.revoked_at.isoformat() if grant.revoked_at else None,
    }


# ------------------------------------------------------------------
# 3. AI Model Performance Monitoring (Benchmarks + Live Telemetry)
# ------------------------------------------------------------------

@router.get("/ai-performance", response_model=Dict[str, Any])
def get_ai_performance(
    current_admin: User = Depends(require_role(["admin"])),
    db: Session = Depends(get_db),
):
    clf = _load_json_safe(os.path.join("docs", "classifier_metrics.json")) or {}
    eval_sum = _load_json_safe(os.path.join("docs", "evaluation_summary.json")) or {}
    dip_ocr = _load_json_safe(os.path.join("docs", "dip_ocr_benchmark.json")) or {}

    jobs_by_status = _count_by_column(db, TranscriptionJob.status)
    avg_job_duration = db.query(func.avg(TranscriptionJob.duration_seconds)).scalar()

    feedback_total = db.query(DoctorFeedbackSample).count()
    significant_edits = (
        db.query(DoctorFeedbackSample).filter(DoctorFeedbackSample.is_significant_edit == True).count()
    )
    avg_edit_ratio = db.query(func.avg(DoctorFeedbackSample.edit_ratio)).scalar()

    return {
        "providers": {
            "transcription_provider": settings.TRANSCRIPTION_PROVIDER,
            "summarization_provider": settings.SUMMARIZATION_PROVIDER,
            "llm_provider": settings.LLM_PROVIDER,
            "llm_model": settings.LLM_MODEL,
        },
        "offline_benchmarks": {
            "source": "offline_benchmark",
            "classifier_accuracy_pct": clf.get("metadata", {}).get("test_accuracy_pct"),
            "classifier_macro_f1_pct": clf.get("metadata", {}).get("test_macro_f1_pct"),
            "classifier_sample_count": clf.get("metadata", {}).get("test_samples") or clf.get("metadata", {}).get("n_test"),
            "fact_coverage_pct": eval_sum.get("fact_coverage_pct"),
            "unsupported_claim_rate_pct": eval_sum.get("unsupported_claim_rate_pct"),
            "dip_ocr_cer_before_pct": dip_ocr.get("average_cer_before"),
            "dip_ocr_cer_after_pct": dip_ocr.get("average_cer_after"),
            "dip_ocr_wer_gain_pct": dip_ocr.get("average_wer_reduction_gain_pct"),
        },
        "live_telemetry": {
            "source": "live_database",
            "transcription_jobs_by_status": jobs_by_status,
            "transcription_avg_duration_sec": round(float(avg_job_duration), 2) if avg_job_duration is not None else None,
            "clinical_notes_by_status": _count_by_column(db, ClinicalNote.status),
            "feedback_samples_total": feedback_total,
            "significant_doctor_edits": significant_edits,
            "avg_doctor_edit_ratio": round(float(avg_edit_ratio), 4) if avg_edit_ratio is not None else None,
        },
    }


# ------------------------------------------------------------------
# 4. Backup & Database Monitoring
# ------------------------------------------------------------------

@router.get("/database-health", response_model=Dict[str, Any])
def get_database_health(
    current_admin: User = Depends(require_role(["admin"])),
    db: Session = Depends(get_db),
):
    return _collect_database_health(db)


@router.post("/backups/export")
def export_governance_backup_snapshot(
    request: Request,
    current_admin: User = Depends(require_role(["admin"])),
    db: Session = Depends(get_db),
):
    """
    Exports a non-PHI governance & schema health snapshot (table counts, RLS state,
    Alembic revision, active permission count, non-secret settings summary).
    Protected by SHA-256 integrity header and immutably audit-logged.
    """
    db_health = _collect_database_health(db)
    snapshot = {
        "snapshot_type": "mediscribe_governance_health_manifest",
        "contains_phi": False,
        "generated_at": datetime.now(timezone.utc).isoformat(),
        "generated_by": current_admin.email,
        "environment": settings.ENVIRONMENT,
        "database_health": db_health,
        "aggregate_counts": {
            "users": db.query(User).count(),
            "patients": db.query(Patient).count(),
            "encounters": db.query(Encounter).count(),
            "clinical_notes": db.query(ClinicalNote).count(),
            "prescriptions": db.query(Prescription).count(),
            "documents": db.query(Document).count(),
            "audit_logs": db.query(AuditLog).count(),
            "active_admin_permissions": db.query(AdminPermission).filter(AdminPermission.is_active == True).count(),
        },
    }
    raw_bytes = json.dumps(snapshot, indent=2).encode("utf-8")
    digest = hashlib.sha256(raw_bytes).hexdigest()
    filename = f"mediscribe_snapshot_{datetime.now(timezone.utc).strftime('%Y%m%d_%H%M%S')}.json"

    record_audit(
        db=db,
        user=current_admin,
        action="ADMIN_BACKUP_SNAPSHOT_CREATED",
        resource_type="DATABASE_SNAPSHOT",
        resource_id=filename,
        request=request,
        details={"sha256": digest, "size_bytes": len(raw_bytes), "contains_phi": False},
    )
    return Response(
        content=raw_bytes,
        media_type="application/json",
        headers={
            "Content-Disposition": f'attachment; filename="{filename}"',
            "X-Snapshot-SHA256": digest,
        },
    )
