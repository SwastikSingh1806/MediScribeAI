import uuid
from datetime import datetime
from typing import Optional, List, Dict, Any
from pydantic import BaseModel, ConfigDict


class EncounterCreate(BaseModel):
    patient_id: uuid.UUID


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
    created_at: datetime


class DashboardStats(BaseModel):
    active_encounters_count: int
    draft_notes_count: int
    total_patients_count: int
    recent_encounters: List[Dict[str, Any]]
