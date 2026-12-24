import time
import logging
from datetime import datetime, timezone
from typing import Dict, Any

logger = logging.getLogger("mediscribe.audit_observability")
logger.setLevel(logging.INFO)

# Stage H Observability Store
GLOBAL_METRICS: Dict[str, Any] = {
    "total_requests": 0,
    "status_2xx": 0,
    "status_3xx": 0,
    "status_4xx": 0,
    "status_5xx": 0,
    "recent_errors": []
}


def record_request_metric(status_code: int, method: str, path: str, duration_ms: float):
    GLOBAL_METRICS["total_requests"] += 1
    if 200 <= status_code < 300:
        GLOBAL_METRICS["status_2xx"] += 1
    elif 300 <= status_code < 400:
        GLOBAL_METRICS["status_3xx"] += 1
    elif 400 <= status_code < 500:
        GLOBAL_METRICS["status_4xx"] += 1
        if len(GLOBAL_METRICS["recent_errors"]) >= 50:
            GLOBAL_METRICS["recent_errors"].pop(0)
        GLOBAL_METRICS["recent_errors"].append({
            "timestamp": datetime.now(timezone.utc).isoformat(),
            "method": method,
            "path": path,
            "status_code": status_code,
            "duration_ms": round(duration_ms, 2)
        })
    elif status_code >= 500:
        GLOBAL_METRICS["status_5xx"] += 1
        if len(GLOBAL_METRICS["recent_errors"]) >= 50:
            GLOBAL_METRICS["recent_errors"].pop(0)
        GLOBAL_METRICS["recent_errors"].append({
            "timestamp": datetime.now(timezone.utc).isoformat(),
            "method": method,
            "path": path,
            "status_code": status_code,
            "duration_ms": round(duration_ms, 2)
        })


def get_metrics_summary() -> Dict[str, Any]:
    total = GLOBAL_METRICS["total_requests"]
    err_count = GLOBAL_METRICS["status_4xx"] + GLOBAL_METRICS["status_5xx"]
    rate_pct = round((err_count / total * 100), 2) if total > 0 else 0.0
    return {
        "total_requests": total,
        "status_2xx": GLOBAL_METRICS["status_2xx"],
        "status_3xx": GLOBAL_METRICS["status_3xx"],
        "status_4xx": GLOBAL_METRICS["status_4xx"],
        "status_5xx": GLOBAL_METRICS["status_5xx"],
        "error_rate_percentage": rate_pct,
        "recent_errors": list(reversed(GLOBAL_METRICS["recent_errors"][-15:]))
    }
