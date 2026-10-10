import uuid
from datetime import date, datetime
from typing import Optional, List
from pydantic import BaseModel, ConfigDict


class PatientBase(BaseModel):
    mrn: str
    first_name: str
    last_name: str
    date_of_birth: date
    gender: str
    phone: Optional[str] = None
    emergency_contact: Optional[str] = None
    known_allergies: Optional[str] = None


class PatientCreate(PatientBase):
    pass


class PatientResponse(PatientBase):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    assigned_doctor_id: Optional[uuid.UUID] = None
    created_at: datetime


class EncounterTeaser(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    encounter_date: datetime
    status: str
    consent_status: str


class PatientDetailResponse(PatientResponse):
    encounters: List[EncounterTeaser] = []
