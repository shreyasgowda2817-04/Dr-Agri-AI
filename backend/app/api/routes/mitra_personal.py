"""Private Mitra memory controls and explicit action confirmation."""
import asyncio
import uuid
from fastapi import APIRouter, Depends, HTTPException, Request, Response
from app.api.dependencies import get_current_user, require_non_guest
from app.core.database import get_mongo_db
from app.core.rate_limit import limiter
from app.services import mitra_personal as service

router = APIRouter()


def no_store(response):
    response.headers["Cache-Control"] = "private, no-store"


@router.get("/memory")
@limiter.limit("20/minute")
async def memory_view(request: Request, response: Response, user=Depends(get_current_user), db=Depends(get_mongo_db)):
    require_non_guest(user)
    no_store(response)
    return await asyncio.wait_for(service.settings_view(db, str(user.id)), 5)


@router.put("/memory")
@limiter.limit("10/minute")
async def memory_save(request: Request, response: Response, body: service.MemoryChoice, user=Depends(get_current_user), db=Depends(get_mongo_db)):
    require_non_guest(user)
    no_store(response)
    return await asyncio.wait_for(service.save(db, str(user.id), body), 5)


@router.delete("/memory")
@limiter.limit("10/minute")
async def memory_delete(request: Request, response: Response, user=Depends(get_current_user), db=Depends(get_mongo_db)):
    require_non_guest(user)
    no_store(response)
    return await asyncio.wait_for(service.forget(db, str(user.id)), 5)


@router.post("/plans/{plan_id}/confirm")
@limiter.limit("6/minute")
async def confirm_plan(request: Request, response: Response, plan_id: uuid.UUID, body: service.Confirmation, user=Depends(get_current_user), db=Depends(get_mongo_db)):
    require_non_guest(user)
    no_store(response)
    if not body.confirmed:
        raise HTTPException(400, "Review and confirm the plan.")
    from app.api.routes.calendar import CropTaskCreate, create_task

    async def write(plan, step):
        payload = CropTaskCreate(
            crop_id=plan["crop_id"], farm_id=plan["farm_id"],
            title=step["title"], task_type="Inspection",
            scheduled_date=service.utc(step["scheduled_date"]),
            priority="normal", recurrence="none", idempotency_key=step["key"],
        )
        return await create_task(payload, user, db)

    return await service.confirm(db, user, plan_id, write)
