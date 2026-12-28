import base64
from fastapi import Request, Response, APIRouter, Depends, HTTPException, WebSocket, WebSocketDisconnect
from typing import List, Dict, Optional, Any, Literal
import asyncio
import secrets
from uuid import UUID
from pymongo.errors import DuplicateKeyError
from pymongo import ReturnDocument
from app.api.dependencies import _resolve_user_from_token, require_non_guest, get_current_admin
from app.services import conversation_media as media
from app.services import consultation_policy as policy, webrtc_ice
from app.api.dependencies import get_current_user, RequireRole
from app.models.user import UserResponse
from app.core.database import get_mongo_db
from app.models.mongo_models import UserRole
from pydantic import BaseModel, Field, StrictBool
from datetime import datetime, timezone, timedelta
from bson import ObjectId

router = APIRouter()

import json

# Signaling is ephemeral; MongoDB is authoritative for membership and call state.
expert_connections: Dict[str, List[WebSocket]] = {}
call_room_connections: Dict[str, List[WebSocket]] = {}
_room_members: dict[tuple[str, str], WebSocket] = {}
_room_ready: dict[str, set[str]] = {}
_index_lock = asyncio.Lock()
_index_db = None

async def _ensure_indexes(db):
    """Fail closed for writes until MongoDB enforces concurrency constraints."""
    global _index_db
    if _index_db is db:
        return
    async with _index_lock:
        if _index_db is db:
            return
        try:
            plans = db["prescriptions"]
            await plans.create_index([("expert_id",1),("follow_up_at",1)], name="expert_followups")
            await plans.create_index([("follow_up_at",1)], name="due_followups")
            await plans.create_index([("farmer_id",1),("created_at",-1)], name="farmer_plans")
            c = db["active_calls"]
            for name, fields, partial in [
                ("consult_live_farmer", [("live_farmer_id", 1)], {"live_farmer_id": {"$type": "string"}}),
                ("consult_live_expert", [("live_expert_id", 1)], {"live_expert_id": {"$type": "string"}}),
                ("consult_expert_slot", [("expert_id", 1), ("slot_start", 1)], {"slot_reserved": True}),
                ("consult_farmer_slot", [("farmer_id", 1), ("slot_start", 1)], {"slot_reserved": True}),
                ("consult_request", [("farmer_id", 1), ("request_id", 1)], {"request_id": {"$type": "string"}}),
            ]:
                await c.create_index(fields, name=name, unique=True, partialFilterExpression=partial)
            await c.create_index([("invited_expert_id", 1), ("status", 1), ("created_at", 1)], name="consult_invite_lookup")
            await c.create_index([("farmer_id", 1), ("created_at", -1)], name="consult_farmer_history")
            await c.create_index([("expert_id", 1), ("scheduled_time", 1)], name="consult_expert_schedule")
        except Exception:
            raise HTTPException(503, "Consultation storage temporarily unavailable. Try again later.")
        _index_db = db


def _role(user):
    return str(getattr(user.role, "value", user.role)).upper()

def _farmer(user):
    require_non_guest(user, "request a consultation")
    if _role(user) not in policy.REQUESTER_ROLES:
        raise HTTPException(403, "Farmer or seller account required")

def _expert(user):
    require_non_guest(user, "provide consultations")
    if _role(user) not in policy.EXPERT_ROLES:
        raise HTTPException(403, "Expert account required")

def _id(value):
    return {"_id": ObjectId(value)} if ObjectId.is_valid(str(value)) else {"id": str(value)}

async def _call(db, value):
    doc = await db["active_calls"].find_one(_id(value))
    if not doc:
        raise HTTPException(404, "Consultation not found")
    return doc

async def _expert_doc(db, uid):
    keys = [{"id": str(uid)}, {"id": policy.identity(uid)}]
    if ObjectId.is_valid(str(uid)):
        keys.append({"_id": ObjectId(str(uid))})
    doc = await db["users"].find_one({"$or": keys})
    if not policy.verified_expert(doc):
        raise HTTPException(403, "Expert approval required")
    return doc

async def _participant(db, call, user):
    require_non_guest(user, "access a consultation")
    is_expert = _role(user) in policy.EXPERT_ROLES
    if not policy.member(call, user.id, is_expert):
        raise HTTPException(404, "Consultation not found")
    if is_expert:
        await _expert_doc(db, user.id)
    elif _role(user) not in policy.REQUESTER_ROLES:
        raise HTTPException(403, "Consultation participant required")
    return "expert" if is_expert else "farmer"

async def _case_access(db, farmer_id, call_id, user, *, reports=False):
    _expert(user)
    await _expert_doc(db, user.id)
    if not isinstance(call_id, str) or not call_id:
        raise HTTPException(403, "Select an assigned consultation first")
    doc = await _call(db, call_id)
    allowed = policy.can_share(doc, user.id, farmer_id) if reports else policy.can_issue(doc, user.id, farmer_id)
    if not allowed:
        raise HTTPException(403, "Assigned consultation and appropriate permission required")
    return doc

async def _authenticate_socket(websocket, db):
    # The existing access token travels in the first encrypted WS frame, not a URL.
    await websocket.accept()
    try:
        raw = await asyncio.wait_for(websocket.receive_text(), timeout=5)
        if len(raw) > 8192:
            raise ValueError()
        data = json.loads(raw)
        if data.get("type") != "authenticate" or not isinstance(data.get("token"), str):
            raise ValueError()
        user = await _resolve_user_from_token(data["token"], db, raise_on_error=False)
        if not user or getattr(user, "is_guest", False):
            raise ValueError()
        return user, data["token"]
    except (ValueError, TypeError, AttributeError, asyncio.TimeoutError, WebSocketDisconnect):
        await websocket.close(code=4401)
        return None, None

async def _still_authenticated(token, db):
    return await _resolve_user_from_token(token, db, raise_on_error=False)

@router.websocket("/ws/experts/{expert_id}")
async def expert_call_signaling(websocket: WebSocket, expert_id: str, db=Depends(get_mongo_db)):
    user, token = await _authenticate_socket(websocket, db)
    if not user:
        return
    try:
        _expert(user)
        if not policy.same_id(expert_id, user.id):
            raise HTTPException(403)
        await _expert_doc(db, user.id)
    except HTTPException:
        await websocket.close(code=4403)
        return
    keys = await resolve_expert_keys(str(user.id), db)
    for key in keys:
        connections = expert_connections.setdefault(key, [])
        # Bound multiple tabs from the same account.
        if len(connections) >= 3:
            oldest = connections.pop(0)
            await oldest.close(code=4409)
        connections.append(websocket)
    try:
        await websocket.send_json({"type": "authenticated"})
        while True:
            raw = await asyncio.wait_for(websocket.receive_text(), timeout=45)
            if raw == "ping":
                if not await _still_authenticated(token, db):
                    await websocket.close(code=4401)
                    break
                await _expert_doc(db, user.id)
                await websocket.send_text("pong")
                continue
            try:
                frame = json.loads(raw) if len(raw) <= 8192 else None
            except (ValueError, TypeError):
                frame = None
            if isinstance(frame, dict) and frame.get("type") == "refresh_auth" and isinstance(frame.get("token"), str):
                refreshed = await _resolve_user_from_token(frame["token"], db, raise_on_error=False)
                if refreshed and policy.same_id(refreshed.id, user.id):
                    token = frame["token"]
                    await _expert_doc(db, user.id)
                    await websocket.send_json({"type": "auth_refreshed"})
                    continue
            await websocket.close(code=4401)
            break
    except (WebSocketDisconnect, asyncio.TimeoutError, HTTPException):
        pass
    finally:
        for key in keys:
            conns = expert_connections.get(key, [])
            if websocket in conns:
                conns.remove(websocket)
            if not conns:
                expert_connections.pop(key, None)
        try:
            await websocket.close()
        except Exception:
            pass

@router.websocket("/ws/call/{room_name}")
async def call_room_signaling(websocket: WebSocket, room_name: str, db=Depends(get_mongo_db)):
    user, token = await _authenticate_socket(websocket, db)
    if not user:
        return
    call = await db["active_calls"].find_one({"room_name": room_name})
    try:
        if not call:
            raise HTTPException(404)
        role = await _participant(db, call, user)
        status = call.get("status")
        if (role == "expert" and status not in ("accepted", "in_progress")) or (role == "farmer" and status not in policy.ACTIVE and not (status == "scheduled" and policy.appointment_joinable(call, datetime.now(timezone.utc)))):
            raise HTTPException(403)
    except HTTPException:
        await websocket.close(code=4403)
        return

    key = (room_name, role)
    old = _room_members.get(key)
    if old is not None:
        try:
            await old.close(code=4409)
        except Exception:
            pass
        if old in call_room_connections.get(room_name, []):
            call_room_connections[room_name].remove(old)
    _room_ready.get(room_name, set()).discard(role)
    _room_members[key] = websocket
    peers = call_room_connections.setdefault(room_name, [])
    peers.append(websocket)
    present_roles = [r for (rn, r) in _room_members if rn == room_name]
    peer_present = any(r != role for r in present_roles) or len(peers) > 1
    connected_dt = policy.utc(call.get("connected_at"))
    accepted_dt = policy.utc(call.get("accepted_at"))
    try:
        await websocket.send_json({
            "type": "authenticated",
            "status": status,
            "self_role": role,
            "peer_count": len(peers),
            "peer_present": peer_present,
            "connected_at": connected_dt.isoformat() if connected_dt else None,
            "accepted_at": accepted_dt.isoformat() if accepted_dt else None,
        })
        for peer in list(peers):
            if peer != websocket:
                try:
                    await peer.send_json({"type": "peer_joined", "peer_count": len(peers), "sender_role": role, "peer_present": True})
                except Exception:
                    pass
        window_start = asyncio.get_running_loop().time()
        count = 0
        while True:
            raw = await asyncio.wait_for(websocket.receive_text(), timeout=45)
            if _room_members.get(key) is not websocket:
                break
            latest = await db["active_calls"].find_one({"_id": call["_id"]})
            if not latest or latest.get("status") in policy.TERMINAL:
                await websocket.close(code=4403)
                break
            if raw == "ping":
                if not await _still_authenticated(token, db):
                    await websocket.close(code=4401)
                    break
                await _participant(db, latest, user)
                await websocket.send_text("pong")
                continue
            if len(raw) > 65536:
                await websocket.close(code=1009)
                break
            try:
                data = json.loads(raw)
            except (ValueError, TypeError):
                continue
            if not isinstance(data, dict):
                continue
            kind = data.get("type")
            if kind == "refresh_auth" and isinstance(data.get("token"), str):
                refreshed = await _resolve_user_from_token(data["token"], db, raise_on_error=False)
                if not refreshed or not policy.same_id(refreshed.id, user.id):
                    await websocket.close(code=4401)
                    break
                token = data["token"]
                await _participant(db, latest, refreshed)
                await websocket.send_json({"type": "auth_refreshed"})
                continue
            if not await _still_authenticated(token, db):
                await websocket.close(code=4401)
                break
            await _participant(db, latest, user)
            now_mono = asyncio.get_running_loop().time()
            if now_mono - window_start >= 60:
                window_start, count = now_mono, 0
            count += 1
            if count > 360:
                await websocket.close(code=4408)
                break
            # Only server routes may emit call state changes; clients cannot impersonate peers.
            if latest.get("status") not in ("accepted", "in_progress"):
                continue
            if kind == "media_ready":
                ready = _room_ready.setdefault(room_name, set())
                if role in ready:
                    continue  # Old clients echo peer_media_ready. Never amplify it.
                ready.add(role)
                for peer in list(call_room_connections.get(room_name, [])):
                    if peer != websocket:
                        try:
                            await peer.send_json({"type": "peer_media_ready", "role": role})
                        except Exception:
                            pass
                conn_dt = policy.utc(latest.get("connected_at"))
                if ready == {"expert", "farmer"} and len(call_room_connections.get(room_name, [])) >= 2:
                    if conn_dt is None:
                        conn_dt = datetime.now(timezone.utc)
                        await db["active_calls"].update_one(
                            {"_id": call["_id"], "status": "accepted"},
                            {"$set": {"status": "in_progress", "connected_at": conn_dt}},
                        )
                    payload_ts = {"type": "call_in_progress", "connected_at": conn_dt.isoformat()}
                    for peer in list(call_room_connections.get(room_name, [])):
                        try:
                            await peer.send_json(payload_ts)
                        except Exception:
                            pass
                elif conn_dt is not None:
                    await websocket.send_json({"type": "call_in_progress", "connected_at": conn_dt.isoformat()})
                continue
            if kind == "peer_ready":
                outgoing = {"type": kind, "role": role}
            elif kind == "media_state":
                outgoing = {
                    "type": "media_state",
                    "role": role,
                    "audioMuted": bool(data.get("audioMuted")),
                    "videoMuted": bool(data.get("videoMuted")),
                    "videoUnavailable": bool(data.get("videoUnavailable")),
                }
            elif kind == "ice_restart":
                outgoing = {"type": "ice_restart", "role": role}
            elif kind in ("offer", "answer"):
                sdp = data.get("sdp")
                if not isinstance(sdp, dict) or sdp.get("type") != kind or not isinstance(sdp.get("sdp"), str):
                    continue
                outgoing = {"type": kind, "sdp": sdp, "sender_role": role}
            elif kind == "ice_candidate":
                candidate = data.get("candidate")
                if not isinstance(candidate, dict):
                    continue
                outgoing = {"type": kind, "candidate": {k: candidate.get(k) for k in ("candidate", "sdpMid", "sdpMLineIndex", "usernameFragment")}, "sender_role": role}
            elif kind == "chat_message":
                msg = data.get("message")
                if not isinstance(msg, dict) or not isinstance(msg.get("text"), str):
                    continue
                text = msg["text"].strip()
                if not text or len(text) > 1500:
                    continue
                outgoing = {"type": kind, "message": {"id": str(msg.get("id") or secrets.token_hex(8))[:80],
                    "sender": user.name, "role": role, "text": text, "time": datetime.now(timezone.utc).isoformat()}}
            else:
                continue
            delivered = False
            for peer in list(call_room_connections.get(room_name, [])):
                if peer != websocket:
                    try:
                        await peer.send_json(outgoing)
                        delivered = True
                    except Exception:
                        pass
            if kind == "chat_message":
                if delivered:
                    conn_dt = policy.utc(latest.get("connected_at")) or datetime.now(timezone.utc)
                    await db["active_calls"].update_one({"_id": call["_id"], "status": "accepted"},
                        {"$set": {"status": "in_progress", "connected_at": conn_dt}})
                await websocket.send_json({"type": "chat_ack", "id": outgoing["message"]["id"], "relayed": delivered})
    except (WebSocketDisconnect, asyncio.TimeoutError, HTTPException):
        pass
    finally:
        if _room_members.get(key) is websocket:
            _room_members.pop(key, None)
            _room_ready.get(room_name, set()).discard(role)
        conns = call_room_connections.get(room_name, [])
        if websocket in conns:
            conns.remove(websocket)
            for peer in list(conns):
                try:
                    await peer.send_json({"type": "peer_left", "role": role})
                except Exception:
                    pass
        if not conns:
            call_room_connections.pop(room_name, None)
            _room_ready.pop(room_name, None)
        try:
            await websocket.close()
        except Exception:
            pass

@router.get("/ice-servers")
async def get_ice_servers(
    call_id: Optional[str] = None,
    current_user: UserResponse = Depends(get_current_user),
    db=Depends(get_mongo_db),
):
    """Return authenticated, non-secret ICE/TURN configuration with temporary credentials when TURN is configured."""
    require_non_guest(current_user, "access consultation media servers")
    role_val = _role(current_user)
    if role_val in policy.EXPERT_ROLES:
        await _expert_doc(db, current_user.id)
    elif role_val not in policy.REQUESTER_ROLES:
        raise HTTPException(403, "Consultation participant required")
    if call_id:
        call = await _call(db, call_id)
        await _participant(db, call, current_user)
    return await webrtc_ice.build_ice_configuration(str(current_user.id))

@router.get("/debug-ws")
async def debug_ws(current_admin=Depends(get_current_admin)):
    return {"active_ws_experts": len(set(ws for conns in expert_connections.values() for ws in conns))}

@router.get("/debug-call-rooms")
async def debug_call_rooms(current_admin=Depends(get_current_admin)):
    return {"active_rooms": len(call_room_connections), **webrtc_ice.get_ice_status_summary()}


class ExpertResponse(BaseModel):
    id: str
    name: str
    title: str
    rating: float
    price: float
    lang: str
    img: str
    is_available: bool = False
    specializations: List[str] = Field(default_factory=list)
    crops: List[str] = Field(default_factory=list)
    experience_years: Optional[int] = None
    review_count: int = 0
    verified: bool = True
    public_qualifications: str = ""
    match_groups: Dict[str, List[str]] = Field(default_factory=dict)
    language_keys: List[str] = Field(default_factory=list)

class TriageSummaryResponse(BaseModel):
    farmer_id: str
    farmer_name: str
    total_scans: int
    most_common_disease: str
    recent_scans: List[dict]
    ai_recommendation_summary: str
    farm_details: Optional[dict] = None
    risk_level: str = "Not assessed"
    average_confidence: Optional[float] = None
    environmental_factors: Optional[dict] = None

class PrescriptionRequest(BaseModel):
    farmer_id: str = Field(min_length=1, max_length=100)
    call_id: str
    diagnosis: str = Field(min_length=2, max_length=500)
    prescribed_products: List[str] = Field(default_factory=list, max_length=20)
    notes: str = Field(min_length=2, max_length=4000)
    precautions: str = Field(default="", max_length=2000)
    follow_up_at: Optional[datetime] = None

class CallRequest(BaseModel):
    expert_id: str = Field(default="auto", max_length=100)
    call_type: Literal["video", "audio", "text"] = "video"
    preferred_language: Optional[str] = Field(default=None, max_length=30)
    consent_share_reports: bool = False
    queue_expert_ids: Optional[List[str]] = Field(default=None, max_length=4)
    dispatch_queue: bool = True
    crop_issue: str = Field(default="", max_length=500)
    max_fee: Optional[float] = Field(default=None, ge=0, le=100000, allow_inf_nan=False)
    request_id: Optional[UUID] = None

class ReviewRequest(BaseModel):
    rating: int = Field(ge=1, le=5)
    comment: Optional[str] = Field(default=None, max_length=1000)

class WorkingHours(BaseModel):
    start: str = "09:00"
    end: str = "18:00"
    timezone: str = "Asia/Kolkata"

class ExpertAvailabilityUpdate(BaseModel):
    public_qualifications: Optional[str] = Field(default=None, max_length=200)
    is_available: bool = True
    working_hours: WorkingHours = Field(default_factory=WorkingHours)
    available_days: List[str] = Field(default_factory=lambda: list(policy.DAYS[:5]), min_length=1, max_length=7)
    fee_per_consultation: float = Field(default=0.0, ge=0, le=100000, allow_inf_nan=False)
    title: Optional[str] = Field(default="Agronomy Specialist", max_length=100)
    specializations: List[str] = Field(default_factory=list, max_length=15)
    crops: Optional[List[str]] = Field(default=None, max_length=30)
    experience_years: Optional[int] = Field(default=None, ge=0, le=80)
    bio: Optional[str] = Field(default="", max_length=1500)

class ExpertOverviewResponse(BaseModel):
    public_qualifications: str = ""
    total_consultations: int
    active_queue_count: int
    today_appointments_count: int
    average_rating: float
    total_reviews: int
    total_prescriptions: int
    fee_per_consultation: float
    total_earnings: Optional[float] = None
    payment_tracking_available: bool = False
    completed_consultations: int = 0
    average_response_seconds: Optional[float] = None
    is_available: bool
    working_hours: WorkingHours
    available_days: List[str]
    specializations: List[str]
    crops: List[str] = Field(default_factory=list)
    experience_years: Optional[int] = None
    title: str
    bio: str


async def _available_expert_docs(db):
    return await db["users"].find({"role": {"$in": list(policy.EXPERT_ROLES) + ["agronomy_expert", "expert"]},
        "expert_verified": True, "is_active": {"$ne": False}}).limit(100).to_list(100)

async def _busy_experts(db):
    docs = await db["active_calls"].find({"status": {"$in": ["accepted", "in_progress"]}}, {"expert_id": 1, "accepted_by": 1}).limit(200).to_list(200)
    return [d.get("accepted_by") or d.get("expert_id") for d in docs]

@router.get("/experts", response_model=List[ExpertResponse])
async def get_experts(db=Depends(get_mongo_db), language: Optional[str] = None, topic: str = ""):
    docs = await _available_expert_docs(db)
    busy = await _busy_experts(db)
    ranked = policy.ranked_experts(docs, preferred_language=language, topic=topic, available_only=False)
    ids = [str(d.get("id") or d["_id"]) for d in ranked]
    # One bounded aggregate instead of a separate query per expert.
    reviews = await db["reviews"].aggregate([
        {"$match": {"expert_id": {"$in": ids}, "call_id": {"$exists": True}, "rating": {"$gte": 1, "$lte": 5}}},
        {"$group": {"_id": "$expert_id", "avg_rating": {"$avg": "$rating"}, "count": {"$sum": 1}}}
    ]).to_list(100)
    ratings = {r["_id"]: r for r in reviews}
    out = []
    for doc in ranked:
        uid = str(doc.get("id") or doc["_id"])
        profile = doc.get("expert_profile") or {}
        r = ratings.get(uid, {})
        languages = doc.get("languages") or profile.get("languages") or []
        out.append({"id": uid, "name": doc.get("name") or "Agronomy specialist",
            "title": profile.get("title") or "Agronomy expert", "rating": round(float(r.get("avg_rating", 0)), 1),
            "review_count": r.get("count", 0), "img": "", "price": policy.fee(doc),
            "lang": ", ".join(languages) if isinstance(languages, list) else str(languages),
            "is_available": profile.get("is_available") is True and not any(policy.same_id(uid, x) for x in busy),
            "specializations": profile.get("specializations") or [], "crops": profile.get("crops") or [],
            "public_qualifications": profile.get("public_qualifications") or "",
            "match_groups": policy.match_groups(profile),
            "language_keys": [key for key in sorted(set(policy.LANGUAGES.values())) if policy.profile_language(doc, key)],
            "experience_years": profile.get("experience_years"), "verified": True})
    return sorted(out, key=lambda e: not e["is_available"])

@router.post("/call/{call_id}/review")
async def submit_review(call_id: str, req: ReviewRequest, current_user: UserResponse = Depends(get_current_user), db=Depends(get_mongo_db)):
    _farmer(current_user)
    call = await _call(db, call_id)
    if not policy.farmer_owns(call, current_user.id):
        raise HTTPException(404, "Consultation not found")
    call_id = str(call["_id"])
    if call.get("status") != "completed" or not call.get("accepted_by"):
        raise HTTPException(409, "Reviews are available after a completed consultation")
    previous = await db["reviews"].find_one({"call_id": call_id, "farmer_id": str(current_user.id)})
    if previous:
        return {"message": "Review already submitted"}
    try:
        await db["reviews"].insert_one({"_id": "consultation-review:" + call_id, "call_id": call_id,
            "expert_id": call["accepted_by"], "farmer_id": str(current_user.id), "rating": req.rating,
            "comment": req.comment, "created_at": datetime.now(timezone.utc)})
    except DuplicateKeyError:
        return {"message": "Review already submitted"}
    return {"message": "Review submitted successfully"}

@router.get("/triage/{farmer_id}", response_model=TriageSummaryResponse)
async def get_triage_summary(farmer_id: str, call_id: Optional[str] = None,
    current_user: UserResponse = Depends(RequireRole([UserRole.AGRONOMY_EXPERT, UserRole.ADMIN, UserRole.SUPER_ADMIN])), db=Depends(get_mongo_db)):
    call = await _case_access(db, farmer_id, call_id, current_user, reports=True)
    raw = await db["disease_reports"].find({"user_id": str(farmer_id)}, {"crop_name": 1, "disease_name": 1,
        "confidence": 1, "confidence_score": 1, "severity": 1, "image_url": 1, "created_at": 1,
        "diagnostic_status": 1}).sort("created_at", -1).limit(10).to_list(10)
    scans = [{**{k: v for k, v in row.items() if k != "_id"}, "id": str(row.get("_id", ""))} for row in raw]
    common, confidence = policy.public_case_summary(scans)
    return {"farmer_id": farmer_id, "farmer_name": call.get("farmer_name", "Farmer"), "total_scans": len(scans),
        "most_common_disease": common, "recent_scans": scans, "average_confidence": confidence,
        "ai_recommendation_summary": f"{len(scans)} shared scan(s). Scan results are preliminary; verify the crop and symptoms before recommending treatment.",
        "farm_details": None, "risk_level": "Not assessed", "environmental_factors": None}

@router.post("/prescriptions")
async def issue_prescription(req: PrescriptionRequest, current_user: UserResponse = Depends(RequireRole([UserRole.AGRONOMY_EXPERT, UserRole.ADMIN, UserRole.SUPER_ADMIN])), db=Depends(get_mongo_db)):
    call = await _case_access(db, req.farmer_id, req.call_id, current_user)
    now = datetime.now(timezone.utc)
    if req.follow_up_at is not None and (policy.utc(req.follow_up_at) <= now or policy.utc(req.follow_up_at) > now + timedelta(days=180)):
        raise HTTPException(422, "Choose a future follow-up date")
    call_id = str(call["_id"])
    existing = await db["prescriptions"].find_one({"call_id": call_id})
    if existing:
        return {"message": "Treatment record already issued", "id": str(existing["_id"])}
    doc = {"_id": "consultation-report:" + call_id, "call_id": call_id,
        "expert_name": current_user.name or "Agronomy expert", "farmer_name": call.get("farmer_name") or "Farmer",
        "expert_id": str(current_user.id), "farmer_id": str(call["farmer_id"]), "diagnosis": req.diagnosis,
        "prescribed_products": list(dict.fromkeys(req.prescribed_products)), "notes": req.notes,
        "precautions": req.precautions, "follow_up_at": policy.utc(req.follow_up_at), "status": "issued", "created_at": now}
    try:
        res = await db["prescriptions"].insert_one(doc)
    except DuplicateKeyError:
        return {"message": "Treatment record already issued", "id": doc["_id"]}
    await _send_consult_notice(db, doc["farmer_id"], call_id, "report", "Your expert", "Consultation report ready", "report")
    return {"message": "Prescription issued successfully", "id": str(res.inserted_id)}

@router.get("/prescriptions")
async def get_prescriptions(current_user: UserResponse = Depends(get_current_user), db = Depends(get_mongo_db), response: Response = None):
    """Farmer retrieves their own prescriptions."""
    _farmer(current_user)
    if response is not None:
        response.headers["Cache-Control"] = "private, no-store"
    cursor = db["prescriptions"].find({
        "$or": [{"farmer_id": str(current_user.id)}, {"farmer_id": policy.identity(current_user.id)}]
    }).sort("created_at", -1)
    prescriptions = await cursor.to_list(length=20)
    
    result = []
    for p in prescriptions:
        p["_id"] = str(p["_id"])
        for field in ("created_at", "follow_up_at", "reviewed_at", "last_update_at"):
            if isinstance(p.get(field), datetime):
                p[field] = policy.utc(p[field])
        for event in p.get("progress") or []:
            event["created_at"] = policy.utc(event.get("created_at"))
            if event.get("scan"):
                event["scan"]["created_at"] = policy.utc(event["scan"].get("created_at"))
        result.append(p)
    return result


class ProgressUpdate(BaseModel):
    request_id: UUID
    share_with_expert: StrictBool
    condition: Literal["improving", "unchanged", "worse", "recovered"]
    note: str = Field(default="", max_length=700)
    scan_id: Optional[str] = Field(default=None, max_length=80)
    photo: Optional[str] = Field(default=None, max_length=854000)


async def _plan_access(db, call_id, user):
    call = await _call(db, call_id)
    role = await _participant(db, call, user)
    if not call.get("accepted_by") or call["status"] not in ("accepted", "in_progress", "completed"):
        raise HTTPException(404, "Treatment plan unavailable")
    plan = await db["prescriptions"].find_one({"call_id": str(call["_id"]),
        "farmer_id": str(call["farmer_id"]), "expert_id": str(call["accepted_by"])})
    if not plan:
        raise HTTPException(404, "Treatment plan unavailable")
    return role, plan


def _scan_excerpt(doc):
    return {k: str(doc[k])[:160] for k in ("crop_name", "disease_name", "severity") if doc.get(k)}


@router.get("/follow-ups/scans")
async def recovery_scans(response: Response, current_user=Depends(get_current_user), db=Depends(get_mongo_db)):
    _farmer(current_user)
    response.headers["Cache-Control"] = "private, no-store"
    rows = await db["disease_reports"].find({"user_id": str(current_user.id)},
        {"crop_name": 1, "disease_name": 1, "severity": 1, "created_at": 1}).sort("created_at", -1).limit(10).to_list(10)
    return [{"id": str(r["_id"]), **_scan_excerpt(r), "created_at": policy.utc(r.get("created_at"))}
            for r in rows if _scan_excerpt(r)]


@router.post("/follow-ups/{call_id}")
async def add_progress(call_id: str, request: Request, current_user=Depends(get_current_user), db=Depends(get_mongo_db)):
    _farmer(current_user)
    _, plan = await _plan_access(db, call_id, current_user)
    body = bytearray()
    async for chunk in request.stream():
        if len(body) + len(chunk) > 870000:
            raise HTTPException(413, "Choose a smaller crop photo")
        body.extend(chunk)
    try:
        update = ProgressUpdate.model_validate_json(bytes(body))
    except ValueError:
        raise HTTPException(422, "Check the update and confirm sharing with your expert")
    if not update.share_with_expert:
        raise HTTPException(422, "Confirm sharing with your expert")
    mid = str(update.request_id)
    events = plan.get("progress") or []
    if any(e["id"] == mid for e in events):
        return {"progress": events}
    if len(events) >= 24:
        raise HTTPException(409, "This plan already has 24 updates. Start a new consultation.")
    event = {"id": mid, "condition": update.condition, "note": update.note.strip(),
             "created_at": datetime.now(timezone.utc)}
    if update.scan_id:
        scan = await db["disease_reports"].find_one({"user_id": plan["farmer_id"],
            "_id": ObjectId(update.scan_id) if ObjectId.is_valid(update.scan_id) else update.scan_id})
        if not scan or not _scan_excerpt(scan):
            raise HTTPException(404, "Scan unavailable")
        event["scan"] = {**_scan_excerpt(scan), "created_at": policy.utc(scan.get("created_at"))}
    if update.photo:
        try:
            raw = base64.b64decode(update.photo, validate=True)
        except ValueError:
            raise HTTPException(422, "Invalid crop photo")
        pixels = await media.prepare_image(raw)
        await media.store(db, {"_id": "progress-" + plan["call_id"]}, "farmer", mid, "photo", pixels)
        event["photo"] = True
    # Compare-and-set prevents simultaneous updates from overwriting each other.
    updated = await db["prescriptions"].find_one_and_update(
        {"_id": plan["_id"], "progress_version": plan.get("progress_version")},
        {"$set": {"progress": events + [event], "progress_version": len(events)+1,
                  "last_update_at": event["created_at"], "needs_review": True}},
        return_document=ReturnDocument.AFTER)
    if not updated:
        raise HTTPException(409, "This plan changed. Refresh the page before retrying.")
    await _send_consult_notice(db, plan["expert_id"], plan["call_id"], "progress", "", "", "progress:"+mid)
    return {"progress": updated["progress"]}


@router.get("/follow-ups/{call_id}/photos/{mid}")
async def progress_photo(call_id: str, mid: UUID, current_user=Depends(get_current_user), db=Depends(get_mongo_db)):
    _, plan = await _plan_access(db, call_id, current_user)
    if not any(e["id"] == str(mid) and e.get("photo") for e in plan.get("progress", [])):
        raise HTTPException(404, "Photo unavailable")
    key = f"progress-{plan['call_id']}:farmer:{mid}"
    item = await db["conversation_media"].find_one({"_id": key, "kind":"photo",
        "expires":{"$gt":datetime.now(timezone.utc)}})
    if not item:
        raise HTTPException(404, "Photo expired or unavailable")
    return Response(item["body"], media_type="image/jpeg",
                    headers={"Cache-Control":"private, no-store", "X-Content-Type-Options":"nosniff"})


@router.get("/expert/follow-ups")
async def expert_followups(response: Response, current_user=Depends(get_current_user), db=Depends(get_mongo_db)):
    _expert(current_user)
    await _expert_doc(db, current_user.id)
    response.headers["Cache-Control"] = "private, no-store"
    rows = await db["prescriptions"].find({"expert_id": str(current_user.id),
        "$or": [{"progress_version":{"$gt":0}}, {"follow_up_at":{"$ne":None}}]}).sort("created_at",-1).limit(100).to_list(100)
    for p in rows:
        for field in ("created_at", "follow_up_at", "reviewed_at"):
            p[field] = policy.utc(p.get(field))
        for event in p.get("progress") or []:
            event["created_at"] = policy.utc(event.get("created_at"))
            if event.get("scan"):
                event["scan"]["created_at"] = policy.utc(event["scan"].get("created_at"))
    return [{key: p.get(key) for key in ("call_id", "farmer_name", "diagnosis", "notes", "precautions",
          "follow_up_at", "created_at", "progress", "needs_review", "reviewed_at")} for p in rows]


@router.post("/expert/follow-ups/{call_id}/reviewed")
async def acknowledge_progress(call_id: str, version: int, current_user=Depends(get_current_user), db=Depends(get_mongo_db)):
    _expert(current_user)
    _, plan = await _plan_access(db, call_id, current_user)
    if version < 1 or version != plan.get("progress_version"):
        raise HTTPException(409, "Refresh to see the latest progress")
    result = await db["prescriptions"].update_one({"_id": plan["_id"], "progress_version":version},
        {"$set":{"needs_review":False, "reviewed_at":datetime.now(timezone.utc)}})
    if not result.matched_count:
        raise HTTPException(409, "Refresh to see the latest progress")
    return {"reviewed":True}


class AppointmentBookingRequest(BaseModel):
    expert_id: str = Field(min_length=1, max_length=100)
    call_type: Literal["video", "audio", "text"] = "video"
    scheduled_time: datetime
    crop_issue: str = Field(default="Crop Assessment & Advisory", max_length=500)
    notes: Optional[str] = Field(default=None, max_length=2000)
    consent_share_reports: bool = False
    max_fee: Optional[float] = Field(default=None, ge=0, le=100000, allow_inf_nan=False)
    request_id: Optional[UUID] = None

class RescheduleRequest(BaseModel):
    scheduled_time: datetime

async def _send_consult_notice(db, uid, call_id, kind, name, topic, dedup):
    try:
        from app.services.notification_service import send_notification
        await asyncio.wait_for(send_notification(db, str(uid), category="consultation",
            title_key=f"consultation.{kind}.title", body_key=f"consultation.{kind}.body",
            params={"farmer_name": name, "topic": topic}, priority="high", entity_id=call_id,
            entity_type="consultation", action_url="/consult?tab=plans" if kind=="report" else "/expert-dashboard?tab=history" if kind=="progress" else "/expert-dashboard",
            dedup_key=f"consult:{call_id}:{dedup}", channels=["in_app", "push"]), 3)
    except Exception:
        pass

async def resolve_expert_keys(expert_id: str, db, include_defaults: bool = False) -> set:
    target_id = str(expert_id)
    safe_id = policy.identity(target_id)
    keys = {target_id, safe_id}
    # Kept for call-site compatibility; never register shared/default aliases.
    try:
        lookup = {"$or": [{"id": target_id}, {"id": safe_id}]}
        if ObjectId.is_valid(target_id):
            lookup["$or"].append({"_id": ObjectId(target_id)})
        u_doc = await db["users"].find_one(lookup)
        if u_doc:
            if u_doc.get("id"):
                keys.add(str(u_doc["id"]))
                keys.add(policy.identity(u_doc["id"]))
            if u_doc.get("_id"):
                keys.add(str(u_doc["_id"]))

    except Exception:
        pass
    return keys


INVITE_TIMEOUT_SECONDS = 30


async def _notify_expert_ws(expert_keys: set[str], msg: dict):
    notified = set()
    for exp_key in expert_keys:
        if exp_key in expert_connections:
            for ws in list(expert_connections[exp_key]):
                if ws not in notified:
                    try:
                        await ws.send_json(msg)
                        notified.add(ws)
                    except Exception:
                        pass
    return len(notified)


async def _advance_call_queue(call: dict, db, reason: str = "expired") -> dict:
    """Atomic queue rotation: an expired invite cannot overwrite an accepted call."""
    now = datetime.now(timezone.utc)
    queue = list(call.get("expert_queue") or [])
    index = int(call.get("queue_index", 0))
    old_id = call.get("invited_expert_id") or call.get("expert_id")
    state = dict(call.get("invitation_status_map") or {})
    state[str(old_id)] = reason
    # Compare exact invitation, state and index. MongoDB decides the winner.
    guard = {"_id": call["_id"], "status": "calling", "queue_index": index, "invited_expert_id": old_id}
    next_doc = None
    for next_index in range(index + 1, len(queue)):
        try:
            candidate = await _expert_doc(db, queue[next_index])
            if not policy.ranked_experts([candidate], preferred_language=call.get("preferred_language"),
                    maximum_fee=call.get("fee_quote", 0), busy=await _busy_experts(db)):
                continue
            next_doc = candidate
            break
        except HTTPException:
            continue
    if next_doc:
        next_id = str(next_doc.get("id") or next_doc["_id"])
        keys = await resolve_expert_keys(next_id, db)
        expiry = now + timedelta(seconds=INVITE_TIMEOUT_SECONDS)
        state[next_id] = "invited"
        fields = {"queue_index": next_index, "expert_id": next_id, "invited_expert_id": next_id,
            "expert_aliases": list(keys), "invitation_expires_at": expiry, "invitation_status_map": state,
            "fee_quote": policy.fee(next_doc)}
    else:
        fields = {"status": "missed", "terminal_reason": "No available expert accepted",
            "invitation_status_map": state, "live_farmer_id": None, "live_expert_id": None}
    updated = await db["active_calls"].find_one_and_update(guard, {"$set": fields}, return_document=ReturnDocument.AFTER)
    if not updated:
        return {"advanced": False, "status": "changed"}
    await _notify_expert_ws(await resolve_expert_keys(str(old_id), db), {"type": "call_expired",
        "id": str(call["_id"]), "reason": "Invitation no longer available"})
    if next_doc:
        await _notify_expert_ws(keys, {"type": "incoming_call", "id": str(call["_id"]),
            "farmer_id": call["farmer_id"], "farmer_name": call.get("farmer_name", "Farmer"),
            "call_type": call.get("call_type", "video"), "queue_position": next_index + 1, "queue_total": len(queue),
            "created_at": now.isoformat(), "invitation_expires_at": expiry.isoformat()})
        await _send_consult_notice(db, next_id, str(call["_id"]), "request", call.get("farmer_name", "Farmer"), call.get("crop_issue") or "Crop consultation", f"invite:{next_index}")
        return {"advanced": True, "invited_expert_id": next_id, "queue_position": next_index + 1,
            "queue_total": len(queue), "invitation_expires_at": expiry.isoformat()}
    await _room_event(call, {"type": "call_declined", "reason": "No expert accepted. Schedule an appointment or try later."})
    return {"advanced": False, "status": "missed"}

async def _room_event(call, message):
    for ws in list(call_room_connections.get(call.get("room_name"), [])):
        try:
            await ws.send_json(message)
        except Exception:
            pass

def _call_result(call):
    return {"room_name": call.get("room_name"), "call_id": str(call["_id"]), "status": call["status"],
        "invited_expert_id": call.get("invited_expert_id"), "queue_position": int(call.get("queue_index", 0)) + 1,
        "server_time": datetime.now(timezone.utc), "invite_seconds": INVITE_TIMEOUT_SECONDS,
        "queue_total": len(call.get("expert_queue") or []), "invitation_expires_at": policy.utc(call.get("invitation_expires_at")),
        "accepted_at": policy.utc(call.get("accepted_at")), "connected_at": policy.utc(call.get("connected_at")),
        "duration_seconds": call.get("duration_seconds"),
        "fee_quote": call.get("fee_quote"), "call_type": call.get("call_type", "video")}

async def _existing_request(db, uid, request_id):
    return await db["active_calls"].find_one({"farmer_id": uid, "request_id": str(request_id)}) if request_id else None

async def _expire_stale(db, uid):
    # Release abandoned ringing sessions, not accepted calls on a refresh.
    await db["active_calls"].update_many({"farmer_id": uid, "status": "calling",
        "created_at": {"$lt": datetime.now(timezone.utc) - timedelta(seconds=150)}},
        {"$set": {"status": "missed", "live_farmer_id": None}})

@router.post("/call")
async def initiate_call(req: CallRequest, current_user: UserResponse = Depends(get_current_user), db=Depends(get_mongo_db)):
    _farmer(current_user)
    await _ensure_indexes(db)
    uid = str(current_user.id)
    previous = await _existing_request(db, uid, req.request_id)
    if previous:
        if previous.get("status") in policy.ACTIVE and not previous.get("scheduled_time"):
            return _call_result(previous)
        raise HTTPException(409, "This request has already ended. Start a new request.")
    await _expire_stale(db, uid)
    existing = await db["active_calls"].find_one({"farmer_id": uid, "status": {"$in": list(policy.ACTIVE)}})
    if existing:
        raise HTTPException(409, "You already have an ongoing consultation. Resume or end it first.")
    auto = req.expert_id in ("auto", "exp-1", "default", "general", "all", "")
    docs = await _available_expert_docs(db)
    selected = None if auto else next((doc for doc in docs if policy.same_id(doc.get("id") or doc.get("_id"), req.expert_id)), None)
    if not auto and not selected:
        raise HTTPException(404, "Verified expert not found")
    limit = req.max_fee if req.max_fee is not None else (0 if auto else policy.fee(selected))
    ranked = policy.ranked_experts(docs, preferred_language=req.preferred_language, topic=req.crop_issue,
        maximum_fee=limit, busy=await _busy_experts(db), selected=req.expert_id)
    if not req.dispatch_queue and not auto:
        ranked = [doc for doc in ranked if policy.same_id(doc.get("id") or doc.get("_id"), req.expert_id)]
    if not ranked:
        raise HTTPException(409, "No matching available expert. Choose an appointment or try later.")
    first = ranked[0]
    ids = [str(doc.get("id") or doc["_id"]) for doc in ranked[:policy.MAX_QUEUE]]
    keys = await resolve_expert_keys(ids[0], db)
    now = datetime.now(timezone.utc)
    doc = {"farmer_id": uid, "farmer_name": current_user.name or "Farmer", "expert_id": ids[0],
        "invited_expert_id": ids[0], "expert_queue": ids, "queue_index": 0,
        "invitation_expires_at": now + timedelta(seconds=INVITE_TIMEOUT_SECONDS),
        "invitation_status_map": {eid: "invited" if i == 0 else "queued" for i, eid in enumerate(ids)},
        "consent_share_reports": req.consent_share_reports, "preferred_language": req.preferred_language,
        "expert_aliases": list(keys), "room_name": "dragriai" + secrets.token_urlsafe(24),
        "call_type": req.call_type, "crop_issue": req.crop_issue, "fee_quote": policy.fee(first),
        "status": "calling", "created_at": now, "live_farmer_id": uid}
    if req.request_id:
        doc["request_id"] = str(req.request_id)
    try:
        res = await db["active_calls"].insert_one(doc)
    except DuplicateKeyError:
        previous = await _existing_request(db, uid, req.request_id)
        if previous and previous.get("status") in policy.ACTIVE:
            return _call_result(previous)
        raise HTTPException(409, "An active consultation already exists")
    doc["_id"] = res.inserted_id
    cid = str(res.inserted_id)
    await _notify_expert_ws(keys, {"type": "incoming_call", "id": cid, "farmer_id": uid,
        "farmer_name": doc["farmer_name"], "call_type": req.call_type, "queue_position": 1,
        "queue_total": len(ids), "created_at": now.isoformat(),
        "invitation_expires_at": doc["invitation_expires_at"].isoformat()})
    # WebSocket + existing durable notification, never broadcast to every expert.
    await _send_consult_notice(db, ids[0], cid, "request", doc["farmer_name"], req.crop_issue or "Crop consultation", "invite")
    return _call_result(doc)

@router.get("/call/{call_id}/status")
async def get_call_status(call_id: str, current_user: UserResponse = Depends(get_current_user), db=Depends(get_mongo_db)):
    call = await _call(db, call_id)
    role = await _participant(db, call, current_user)
    if call.get("status") == "scheduled" and policy.utc(call.get("scheduled_time")) and policy.utc(call["scheduled_time"]) + timedelta(minutes=30) <= datetime.now(timezone.utc):
        await db["active_calls"].update_one({"_id": call["_id"], "status": "scheduled"},
            {"$set": {"status": "missed", "slot_reserved": False}})
        call = await _call(db, call_id)
    if policy.session_expired(call, datetime.now(timezone.utc)):
        await _advance_call_queue(call, db)
        call = await _call(db, call_id)
        # A previously invited expert must not gain access to the next invite.
        if role == "expert" and not policy.assigned(call, current_user.id):
            return {"id": call_id, "status": "expired", "exists": True}
    result = _call_result(call)
    result.update({"id": call_id, "exists": True, "farmer_id": call["farmer_id"], "farmer_name": call.get("farmer_name", "Farmer"),
        "expert_id": call.get("expert_id"), "accepted_by": call.get("accepted_by"), "created_at": call.get("created_at")})
    # A ringing expert cannot access room details or private farmer records.
    if call["status"] in policy.TERMINAL or (role == "expert" and call["status"] not in ("accepted", "in_progress")):
        result.pop("room_name", None)
    return result

@router.get("/active-calls")
async def get_active_calls(current_user: UserResponse = Depends(RequireRole([UserRole.AGRONOMY_EXPERT, UserRole.ADMIN, UserRole.SUPER_ADMIN])), db=Depends(get_mongo_db)):
    _expert(current_user)
    await _expert_doc(db, current_user.id)
    keys = list(await resolve_expert_keys(str(current_user.id), db))
    now = datetime.now(timezone.utc)
    calls = await db["active_calls"].find({"invited_expert_id": {"$in": keys}, "status": "calling",
        "created_at": {"$gte": now - timedelta(seconds=150)}}).sort("created_at", 1).limit(10).to_list(10)
    out = []
    for c in calls:
        if policy.session_expired(c, now):
            await _advance_call_queue(c, db)
            continue
        if not policy.assigned(c, current_user.id):
            continue
        out.append({"id": str(c["_id"]), "farmer_id": c["farmer_id"], "farmer_name": c.get("farmer_name", "Farmer"),
            "call_type": c.get("call_type", "video"), "crop_issue": c.get("crop_issue"),
            "consent_share_reports": c.get("consent_share_reports") is True,
            "created_at": c.get("created_at"), "invitation_expires_at": policy.utc(c.get("invitation_expires_at"))})
    return out

@router.get("/my-active-call")
async def get_my_active_call(current_user: UserResponse = Depends(get_current_user), db=Depends(get_mongo_db)):
    require_non_guest(current_user, "resume a consultation")
    uid = str(current_user.id)
    is_expert = _role(current_user) in policy.EXPERT_ROLES
    if is_expert:
        await _expert_doc(db, uid)
    elif _role(current_user) not in policy.REQUESTER_ROLES:
        return {"has_active_call": False, "call": None}
    q = {"accepted_by" if is_expert else "farmer_id": {"$in": [uid, policy.identity(uid)]},
        "status": {"$in": ["accepted", "in_progress"] if is_expert else list(policy.ACTIVE)}}
    call = await db["active_calls"].find_one(q, sort=[("created_at", -1)])
    if not call:
        return {"has_active_call": False, "call": None}
    await _participant(db, call, current_user)
    if policy.session_expired(call, datetime.now(timezone.utc)):
        await _advance_call_queue(call, db)
        call = await _call(db, str(call["_id"]))
    if call["status"] not in policy.ACTIVE:
        return {"has_active_call": False, "call": None}
    return {"has_active_call": True, "call": {"id": str(call["_id"]), "room_name": call["room_name"],
        "call_type": call.get("call_type", "video"), "status": call["status"], "is_caller": not is_expert,
        "farmer_id": call["farmer_id"], "peer_name": call.get("farmer_name", "Farmer") if is_expert else "Agronomy specialist",
        "created_at": call.get("created_at"), "accepted_at": call.get("accepted_at"), "connected_at": call.get("connected_at")}}

@router.post("/call/{call_id}/cancel")
async def cancel_call(call_id: str, current_user: UserResponse = Depends(get_current_user), db=Depends(get_mongo_db)):
    call = await _call(db, call_id)
    await _participant(db, call, current_user)
    if call["status"] in policy.TERMINAL:
        return {"message": "Consultation already ended", "status": call["status"], "duration_seconds": call.get("duration_seconds")}
    # A farmer cancelling before acceptance is different from finishing a real call.
    now = datetime.now(timezone.utc)
    final = "completed" if call["status"] == "in_progress" else "cancelled"
    connected_dt = policy.utc(call.get("connected_at"))
    duration_seconds = max(0, int((now - connected_dt).total_seconds())) if (final == "completed" and connected_dt) else None
    fields = {"status": final, "ended_by": str(current_user.id), "ended_at": now, f"{final}_at": now,
        "live_farmer_id": None, "live_expert_id": None, "slot_reserved": False,
        "invitation_status_map": {str(eid): final for eid in call.get("expert_queue", [])}}
    if duration_seconds is not None:
        fields["duration_seconds"] = duration_seconds
    updated = await db["active_calls"].find_one_and_update({"_id": call["_id"], "status": call["status"],
        "expert_id": call.get("expert_id")}, {"$set": fields}, return_document=ReturnDocument.AFTER)
    if not updated:
        raise HTTPException(409, "Consultation changed. Refresh and retry.")
    await _room_event(call, {"type": "call_completed" if final == "completed" else "call_cancelled", "id": call_id, "status": final, "duration_seconds": duration_seconds})
    await _notify_expert_ws(await resolve_expert_keys(str(call.get("expert_id")), db),
        {"type": "call_cancelled", "id": call_id, "reason": "Consultation ended"})
    return {"message": "Call completed" if final == "completed" else "Call cancelled successfully", "status": final, "duration_seconds": duration_seconds, "queue_closed": True}

@router.post("/call/{call_id}/leave-beacon")
async def leave_call_beacon(call_id: str, current_user: UserResponse = Depends(get_current_user), db=Depends(get_mongo_db)):
    # Old clients must authenticate; disconnection never cancels or completes the case.
    call = await _call(db, call_id)
    await _participant(db, call, current_user)
    return {"message": "Disconnection noted; consultation can be resumed"}

@router.post("/call/{call_id}/accept")
async def accept_call(call_id: str, current_user: UserResponse = Depends(RequireRole([UserRole.AGRONOMY_EXPERT, UserRole.ADMIN, UserRole.SUPER_ADMIN])), db=Depends(get_mongo_db)):
    _expert(current_user)
    await _ensure_indexes(db)
    await _expert_doc(db, current_user.id)
    call = await _call(db, call_id)
    if not policy.assigned(call, current_user.id):
        raise HTTPException(404, "Consultation not assigned to you")
    uid = str(current_user.id)
    now = datetime.now(timezone.utc)
    if call["status"] in ("accepted", "in_progress") and policy.same_id(call.get("accepted_by"), uid):
        result = call
    else:
        if call["status"] not in ("calling", "scheduled"):
            raise HTTPException(409, "Consultation is no longer available")
        if call["status"] == "calling" and policy.session_expired(call, now):
            await _advance_call_queue(call, db)
            raise HTTPException(409, "Invitation expired")
        if await db["active_calls"].find_one({"_id": {"$ne": call["_id"]}, "status": {"$in": ["accepted", "in_progress"]},
                "$or": [{"accepted_by": uid}, {"expert_id": uid}, {"farmer_id": str(call["farmer_id"])}]}):
            raise HTTPException(409, "Farmer or expert already has an active consultation")
        if call["status"] == "scheduled" and not policy.appointment_joinable(call, now):
            raise HTTPException(409, "Join within 10 minutes of the booked appointment")
        try:
            guard = {"_id": call["_id"], "status": call["status"], "expert_id": call.get("expert_id"), "accepted_by": None}
            if call["status"] == "calling" and call.get("invitation_expires_at"):
                guard.update(queue_index=call.get("queue_index"), invited_expert_id=call.get("invited_expert_id"),
                    invitation_expires_at={"$gt": now})
            result = await db["active_calls"].find_one_and_update(
                guard,
                {"$set": {"status": "accepted", "accepted_by": uid, "expert_id": uid, "accepted_at": now,
                    "live_expert_id": uid, "live_farmer_id": str(call["farmer_id"])}}, return_document=ReturnDocument.AFTER)
        except DuplicateKeyError:
            raise HTTPException(409, "Farmer or expert already has an active consultation")
        if not result:
            latest = await _call(db, call_id)
            if latest["status"] in ("accepted", "in_progress") and policy.same_id(latest.get("accepted_by"), uid):
                result = latest
            else:
                raise HTTPException(409, "Consultation was already accepted, cancelled or reassigned")
        await _room_event(result, {"type": "call_accepted", "id": call_id, "expert_name": current_user.name})
    return {"message": "Call accepted", "id": call_id, "room_name": result["room_name"],
        "farmer_id": result["farmer_id"], "farmer_name": result.get("farmer_name", "Farmer"),
        "call_type": result.get("call_type", "video"),
        "connected_at": policy.utc(result.get("connected_at"))}

@router.post("/call/{call_id}/decline")
async def decline_call(call_id: str, current_user: UserResponse = Depends(RequireRole([UserRole.AGRONOMY_EXPERT, UserRole.ADMIN, UserRole.SUPER_ADMIN])), db=Depends(get_mongo_db)):
    _expert(current_user)
    call = await _call(db, call_id)
    await _participant(db, call, current_user)
    if call["status"] == "calling":
        result = await _advance_call_queue(call, db, "declined")
        return {"message": "Invitation declined", **result}
    if call["status"] == "scheduled":
        return await cancel_call(call_id, current_user, db)
    raise HTTPException(409, "Invitation is no longer available")

@router.post("/call/{call_id}/complete")
async def complete_call(call_id: str, current_user: UserResponse = Depends(RequireRole([UserRole.AGRONOMY_EXPERT, UserRole.ADMIN, UserRole.SUPER_ADMIN])), db=Depends(get_mongo_db)):
    _expert(current_user)
    call = await _call(db, call_id)
    await _participant(db, call, current_user)
    if call["status"] == "completed":
        return {"message": "Consultation already completed", "status": "completed"}
    if call["status"] not in ("accepted", "in_progress") or not policy.same_id(call.get("accepted_by"), current_user.id):
        raise HTTPException(409, "Only an accepted consultation can be completed")
    return await cancel_call(call_id, current_user, db)

@router.get("/expert/overview", response_model=ExpertOverviewResponse)
async def get_expert_overview(current_user: UserResponse = Depends(RequireRole([UserRole.AGRONOMY_EXPERT, UserRole.ADMIN, UserRole.SUPER_ADMIN])), db = Depends(get_mongo_db)):
    """Aggregates all real metrics, consultation counts, ratings, and schedule settings for the logged-in expert."""
    _expert(current_user)
    await _expert_doc(db, current_user.id)
    expert_id = str(current_user.id)
    safe_expert_id = policy.identity(expert_id)

    # Retrieve expert user doc for profile configurations
    expert_query = {"$or": [{"id": expert_id}, {"id": safe_expert_id}]}
    if ObjectId.is_valid(expert_id):
        expert_query["$or"].append({"_id": ObjectId(expert_id)})
    user_doc = await db["users"].find_one(expert_query)
    profile_data = (user_doc or {}).get("expert_profile", {})

    expert_keys = await resolve_expert_keys(expert_id, db, include_defaults=False)
    exp_list = list(expert_keys)

    or_expert_calls = []
    for k in exp_list:
        or_expert_calls.append({"expert_id": k})
        or_expert_calls.append({"accepted_by": k})
    or_expert_calls.append({"expert_id": {"$in": exp_list}})
    or_expert_calls.append({"accepted_by": {"$in": exp_list}})

    # Calculate completed and total consultations
    total_consultations = await db["active_calls"].count_documents({
        "$or": or_expert_calls,
        "status": {"$in": ["accepted", "completed"]}
    })

    # Active incoming queue count
    active_queue_count = await db["active_calls"].count_documents({
        "$or": or_expert_calls,
        "status": "calling"
    })

    # Today's appointments count
    today_start = datetime.now(policy.ZoneInfo("Asia/Kolkata")).replace(hour=0, minute=0, second=0, microsecond=0).astimezone(timezone.utc)
    today_appointments_count = await db["active_calls"].count_documents({
        "$or": or_expert_calls,
        "status": {"$in": ["calling", "accepted", "scheduled", "requested", "pending"]},
        "scheduled_time": {"$gte": today_start, "$lt": today_start + timedelta(days=1)}
    })

    # Reviews and real rating aggregation
    reviews = await db["reviews"].find({
        "$or": [{"expert_id": k} for k in exp_list] + [{"expert_id": {"$in": exp_list}}]
    }).to_list(length=200)
    total_reviews = len(reviews)
    avg_rating = round(sum(r.get("rating", 0) for r in reviews) / total_reviews, 1) if total_reviews > 0 else 0.0

    # Total prescriptions issued
    total_prescriptions = await db["prescriptions"].count_documents({
        "$or": [{"expert_id": k} for k in exp_list] + [{"expert_id": {"$in": exp_list}}]
    })

    # Earnings calculation
    fee_per_consultation = float(profile_data.get("fee_per_consultation", 0.0))
    total_earnings = None  # No consultation payment ledger exists yet.
    completed = await db["active_calls"].count_documents({"accepted_by": expert_id, "status": "completed"})
    recent = await db["active_calls"].find({"accepted_by": expert_id, "accepted_at": {"$exists": True}}).sort("accepted_at", -1).limit(100).to_list(100)
    waits = [(policy.utc(row["accepted_at"]) - policy.utc(row["created_at"])).total_seconds()
             for row in recent if policy.utc(row.get("accepted_at")) and policy.utc(row.get("created_at")) and not row.get("scheduled_time")]
    valid_waits = [n for n in waits if n >= 0]

    return ExpertOverviewResponse(
        total_consultations=total_consultations,
        active_queue_count=active_queue_count,
        today_appointments_count=today_appointments_count,
        average_rating=avg_rating,
        total_reviews=total_reviews,
        total_prescriptions=total_prescriptions,
        fee_per_consultation=fee_per_consultation,
        total_earnings=total_earnings, payment_tracking_available=False, completed_consultations=completed,
        average_response_seconds=round(sum(valid_waits)/len(valid_waits), 1) if valid_waits else None,
        is_available=profile_data.get("is_available", False),
        working_hours=WorkingHours(**profile_data.get("working_hours", {"start": "09:00", "end": "18:00", "timezone": "Asia/Kolkata"})),
        available_days=profile_data.get("available_days", ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday"]),
        specializations=profile_data.get("specializations", []),
        crops=profile_data.get("crops", []), experience_years=profile_data.get("experience_years"),
        public_qualifications=profile_data.get("public_qualifications") or "",
        title=profile_data.get("title", "Senior Agronomy Specialist"),
        bio=profile_data.get("bio", "")
    )


@router.get("/expert/appointments")
async def get_expert_appointments(current_user: UserResponse = Depends(RequireRole([UserRole.AGRONOMY_EXPERT, UserRole.ADMIN, UserRole.SUPER_ADMIN])), db=Depends(get_mongo_db)):
    _expert(current_user)
    await _expert_doc(db, current_user.id)
    keys = list(await resolve_expert_keys(str(current_user.id), db))
    calls = await db["active_calls"].find({"expert_id": {"$in": keys},
        "status": {"$in": ["calling", "accepted", "in_progress", "scheduled"]}}).sort("created_at", -1).limit(50).to_list(50)
    return [{"id": str(c["_id"]), "farmer_id": c["farmer_id"], "farmer_name": c.get("farmer_name", "Farmer"),
        "crop_issue": c.get("crop_issue") or "Crop consultation", "call_type": c.get("call_type", "video"),
        "status": c["status"], "notes": c.get("notes"), "created_at": str(c.get("created_at")),
        "scheduled_time": policy.utc(c.get("scheduled_time")), "consent_share_reports": c.get("consent_share_reports") is True,
        "joinable": c["status"] in ("calling", "accepted", "in_progress") or policy.appointment_joinable(c, datetime.now(timezone.utc))}
        for c in calls if policy.assigned(c, current_user.id)]

async def _slot_conflict(db, expert_id, farmer_id, when, exclude=None):
    start = when - timedelta(minutes=policy.SLOT_MINUTES)
    end = when + timedelta(minutes=policy.SLOT_MINUTES)
    q = {"$or": [{"expert_id": expert_id}, {"farmer_id": farmer_id}],
        "status": {"$in": ["scheduled", "accepted", "in_progress"]}, "scheduled_time": {"$gt": start, "$lt": end}}
    if exclude is not None:
        q["_id"] = {"$ne": exclude}
    return await db["active_calls"].find_one(q)

@router.get("/experts/{expert_id}/slots")
async def get_expert_slots(expert_id: str, current_user: UserResponse = Depends(get_current_user), db=Depends(get_mongo_db)):
    _farmer(current_user)
    doc = await _expert_doc(db, expert_id)
    uid = str(doc.get("id") or expert_id)
    now = datetime.now(timezone.utc)
    profile = doc.get("expert_profile") or {}
    try:
        tz, _, _, _ = policy.working_schedule(profile)
    except (ValueError, policy.ZoneInfoNotFoundError):
        raise HTTPException(422, "Expert schedule unavailable")
    booked = await db["active_calls"].find({"$or": [{"expert_id": uid}, {"farmer_id": str(current_user.id)}],
        "status": {"$in": ["scheduled", "accepted", "in_progress"]},
        "scheduled_time": {"$gte": now - timedelta(minutes=30), "$lte": now + timedelta(days=14)}},
        {"scheduled_time": 1}).limit(1000).to_list(1000)
    occupied = [policy.utc(b.get("scheduled_time")) for b in booked]
    local = now.astimezone(tz).replace(minute=0, second=0, microsecond=0)
    slots = []
    for i in range(14 * 48):
        candidate = local + timedelta(minutes=30*i)
        try:
            when = policy.validate_slot(profile, candidate, now)
        except ValueError:
            continue
        if not any(t and abs((when-t).total_seconds()) < 1800 for t in occupied):
            slots.append(when.isoformat())
    return {"slots": slots, "timezone": str(tz), "duration_minutes": 30, "fee": policy.fee(doc)}

@router.post("/appointments")
@router.post("/book")
async def book_appointment(req: AppointmentBookingRequest, current_user: UserResponse = Depends(get_current_user), db=Depends(get_mongo_db)):
    _farmer(current_user)
    await _ensure_indexes(db)
    uid = str(current_user.id)
    previous = await _existing_request(db, uid, req.request_id)
    if previous:
        if previous.get("status") == "scheduled":
            return {"message": "Appointment already booked", "appointment_id": str(previous["_id"]), "scheduled_time": previous["scheduled_time"]}
        raise HTTPException(409, "This request has already been used")
    doc = await _expert_doc(db, req.expert_id)
    expert_id = str(doc.get("id") or req.expert_id)
    fee = policy.fee(doc)
    if fee is None or (req.max_fee is not None and fee > req.max_fee):
        raise HTTPException(409, "Expert fee changed. Review the current fee.")
    try:
        when = policy.validate_slot(doc.get("expert_profile") or {}, req.scheduled_time, datetime.now(timezone.utc))
    except ValueError as exc:
        raise HTTPException(422, str(exc))
    if await _slot_conflict(db, expert_id, uid, when):
        raise HTTPException(409, "Slot already booked. Choose another time.")
    keys = await resolve_expert_keys(expert_id, db)
    apt = {"farmer_id": uid, "farmer_name": current_user.name or "Farmer", "expert_id": expert_id, "expert_aliases": list(keys),
        "room_name": "dragriai" + secrets.token_urlsafe(24), "call_type": req.call_type, "status": "scheduled",
        "scheduled_time": when, "slot_start": when, "slot_reserved": True, "crop_issue": req.crop_issue,
        "notes": req.notes, "consent_share_reports": req.consent_share_reports, "fee_quote": fee, "created_at": datetime.now(timezone.utc)}
    if req.request_id:
        apt["request_id"] = str(req.request_id)
    try:
        res = await db["active_calls"].insert_one(apt)
    except DuplicateKeyError:
        previous = await _existing_request(db, uid, req.request_id)
        if previous and previous.get("status") == "scheduled":
            return {"message": "Appointment already booked", "appointment_id": str(previous["_id"]), "scheduled_time": previous["scheduled_time"]}
        raise HTTPException(409, "Slot already booked. Choose another time.")
    cid = str(res.inserted_id)
    await _notify_expert_ws(keys, {"type": "new_appointment", "id": cid, "farmer_name": apt["farmer_name"], "scheduled_time": when.isoformat()})
    await _send_consult_notice(db, expert_id, cid, "request", apt["farmer_name"], req.crop_issue, "book")
    return {"message": "Appointment booked successfully", "appointment_id": cid, "scheduled_time": when, "fee_quote": fee}

@router.patch("/appointments/{call_id}/reschedule")
async def reschedule_appointment(call_id: str, req: RescheduleRequest, current_user: UserResponse=Depends(get_current_user), db=Depends(get_mongo_db)):
    _farmer(current_user)
    await _ensure_indexes(db)
    call = await _call(db, call_id)
    if not policy.farmer_owns(call, current_user.id):
        raise HTTPException(404, "Consultation not found")
    if call["status"] != "scheduled" or not policy.utc(call.get("scheduled_time")) or policy.utc(call.get("scheduled_time")) <= datetime.now(timezone.utc):
        raise HTTPException(409, "Only upcoming appointments can be rescheduled")
    expert = await _expert_doc(db, call["expert_id"])
    try:
        when = policy.validate_slot(expert.get("expert_profile") or {}, req.scheduled_time, datetime.now(timezone.utc))
    except ValueError as exc:
        raise HTTPException(422, str(exc))
    if await _slot_conflict(db, call["expert_id"], str(current_user.id), when, call["_id"]):
        raise HTTPException(409, "Slot already booked")
    try:
        changed = await db["active_calls"].find_one_and_update({"_id": call["_id"], "status": "scheduled",
            "scheduled_time": call["scheduled_time"]}, {"$set": {"scheduled_time": when, "slot_start": when, "slot_reserved": True}},
            return_document=ReturnDocument.AFTER)
    except DuplicateKeyError:
        raise HTTPException(409, "Slot already booked")
    if not changed:
        raise HTTPException(409, "Appointment changed. Refresh and retry.")
    await _send_consult_notice(db, call["expert_id"], call_id, "request", current_user.name, "Appointment rescheduled", "reschedule:" + when.isoformat())
    return {"message": "Appointment rescheduled", "scheduled_time": when}

@router.get("/expert/history")
async def get_expert_consultation_history(current_user: UserResponse = Depends(RequireRole([UserRole.AGRONOMY_EXPERT, UserRole.ADMIN, UserRole.SUPER_ADMIN])), db = Depends(get_mongo_db)):
    """Returns past handled and completed consultations for this expert."""
    _expert(current_user)
    await _expert_doc(db, current_user.id)
    expert_id = str(current_user.id)
    safe_expert_id = policy.identity(expert_id)

    expert_keys = await resolve_expert_keys(expert_id, db, include_defaults=False)
    exp_list = list(expert_keys)

    or_expert_calls = []
    for k in exp_list:
        or_expert_calls.append({"expert_id": k})
        or_expert_calls.append({"accepted_by": k})
    or_expert_calls.append({"expert_id": {"$in": exp_list}})
    or_expert_calls.append({"accepted_by": {"$in": exp_list}})

    cursor = db["active_calls"].find({
        "$or": or_expert_calls,
        "status": {"$in": ["accepted", "completed", "declined", "missed"]}
    }).sort("created_at", -1).limit(50)
    calls = await cursor.to_list(length=50)

    result = []
    for c in calls:
        if not policy.assigned(c, current_user.id):
            continue
        call_id = str(c["_id"])
        farmer_id = c.get("farmer_id")
        farmer_name = c.get("farmer_name") or "Farmer"

        # Check prescription
        rx = await db["prescriptions"].find_one({
            "call_id": call_id,
            "expert_id": expert_id
        })
        diagnosis = rx.get("diagnosis") if rx else (c.get("crop_issue") or "Not recorded")

        # Check review
        rev = await db["reviews"].find_one({"call_id": call_id})
        rating = rev.get("rating") if rev else None
        comment = rev.get("comment") if rev else None

        created_val = c.get("created_at")
        created_str = created_val.isoformat() if isinstance(created_val, datetime) else str(created_val)
        completed_val = c.get("completed_at")
        completed_str = completed_val.isoformat() if isinstance(completed_val, datetime) else (str(completed_val) if completed_val else None)

        result.append({
            "id": call_id,
            "farmer_id": farmer_id,
            "farmer_name": farmer_name,
            "call_type": c.get("call_type", "video"),
            "status": c.get("status", "completed"),
            "diagnosis": diagnosis,
            "created_at": created_str,
            "completed_at": completed_str,
            "rating": rating,
            "comment": comment
        })

    return result


@router.get("/expert/reviews")
async def get_expert_reviews(current_user: UserResponse = Depends(RequireRole([UserRole.AGRONOMY_EXPERT, UserRole.ADMIN, UserRole.SUPER_ADMIN])), db = Depends(get_mongo_db)):
    """Returns authentic farmer ratings and feedback for this expert."""
    _expert(current_user)
    await _expert_doc(db, current_user.id)
    expert_id = str(current_user.id)
    safe_expert_id = policy.identity(expert_id)

    cursor = db["reviews"].find({
        "$or": [{"expert_id": expert_id}, {"expert_id": safe_expert_id}]
    }).sort("created_at", -1).limit(50)
    reviews = await cursor.to_list(length=50)

    result = []
    for r in reviews:
        farmer_id = r.get("farmer_id")
        farmer_name = "Farmer"
        farmer_location = ""
        if farmer_id:
            try:
                f_query = {"$or": [{"id": farmer_id}, {"id": policy.identity(farmer_id)}]}
                if ObjectId.is_valid(str(farmer_id)):
                    f_query["$or"].append({"_id": ObjectId(str(farmer_id))})
                f_doc = await db["users"].find_one(f_query)
                if f_doc:
                    farmer_name = f_doc.get("name", "Farmer")
                    farmer_location = ""
            except Exception:
                pass

        result.append({
            "id": str(r["_id"]),
            "verified_consultation": bool(r.get("call_id") and str(r["_id"]) == "consultation-review:"+str(r["call_id"])),
            "farmer_name": farmer_name,
            "farmer_location": farmer_location,
            "rating": r.get("rating", 0),
            "comment": r.get("comment") or "",
            "created_at": r.get("created_at", datetime.now(timezone.utc))
        })

    return result


@router.get("/expert/availability")
async def get_expert_availability(current_user: UserResponse = Depends(RequireRole([UserRole.AGRONOMY_EXPERT, UserRole.ADMIN, UserRole.SUPER_ADMIN])), db = Depends(get_mongo_db)):
    """Retrieves current availability toggle, working hours, and fees."""
    _expert(current_user)
    await _expert_doc(db, current_user.id)
    expert_id = str(current_user.id)
    safe_expert_id = policy.identity(expert_id)
    expert_query = {"$or": [{"id": expert_id}, {"id": safe_expert_id}]}
    if ObjectId.is_valid(expert_id):
        expert_query["$or"].append({"_id": ObjectId(expert_id)})
    user_doc = await db["users"].find_one(expert_query)
    profile_data = (user_doc or {}).get("expert_profile", {})

    return {
        "is_available": profile_data.get("is_available", False),
        "working_hours": profile_data.get("working_hours", {"start": "09:00", "end": "18:00", "timezone": "Asia/Kolkata"}),
        "available_days": profile_data.get("available_days", ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday"]),
        "fee_per_consultation": float(profile_data.get("fee_per_consultation", 0.0)),
        "title": profile_data.get("title", "Senior Agronomy Specialist"),
        "specializations": profile_data.get("specializations", []),
        "crops": profile_data.get("crops", []), "experience_years": profile_data.get("experience_years"),
        "public_qualifications": profile_data.get("public_qualifications") or "",
        "bio": profile_data.get("bio", "")
    }


@router.put("/expert/availability")
async def update_expert_availability(req: ExpertAvailabilityUpdate, current_user: UserResponse = Depends(RequireRole([UserRole.AGRONOMY_EXPERT, UserRole.ADMIN, UserRole.SUPER_ADMIN])), db = Depends(get_mongo_db)):
    """Updates availability status, working hours, and consultation fee."""
    _expert(current_user)
    await _expert_doc(db, current_user.id)
    expert_id = str(current_user.id)
    safe_expert_id = policy.identity(expert_id)
    try:
        policy.working_schedule(req.model_dump())
    except (ValueError, policy.ZoneInfoNotFoundError):
        raise HTTPException(422, "Invalid working hours or days")
    update_data = req.model_dump(exclude_none=True)
    existing = await _expert_doc(db, current_user.id)
    update_data = {**(existing.get("expert_profile") or {}), **update_data}

    expert_query = {"$or": [{"id": expert_id}, {"id": safe_expert_id}]}
    if ObjectId.is_valid(expert_id):
        expert_query["$or"].append({"_id": ObjectId(expert_id)})

    await db["users"].update_one(
        expert_query,
        {"$set": {"expert_profile": update_data}}
    )
    return {"message": "Availability and working hours updated successfully", "profile": update_data}


@router.get("/farmer-crops/{farmer_id}")
async def get_farmer_crops(farmer_id: str, call_id: Optional[str] = None,
    current_user: UserResponse = Depends(RequireRole([UserRole.AGRONOMY_EXPERT, UserRole.ADMIN, UserRole.SUPER_ADMIN])), db=Depends(get_mongo_db)):
    await _case_access(db, farmer_id, call_id, current_user, reports=True)
    cursor = db["disease_reports"].find({"user_id": str(farmer_id)}, {"crop_name": 1, "disease_name": 1,
        "confidence_score": 1, "confidence": 1, "severity": 1, "image_url": 1, "symptoms_observed": 1, "created_at": 1}).sort("created_at", -1).limit(20)
    return [{"id": str(doc["_id"]), "crop_name": doc.get("crop_name") or "Unknown",
        "disease_name": str(doc.get("disease_name") or "Unknown").replace("___", " "),
        "confidence": doc.get("confidence_score", doc.get("confidence")), "severity": doc.get("severity"),
        "image_url": doc.get("image_url"), "symptoms": doc.get("symptoms_observed") or [], "created_at": doc.get("created_at")}
        for doc in await cursor.to_list(20)]

@router.get("/my-history")
async def get_farmer_consultation_history(current_user: UserResponse = Depends(get_current_user), db=Depends(get_mongo_db)):
    _farmer(current_user)
    uid = str(current_user.id)
    calls = await db["active_calls"].find({"farmer_id": uid}).sort("created_at", -1).limit(50).to_list(50)
    now = datetime.now(timezone.utc)
    out, appointments = [], []
    completed = [str(c["_id"]) for c in calls if c.get("accepted_by") and c["status"]=="completed"]
    ratings = await db["reviews"].find({"farmer_id":uid, "call_id":{"$in":completed}},
        {"call_id":1,"rating":1}).limit(50).to_list(50) if completed else []
    scores = {r["call_id"]:r["rating"] for r in ratings}
    for row in calls:
        item = {k: row.get(k) for k in ("expert_id", "call_type", "status", "crop_issue", "notes", "scheduled_time", "created_at", "fee_quote")}
        item.update(id=str(row["_id"]), topic=row.get("crop_issue"), scheduled_time=policy.utc(row.get("scheduled_time")), created_at=policy.utc(row.get("created_at")))
        item.update(rating=scores.get(item["id"]), can_review=item["id"] in completed and item["id"] not in scores)
        if row["status"] == "scheduled" or row.get("scheduled_time"):
            item["joinable"] = row["status"] == "scheduled" and policy.appointment_joinable(row, now)
            if item["joinable"] or row["status"] in ("accepted", "in_progress"):
                item["room_name"] = row.get("room_name")
            appointments.append(item)
        else:
            out.append(item)
    legacy = await db["appointments"].find({"farmer_id": uid}).sort("created_at", -1).limit(50).to_list(50)
    known = {a["id"] for a in appointments}
    for row in legacy:
        rid = str(row.get("id") or row["_id"])
        if rid not in known:
            appointments.append({"id": rid, "expert_id": row.get("expert_id"), "topic": row.get("topic"),
                "scheduled_time": row.get("scheduled_time"), "status": row.get("status", "legacy"),
                "notes": row.get("notes"), "joinable": False, "legacy": True})
    return {"calls": out, "appointments": appointments}


# Direct messages are independent of live invitations, media permissions and report consent.
class ConversationRequest(BaseModel):
    expert_id: str = Field(min_length=1, max_length=100)
    preferred_language: Optional[str] = Field(default=None, max_length=30)
    crop_issue: str = Field(default="", max_length=500)


class DirectMessage(BaseModel):
    reply_to: Optional[str] = Field(default=None, max_length=60)
    forwarded: bool = False
    id: UUID
    text: str = Field(min_length=1, max_length=1500)


_thread_index_db = None


async def _thread_collection(db):
    global _thread_index_db
    rows = db["consultation_threads"]
    if _thread_index_db is db:
        return rows
    async with _index_lock:
        if _thread_index_db is not db:
            await rows.create_index([("farmer_id", 1), ("expert_id", 1)], unique=True, name="participants")
            for field in ("farmer_id", "expert_id"):
                await rows.create_index([(field, 1), ("updated", -1)], name=field + "_inbox")
            await rows.create_index([("expires", 1)], name="inactive_threads", expireAfterSeconds=0)
            _thread_index_db = db
    return rows


def _summary(row, role):
    other = "expert" if role == "farmer" else "farmer"
    return {"id": str(row["_id"]), "name": row[other + "_name"], "updated": policy.utc(row["updated"]),
            "expert_id": row["expert_id"], "preview": row.get("preview", ""),
            "unread_count": row.get(role + "_count", int(bool(row.get(role + "_unread")))),
            "version": row["version"], "unread": row.get(role + "_unread", False)}


@router.post("/conversations")
async def open_conversation(req: ConversationRequest, current_user=Depends(get_current_user), db=Depends(get_mongo_db)):
    _farmer(current_user)
    auto = req.expert_id == "auto"
    docs = await _available_expert_docs(db) if auto else [await _expert_doc(db, req.expert_id)]
    ranked = policy.ranked_experts(docs, preferred_language=req.preferred_language, topic=req.crop_issue,
                                   maximum_fee=0, available_only=auto)
    if not ranked:
        raise HTTPException(409, "No matching free expert. Try another language or book a consultation.")
    doc = ranked[0]
    pair = {"farmer_id": str(current_user.id), "expert_id": str(doc.get("id") or doc["_id"])}
    if policy.same_id(pair["farmer_id"], pair["expert_id"]):
        raise HTTPException(403, "Choose another expert")
    rows = await _thread_collection(db)
    now = datetime.now(timezone.utc)
    row = await rows.find_one(pair)
    if row and policy.utc(row["expires"]) <= now:
        await rows.delete_one({"_id": row["_id"], "expires": {"$lte": now}})
        row = None
    if not row:
        row = {**pair, "_id": ObjectId(), "farmer_name": current_user.name or "Farmer",
               "expert_name": doc.get("name") or "Expert", "updated": now, "version": 0,
               "expires": now + timedelta(days=30), "messages": []}
        try:
            await rows.insert_one(row)
        except DuplicateKeyError:
            row = await rows.find_one(pair)
            if not row:
                raise HTTPException(409, "Reopen the conversation")
    return _summary(row, "farmer")


@router.get("/conversations")
async def inbox(response: Response, current_user=Depends(get_current_user), db=Depends(get_mongo_db)):
    response.headers["Cache-Control"] = "private, no-store"
    role = "expert" if _role(current_user) in policy.EXPERT_ROLES else "farmer"
    if role == "expert":
        _expert(current_user)
        await _expert_doc(db, current_user.id)
    else:
        _farmer(current_user)
    query = {role + "_id": str(current_user.id), "expires": {"$gt": datetime.now(timezone.utc)}, "version": {"$gt": 0}}
    fields = {k: 1 for k in ("farmer_name", "expert_name", "expert_id", "preview", "version", "updated", role + "_unread", role + "_count")}
    rows = await db["consultation_threads"].find(query, fields).sort("updated", -1).limit(100).to_list(100)
    return [_summary(row, role) for row in rows]


async def _thread(db, thread_id, user, since=None):
    query = {**_id(thread_id), "expires": {"$gt": datetime.now(timezone.utc)}}
    rows = db["consultation_threads"]
    row = None
    if since is not None and since >= 0:
        row = await rows.find_one({**query, "version": since},
                                  projection={"farmer_id": 1, "expert_id": 1, "version": 1, "expert_unread": 1, "farmer_unread": 1, "expert_read": 1, "farmer_read": 1, "expert_received": 1, "farmer_received": 1, "farmer_seen": 1, "expert_seen": 1, "expert_saved": 1, "farmer_saved": 1})
    if not row:
        row = await rows.find_one(query)
    if not row:
        raise HTTPException(404, "Conversation not found")
    role = await _participant(db, row, user)
    if role == "farmer":
        await _expert_doc(db, row["expert_id"])
    return row, role


@router.get("/conversations/{thread_id}")
async def read_thread(thread_id: str, response: Response, since: int = -1,
                      current_user=Depends(get_current_user), db=Depends(get_mongo_db)):
    response.headers["Cache-Control"] = "private, no-store"
    row, role = await _thread(db, thread_id, current_user, since)
    other = "expert" if role == "farmer" else "farmer"
    return {"version": row["version"], "messages": None if since == row["version"] else row["messages"],
            "online": bool(_thread_clients.get((str(row["_id"]), other))),
            "last_seen": policy.utc(row.get(other + "_seen")), "saved": row.get(role + "_saved", []),
            "read": row.get(other + "_read", 0), "received": row.get(other + "_received", 0)}


class Receipt(BaseModel):
    version: int = Field(ge=1)
    opened: bool = False


@router.post("/conversations/{thread_id}/receipt")
async def acknowledge(thread_id: str, req: Receipt, current_user=Depends(get_current_user), db=Depends(get_mongo_db)):
    row, role = await _thread(db, thread_id, current_user, req.version)
    if req.version != row["version"]:
        raise HTTPException(409, "Refresh messages first")
    fields = {role + "_received": req.version}
    if req.opened:
        fields.update({role + "_read": req.version, role + "_unread": False, role + "_count": 0})
    if any(row.get(k) != v for k, v in fields.items()):
        result = await db["consultation_threads"].update_one({"_id": row["_id"], "version": req.version},
                                                              {"$set": fields})
        if not result.matched_count:
            raise HTTPException(409, "Refresh messages first")
        await _notify_thread(str(row["_id"]), role, "changed")
    return {"version": req.version}


@router.post("/conversations/{thread_id}")
async def send_direct(thread_id: str, req: DirectMessage, current_user=Depends(get_current_user), db=Depends(get_mongo_db)):
    text = req.text.strip()
    if not text:
        raise HTTPException(422, "Message cannot be blank")
    return await _append_message(thread_id, current_user, db, req.id, "text", text, req.reply_to, req.forwarded)


def _preview(message):
    return message["text"][:90] if message.get("kind", "text") == "text" else message["kind"]


async def _append_message(thread_id, current_user, db, message_id, kind, text, reply_to=None, forwarded=False):
    for _ in range(4):
        row, role = await _thread(db, thread_id, current_user)
        mid = role + ":" + str(message_id)
        for saved in row["messages"]:
            if saved["id"] == mid:
                if (saved["text"] != text or saved.get("kind", "text") != kind
                        or saved.get("reply_to") != reply_to or saved.get("forwarded", False) != forwarded):
                    raise HTTPException(409, "Message ID already used")
                return saved
        now = datetime.now(timezone.utc)
        if reply_to and not any(m["id"] == reply_to and m.get("kind") != "deleted" for m in row["messages"]):
            raise HTTPException(409, "Original message unavailable")
        message = {"id": mid, "role": role, "text": text, "time": now.isoformat(),
                   "reply_to": reply_to, "forwarded": forwarded,
                   "kind": kind, "seq": row["version"] + 1}
        other = "expert" if role == "farmer" else "farmer"
        other_read = other + "_read"
        unread = sum(m["role"] == role and m.get("seq", 0) > row.get(other_read, 0)
                     and m.get("kind") != "deleted" for m in row["messages"][-199:])
        # Compare-and-swap keeps simultaneous replies and retries from overwriting each other.
        result = await db["consultation_threads"].update_one({"_id": row["_id"], "version": row["version"],
            other_read: row.get(other_read)}, {"$set": {"version": row["version"] + 1, "updated": now, "expires": now + timedelta(days=30),
                      other + "_unread": True, other + "_count": unread + 1, "preview": _preview(message), "messages": row["messages"][-199:] + [message]}})
        if result.matched_count:
            await _notify_thread(str(row["_id"]), role, "changed")
            return message
    raise HTTPException(409, "Conversation changed. Retry your message.")


# Sockets carry only hints. Each message fetch and write rechecks membership.
_thread_clients = {}


async def _notify_thread(tid, role, event):
    other = "expert" if role == "farmer" else "farmer"
    async def send(ws):
        try:
            await asyncio.wait_for(ws.send_json({"type": event}), 1)
        except Exception:
            pass  # HTTP reconciliation remains available.
    await asyncio.gather(*(send(ws) for ws in tuple(_thread_clients.get((tid, other), ()))))


@router.websocket("/ws/messages/{thread_id}")
async def message_events(websocket: WebSocket, thread_id: str, db=Depends(get_mongo_db)):
    user, token = await _authenticate_socket(websocket, db)
    if not user:
        return
    group = None
    try:
        row, role = await _thread(db, thread_id, user)
        tid = str(row["_id"])
        group = (tid, role)
        clients = _thread_clients.setdefault(group, set())
        if len(clients) >= 4:
            await websocket.close(code=4408)
            return
        clients.add(websocket)
        await _notify_thread(tid, role, "changed")
        await websocket.send_json({"type": "ready"})
        last = -10
        clock = asyncio.get_running_loop().time
        window, count = clock(), 0
        while True:
            frame = await asyncio.wait_for(websocket.receive_text(), 40)
            if clock() - window >= 60:
                window, count = clock(), 0
            count += 1
            if count > 90:
                await websocket.close(code=4408)
                return
            if frame not in ("typing", "ping"):
                await websocket.close(code=4400)
                return
            if clock() - last < 1:
                continue
            last = clock()
            refreshed = await _still_authenticated(token, db)
            if not refreshed or not policy.same_id(refreshed.id, user.id):
                await websocket.close(code=4401)
                return
            row, new_role = await _thread(db, tid, refreshed, row["version"])
            if new_role != role:
                raise HTTPException(403)
            if frame == "typing":
                await _notify_thread(tid, role, "typing")
            else:
                await websocket.send_json({"type": "pong"})
    except (asyncio.TimeoutError, HTTPException):
        await websocket.close(code=4403)
    except WebSocketDisconnect:
        pass
    finally:
        if group in _thread_clients:
            _thread_clients[group].discard(websocket)
            if not _thread_clients[group]:
                _thread_clients.pop(group)
                await db["consultation_threads"].update_one({"_id": row["_id"]},
                    {"$set": {role + "_seen": datetime.now(timezone.utc)}})
                await _notify_thread(tid, role, "changed")


@router.post("/conversations/{thread_id}/media/{kind}/{mid}")
async def upload_direct(thread_id: str, kind: Literal["photo", "voice", "pdf"], mid: UUID, request: Request,
                        current_user=Depends(get_current_user), db=Depends(get_mongo_db)):
    row, role = await _thread(db, thread_id, current_user)
    body = await media.read_media(request, kind)
    await media.store(db, row, role, str(mid), kind, body)
    return await _append_message(thread_id, current_user, db, mid, kind, "")


@router.get("/conversations/{thread_id}/media/{sender}/{mid}")
async def download_direct(thread_id: str, sender: Literal["farmer", "expert"], mid: UUID,
                          current_user=Depends(get_current_user), db=Depends(get_mongo_db)):
    row, _ = await _thread(db, thread_id, current_user)
    key = sender + ":" + str(mid)
    if any(m["id"] == key and m.get("kind") in ("photo", "voice", "pdf") for m in row["messages"]):
        item = await db["conversation_media"].find_one({"_id": str(row["_id"]) + ":" + key,
                                                        "expires": {"$gt": datetime.now(timezone.utc)}})
        if item:
            if item["kind"] == "pdf":
                return Response(item["body"], media_type="application/octet-stream", headers={
                    "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff",
                    "Content-Disposition": 'attachment; filename="consultation.pdf"'})
            return Response(item["body"], media_type="image/jpeg" if item["kind"] == "photo" else "audio/wav",
                            headers={"Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff"})
    raise HTTPException(404, "Attachment expired or unavailable")


class MessageAction(BaseModel):
    message_id: str = Field(min_length=1, max_length=60)
    action: Literal["edit", "delete", "react", "save", "unsave"]
    text: str = Field(default="", max_length=1500)
    reaction: Literal["👍", "❤️", "🙏", "✅", ""] = ""


@router.post("/conversations/{thread_id}/actions")
async def change_message(thread_id: str, req: MessageAction, current_user=Depends(get_current_user), db=Depends(get_mongo_db)):
    for _ in range(4):
        row, role = await _thread(db, thread_id, current_user)
        messages = row["messages"]
        msg = next((m for m in messages if m["id"] == req.message_id), None)
        if not msg or msg.get("kind") == "deleted":
            raise HTTPException(404, "Message unavailable")
        query = {"_id": row["_id"], "version": row["version"]}
        if req.action in ("save", "unsave"):
            key = role + "_saved"
            ids = set(row.get(key, []))
            if req.action == "save":
                ids.add(msg["id"])
            else:
                ids.discard(msg["id"])
            saved = [m["id"] for m in messages if m["id"] in ids and m.get("kind") != "deleted"]
            query[key + "_rev"] = row.get(key + "_rev")
            result = await db["consultation_threads"].update_one(query, {"$set": {
                key: saved, key + "_rev": row.get(key + "_rev", 0) + 1}})
            if result.matched_count:
                return {"saved": saved}
            continue
        if req.action == "react":
            msg.setdefault("reactions", {})[role] = req.reaction
        else:
            if msg["role"] != role:
                raise HTTPException(403, "Only the sender can change this message")
            if req.action == "edit":
                if msg.get("kind", "text") != "text" or not req.text.strip():
                    raise HTTPException(422, "Only nonempty text can be edited")
                msg.update(text=req.text.strip(), edited=True, seq=row["version"] + 1)
            else:
                msg.update(text="", kind="deleted", reactions={}, reply_to=None, forwarded=False, edited=False)
        fields = {"version": row["version"] + 1, "messages": messages, "preview": _preview(messages[-1])}
        if req.action in ("delete", "edit"):
            other = "expert" if role == "farmer" else "farmer"
            read = other + "_read"
            query[read] = row.get(read)
            count = sum(m["role"] == role and m.get("seq", 0) > row.get(read, 0)
                        and m.get("kind") != "deleted" for m in messages)
            fields.update({other + "_unread": bool(count), other + "_count": count})
        result = await db["consultation_threads"].update_one(query, {"$set": fields})
        if result.matched_count:
            await _notify_thread(str(row["_id"]), role, "changed")
            return {"message": msg}
    raise HTTPException(409, "Please refresh this conversation")


@router.get("/conversations/{thread_id}/details")
async def contact_details(thread_id: str, response: Response, current_user=Depends(get_current_user), db=Depends(get_mongo_db)):
    response.headers["Cache-Control"] = "private, no-store"
    row, role = await _thread(db, thread_id, current_user)
    other = "expert" if role == "farmer" else "farmer"
    uid = row[other + "_id"]
    person = await db["users"].find_one({"$or": [{"id": uid}, _id(uid)]}) or {}
    profile = person.get("expert_profile") or {} if other == "expert" else {}
    avatar = str(person.get("avatar_url") or "")
    return {"name": row[other + "_name"], "role": other, "title": profile.get("title"),
            "languages": person.get("languages") or profile.get("languages") or [],
            "avatar": avatar if avatar.startswith(("https://res.cloudinary.com/", "https://lh3.googleusercontent.com/")) else None}


@router.get("/conversations/{thread_id}/share-options")
async def share_options(thread_id: str, response: Response, current_user=Depends(get_current_user), db=Depends(get_mongo_db)):
    response.headers["Cache-Control"] = "private, no-store"
    row, role = await _thread(db, thread_id, current_user)
    options = []
    if role == "farmer":
        for collection, kind, fields in [
            ("disease_reports", "scan", ("crop_name", "disease_name", "severity")),
            ("crops", "stage", ("crop_name", "crop_stage", "growth_stage", "stage"))]:
            docs = await db[collection].find({"user_id": row["farmer_id"]},
                {key: 1 for key in (*fields, "created_at")}).sort("created_at", -1).limit(10).to_list(10)
            for doc in docs:
                values = [str(doc[k])[:180] for k in fields if doc.get(k)]
                if values:
                    options.append({"kind": kind, "text": " · ".join(values), "date": doc.get("created_at")})
    prescriptions = await db["prescriptions"].find({"farmer_id": row["farmer_id"], "expert_id": row["expert_id"]},
        {"diagnosis": 1, "notes": 1, "precautions": 1, "created_at": 1}).sort("created_at", -1).limit(10).to_list(10)
    for doc in prescriptions:
        content = "\n".join(str(doc[k]) for k in ("diagnosis", "notes", "precautions") if doc.get(k))
        if content and len(content) <= 1350:
            options.append({"kind": "prescription", "text": content, "date": doc.get("created_at")})
    return options
