import json
import os
import uuid
from typing import Dict, Any, List, Optional

from fastapi import APIRouter, Depends, HTTPException, Query, Request, status
from pydantic import BaseModel, Field
from sqlalchemy import or_
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.observability import get_metrics_summary
from app.core.security import record_audit, require_role
from app.db.models import AdminPermission, AuditLog, ClinicalNote, Encounter, Patient, User
from app.db.session import get_db
from datetime import datetime, timezone

router = APIRouter(prefix="/admin", tags=["Admin Observability & System Controls"])


class AdminUserUpdateRequest(BaseModel):
    role: Optional[str] = Field(None, pattern="^(doctor|admin)$")
    is_active: Optional[bool] = None
    is_verified: Optional[bool] = None
    approval_status: Optional[str] = Field(None, pattern="^(pending|approved|rejected)$")
    can_access_clinical_records: Optional[bool] = None


class AdminPatientUpdateRequest(BaseModel):
    assigned_doctor_id: Optional[uuid.UUID] = None
    email: Optional[str] = Field(None, max_length=255)
    phone: Optional[str] = Field(None, max_length=32)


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


@router.get("/error-rates", response_model=Dict[str, Any])
def get_system_error_rates(
    current_admin: User = Depends(require_role(["admin"]))
):
    """
    Stage H: Real-time system error-rate and performance observability for system administrators.
    Role-isolated to admin users only.
    """
    return get_metrics_summary()


@router.get("/overview", response_model=Dict[str, Any])
def get_admin_overview(
    current_admin: User = Depends(require_role(["admin"])),
    db: Session = Depends(get_db),
):
    """Aggregate platform KPIs, system activity, and AI benchmark summary (no patient clinical PHI)."""
    total_patients = db.query(Patient).count()
    total_doctors = db.query(User).filter(User.role == "doctor").count()
    pending_doctors = db.query(User).filter(User.role == "doctor", User.approval_status == "pending").count()
    active_users = db.query(User).filter(User.is_active == True).count()
    total_encounters = db.query(Encounter).count()
    approved_notes = db.query(ClinicalNote).filter(ClinicalNote.status == "approved").count()
    total_audit_logs = db.query(AuditLog).count()

    recent_logs = db.query(AuditLog).order_by(AuditLog.timestamp.desc()).limit(12).all()
    recent_activity = [
        {
            "id": str(log.id),
            "action": log.action,
            "resource_type": log.resource_type,
            "resource_id": log.resource_id,
            "timestamp": log.timestamp.isoformat() if log.timestamp else None,
            "ip_address": log.ip_address,
        }
        for log in recent_logs
    ]

    clf = _load_json_safe(os.path.join("docs", "classifier_metrics.json")) or {}
    eval_sum = _load_json_safe(os.path.join("docs", "evaluation_summary.json")) or {}
    dip_ocr = _load_json_safe(os.path.join("docs", "dip_ocr_benchmark.json")) or {}

    return {
        "kpis": {
            "total_patients": total_patients,
            "total_doctors": total_doctors,
            "pending_doctor_approvals": pending_doctors,
            "active_users": active_users,
            "total_encounters": total_encounters,
            "approved_notes": approved_notes,
            "total_audit_logs": total_audit_logs,
        },
        "system_metrics": get_metrics_summary(),
        "recent_activity": recent_activity,
        "ai_performance": {
            "classifier_accuracy_pct": clf.get("metadata", {}).get("test_accuracy_pct"),
            "classifier_macro_f1_pct": clf.get("metadata", {}).get("test_macro_f1_pct"),
            "fact_coverage_pct": eval_sum.get("fact_coverage_pct"),
            "unsupported_claim_rate_pct": eval_sum.get("unsupported_claim_rate_pct"),
            "dip_ocr_cer_after_pct": dip_ocr.get("average_cer_after"),
            "dip_ocr_wer_gain_pct": dip_ocr.get("average_wer_reduction_gain_pct"),
        },
        "settings_summary": {
            "environment": settings.ENVIRONMENT,
            "storage_backend": settings.STORAGE_BACKEND,
            "transcription_provider": settings.TRANSCRIPTION_PROVIDER,
            "summarization_provider": settings.SUMMARIZATION_PROVIDER,
            "llm_provider": settings.LLM_PROVIDER,
            "llm_model": settings.LLM_MODEL,
            "is_supabase_db": settings.is_supabase_db,
        },
        "admin_clinical_access_granted": bool(current_admin.can_access_clinical_records),
    }


@router.get("/users", response_model=List[Dict[str, Any]])
def list_platform_users(
    role: Optional[str] = Query(None, pattern="^(doctor|admin)$"),
    approval_status: Optional[str] = Query(None, pattern="^(pending|approved|rejected)$"),
    search: Optional[str] = Query(None, max_length=128),
    current_admin: User = Depends(require_role(["admin"])),
    db: Session = Depends(get_db),
):
    query = db.query(User)
    if role:
        query = query.filter(User.role == role)
    if approval_status:
        query = query.filter(User.approval_status == approval_status)
    if search and search.strip():
        pattern = f"%{search.strip()}%"
        query = query.filter(
            or_(
                User.full_name.ilike(pattern),
                User.email.ilike(pattern),
                User.license_number.ilike(pattern),
            )
        )
    users = query.order_by(User.created_at.desc()).all()
    return [
        {
            "id": str(u.id),
            "email": u.email,
            "full_name": u.full_name,
            "role": u.role,
            "license_number": u.license_number,
            "is_active": u.is_active,
            "is_verified": u.is_verified,
            "approval_status": u.approval_status,
            "mfa_enabled": u.mfa_enabled,
            "can_access_clinical_records": u.can_access_clinical_records,
            "created_at": u.created_at.isoformat() if u.created_at else None,
        }
        for u in users
    ]


@router.patch("/users/{user_id}", response_model=Dict[str, Any])
def update_platform_user(
    user_id: uuid.UUID,
    payload: AdminUserUpdateRequest,
    request: Request,
    current_admin: User = Depends(require_role(["admin"])),
    db: Session = Depends(get_db),
):
    target = db.query(User).filter(User.id == user_id).first()
    if not target:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="User not found.")

    if target.id == current_admin.id:
        if payload.is_active is False:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="You cannot suspend your own administrator account.",
            )
        if payload.role is not None and payload.role != "admin":
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="You cannot demote your own administrator account.",
            )

    changes: Dict[str, Any] = {}
    if payload.role is not None:
        changes["role"] = payload.role
        target.role = payload.role
    if payload.is_active is not None:
        changes["is_active"] = payload.is_active
        target.is_active = payload.is_active
    if payload.is_verified is not None:
        changes["is_verified"] = payload.is_verified
        target.is_verified = payload.is_verified
    if payload.approval_status is not None:
        changes["approval_status"] = payload.approval_status
        target.approval_status = payload.approval_status
        if payload.approval_status == "approved":
            target.is_verified = True
    if payload.can_access_clinical_records is not None:
        changes["can_access_clinical_records"] = payload.can_access_clinical_records
        target.can_access_clinical_records = payload.can_access_clinical_records
        # Keep normalized admin_permissions table synchronized with explicit grant/revoke history
        existing_grant = (
            db.query(AdminPermission)
            .filter(
                AdminPermission.admin_user_id == target.id,
                AdminPermission.permission_key == "clinical_records.read",
                AdminPermission.is_active == True,
                AdminPermission.revoked_at.is_(None),
            )
            .first()
        )
        if payload.can_access_clinical_records and not existing_grant:
            db.add(
                AdminPermission(
                    id=uuid.uuid4(),
                    admin_user_id=target.id,
                    permission_key="clinical_records.read",
                    granted_by_id=current_admin.id,
                    reason="Granted via administrator governance console",
                    is_active=True,
                )
            )
        elif not payload.can_access_clinical_records and existing_grant:
            existing_grant.is_active = False
            existing_grant.revoked_at = datetime.now(timezone.utc)

    db.commit()
    db.refresh(target)

    record_audit(
        db=db,
        user=current_admin,
        action="ADMIN_USER_UPDATED",
        resource_type="USER",
        resource_id=str(target.id),
        request=request,
        details={"target_email": target.email, "changes": changes},
    )
    return {
        "id": str(target.id),
        "email": target.email,
        "full_name": target.full_name,
        "role": target.role,
        "is_active": target.is_active,
        "is_verified": target.is_verified,
        "approval_status": target.approval_status,
        "can_access_clinical_records": target.can_access_clinical_records,
    }


@router.get("/patients", response_model=List[Dict[str, Any]])
def list_patient_accounts(
    request: Request,
    search: Optional[str] = Query(None, max_length=128),
    current_admin: User = Depends(require_role(["admin"])),
    db: Session = Depends(get_db),
):
    """
    Lists patient account metadata for administrative management.
    Clinical fields (known_allergies, notes, prescriptions) are withheld unless
    the administrator holds explicit `can_access_clinical_records` permission.
    """
    has_clinical = bool(current_admin.can_access_clinical_records)
    query = db.query(Patient)
    if search and search.strip():
        pattern = f"%{search.strip()}%"
        query = query.filter(
            or_(
                Patient.mrn.ilike(pattern),
                Patient.first_name.ilike(pattern),
                Patient.last_name.ilike(pattern),
                Patient.email.ilike(pattern),
                Patient.phone.ilike(pattern),
            )
        )
    patients = query.order_by(Patient.created_at.desc()).all()
    doctor_map = {
        str(d.id): d.full_name
        for d in db.query(User).filter(User.role == "doctor").all()
    }

    record_audit(
        db=db,
        user=current_admin,
        action="ADMIN_LIST_PATIENT_ACCOUNTS",
        resource_type="PATIENT",
        resource_id="MULTIPLE",
        request=request,
        details={"count": len(patients), "clinical_fields_included": has_clinical},
    )

    result = []
    for p in patients:
        entry: Dict[str, Any] = {
            "id": str(p.id),
            "mrn": p.mrn,
            "full_name": f"{p.first_name} {p.last_name}",
            "email": p.email,
            "phone": p.phone,
            "date_of_birth": str(p.date_of_birth),
            "gender": p.gender,
            "assigned_doctor_id": str(p.assigned_doctor_id) if p.assigned_doctor_id else None,
            "assigned_doctor_name": doctor_map.get(str(p.assigned_doctor_id)) if p.assigned_doctor_id else None,
            "has_portal_account": bool(p.hashed_password),
        }
        if has_clinical:
            entry["known_allergies"] = p.known_allergies
        result.append(entry)
    return result


@router.patch("/patients/{patient_id}", response_model=Dict[str, Any])
def update_patient_account(
    patient_id: uuid.UUID,
    payload: AdminPatientUpdateRequest,
    request: Request,
    current_admin: User = Depends(require_role(["admin"])),
    db: Session = Depends(get_db),
):
    patient = db.query(Patient).filter(Patient.id == patient_id).first()
    if not patient:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Patient not found.")

    changes: Dict[str, Any] = {}
    if payload.assigned_doctor_id is not None:
        doc = db.query(User).filter(User.id == payload.assigned_doctor_id, User.role == "doctor").first()
        if not doc:
            raise HTTPException(status_code=404, detail="Assigned doctor not found.")
        patient.assigned_doctor_id = payload.assigned_doctor_id
        changes["assigned_doctor_id"] = str(payload.assigned_doctor_id)
    if payload.email is not None:
        patient.email = payload.email.strip().lower() or None
        changes["email"] = patient.email
    if payload.phone is not None:
        patient.phone = payload.phone.strip() or None
        changes["phone"] = patient.phone

    db.commit()
    db.refresh(patient)

    record_audit(
        db=db,
        user=current_admin,
        action="ADMIN_PATIENT_UPDATED",
        resource_type="PATIENT",
        resource_id=str(patient.id),
        request=request,
        details={"patient_mrn": patient.mrn, "changes": changes},
    )
    return {"id": str(patient.id), "mrn": patient.mrn, "changes": changes}
