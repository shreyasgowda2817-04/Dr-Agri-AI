import os
import cloudinary
import cloudinary.uploader
import asyncio
from fastapi import APIRouter, Depends, UploadFile, File, HTTPException, Form, WebSocket, WebSocketDisconnect
from datetime import datetime, timezone
from typing import List
from pydantic import BaseModel, Field, ConfigDict

from app.core.database import get_db
from app.models.user import UserResponse
from app.api.dependencies import get_current_user
from app.core.config import settings
from app.services.ml_service import predict_image
import random
import time

if settings.CLOUDINARY_CLOUD_NAME:
    cloudinary.config(
        cloud_name=settings.CLOUDINARY_CLOUD_NAME,
        api_key=settings.CLOUDINARY_API_KEY,
        api_secret=settings.CLOUDINARY_API_SECRET,
        secure=True
    )

router = APIRouter()
UPLOAD_DIR = "uploads"
os.makedirs(UPLOAD_DIR, exist_ok=True)

class DroneScanResponse(BaseModel):
    id: str
    farm_id: str
    image_url: str
    health_score: float
    detected_disease: str | None = None
    severity: str | None = None
    created_at: datetime

    model_config = ConfigDict(from_attributes=True)

@router.post("/upload", response_model=DroneScanResponse)
async def upload_drone_scan(
    farm_id: str = Form(...),
    file: UploadFile = File(...),
    current_user: UserResponse = Depends(get_current_user)
):
    """
    Upload a drone scan (or standard field photo), simulate NDVI processing, 
    and save it with a health score.
    """
    if not file.content_type.startswith("image/"):
        raise HTTPException(status_code=400, detail="File must be an image.")

    file_bytes = await file.read()
    
    image_url = ""
    if settings.CLOUDINARY_CLOUD_NAME:
        try:
            upload_result = cloudinary.uploader.upload(file_bytes, folder="drone_scans")
            image_url = upload_result.get("secure_url")
        except Exception as e:
            print(f"Cloudinary upload failed: {e}")
    
    if not image_url:
        import base64
        encoded = base64.b64encode(file_bytes).decode('utf-8')
        image_url = f"data:{file.content_type};base64,{encoded}"
        
    db = get_db()
    
    # Run ML Inference honestly (never turn unavailable analysis into 98% healthy!)
    try:
        prediction_result = predict_image(file_bytes)
        raw_status = str(prediction_result.get("status") or "").lower()
        if raw_status in ("service_unavailable", "unsupported_image", "uncertain_crop"):
            detected_disease = None
            severity = None
        else:
            diag = prediction_result.get("diagnosis") or {}
            detected_disease = diag.get("disease_name") or prediction_result.get("disease_name")
            severity = str(diag.get("severity") or prediction_result.get("severity") or "").lower() or None
    except Exception as e:
        print(f"ML Inference Failed: {e}")
        detected_disease = None
        severity = None

    # Only compute health score from validated severity
    if severity in ("high", "critical", "severe"):
        health_score = 35.0
    elif severity in ("medium", "moderate"):
        health_score = 65.0
    elif severity in ("low", "mild"):
        health_score = 85.0
    elif detected_disease and "healthy" in detected_disease.lower():
        health_score = 98.0
    else:
        health_score = None

    scan_data = {
        "user_id": str(current_user.id),
        "farm_id": farm_id,
        "image_url": image_url,
        "health_score": round(health_score, 1) if health_score is not None else None,
        "detected_disease": detected_disease or "Analysis unavailable",
        "severity": severity or "Unconfirmed",
        "created_at": datetime.now(timezone.utc)
    }
    
    insert_result = await db["drone_scans"].insert_one(scan_data)
    created_scan = await db["drone_scans"].find_one({"_id": insert_result.inserted_id})
    created_scan["id"] = str(created_scan["_id"])
    
    return DroneScanResponse(**created_scan)

@router.get("/timeline/{farm_id}", response_model=List[DroneScanResponse])
async def get_recovery_timeline(farm_id: str, current_user: UserResponse = Depends(get_current_user)):
    """Fetch all drone scans for a specific farm to build the recovery timeline."""
    db = get_db()
    cursor = db["drone_scans"].find({"farm_id": farm_id, "user_id": str(current_user.id)}).sort("created_at", 1)
    scans = await cursor.to_list(length=100)
    
    result = []
    for scan in scans:
        scan["id"] = str(scan["_id"])
        result.append(DroneScanResponse(**scan))
        
    return result

@router.websocket("/stream/{farm_id}")
async def drone_stream(websocket: WebSocket, farm_id: str):
    """
    Honest telemetry status socket: automated UAV flight hardware SDK is not connected.
    Rejects simulated flight sequences and directs uploads to POST /drones/upload.
    """
    await websocket.accept()
    try:
        await websocket.send_json({
            "error": "HARDWARE_NOT_CONNECTED",
            "farm_id": farm_id,
            "logs": [
                "Live UAV hardware SDK is not connected in this environment.",
                "Use direct field photo upload (POST /api/v1/drones/upload) for real crop scan scoring.",
            ],
        })
        await websocket.close(code=1000)
    except WebSocketDisconnect:
        pass
