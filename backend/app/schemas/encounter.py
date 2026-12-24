import uuid
from datetime import datetime
from typing import Optional, List, Dict, Any
from pydantic import BaseModel, ConfigDict


class EncounterCreate(BaseModel):
    patient_id: uuid.UUID
    idempotency_key: Optional[str] = None


class ConsentUpdate(BaseModel):
    consent_status: str  # 'granted' or 'revoked'


class EncounterResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    patient_id: uuid.UUID
    doctor_id: uuid.UUID
    encounter_date: datetime
    consent_status: str
    consent_timestamp: Optional[datetime] = None
    status: str
    idempotency_key: Optional[str] = None
    started_at: Optional[datetime] = None
    ended_at: Optional[datetime] = None
    created_at: datetime
    patient_name: Optional[str] = None
    mrn: Optional[str] = None
    patient_age: Optional[int] = None
    patient_gender: Optional[str] = None
    reason_for_visit: Optional[str] = None
    doctor_name: Optional[str] = None
    effective_status: Optional[str] = None
    note_status: Optional[str] = None


class DashboardStats(BaseModel):
    active_encounters_count: int
    draft_notes_count: int
    total_patients_count: int
    recent_encounters: List[Dict[str, Any]]


class DashboardSummaryResponse(BaseModel):
    active_encounters_count: int
    draft_notes_count: int
    total_patients_count: int
    avg_consultation_time_minutes: Optional[float] = None
    has_enough_data: bool = False
    message: Optional[str] = None
    recent_encounters: List[Dict[str, Any]]


