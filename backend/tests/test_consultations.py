"""Regression tests against a Mongo-like in-memory store; no live services."""
import asyncio
from copy import deepcopy
from datetime import datetime, timedelta, timezone
from types import SimpleNamespace
from uuid import uuid4

import pytest
from bson import ObjectId
from fastapi import HTTPException
from pymongo.errors import DuplicateKeyError
from app.api.routes import consultations as c
from app.models.user import UserResponse, UserBase
from app.models.mongo_models import UserRole

def matches(row, query):
    for key, expected in query.items():
        if key in ("$or", "$and"):
            if not (any if key == "$or" else all)(matches(row, q) for q in expected):
                return False
        elif isinstance(expected, dict):
            value = row.get(key)
            for op, arg in expected.items():
                if op == "$in" and not (any(v in arg for v in value) if isinstance(value, list) else value in arg): return False
                if op == "$ne" and value == arg: return False
                if op == "$exists" and (key in row) != arg: return False
                if op == "$type" and arg == "string" and not isinstance(value, str): return False
                if op in ("$lt", "$lte", "$gt", "$gte"):
                    if value is None: return False
                    if op == "$lt" and not value < arg: return False
                    if op == "$lte" and not value <= arg: return False
                    if op == "$gt" and not value > arg: return False
                    if op == "$gte" and not value >= arg: return False
        elif isinstance(row.get(key), list):
            if expected not in row[key]: return False
        elif row.get(key) != expected:
            return False
    return True

class Cursor:
    def __init__(self, rows): self.rows = deepcopy(rows)
    def sort(self, key, direction=1):
        self.rows.sort(key=lambda d: str(d.get(key) or ""), reverse=direction == -1)
        return self
    def limit(self, length): self.rows = self.rows[:length]; return self
    async def to_list(self, length=100): return deepcopy(self.rows[:length])

class MockCollection:
    def __init__(self): self.docs = []; self.unique = [([("_id", 1)], {})]
    async def create_index(self, fields, *, name, unique=False, partialFilterExpression=None, expireAfterSeconds=None):
        if unique and (fields, partialFilterExpression or {}) not in self.unique:
            self.unique.append((fields, partialFilterExpression or {}))
        return name
    def _check(self, doc, ignore=None):
        for fields, partial in self.unique:
            if matches(doc, partial) and any(row is not ignore and matches(row, partial) and all(row.get(k) == doc.get(k) for k, _ in fields) for row in self.docs):
                raise DuplicateKeyError("duplicate")
    async def insert_one(self, doc):
        doc = deepcopy(doc); doc.setdefault("_id", ObjectId()); self._check(doc); self.docs.append(doc)
        return SimpleNamespace(inserted_id=doc["_id"])
    def find(self, q, projection=None):
        rows = [row for row in self.docs if matches(row, q)]
        if projection: rows = [{k:v for k,v in row.items() if k == "_id" or projection.get(k)} for row in rows]
        return Cursor(rows)
    async def find_one(self, q, sort=None, *args, **kwargs):
        cursor = self.find(q, kwargs.get("projection"))
        for k,d in reversed(sort or []): cursor.sort(k,d)
        rows = await cursor.to_list(1); return rows[0] if rows else None
    async def find_one_and_update(self, q, update, **kwargs):
        row = next((r for r in self.docs if matches(r, q)), None)
        if row is None: return None
        new = {**row, **deepcopy(update.get("$set", {}))}; self._check(new, row)
        row.update(new); return deepcopy(row)
    async def update_one(self, q, update, **kwargs):
        result = await self.find_one_and_update(q, update)
        return SimpleNamespace(matched_count=int(result is not None))
    async def update_many(self, q, update):
        count = 0
        for row in self.docs:
            if matches(row, q):
                new = {**row, **deepcopy(update.get("$set", {}))}; self._check(new, row); row.update(new); count += 1
        return SimpleNamespace(matched_count=count)
    async def count_documents(self, q): return len([r for r in self.docs if matches(r,q)])
    def aggregate(self, pipeline):
        rows = [r for r in self.docs if matches(r, pipeline[0]["$match"])]
        groups = {}
        for row in rows: groups.setdefault(row["expert_id"], []).append(row["rating"])
        return Cursor([{"_id": key, "avg_rating": sum(v)/len(v), "count":len(v)} for key,v in groups.items()])

class MockDB(dict):
    def __getitem__(self, key):
        if key not in self: self[key] = MockCollection()
        return super().__getitem__(key)

def user(role=UserRole.FARMER, uid=None):
    return UserResponse(id=uid or str(ObjectId()), email="test@example.com", name="Test", role=role, created_at=datetime.now(timezone.utc))

async def expert(db, uid=None, language="Kannada", crops=None, fee=0, verified=True):
    u = user(UserRole.AGRONOMY_EXPERT, uid)
    await db["users"].insert_one({"id":u.id, "role":"AGRONOMY_EXPERT", "name":u.name, "expert_verified":verified,
        "languages":[language], "expert_profile":{"is_available":True, "fee_per_consultation":fee, "crops": crops or ["Ragi"],
        "available_days": list(c.policy.DAYS), "working_hours":{"start":"00:00","end":"23:59","timezone":"Asia/Kolkata"}}})
    return u

@pytest.fixture(autouse=True)
def no_notifications(monkeypatch):
    async def noop(*args,**kwargs): pass
    monkeypatch.setattr(c, "_send_consult_notice", noop)

@pytest.mark.asyncio
@pytest.mark.parametrize("role", [UserRole.FARMER, UserRole.SELLER, UserRole.NURSERY_MANAGER])
async def test_consultation_lifecycle(role):
    db = MockDB(); f = user(role); e = await expert(db)
    req = c.CallRequest(expert_id=e.id, consent_share_reports=True, request_id=uuid4())
    call = await c.initiate_call(req, f, db)
    assert (await c.initiate_call(req,f,db))["call_id"] == call["call_id"]
    cid = call["call_id"]
    incoming = await c.get_active_calls(e,db)
    assert incoming[0]["id"] == cid and "room_name" not in incoming[0]
    accepted = await c.accept_call(cid,e,db)
    assert accepted["room_name"] == call["room_name"]
    assert (await c.accept_call(cid,e,db))["room_name"] == accepted["room_name"]
    await db["disease_reports"].insert_one({"user_id":f.id,"crop_name":"Ragi","disease_name":"Blast","confidence_score":.8})
    assert (await c.get_farmer_crops(f.id,cid,e,db))[0]["crop_name"] == "Ragi"
    assert (await c.get_triage_summary(f.id,cid,e,db))["risk_level"] == "Not assessed"
    with pytest.raises(HTTPException) as early: await c.submit_review(cid,c.ReviewRequest(rating=5),f,db)
    assert early.value.status_code == 409
    report = c.PrescriptionRequest(farmer_id=f.id,call_id=cid,diagnosis="Observed symptom",notes="Inspect affected leaves.")
    first = await c.issue_prescription(report,e,db)
    assert (await c.issue_prescription(report,e,db))["id"] == first["id"]
    assert len(await c.get_prescriptions(f,db)) == 1
    # Simulate server-observed media relay; acceptance alone is not a completed call.
    await db["active_calls"].update_one({"_id":ObjectId(cid)},{"$set":{"status":"in_progress"}})
    assert (await c.complete_call(cid,e,db))["status"] == "completed"
    assert (await c.submit_review(cid,c.ReviewRequest(rating=5),f,db))["message"] == "Review submitted successfully"
    await c.submit_review(cid,c.ReviewRequest(rating=5),f,db)
    overview = await c.get_expert_overview(e,db)
    assert overview.total_reviews == 1 and overview.average_rating == 5 and overview.total_earnings is None
    update = await c.update_expert_availability(c.ExpertAvailabilityUpdate(is_available=True,fee_per_consultation=200),e,db)
    assert update["profile"]["fee_per_consultation"] == 200
    assert (await c.get_expert_availability(e,db))["is_available"]
    assert "active_rooms" in await c.debug_call_rooms()
    assert UserBase(name="Test",email="test@example.com",role="expert").role == UserRole.AGRONOMY_EXPERT

@pytest.mark.asyncio
async def test_unauthorized_and_consent():
    db=MockDB(); f=user(); other=user(); e=await expert(db); stranger=await expert(db)
    result=await c.initiate_call(c.CallRequest(expert_id=e.id,dispatch_queue=False),f,db); cid=result["call_id"]
    for operation in [c.get_call_status(cid,other,db),c.accept_call(cid,stranger,db),c.cancel_call(cid,other,db),c.get_farmer_crops(f.id,cid,e,db)]:
        with pytest.raises(HTTPException) as err: await operation
        assert err.value.status_code in (403,404)
    await c.accept_call(cid,e,db)
    with pytest.raises(HTTPException): await c.get_farmer_crops(f.id,cid,e,db)
    with pytest.raises(HTTPException): await c.get_triage_summary(other.id,cid,e,db)
    with pytest.raises(HTTPException): await c.issue_prescription(c.PrescriptionRequest(farmer_id=other.id,call_id=cid,diagnosis="Test",notes="Test"),e,db)
    assert (await c.leave_call_beacon(cid,f,db))["message"].startswith("Disconnection")
    assert (await c.get_my_active_call(f,db))["has_active_call"]
    assert (await c.complete_call(cid,e,db))["status"] == "cancelled"
    assert (await c.get_call_status(cid,f,db))["status"] == "cancelled"

@pytest.mark.asyncio
async def test_queue_expiry_and_no_shared_default():
    db=MockDB(); f=user(); e=await expert(db); e2=await expert(db); await expert(db,verified=False)
    call=await c.initiate_call(c.CallRequest(expert_id=e.id),f,db); cid=call["call_id"]
    assert call["queue_total"] == 2 and call["invited_expert_id"] == e.id
    await db["active_calls"].update_one({"_id":ObjectId(cid)}, {"$set":{"invitation_expires_at":datetime.now(timezone.utc)-timedelta(seconds=1)}})
    assert (await c.get_call_status(cid,f,db))["invited_expert_id"] == e2.id
    with pytest.raises(HTTPException): await c.accept_call(cid,e,db)
    assert (await c.cancel_call(cid,f,db))["status"] == "cancelled"
    with pytest.raises(HTTPException): await c.get_farmer_crops(f.id,cid,e,db)

@pytest.mark.asyncio
@pytest.mark.parametrize("role", [UserRole.FARMER, UserRole.SELLER, UserRole.NURSERY_MANAGER])
async def test_booking_conflicts_and_reschedule(role):
    db=MockDB(); f=user(role); other=user(); e=await expert(db)
    slot=(await c.get_expert_slots(e.id,f,db))["slots"][0]
    dt=datetime.fromisoformat(slot)
    req=c.AppointmentBookingRequest(expert_id=e.id,scheduled_time=dt,request_id=uuid4())
    result=await c.book_appointment(req,f,db)
    assert (await c.book_appointment(req,f,db))["appointment_id"] == result["appointment_id"]
    with pytest.raises(HTTPException) as err: await c.book_appointment(c.AppointmentBookingRequest(expert_id=e.id,scheduled_time=dt),other,db)
    assert err.value.status_code == 409
    cid=result["appointment_id"]
    with pytest.raises(HTTPException): await c.reschedule_appointment(cid,c.RescheduleRequest(scheduled_time=dt+timedelta(days=1)),other,db)
    new_slot=(await c.get_expert_slots(e.id,f,db))["slots"][0]
    result2=await c.reschedule_appointment(cid,c.RescheduleRequest(scheduled_time=datetime.fromisoformat(new_slot)),f,db)
    assert result2["scheduled_time"] == datetime.fromisoformat(new_slot)
    assert (await c.get_farmer_consultation_history(f,db))["appointments"][0]["id"] == cid
    await c.cancel_call(cid,f,db)
    assert (await c.get_call_status(cid,f,db))["status"] == "cancelled"

@pytest.mark.asyncio
async def test_concurrent_call_claim_and_booking():
    db=MockDB(); e=await expert(db); f1=user(); f2=user()
    results=await asyncio.gather(*(c.initiate_call(c.CallRequest(expert_id=e.id),f,db) for f in (f1,f2)))
    claims=await asyncio.gather(*(c.accept_call(r["call_id"],e,db) for r in results),return_exceptions=True)
    assert sum(isinstance(r,dict) for r in claims)==1
    assert sum(isinstance(r,HTTPException) and r.status_code==409 for r in claims)==1

@pytest.mark.asyncio
async def test_directory_uses_real_profiles_and_fee_bounds():
    db=MockDB(); good=await expert(db,crops=["Ragi"]); await expert(db,verified=False); await expert(db,language="Hindi"); await expert(db,fee=100)
    matches_list=await c.get_experts(db,language="Kannada",topic="Ragi")
    assert good.id in {x["id"] for x in matches_list}
    assert len(matches_list)==2
    result=await c.initiate_call(c.CallRequest(expert_id="auto",preferred_language="Kannada",max_fee=0),user(),db)
    assert result["invited_expert_id"]==good.id

@pytest.mark.asyncio
@pytest.mark.parametrize("role", [UserRole.FARMER, UserRole.SELLER, UserRole.NURSERY_MANAGER])
async def test_socket_requires_authentication_and_rejects_other_farmer(monkeypatch, role):
    import json
    from fastapi import WebSocketDisconnect
    db=MockDB(); f=user(role); e=await expert(db); stranger=user(UserRole.SELLER)
    result=await c.initiate_call(c.CallRequest(expert_id=e.id),f,db)
    room=result["room_name"]
    class Socket:
        def __init__(self, frames): self.frames=list(frames); self.sent=[]; self.closed=[]
        async def accept(self): pass
        async def receive_text(self):
            if not self.frames: raise WebSocketDisconnect()
            return self.frames.pop(0)
        async def send_json(self, data): self.sent.append(data)
        async def send_text(self, data): self.sent.append(data)
        async def close(self, code=1000): self.closed.append(code)
    async def resolve(token, db, **kwargs):
        return {"owner":f,"stranger":stranger,"expert":e}.get(token)
    monkeypatch.setattr(c,"_resolve_user_from_token",resolve)
    anon=Socket(['{"type":"peer_ready"}'])
    await c.call_room_signaling(anon,room,db)
    assert 4401 in anon.closed and not anon.sent
    denied=Socket(['{"type":"authenticate","token":"stranger"}'])
    await c.call_room_signaling(denied,room,db)
    assert 4403 in denied.closed and not denied.sent
    ringing=Socket(['{"type":"authenticate","token":"expert"}'])
    await c.call_room_signaling(ringing,room,db)
    assert 4403 in ringing.closed
    await c.accept_call(result["call_id"],e,db)
    peer=Socket([])
    c.call_room_connections[room]=[peer]
    owner=Socket([json.dumps({"type":"authenticate","token":"owner"}),
        json.dumps({"type":"call_completed"}), json.dumps({"type":"chat_message","message":{"id":"x","sender":"Forged","role":"expert","text":"Hello"}})])
    try:
        await c.call_room_signaling(owner,room,db)
        assert not any(isinstance(m,dict) and m.get("type")=="call_completed" for m in peer.sent)
        relayed=next(m for m in peer.sent if isinstance(m,dict) and m.get("type")=="chat_message")
        assert relayed["message"]["role"]=="farmer" and relayed["message"]["sender"]==f.name
        assert next(m for m in owner.sent if m.get("type")=="chat_ack")["relayed"] is True
        assert (await c.get_call_status(result["call_id"],f,db))["status"]=="in_progress"
    finally:
        c.call_room_connections.pop(room,None)

def test_policy_language_crop_and_identity():
    p=c.policy
    assert p.language_name("ಕನ್ನಡ")=="kannada" and p.language_name("हिंदी")=="hindi"
    assert not p.same_id("farmer-123","farmer123")
    assert p.same_id("ab53aa29-79b0-4c72-9de8-34bc52c45267","ab53aa2979b04c729de834bc52c45267")
    assert p.public_case_summary([])==("None",None)

@pytest.mark.asyncio
@pytest.mark.parametrize("role", [UserRole.SELLER, UserRole.NURSERY_MANAGER])
async def test_dual_workspace_consultation_is_owned_by_requester(role):
    db=MockDB(); requester=user(role); stranger=user(role); e=await expert(db)
    result=await c.initiate_call(c.CallRequest(expert_id=e.id, dispatch_queue=False), requester, db)
    cid=result["call_id"]
    stored=await db["active_calls"].find_one({"_id":ObjectId(cid)})
    assert stored["farmer_id"] == requester.id
    assert (await c.get_my_active_call(requester,db))["call"]["id"] == cid
    assert not (await c.get_my_active_call(stranger,db))["has_active_call"]
    assert not (await c.get_farmer_consultation_history(stranger,db))["calls"]
    assert not await c.get_prescriptions(stranger,db)
    with pytest.raises(HTTPException) as denied:
        await c.get_call_status(cid,stranger,db)
    assert denied.value.status_code == 404
    with pytest.raises(HTTPException):
        await c.cancel_call(cid,stranger,db)
    # Access as a requester must not confer expert permissions.
    with pytest.raises(HTTPException):
        await c.accept_call(cid,requester,db)
    with pytest.raises(HTTPException):
        await c.get_farmer_crops(stranger.id,cid,requester,db)
    assert requester.role == role

@pytest.mark.asyncio
@pytest.mark.parametrize("role,is_guest", [
    (UserRole.ADMIN,False), (UserRole.SUPER_ADMIN,False), (UserRole.AGRONOMY_EXPERT,False),
    (UserRole.DELIVERY_PARTNER,False), (UserRole.WAREHOUSE_MANAGER,False), (UserRole.ADVERTISER,False),
    (UserRole.FARMER,True), (UserRole.SELLER,True), (UserRole.NURSERY_MANAGER,True),
])
async def test_uneligible_accounts_cannot_create_or_read_requester_consultations(role,is_guest):
    db=MockDB(); account=user(role).model_copy(update={"is_guest":is_guest}); e=await expert(db)
    with pytest.raises(HTTPException) as denied:
        await c.initiate_call(c.CallRequest(expert_id=e.id), account, db)
    assert denied.value.status_code == 403
    for operation in [c.get_prescriptions(account,db), c.get_farmer_consultation_history(account,db), c.get_expert_slots(e.id,account,db)]:
        with pytest.raises(HTTPException) as error:
            await operation
        assert error.value.status_code == 403
    assert not db["active_calls"].docs


@pytest.mark.asyncio
async def test_ice_servers_ephemeral_hmac_and_rbac():
    from types import SimpleNamespace
    from app.services import webrtc_ice

    db = MockDB()
    f = user(UserRole.FARMER)
    e = await expert(db)
    guest = user(UserRole.FARMER).model_copy(update={"is_guest": True})

    with pytest.raises(HTTPException) as denied:
        await c.get_ice_servers(None, guest, db)
    assert denied.value.status_code == 403

    call = await c.initiate_call(c.CallRequest(expert_id=e.id, dispatch_queue=False), f, db)
    other = user(UserRole.FARMER)
    with pytest.raises(HTTPException) as foreign:
        await c.get_ice_servers(call["call_id"], other, db)
    assert foreign.value.status_code == 404

    cfg = SimpleNamespace(
        WEBRTC_STUN_URLS="stun:stun.l.google.com:19302",
        WEBRTC_TURN_URLS="turn:turn.example.com:3478?transport=udp,turns:turn.example.com:5349?transport=tcp",
        WEBRTC_TURN_STATIC_AUTH_SECRET="super-secret-turn-hmac-key",
        WEBRTC_TURN_TTL_SECONDS=600,
        WEBRTC_TURN_USERNAME=None,
        WEBRTC_TURN_CREDENTIAL=None,
        WEBRTC_METERED_DOMAIN=None,
        WEBRTC_METERED_API_KEY=None,
        WEBRTC_ICE_TRANSPORT_POLICY="all",
    )
    res = await webrtc_ice.build_ice_configuration(f.id, cfg)
    assert res["turnConfigured"] is True
    assert res["credentialMode"] == "ephemeral_hmac"
    assert res["ttlSeconds"] == 600
    assert "super-secret-turn-hmac-key" not in str(res)
    turn_entry = next(s for s in res["iceServers"] if isinstance(s.get("urls"), list))
    assert ":" in turn_entry["username"] and turn_entry["credential"]


@pytest.mark.asyncio
async def test_two_peer_signaling_relays_sdp_ice_media_state_and_timer(monkeypatch):
    import json
    from fastapi import WebSocketDisconnect

    db = MockDB()
    f = user(UserRole.FARMER)
    e = await expert(db)
    call = await c.initiate_call(c.CallRequest(expert_id=e.id, dispatch_queue=False), f, db)
    cid = call["call_id"]
    room = call["room_name"]
    await c.accept_call(cid, e, db)

    class PeerSocket:
        def __init__(self, frames):
            self.frames = list(frames)
            self.sent = []
            self.closed = []
        async def accept(self): pass
        async def receive_text(self):
            if not self.frames:
                raise WebSocketDisconnect()
            return self.frames.pop(0)
        async def send_json(self, data): self.sent.append(data)
        async def send_text(self, data): self.sent.append(data)
        async def close(self, code=1000): self.closed.append(code)

    async def resolve(token, _db, **kwargs):
        return {"farmer": f, "expert": e}.get(token)

    monkeypatch.setattr(c, "_resolve_user_from_token", resolve)
    expert_peer = PeerSocket([])
    c.call_room_connections[room] = [expert_peer]
    c._room_ready[room] = {"expert"}
    try:
        farmer_ws = PeerSocket([
            json.dumps({"type": "authenticate", "token": "farmer"}),
            json.dumps({"type": "refresh_auth", "token": "farmer"}),
            json.dumps({"type": "offer", "sdp": {"type": "offer", "sdp": "v=0-mock"}}),
            json.dumps({"type": "ice_candidate", "candidate": {"candidate": "candidate:1 1 udp 1 1.2.3.4 9 typ host", "sdpMid": "0", "sdpMLineIndex": 0}}),
            json.dumps({"type": "media_state", "audioMuted": True, "videoMuted": False}),
            json.dumps({"type": "media_ready"}),
            json.dumps({"type": "media_ready"}),
        ])
        await c.call_room_signaling(farmer_ws, room, db)
        assert sum(m.get("type") == "peer_media_ready" for m in expert_peer.sent) == 1
        auth_msg = next(m for m in farmer_ws.sent if isinstance(m, dict) and m.get("type") == "authenticated")
        assert auth_msg["self_role"] == "farmer" and auth_msg["peer_present"] is True
        assert any(isinstance(m, dict) and m.get("type") == "auth_refreshed" for m in farmer_ws.sent)
        assert any(isinstance(m, dict) and m.get("type") == "offer" for m in expert_peer.sent)
        assert any(isinstance(m, dict) and m.get("type") == "ice_candidate" for m in expert_peer.sent)
        assert any(isinstance(m, dict) and m.get("type") == "media_state" and m.get("audioMuted") is True for m in expert_peer.sent)
        assert any(isinstance(m, dict) and m.get("type") == "call_in_progress" and m.get("connected_at") for m in farmer_ws.sent)
        status = await c.get_call_status(cid, f, db)
        assert status["status"] == "in_progress" and status["connected_at"] is not None
        ended = await c.cancel_call(cid, f, db)
        assert ended["status"] == "completed" and ended["duration_seconds"] is not None
    finally:
        c.call_room_connections.pop(room, None)
        c._room_ready.pop(room, None)


@pytest.mark.asyncio
async def test_independent_inbox_retry_and_access():
    db, farmer = MockDB(), user()
    specialist = await expert(db)
    req = c.ConversationRequest(expert_id="auto", crop_issue="Ragi")
    tid = (await c.open_conversation(req, farmer, db))["id"]
    assert (await c.open_conversation(req, farmer, db))["id"] == tid
    assert await c.inbox(c.Response(), specialist, db) == []
    msg = c.DirectMessage(id=uuid4(), text="ರಾಗಿ")
    saved = await c.send_direct(tid, msg, farmer, db)
    assert await c.send_direct(tid, msg, farmer, db) == saved
    assert (await c.inbox(c.Response(), specialist, db))[0]["unread"]
    assert (await c.read_thread(tid, c.Response(), -1, specialist, db))["messages"] == [saved]
    await c.acknowledge(tid, c.Receipt(version=1, opened=True), specialist, db)
    assert not (await c.inbox(c.Response(), specialist, db))[0]["unread"]
    await c.send_direct(tid, c.DirectMessage(id=uuid4(), text="Reply"), specialist, db)
    assert (await c.read_thread(tid, c.Response(), 1, farmer, db))["messages"][1]["text"] == "Reply"
    assert (await c.read_thread(tid, c.Response(), 2, farmer, db))["messages"] is None
    assert not db["active_calls"].docs
    for stranger in (user(), await expert(db)):
        with pytest.raises(HTTPException):
            await c.read_thread(tid, c.Response(), -1, stranger, db)
        with pytest.raises(HTTPException):
            await c.send_direct(tid, msg, stranger, db)
    with pytest.raises(HTTPException):
        await c.open_conversation(c.ConversationRequest(expert_id=(await expert(db, fee=50)).id), farmer, db)


@pytest.mark.asyncio
async def test_receipts_are_participant_only_and_versioned():
    db, farmer = MockDB(), user()
    specialist = await expert(db)
    tid = (await c.open_conversation(c.ConversationRequest(expert_id=specialist.id), farmer, db))["id"]
    await c.send_direct(tid, c.DirectMessage(id=uuid4(), text="Test"), farmer, db)
    with pytest.raises(HTTPException):
        await c.acknowledge(tid, c.Receipt(version=1, opened=True), user(), db)
    assert (await c.read_thread(tid, c.Response(), 1, farmer, db))["read"] == 0
    await c.acknowledge(tid, c.Receipt(version=1), specialist, db)
    data = await c.read_thread(tid, c.Response(), 1, farmer, db)
    assert data["received"] == 1 and data["read"] == 0
    await c.send_direct(tid, c.DirectMessage(id=uuid4(), text="Next"), farmer, db)
    with pytest.raises(HTTPException):
        await c.acknowledge(tid, c.Receipt(version=1, opened=True), specialist, db)
    assert (await c.inbox(c.Response(), specialist, db))[0]["unread"]


@pytest.mark.asyncio
async def test_media_is_private_and_retry_safe():
    db, farmer = MockDB(), user()
    specialist = await expert(db)
    tid = (await c.open_conversation(c.ConversationRequest(expert_id=specialist.id), farmer, db))["id"]
    class Upload:
        async def stream(self):
            yield bytes(6400)
    mid = uuid4()
    with pytest.raises(HTTPException):
        await c.upload_direct(tid, "photo", mid, Upload(), farmer, db)
    for _ in range(2):
        await c.upload_direct(tid, "voice", mid, Upload(), farmer, db)
    assert len(db["conversation_media"].docs) == 1
    assert len(db["consultation_threads"].docs[0]["messages"]) == 1
    with pytest.raises(HTTPException):
        await c.download_direct(tid, "farmer", mid, user(), db)
    response = await c.download_direct(tid, "farmer", mid, specialist, db)
    assert response.body.startswith(b"RIFF") and "no-store" in response.headers["cache-control"]


@pytest.mark.asyncio
async def test_typing_is_scoped_and_cannot_inject_messages(monkeypatch):
    import json
    db, farmer = MockDB(), user()
    specialist = await expert(db)
    tid = (await c.open_conversation(c.ConversationRequest(expert_id=specialist.id), farmer, db))["id"]
    class Socket:
        def __init__(self):
            self.sent, self.closed = [], []
            self.frames = iter([json.dumps({"type":"authenticate","token":"test"}), "typing", "forged"])
        async def accept(self): pass
        async def receive_text(self): return next(self.frames)
        async def send_json(self, data): self.sent.append(data)
        async def close(self, code=1000): self.closed.append(code)
    actor = farmer
    async def auth(*a, **kw): return actor
    monkeypatch.setattr(c, "_resolve_user_from_token", auth)
    peer, sender = Socket(), Socket()
    monkeypatch.setattr(c, "_thread_clients", {(tid, "expert"): {peer}})
    await c.message_events(sender, tid, db)
    assert sender.closed == [4400] and peer.sent == [{"type":"changed"}, {"type":"typing"}, {"type":"changed"}]
    assert (tid, "farmer") not in c._thread_clients
    actor = user()
    denied = Socket()
    await c.message_events(denied, tid, db)
    assert denied.closed == [4403] and len(peer.sent) == 3


@pytest.mark.asyncio
async def test_advanced_chat_preserves_privacy_and_sender_ownership():
    db, farmer = MockDB(), user()
    specialist = await expert(db)
    tid = (await c.open_conversation(c.ConversationRequest(expert_id=specialist.id), farmer, db))["id"]
    msg = await c.send_direct(tid, c.DirectMessage(id=uuid4(), text="Ragi"), farmer, db)

    async def act(actor, action, **params):
        return await c.change_message(tid, c.MessageAction(message_id=msg["id"], action=action, **params), actor, db)

    for actor, action in ((user(), "save"), (specialist, "edit"), (specialist, "delete")):
        with pytest.raises(HTTPException):
            await act(actor, action, text="No")
    await act(specialist, "save")
    await act(specialist, "react", reaction="👍")
    assert (await c.read_thread(tid, c.Response(), -1, specialist, db))["saved"] == [msg["id"]]
    assert not (await c.read_thread(tid, c.Response(), -1, farmer, db))["saved"]
    await act(farmer, "edit", text="Finger millet")
    info = (await c.inbox(c.Response(), specialist, db))[0]
    assert info["preview"] == "Finger millet" and info["unread_count"] == 1
    reply = await c.send_direct(tid, c.DirectMessage(id=uuid4(), text="Hello", reply_to=msg["id"]), specialist, db)
    assert reply["reply_to"] == msg["id"]
    await act(farmer, "delete")
    data = await c.read_thread(tid, c.Response(), -1, specialist, db)
    assert data["messages"][0]["kind"] == "deleted"
    assert "Finger millet" not in str(data)
    with pytest.raises(HTTPException):
        await c.send_direct(tid, c.DirectMessage(id=uuid4(), text="Hello", reply_to=msg["id"]), specialist, db)


@pytest.mark.asyncio
async def test_record_picker_never_shares_by_opening_or_lists_another_farm():
    db, farmer = MockDB(), user()
    specialist = await expert(db)
    tid = (await c.open_conversation(c.ConversationRequest(expert_id=specialist.id), farmer, db))["id"]
    for uid, crop in [(farmer.id,"Ragi"),(user().id,"Private")]:
        await db["disease_reports"].insert_one({"crop_name":crop,"user_id":uid,"image_url":"secret"})
    await db["prescriptions"].insert_one({"farmer_id":farmer.id,"expert_id":"different","notes":"Private"})
    options = await c.share_options(tid, c.Response(), farmer, db)
    assert [item["text"] for item in options] == ["Ragi"]
    assert not await c.share_options(tid, c.Response(), specialist, db)
    assert not db["consultation_threads"].docs[0]["messages"]
    with pytest.raises(HTTPException):
        await c.share_options(tid, c.Response(), user(), db)


@pytest.mark.asyncio
async def test_pdf_is_download_only_and_removed_from_chat_on_delete():
    db, farmer = MockDB(), user()
    specialist = await expert(db)
    tid = (await c.open_conversation(c.ConversationRequest(expert_id=specialist.id), farmer, db))["id"]
    with pytest.raises(HTTPException):
        c.media.clean_media("pdf", b"not a pdf")
    class Upload:
        async def stream(self):
            yield b"%PDF-1.7\n%%EOF"
    mid = uuid4()
    msg = await c.upload_direct(tid,"pdf",mid,Upload(),farmer,db)
    response = await c.download_direct(tid,"farmer",mid,specialist,db)
    assert response.headers["content-disposition"].startswith("attachment;")
    await c.change_message(tid,c.MessageAction(message_id=msg["id"],action="delete"),farmer,db)
    with pytest.raises(HTTPException):
        await c.download_direct(tid,"farmer",mid,specialist,db)

@pytest.mark.asyncio
async def test_public_expertise_and_private_fields():
    db = MockDB()
    e = await expert(db, language="ಕನ್ನಡ")
    await expert(db, verified=False)
    db["users"].docs[0]["expert_profile"]["documents"] = ["private-certificate"]
    await c.update_expert_availability(c.ExpertAvailabilityUpdate(
        public_qualifications="MSc Agronomy", crops=["Rice"], specializations=["Blast"],
        experience_years=6, bio="Private contact"), e, db)
    result = await c.get_experts(db)
    assert len(result) == 1
    row = c.ExpertResponse(**result[0])
    assert row.public_qualifications == "MSc Agronomy" and row.experience_years == 6
    assert "kannada" in row.language_keys and "ಭತ್ತ" in row.match_groups["rice"]
    assert "Private contact" not in str(result) and "private-certificate" not in str(result)
    assert (await c.get_expert_overview(e,db)).public_qualifications == row.public_qualifications
    with pytest.raises(ValueError):
        c.ExpertAvailabilityUpdate(public_qualifications="x"*201)
    with pytest.raises(HTTPException):
        await c.update_expert_availability(c.ExpertAvailabilityUpdate(), user(), db)

@pytest.mark.asyncio
@pytest.mark.parametrize("topic", ["rice blast", "ಭತ್ತ blast", "धान ब्लास्ट"])
async def test_free_matching_and_invitation_time(topic):
    db = MockDB()
    f = user()
    await expert(db, uid="a", crops=["rice"])
    target = await expert(db, uid="z", crops=["Paddy", "Blast"])
    await expert(db, uid="b", crops=["Rice", "Blast"], fee=90)
    await expert(db, uid="c", crops=["Rice", "Blast"], language="Hindi")
    call = await c.initiate_call(c.CallRequest(expert_id="auto", preferred_language="kn",
        call_type="audio", crop_issue=topic, max_fee=0), f, db)
    assert call["invited_expert_id"] == target.id and call["fee_quote"] == 0
    assert call["queue_total"] == 2 and call["queue_position"] == 1
    status = await c.get_call_status(call["call_id"], f, db)
    seconds = (status["invitation_expires_at"] - status["server_time"]).total_seconds()
    assert 0 < seconds <= status["invite_seconds"] == c.INVITE_TIMEOUT_SECONDS
    assert "expert_queue" not in status

async def treatment_case():
    db, farmer = MockDB(), user()
    assigned = await expert(db)
    cid = (await c.initiate_call(c.CallRequest(expert_id=assigned.id), farmer, db))["call_id"]
    await c.accept_call(cid, assigned, db)
    await c.issue_prescription(c.PrescriptionRequest(call_id=cid, farmer_id=farmer.id, diagnosis="Leaf spots",
        notes="Check for changes", follow_up_at=datetime.now(timezone.utc)+timedelta(hours=2)),assigned,db)
    return db, farmer, assigned, cid

class UpdateBody:
    def __init__(self, **fields):
        self.fields = {"request_id":str(uuid4()), "condition":"improving", "share_with_expert":True, **fields}

    async def stream(self):
        import json
        yield json.dumps(self.fields).encode()


@pytest.mark.asyncio
async def test_recovery_consent_isolation_retries_and_review():
    import base64, io
    from PIL import Image
    db, farmer, assigned, cid = await treatment_case()
    stranger, other = user(), await expert(db)
    for invalid in [UpdateBody(share_with_expert=False), UpdateBody(share_with_expert=1),
                    UpdateBody(photo="not-a-photo"), UpdateBody(condition="unknown")]:
        with pytest.raises(HTTPException) as err:
            await c.add_progress(cid,invalid,farmer,db)
        assert err.value.status_code == 422
    scan = await db["disease_reports"].insert_one({"user_id":farmer.id,"crop_name":"Ragi",
        "disease_name":"Blast","image_url":"not public","notes":"secret"})
    scan_id = str(scan.inserted_id)
    assert not await c.recovery_scans(c.Response(),stranger,db)
    bad = await db["disease_reports"].insert_one({"user_id":stranger.id,"crop_name":"Rice"})
    with pytest.raises(HTTPException):
        await c.add_progress(cid,UpdateBody(scan_id=str(bad.inserted_id)),farmer,db)
    photo = io.BytesIO()
    Image.new('RGB',(5,5),'green').save(photo,format='JPEG')
    body = UpdateBody(photo=base64.b64encode(photo.getvalue()).decode(),scan_id=scan_id)
    with pytest.raises(HTTPException):
        await c.add_progress(cid,body,stranger,db)
    for _ in range(2):
        result = await c.add_progress(cid,body,farmer,db)
        assert len(result["progress"]) == 1
        assert "secret" not in str(result) and "not public" not in str(result)
    assert len(db["conversation_media"].docs)==1
    mid = body.fields["request_id"]
    for denied in [other,stranger]:
        with pytest.raises(HTTPException):
            await c.progress_photo(cid,mid,denied,db)
    for allowed in [assigned,farmer]:
        image = await c.progress_photo(cid,mid,allowed,db)
        assert image.media_type=="image/jpeg" and "no-store" in image.headers["cache-control"]
    assert not await c.expert_followups(c.Response(),other,db)
    assert (await c.expert_followups(c.Response(),assigned,db))[0]["needs_review"]
    with pytest.raises(HTTPException):
        await c.acknowledge_progress(cid,1,other,db)
    await c.add_progress(cid,UpdateBody(),farmer,db)
    with pytest.raises(HTTPException):
        await c.acknowledge_progress(cid,1,assigned,db)
    await c.acknowledge_progress(cid,2,assigned,db)
    assert not (await c.get_prescriptions(farmer,db))[0]["needs_review"]
    db["conversation_media"].docs[0]["expires"]=datetime.now(timezone.utc)-timedelta(minutes=1)
    with pytest.raises(HTTPException):
        await c.progress_photo(cid,mid,assigned,db)


@pytest.mark.asyncio
async def test_followup_reminder_only_once_when_due(monkeypatch):
    from app.services import notification_service as service
    db,farmer,assigned,cid = await treatment_case()
    sent=[]
    async def capture(db,uid,**kwargs):
        sent.append((uid,kwargs))
        return {"id":"notice"}
    monkeypatch.setattr(service,"send_notification",capture)
    now=datetime.now(timezone.utc)
    assert await service.send_due_followups(db,now)==0
    assert await service.send_due_followups(db,now+timedelta(hours=3))==1
    assert await service.send_due_followups(db,now+timedelta(hours=4))==0
    assert sent[0][0]==farmer.id and sent[0][1]["channels"]==["in_app","push"]
    assert "Leaf spots" not in str(sent)

@pytest.mark.asyncio
async def test_history_only_offers_review_for_completed_case():
    db,farmer,assigned,cid = await treatment_case()
    async def history():
        return (await c.get_farmer_consultation_history(farmer,db))["calls"][0]
    assert not (await history())["can_review"]
    await db["active_calls"].update_one({"_id":ObjectId(cid)},{"$set":{"status":"completed"}})
    assert (await history())["can_review"]
    await c.submit_review(cid,c.ReviewRequest(rating=4),farmer,db)
    assert not (await history())["can_review"] and (await history())["rating"]==4
    assert (await c.get_expert_reviews(assigned,db))[0]["verified_consultation"]
