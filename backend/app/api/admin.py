from typing import Dict, Any
from fastapi import APIRouter, Depends

from app.db.models import User
from app.core.security import require_role
from app.core.observability import get_metrics_summary

router = APIRouter(prefix="/admin", tags=["Admin Observability & System Controls"])


@router.get("/error-rates", response_model=Dict[str, Any])
def get_system_error_rates(
    current_admin: User = Depends(require_role(["admin"]))
):
    """
    Stage H: Real-time system error-rate and performance observability for system administrators.
    Role-isolated to admin users only.
    """
    return get_metrics_summary()
