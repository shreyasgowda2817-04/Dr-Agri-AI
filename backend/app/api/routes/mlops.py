from fastapi import APIRouter, Depends, BackgroundTasks
import asyncio
import uuid
from datetime import datetime, timezone, timedelta
from app.models.user import UserResponse
from app.api.dependencies import get_current_admin
from app.core.database import get_mongo_db

router = APIRouter()

@router.get("/drift-metrics")
async def get_drift_metrics(
    current_admin: UserResponse = Depends(get_current_admin),
    db_mongo = Depends(get_mongo_db)
):
    """
    Enterprise MLOps Drift Data computed strictly from persisted disease_reports.
    Zero fabricated accuracy slopes, zero mock class failures, and zero hardcoded regional drift.
    """
    six_months_ago = datetime.now(timezone.utc) - timedelta(days=180)
    pipeline_monthly = [
        {"$match": {"created_at": {"$gte": six_months_ago}, "confidence_score": {"$ne": None}}},
        {
            "$group": {
                "_id": {"$month": "$created_at"},
                "avg_conf": {"$avg": "$confidence_score"},
                "count": {"$sum": 1},
            }
        },
        {"$sort": {"_id": 1}}
    ]
    cursor_monthly = db_mongo.disease_reports.aggregate(pipeline_monthly)
    monthly_stats = await cursor_monthly.to_list(length=12)

    month_map = {
        doc["_id"]: {
            "accuracy": round(float(doc["avg_conf"]), 1),
            "sample_count": int(doc.get("count", 0)),
        }
        for doc in monthly_stats
    }

    accuracy_data = []
    for i in range(6, -1, -1):
        target_date = datetime.now(timezone.utc) - timedelta(days=30 * i)
        month_str = target_date.strftime("%b")
        month_num = target_date.month
        point = month_map.get(month_num)
        accuracy_data.append({
            "month": month_str,
            "accuracy": point["accuracy"] if point else None,
            "sample_count": point["sample_count"] if point else 0,
        })

    # Real uncertain/low-confidence counts aggregated by crop/region if stored on reports
    regional_pipeline = [
        {"$match": {"region": {"$exists": True, "$ne": None, "$ne": ""}}},
        {
            "$group": {
                "_id": "$region",
                "total": {"$sum": 1},
                "uncertain": {"$sum": {"$cond": [{"$eq": ["$is_uncertain", True]}, 1, 0]}},
            }
        },
        {"$limit": 12},
    ]
    regional_raw = await db_mongo.disease_reports.aggregate(regional_pipeline).to_list(length=12)
    regional_drift = [
        {
            "region": str(r["_id"]),
            "drift_score": round((r["uncertain"] / r["total"]) * 100, 1) if r.get("total") else 0.0,
            "sample_count": r.get("total", 0),
        }
        for r in regional_raw
    ]

    # Real concept drift from persisted reports below 85% confidence
    pipeline = [
        {"$match": {"disease_name": {"$nin": ["healthy", "Uncertain", None, ""]}, "confidence_score": {"$lt": 85}}},
        {"$group": {"_id": "$disease_name", "avg_conf": {"$avg": "$confidence_score"}, "count": {"$sum": 1}}},
        {"$sort": {"avg_conf": 1}},
        {"$limit": 5}
    ]
    worst_classes = await db_mongo.disease_reports.aggregate(pipeline).to_list(length=5)

    class_failures = []
    for cls in worst_classes:
        disease = str(cls["_id"]).replace("___", " ").replace("_", " ")
        avg_conf = float(cls.get("avg_conf", 0))
        class_failures.append({
            "disease": disease,
            "confidence_drop": f"{round(max(0.0, 95.0 - avg_conf), 1)}%",
            "avg_confidence": round(avg_conf, 1),
            "sample_count": cls.get("count", 0),
        })

    observed_accuracies = [p["accuracy"] for p in accuracy_data if p["accuracy"] is not None]
    current_accuracy = observed_accuracies[-1] if observed_accuracies else None
    drift_status = "alert" if (current_accuracy is not None and current_accuracy < 80.0) else "ok"

    return {
        "status": drift_status,
        "current_accuracy": current_accuracy,
        "accuracy_history": accuracy_data,
        "regional_drift": regional_drift,
        "class_failures": class_failures,
        "retraining_available": False,
        "retraining_blocker": "Automated retraining requires a provisioned GPU training cluster and curated training dataset pipeline.",
    }


@router.post("/retrain")
async def trigger_model_retraining(
    current_admin: UserResponse = Depends(get_current_admin),
    db_mongo = Depends(get_mongo_db)
):
    """
    Records an administrative retrain request audit and honestly reports external dependency status.
    Never simulates fake GPU training jobs in production.
    """
    from fastapi import HTTPException
    await db_mongo.training_jobs.insert_one({
        "pipeline_id": f"req-{uuid.uuid4().hex[:8]}",
        "status": "blocked_external_dependency",
        "requested_by": str(current_admin.id),
        "requested_at": datetime.now(timezone.utc),
        "reason": "No cloud GPU training pipeline (Vertex AI / SageMaker) or retraining dataset configured.",
    })
    raise HTTPException(
        status_code=501,
        detail="Automated GPU retraining is blocked by external infrastructure dependencies (cloud training pipeline & dataset registry not configured).",
    )
