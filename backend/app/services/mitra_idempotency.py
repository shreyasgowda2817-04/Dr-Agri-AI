"""Safe replay of confirmed create requests; no automatic replay of writes."""
import hashlib
import json
from fastapi import HTTPException
from app.services.mitra_runtime import DuplicateKeyError


def identity(uid, key, collection):
    if not key:
        return None
    if len(key) > 128 or not key.strip():
        raise HTTPException(422, "Invalid idempotency key.")
    return "mitra:" + hashlib.sha256(f"{collection}:{uid}:{key}".encode()).hexdigest()


def fingerprint(payload):
    # Exclude server-generated IDs and omitted implicit dates.
    value = payload.model_dump(mode="json", exclude_unset=True, exclude={"id", "user_id", "idempotency_key"})
    return hashlib.sha256(json.dumps(value, sort_keys=True, separators=(",", ":")).encode()).hexdigest()


async def previous(db, table, uid, key, payload):
    doc_id = identity(uid, key, table)
    if not doc_id:
        return None
    row = await db[table].find_one({"_id": doc_id, "user_id": uid})
    if row and row.get("request_fingerprint") != fingerprint(payload):
        raise HTTPException(409, "This request key was already used for different details.")
    return row


async def create(db, table, uid, key, payload, doc):
    doc_id = identity(uid, key, table)
    if not doc_id:
        await db[table].insert_one(doc)
        return doc, True
    doc.update(_id=doc_id, idempotency_key=key, request_fingerprint=fingerprint(payload))
    try:
        await db[table].insert_one(doc)
        return doc, True
    except DuplicateKeyError:
        row = await previous(db, table, uid, key, payload)
        if row is None:
            raise
        return row, False
