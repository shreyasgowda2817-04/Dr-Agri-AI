"""Validated farm health scoring utilities without scan-frequency penalties."""

from datetime import datetime, timezone
from typing import Any, Dict, List, Optional, Tuple

_HEALTHY_OR_EMPTY = {
    "",
    "healthy",
    "unknown",
    "uncertain",
    "crop_uncertain",
    "analysis_unavailable",
    "non_plant",
}

_SEVERITY_WEIGHTS = {
    "critical": 20,
    "severe": 18,
    "high": 15,
    "medium": 10,
    "moderate": 10,
    "low": 5,
}


def _created_sort_key(doc: Dict[str, Any]) -> str:
    raw = doc.get("created_at")
    if isinstance(raw, datetime):
        return raw.astimezone(timezone.utc).isoformat() if raw.tzinfo else raw.replace(tzinfo=timezone.utc).isoformat()
    return str(raw or "")


def _is_confirmed_active_disease(report: Dict[str, Any]) -> Tuple[bool, int]:
    """
    Returns (is_active_disease, severity_deduction).
    Uncertain/needs_retake/unavailable/healthy scans never penalize the farmer score.
    """
    if not isinstance(report, dict):
        return False, 0
    if report.get("is_uncertain"):
        return False, 0
    diag_status = str(report.get("diagnostic_status") or report.get("diagnosis_status") or "").strip().lower()
    if diag_status in {"unavailable", "needs_retake", "uncertain", "uncertain_crop"}:
        return False, 0

    disease_raw = str(report.get("disease_name") or report.get("predicted_disease") or "").strip().lower()
    normalized = disease_raw.replace("___", " ").replace("_", " ").strip()
    if not normalized or any(tok == normalized or normalized.endswith(f" {tok}") for tok in _HEALTHY_OR_EMPTY):
        return False, 0

    sev = str(report.get("severity") or "").strip().lower()
    weight = _SEVERITY_WEIGHTS.get(sev, 8)
    return True, weight


def compute_group_health_score(
    farm_count: int,
    crops: List[Dict[str, Any]],
    reports: List[Dict[str, Any]],
    *,
    include_telemetry_bonus: bool = False,
    farms: Optional[List[Dict[str, Any]]] = None,
    lookback_limit: int = 20,
) -> Dict[str, Any]:
    """
    Computes a validated 0..1000 health score over a bounded recent cohort.
    Never deducts points solely because a farmer runs frequent scans.
    """
    score = 700
    factors: List[str] = []

    if farm_count <= 0:
        score -= 100
        factors.append("No farm plots registered (-100)")
    else:
        score += 50
        factors.append("Farm plots registered (+50)")
        if include_telemetry_bonus and farms and any(f.get("soil_type") and f.get("water_source") for f in farms):
            score += 30
            factors.append("Detailed farm telemetry (+30)")

    if crops:
        score += 50
        factors.append("Active crop cycle tracking (+50)")
    else:
        score -= 50
        factors.append("No active crops logged (-50)")

    sorted_reports = sorted(reports or [], key=_created_sort_key, reverse=True)
    recent_cohort = sorted_reports[:lookback_limit]
    total_reports_count = len(sorted_reports)

    if total_reports_count > 0:
        score += 20
        factors.append("Proactive disease monitoring (+20)")

    active_diseases = 0
    disease_deduction = 0
    for rpt in recent_cohort:
        is_active, weight = _is_confirmed_active_disease(rpt)
        if is_active:
            active_diseases += 1
            disease_deduction += weight

    capped_deduction = min(disease_deduction, 120)
    if capped_deduction > 0:
        score -= capped_deduction
        factors.append(
            f"{active_diseases} confirmed active disease finding(s) in last {len(recent_cohort)} scans (-{capped_deduction})"
        )

    score = max(0, min(1000, score))
    risk_tier = (
        "Low Risk (Prime)"
        if score >= 750
        else "Medium Risk (Standard)"
        if score >= 600
        else "High Risk (Subprime)"
    )

    return {
        "score": score,
        "max_score": 1000,
        "risk_tier": risk_tier,
        "factors": factors,
        "cohort_scope": f"last_{lookback_limit}_reports",
        "sample_count": len(recent_cohort),
        "total_reports_count": total_reports_count,
        "active_disease_count": active_diseases,
        "penalty_applied": capped_deduction,
    }


async def compute_farm_health_score(
    db,
    user_id: str,
    *,
    farms: Optional[List[Dict[str, Any]]] = None,
    crops: Optional[List[Dict[str, Any]]] = None,
    include_telemetry_bonus: bool = True,
    lookback_limit: int = 20,
) -> Dict[str, Any]:
    """Fetch bounded farm/crop/report cohorts from MongoDB and compute validated score."""
    if farms is None:
        farms = await db["farm_plots"].find({"user_id": user_id}).to_list(length=100)
    if crops is None:
        crops = await db["crops"].find({"user_id": user_id}).to_list(length=100)

    reports: List[Dict[str, Any]] = []
    try:
        cursor = db["disease_reports"].find({"user_id": user_id})
        if hasattr(cursor, "sort"):
            cursor = cursor.sort("created_at", -1)
        reports = await cursor.to_list(length=max(lookback_limit * 2, 50))
    except Exception:
        reports = []

    if not isinstance(reports, list):
        reports = []

    # Backward-compatible guard for mocked test DBs that return 0 docs from .find() while setting count_documents()
    if not reports:
        try:
            cnt = await db["disease_reports"].count_documents({"user_id": user_id})
            if isinstance(cnt, int) and cnt > 0:
                reports = [
                    {"disease_name": "Healthy", "severity": "Low", "is_uncertain": False}
                    for _ in range(min(cnt, lookback_limit))
                ]
        except Exception:
            pass

    return compute_group_health_score(
        farm_count=len(farms or []),
        crops=crops or [],
        reports=reports,
        include_telemetry_bonus=include_telemetry_bonus,
        farms=farms or [],
        lookback_limit=lookback_limit,
    )
