import json
from typing import Tuple, List, Optional, Dict, Any
from pydantic import ValidationError
from app.services.clinical_extraction import StructuredClinicalNoteExtraction


def score_json_valid(output_str: str) -> Tuple[float, List[str], Optional[Dict[str, Any]]]:
    """
    Reward 1: json_valid
    Evaluates whether raw model output parses as valid JSON and conforms
    to the StructuredClinicalNoteExtraction Pydantic schema.
    Returns: (score in [0.0, 1.0], machine_readable_reasons, parsed_dict)
    """
    reasons = []
    if not output_str or not output_str.strip():
        return 0.0, ["OUTPUT_EMPTY"], None

    # Handle optional markdown code blocks e.g. ```json ... ```
    cleaned = output_str.strip()
    if cleaned.startswith("```json"):
        cleaned = cleaned[7:]
    elif cleaned.startswith("```"):
        cleaned = cleaned[3:]
    if cleaned.endswith("```"):
        cleaned = cleaned[:-3]
    cleaned = cleaned.strip()

    try:
        data = json.loads(cleaned)
    except json.JSONDecodeError as e:
        return 0.0, [f"JSON_SYNTAX_ERROR: {str(e)[:60]}"], None

    if not isinstance(data, dict):
        return 0.1, ["JSON_NOT_AN_OBJECT"], None

    # Schema validation against Pydantic model
    try:
        StructuredClinicalNoteExtraction.model_validate(data)
        reasons.append("SCHEMA_VALID")
        return 1.0, reasons, data
    except ValidationError as ve:
        # Partial score if JSON is valid object but some nested types need coercion
        err_count = len(ve.errors())
        reasons.append(f"SCHEMA_VALIDATION_ERRORS: {err_count} issues")
        return max(0.2, 0.8 - (0.1 * err_count)), reasons, data
