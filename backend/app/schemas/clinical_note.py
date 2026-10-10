import uuid
from datetime import datetime
from typing import Optional, Dict, Any
from pydantic import BaseModel, ConfigDict


class ClinicalNoteBase(BaseModel):
    chief_complaint: Optional[str] = None
    history_of_present_illness: Optional[str] = None
    medical_history: Optional[str] = None
    allergies: Optional[str] = None
    current_medications: Optional[str] = None
    examination_findings: Optional[str] = None
    assessment: Optional[str] = None
    treatment_plan: Optional[str] = None
    follow_up: Optional[str] = None
    summary_json: Optional[Dict[str, Any]] = None


class ClinicalNoteCreate(ClinicalNoteBase):
    encounter_id: uuid.UUID


class ClinicalNoteUpdate(ClinicalNoteBase):
    pass


class ClinicalNoteResponse(ClinicalNoteBase):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    encounter_id: uuid.UUID
    version: int
    status: str
    is_mock: bool = False
    integrity_hash: Optional[str] = None
    is_tampered: bool = False
    approved_by_id: Optional[uuid.UUID] = None
    approved_at: Optional[datetime] = None
    created_at: datetime

