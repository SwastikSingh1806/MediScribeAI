import os
import json
from fastapi import APIRouter, HTTPException, Depends
from app.core.security import get_current_user
from app.db.models import User

router = APIRouter(prefix="/analytics", tags=["Analytics & Evaluation"])


@router.get("/evaluation")
def get_evaluation_metrics(
    current_user: User = Depends(get_current_user)
):
    """
    Returns Stage D formal evaluation harness metrics, including WER, fact coverage,
    unsupported claim rate, prescription field accuracy, and ambiguity flag rates.
    """
    summary_path = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "..", "..", "docs", "evaluation_summary.json"))
    if not os.path.exists(summary_path):
        raise HTTPException(status_code=404, detail="Evaluation metrics report not found. Run scripts/evaluate.ps1 first.")

    try:
        with open(summary_path, "r", encoding="utf-8") as f:
            data = json.load(f)
        return data
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Failed to read evaluation report: {str(e)}")
