import uuid
from datetime import datetime
from typing import Optional, List
from pydantic import BaseModel, ConfigDict


class PrescriptionItemBase(BaseModel):
    medicine_name: str
    strength: Optional[str] = None
    dose: Optional[str] = None
    route: Optional[str] = None
    frequency: Optional[str] = None
    duration: Optional[str] = None
    quantity: Optional[str] = None
    instructions: Optional[str] = None
    has_missing_fields: bool = False
    missing_fields_flag: Optional[str] = None
    source_segment_ids: Optional[List[str]] = []
    source_segment_id: Optional[str] = None
    exact_quote: Optional[str] = None
    start_time: Optional[float] = None
    end_time: Optional[float] = None
    status: str = "stated_by_doctor"
    confidence: str = "high"
    candidate_medicines: Optional[List[str]] = []
    is_ambiguous: bool = False
    warnings: Optional[List[str]] = []


class PrescriptionItemResponse(PrescriptionItemBase):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    prescription_id: uuid.UUID
    created_at: datetime


class PrescriptionApprovalRequest(BaseModel):
    acknowledge_warnings: bool = False
    acknowledgment_reason: Optional[str] = None


class CheckDDIRequest(BaseModel):
    medicines: List[str]


class PrescriptionResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    encounter_id: uuid.UUID
    version: int
    status: str
    notes: Optional[str] = None
    is_mock: bool = False
    integrity_hash: Optional[str] = None
    is_tampered: bool = False
    approved_by_id: Optional[uuid.UUID] = None
    approved_at: Optional[datetime] = None
    created_at: datetime
    items: List[PrescriptionItemResponse] = []
    blocking_warnings: Optional[List[str]] = []
    non_blocking_warnings: Optional[List[str]] = []
    has_blocking_warnings: bool = False
    interactions: Optional[List[dict]] = []
