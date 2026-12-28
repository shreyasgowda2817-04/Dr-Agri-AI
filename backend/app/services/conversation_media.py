"""Private consultation attachments and message history. No public asset URLs."""
import asyncio
import io
import wave
from datetime import datetime, timedelta, timezone

from fastapi import HTTPException
from PIL import Image
from pymongo.errors import DuplicateKeyError


MAX_BYTES = 640000
MAX_MEDIA = 12
RETENTION = timedelta(days=30)
_slots = asyncio.Semaphore(3)
_index_lock = asyncio.Lock()
_indexed = None


async def ensure_indexes(db):
    global _indexed
    if _indexed is db:
        return
    async with _index_lock:
        if _indexed is db:
            return
        try:
            await _indexes(db)
        except Exception as exc:
            raise HTTPException(503, "Chat storage is temporarily unavailable") from exc
        _indexed = db


async def _indexes(db):
    collection = db["conversation_media"]
    await collection.create_index([("expires", 1)], name="chat_expiry", expireAfterSeconds=0)
    await collection.create_index([("call", 1), ("slot", 1)],
                                  name="chat_limit", unique=True)


def clean_media(kind, data):
    if not data or len(data) > MAX_BYTES:
        raise HTTPException(413, "Empty or oversized attachment")
    if kind == "pdf":
        # Download only. Never execute, render or trust client-provided MIME types.
        if not data.startswith(b"%PDF-") or not data.rstrip().endswith(b"%%EOF"):
            raise HTTPException(422, "Invalid PDF")
        return data
    if kind == "voice":
        # The client converts microphone recordings to mono 16-bit, 16 kHz PCM.
        if len(data) % 2 or len(data) < 3200:
            raise HTTPException(422, "Invalid voice note")
        output = io.BytesIO()
        with wave.open(output, "wb") as audio:
            audio.setparams((1, 2, 16000, 0, "NONE", ""))
            audio.writeframes(data)
        return output.getvalue()
    if kind != "photo":
        raise HTTPException(415, "Unsupported attachment")
    try:
        with Image.open(io.BytesIO(data), formats=["JPEG"]) as image:
            if max(image.size) > 1600:
                raise HTTPException(413, "Photo is too large")
            output = io.BytesIO()
            pixels = image.convert("RGB")
            pixels.info.clear()
            pixels.save(output, format="JPEG", quality=82)
            if output.tell() > MAX_BYTES:
                raise HTTPException(413, "Choose a smaller photo")
            return output.getvalue()
    except (OSError, ValueError, Image.DecompressionBombError):
        raise HTTPException(422, "Invalid crop photo")


async def prepare_image(raw):
    async with _slots:
        return await asyncio.to_thread(clean_media, "photo", raw)


async def read_media(request, kind):
    async with _slots:
        body = bytearray()
        async for chunk in request.stream():
            if len(body) + len(chunk) > MAX_BYTES:
                raise HTTPException(413, "Attachment too large")
            body.extend(chunk)
        return await asyncio.to_thread(clean_media, kind, bytes(body))


async def store(db, row, role, mid, kind, body):
    await ensure_indexes(db)
    collection = db["conversation_media"]
    tid = str(row["_id"])
    key = f"{tid}:{role}:{mid}"
    existing = await collection.find_one({"_id": key})
    if existing:
        if existing["kind"] != kind or existing["body"] != body:
            raise HTTPException(409, "Attachment ID already used")
        return
    for slot in range(MAX_MEDIA):
        try:
            await collection.insert_one({"_id": key, "call": tid, "slot": slot, "body": body,
                                         "kind": kind, "expires": datetime.now(timezone.utc) + RETENTION})
            return
        except DuplicateKeyError:
            continue
    raise HTTPException(429, "Attachment limit reached")
