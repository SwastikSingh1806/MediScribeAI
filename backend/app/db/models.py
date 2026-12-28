import uuid
from datetime import datetime, timezone
from sqlalchemy import (
    Column, String, Boolean, Integer, Numeric, Text, DateTime, Date,
    ForeignKey, CheckConstraint, UniqueConstraint
)
from sqlalchemy.dialects.postgresql import UUID, JSONB
from sqlalchemy.types import JSON
from sqlalchemy.orm import relationship, validates
from app.db.session import Base

# Universal UUID type handling
UUID_TYPE = UUID(as_uuid=True)
JSON_TYPE = JSONB().with_variant(JSON(), "sqlite")


class User(Base):
    __tablename__ = "users"

    id = Column(UUID_TYPE, primary_key=True, default=uuid.uuid4)
    email = Column(String(255), unique=True, nullable=False, index=True)
    hashed_password = Column(String(255), nullable=False)
    full_name = Column(String(255), nullable=False)
    role = Column(String(50), nullable=False)
    license_number = Column(String(100), nullable=True)
    is_active = Column(Boolean, nullable=False, default=True)
    is_verified = Column(Boolean, nullable=False, default=True)
    approval_status = Column(String(32), nullable=False, default="approved")
    mfa_enabled = Column(Boolean, nullable=False, default=False)
    can_access_clinical_records = Column(Boolean, nullable=False, default=False)
    created_at = Column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc))

    __table_args__ = (
        CheckConstraint("role IN ('doctor', 'admin')", name="check_user_role"),
        CheckConstraint("approval_status IN ('pending', 'approved', 'rejected')", name="check_user_approval_status"),
    )

    patients = relationship("Patient", back_populates="assigned_doctor")
    encounters = relationship("Encounter", back_populates="doctor")
    audit_logs = relationship("AuditLog", back_populates="user")


class Patient(Base):
    __tablename__ = "patients"

    id = Column(UUID_TYPE, primary_key=True, default=uuid.uuid4)
    assigned_doctor_id = Column(UUID_TYPE, ForeignKey("users.id", ondelete="SET NULL"), nullable=True, index=True)
    mrn = Column(String(64), unique=True, nullable=False, index=True)
    first_name = Column(String(128), nullable=False)
    last_name = Column(String(128), nullable=False)
    date_of_birth = Column(Date, nullable=False)
    gender = Column(String(32), nullable=False)
    phone = Column(String(32), nullable=True)
    email = Column(String(255), unique=True, nullable=True, index=True)
    hashed_password = Column(String(255), nullable=True)
    emergency_contact = Column(String(128), nullable=True)
    known_allergies = Column(Text, nullable=True)
    notifications_json = Column(JSON_TYPE, nullable=True, default=list)
    is_synthetic = Column(Boolean, nullable=False, default=True)
    created_at = Column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc))

    assigned_doctor = relationship("User", back_populates="patients")
    encounters = relationship("Encounter", back_populates="patient", cascade="all, delete-orphan")
    documents = relationship("Document", back_populates="patient", cascade="all, delete-orphan")


class Encounter(Base):
    __tablename__ = "encounters"

    id = Column(UUID_TYPE, primary_key=True, default=uuid.uuid4)
    patient_id = Column(UUID_TYPE, ForeignKey("patients.id", ondelete="CASCADE"), nullable=False, index=True)
    doctor_id = Column(UUID_TYPE, ForeignKey("users.id", ondelete="RESTRICT"), nullable=False, index=True)
    encounter_date = Column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc))
    consent_status = Column(String(32), nullable=False, default="pending")
    consent_timestamp = Column(DateTime(timezone=True), nullable=True)
    status = Column(String(32), nullable=False, default="awaiting_consent")
    idempotency_key = Column(String(64), unique=True, nullable=True, index=True)
    started_at = Column(DateTime(timezone=True), nullable=True)
    ended_at = Column(DateTime(timezone=True), nullable=True)
    is_synthetic = Column(Boolean, nullable=False, default=True)
    created_at = Column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc))

    __table_args__ = (
        CheckConstraint("consent_status IN ('pending', 'granted', 'revoked')", name="check_consent_status"),
        CheckConstraint("status IN ('scheduled', 'awaiting_consent', 'ready_to_record', 'recording', 'in_progress', 'completed', 'cancelled', 'failed')", name="check_encounter_status"),
        CheckConstraint("(status NOT IN ('recording', 'in_progress')) OR (consent_status = 'granted')", name="check_consent_before_progress"),
    )

    @validates("status")
    def validate_status_transition(self, key, value):
        if value in ["in_progress", "recording"] and self.consent_status != "granted":
            raise ValueError("Informed consent must be granted before advancing encounter to in_progress or recording.")
        return value

    patient = relationship("Patient", back_populates="encounters")
    doctor = relationship("User", back_populates="encounters")
    audio_assets = relationship("AudioAsset", back_populates="encounter", cascade="all, delete-orphan")
    transcripts = relationship("Transcript", back_populates="encounter", cascade="all, delete-orphan")
    clinical_notes = relationship("ClinicalNote", back_populates="encounter", cascade="all, delete-orphan")
    prescriptions = relationship("Prescription", back_populates="encounter", cascade="all, delete-orphan")


class AudioAsset(Base):
    __tablename__ = "audio_assets"

    id = Column(UUID_TYPE, primary_key=True, default=uuid.uuid4)
    encounter_id = Column(UUID_TYPE, ForeignKey("encounters.id", ondelete="CASCADE"), nullable=False, index=True)
    storage_key = Column(String(512), nullable=False)
    original_filename = Column(String(255), nullable=False)
    mime_type = Column(String(64), nullable=False)
    file_size_bytes = Column(Integer, nullable=False)
    duration_seconds = Column(Numeric(10, 2), nullable=True)
    status = Column(String(32), nullable=False, default="uploaded")
    created_at = Column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc))

    __table_args__ = (
        CheckConstraint("status IN ('uploading', 'uploaded', 'processing', 'completed', 'failed')", name="check_audio_status"),
    )

    encounter = relationship("Encounter", back_populates="audio_assets")


class Transcript(Base):
    __tablename__ = "transcripts"

    id = Column(UUID_TYPE, primary_key=True, default=uuid.uuid4)
    encounter_id = Column(UUID_TYPE, ForeignKey("encounters.id", ondelete="CASCADE"), nullable=False, index=True)
    version = Column(Integer, nullable=False, default=1)
    audio_asset_id = Column(UUID_TYPE, ForeignKey("audio_assets.id", ondelete="SET NULL"), nullable=True)
    raw_text = Column(Text, nullable=False)
    segments_json = Column(JSON_TYPE, nullable=False, default=list)
    is_current = Column(Boolean, nullable=False, default=True)
    is_mock = Column(Boolean, nullable=False, default=False)
    created_at = Column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc))

    __table_args__ = (
        UniqueConstraint("encounter_id", "version", name="uq_transcript_encounter_version"),
    )

    encounter = relationship("Encounter", back_populates="transcripts")


class ClinicalNote(Base):
    __tablename__ = "clinical_notes"

    id = Column(UUID_TYPE, primary_key=True, default=uuid.uuid4)
    encounter_id = Column(UUID_TYPE, ForeignKey("encounters.id", ondelete="CASCADE"), nullable=False, index=True)
    version = Column(Integer, nullable=False, default=1)
    status = Column(String(32), nullable=False, default="draft")
    chief_complaint = Column(Text, nullable=True)
    history_of_present_illness = Column(Text, nullable=True)
    medical_history = Column(Text, nullable=True)
    allergies = Column(Text, nullable=True)
    current_medications = Column(Text, nullable=True)
    examination_findings = Column(Text, nullable=True)
    assessment = Column(Text, nullable=True)
    treatment_plan = Column(Text, nullable=True)
    follow_up = Column(Text, nullable=True)
    summary_json = Column(JSON_TYPE, nullable=False, default=dict)
    is_mock = Column(Boolean, nullable=False, default=False)
    integrity_hash = Column(String(64), nullable=True)
    approved_by_id = Column(UUID_TYPE, ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    approved_at = Column(DateTime(timezone=True), nullable=True)
    created_at = Column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc))

    __table_args__ = (
        CheckConstraint("status IN ('draft', 'approved', 'superseded')", name="check_note_status"),
        UniqueConstraint("encounter_id", "version", name="uq_clinical_note_encounter_version"),
    )

    encounter = relationship("Encounter", back_populates="clinical_notes")
    approved_by = relationship("User")


class Prescription(Base):
    __tablename__ = "prescriptions"

    id = Column(UUID_TYPE, primary_key=True, default=uuid.uuid4)
    encounter_id = Column(UUID_TYPE, ForeignKey("encounters.id", ondelete="CASCADE"), nullable=False, index=True)
    version = Column(Integer, nullable=False, default=1)
    status = Column(String(32), nullable=False, default="draft")
    notes = Column(Text, nullable=True)
    is_mock = Column(Boolean, nullable=False, default=False)
    integrity_hash = Column(String(64), nullable=True)
    approved_by_id = Column(UUID_TYPE, ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    approved_at = Column(DateTime(timezone=True), nullable=True)
    created_at = Column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc))

    __table_args__ = (
        CheckConstraint("status IN ('draft', 'approved', 'superseded')", name="check_prescription_status"),
        UniqueConstraint("encounter_id", "version", name="uq_prescription_encounter_version"),
    )

    encounter = relationship("Encounter", back_populates="prescriptions")
    approved_by = relationship("User")
    items = relationship("PrescriptionItem", back_populates="prescription", cascade="all, delete-orphan")


class PrescriptionItem(Base):
    __tablename__ = "prescription_items"

    id = Column(UUID_TYPE, primary_key=True, default=uuid.uuid4)
    prescription_id = Column(UUID_TYPE, ForeignKey("prescriptions.id", ondelete="CASCADE"), nullable=False, index=True)
    medicine_name = Column(String(255), nullable=False)
    strength = Column(String(64), nullable=True)
    dose = Column(String(64), nullable=True)
    route = Column(String(64), nullable=True)
    frequency = Column(String(64), nullable=True)
    duration = Column(String(64), nullable=True)
    quantity = Column(String(64), nullable=True)
    instructions = Column(Text, nullable=True)
    has_missing_fields = Column(Boolean, nullable=False, default=False)
    missing_fields_flag = Column(String(255), nullable=True)
    source_segment_ids = Column(JSON_TYPE, nullable=True, default=list)
    source_segment_id = Column(String(64), nullable=True)
    exact_quote = Column(Text, nullable=True)
    start_time = Column(Numeric(10, 2), nullable=True)
    end_time = Column(Numeric(10, 2), nullable=True)
    status = Column(String(32), nullable=False, default="stated_by_doctor")
    confidence = Column(String(16), nullable=False, default="high")
    created_at = Column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc))

    prescription = relationship("Prescription", back_populates="items")


class Document(Base):
    __tablename__ = "documents"

    id = Column(UUID_TYPE, primary_key=True, default=uuid.uuid4)
    patient_id = Column(UUID_TYPE, ForeignKey("patients.id", ondelete="CASCADE"), nullable=False, index=True)
    encounter_id = Column(UUID_TYPE, ForeignKey("encounters.id", ondelete="SET NULL"), nullable=True)
    storage_key = Column(String(512), nullable=False)
    original_filename = Column(String(255), nullable=False)
    extracted_text = Column(Text, nullable=True)
    confidence_score = Column(Numeric(5, 2), nullable=True)
    summary_json = Column(JSON_TYPE, nullable=True)
    status = Column(String(32), nullable=False, default="uploaded")
    created_at = Column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc))

    __table_args__ = (
        CheckConstraint("status IN ('uploaded', 'processed', 'verified')", name="check_document_status"),
    )

    patient = relationship("Patient", back_populates="documents")


class AuditLog(Base):
    __tablename__ = "audit_logs"

    id = Column(UUID_TYPE, primary_key=True, default=uuid.uuid4)
    user_id = Column(UUID_TYPE, ForeignKey("users.id", ondelete="SET NULL"), nullable=True, index=True)
    action = Column(String(64), nullable=False)
    resource_type = Column(String(64), nullable=False)
    resource_id = Column(String(128), nullable=False)
    ip_address = Column(String(64), nullable=True)
    details_json = Column(JSON_TYPE, nullable=True, default=dict)
    timestamp = Column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc), index=True)

    user = relationship("User", back_populates="audit_logs")


class TranscriptionJob(Base):
    __tablename__ = "transcription_jobs"

    id = Column(UUID_TYPE, primary_key=True, default=uuid.uuid4)
    encounter_id = Column(UUID_TYPE, ForeignKey("encounters.id", ondelete="CASCADE"), nullable=False, index=True)
    audio_asset_id = Column(UUID_TYPE, ForeignKey("audio_assets.id", ondelete="SET NULL"), nullable=True)
    status = Column(String(32), nullable=False, default="pending")
    progress = Column(Integer, nullable=False, default=0)
    model_size = Column(String(32), default="base")
    detected_language = Column(String(32), nullable=True)
    duration_seconds = Column(Numeric(10, 2), nullable=True)
    result_json = Column(JSON_TYPE, nullable=True, default=dict)
    error_message = Column(Text, nullable=True)
    created_at = Column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc))
    updated_at = Column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc), onupdate=lambda: datetime.now(timezone.utc))

    __table_args__ = (
        CheckConstraint("status IN ('pending', 'processing', 'completed', 'failed')", name="check_job_status"),
    )

    encounter = relationship("Encounter")
    audio_asset = relationship("AudioAsset")


class FollowUpReminder(Base):
    __tablename__ = "follow_up_reminders"

    id = Column(UUID_TYPE, primary_key=True, default=uuid.uuid4)
    encounter_id = Column(UUID_TYPE, ForeignKey("encounters.id", ondelete="CASCADE"), nullable=False, index=True)
    patient_id = Column(UUID_TYPE, ForeignKey("patients.id", ondelete="CASCADE"), nullable=False, index=True)
    instruction = Column(Text, nullable=False)
    due_date = Column(DateTime(timezone=True), nullable=True)
    timeframe_text = Column(String(128), nullable=True)
    status = Column(String(32), nullable=False, default="scheduled")
    is_completed = Column(Boolean, nullable=False, default=False)
    created_at = Column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc))

    encounter = relationship("Encounter")
    patient = relationship("Patient")



class DoctorFeedbackSample(Base):
    __tablename__ = "doctor_feedback_samples"

    id = Column(UUID_TYPE, primary_key=True, default=uuid.uuid4)
    encounter_id = Column(UUID_TYPE, ForeignKey("encounters.id", ondelete="CASCADE"), nullable=False, index=True)
    doctor_id = Column(UUID_TYPE, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    note_id = Column(UUID_TYPE, ForeignKey("clinical_notes.id", ondelete="SET NULL"), nullable=True, index=True)
    prompt_transcript = Column(Text, nullable=False)
    ai_draft_content = Column(Text, nullable=False)
    doctor_approved_content = Column(Text, nullable=False)
    section_diffs = Column(JSON_TYPE, nullable=True, default=dict)
    levenshtein_distance = Column(Integer, nullable=False, default=0)
    edit_ratio = Column(Numeric(6, 4), nullable=False, default=0.0)
    is_significant_edit = Column(Boolean, nullable=False, default=False)
    dpo_pair_json = Column(JSON_TYPE, nullable=True, default=dict)
    created_at = Column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc))

    encounter = relationship("Encounter")
    doctor = relationship("User")
    note = relationship("ClinicalNote")


class Appointment(Base):
    __tablename__ = "appointments"

    id = Column(UUID_TYPE, primary_key=True, default=uuid.uuid4)
    patient_id = Column(UUID_TYPE, ForeignKey("patients.id", ondelete="CASCADE"), nullable=False, index=True)
    doctor_id = Column(UUID_TYPE, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    scheduled_for = Column(DateTime(timezone=True), nullable=False)
    reason_for_visit = Column(String(500), nullable=False)
    visit_type = Column(String(50), nullable=False, default="in_person")
    status = Column(String(50), nullable=False, default="scheduled")
    notes = Column(Text, nullable=True)
    created_at = Column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc))

    patient = relationship("Patient", backref="appointments")
    doctor = relationship("User", backref="doctor_appointments")


class AdminPermission(Base):
    """
    Granular, auditable, revocable administrator permission grants.
    Administrators have NO unrestricted clinical-record access by default;
    explicit permissions (e.g. 'clinical_records.read') are tracked here with
    who granted them, why, and optional expiration/revocation timestamps.
    """
    __tablename__ = "admin_permissions"

    id = Column(UUID_TYPE, primary_key=True, default=uuid.uuid4)
    admin_user_id = Column(UUID_TYPE, ForeignKey("users.id", ondelete="RESTRICT"), nullable=False, index=True)
    permission_key = Column(String(64), nullable=False, index=True)
    granted_by_id = Column(UUID_TYPE, ForeignKey("users.id", ondelete="RESTRICT"), nullable=True)
    reason = Column(Text, nullable=False)
    is_active = Column(Boolean, nullable=False, default=True)
    expires_at = Column(DateTime(timezone=True), nullable=True)
    revoked_at = Column(DateTime(timezone=True), nullable=True)
    created_at = Column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc), nullable=False)

    __table_args__ = (
        CheckConstraint(
            "permission_key IN ('clinical_records.read', 'users.manage', 'doctors.approve', 'patients.manage', 'audit_logs.read', 'settings.manage')",
            name="check_admin_permission_key",
        ),
    )

    admin_user = relationship("User", foreign_keys=[admin_user_id])
    granted_by = relationship("User", foreign_keys=[granted_by_id])


class PortalMessage(Base):
    """Secure doctor-patient messaging scoped strictly to the patient and attending doctor."""
    __tablename__ = "portal_messages"

    id = Column(UUID_TYPE, primary_key=True, default=uuid.uuid4)
    patient_id = Column(UUID_TYPE, ForeignKey("patients.id", ondelete="CASCADE"), nullable=False, index=True)
    doctor_id = Column(UUID_TYPE, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    sender_role = Column(String(16), nullable=False)
    body = Column(Text, nullable=False)
    is_read = Column(Boolean, nullable=False, default=False)
    created_at = Column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc), nullable=False)

    __table_args__ = (
        CheckConstraint("sender_role IN ('patient', 'doctor')", name="check_portal_message_sender_role"),
    )

    patient = relationship("Patient")
    doctor = relationship("User")


class FamilyMemberProfile(Base):
    """Dependent/family member profiles linked to a primary patient account with explicit consent."""
    __tablename__ = "family_members"

    id = Column(UUID_TYPE, primary_key=True, default=uuid.uuid4)
    primary_patient_id = Column(UUID_TYPE, ForeignKey("patients.id", ondelete="CASCADE"), nullable=False, index=True)
    full_name = Column(String(255), nullable=False)
    relationship_type = Column(String(64), nullable=False)
    date_of_birth = Column(Date, nullable=False)
    gender = Column(String(32), nullable=False, default="other")
    known_allergies = Column(Text, nullable=True)
    consent_status = Column(String(32), nullable=False, default="pending")
    consent_timestamp = Column(DateTime(timezone=True), nullable=True)
    created_at = Column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc), nullable=False)

    __table_args__ = (
        CheckConstraint("consent_status IN ('pending', 'granted', 'revoked')", name="check_family_consent_status"),
    )

    primary_patient = relationship("Patient")
