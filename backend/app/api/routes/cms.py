import uuid
from fastapi import APIRouter, Depends, HTTPException
from typing import List, Optional
from pydantic import BaseModel, Field
from datetime import datetime, timezone
from app.core.database import get_mongo_db
from app.api.dependencies import get_current_user, get_current_admin
from app.models.user import UserResponse
from app.models.mongo_models import MongoArticle

router = APIRouter()

class ArticleCreate(BaseModel):
    title: str
    content: str
    article_type: str = "News"
    is_published: bool = False
    image_url: Optional[str] = None
    tags: List[str] = []

class ArticleUpdate(BaseModel):
    title: Optional[str] = None
    content: Optional[str] = None
    article_type: Optional[str] = None
    is_published: Optional[bool] = None
    image_url: Optional[str] = None
    tags: Optional[List[str]] = None

@router.get("/articles", response_model=List[dict])
async def get_published_articles(
    db = Depends(get_mongo_db)
):
    """Get all published articles for farmers/public."""
    articles = await db["articles"].find({"is_published": True}).sort("created_at", -1).to_list(100)
    for a in articles:
        a["_id"] = str(a["_id"])
    return articles

@router.get("/articles/all", response_model=List[dict])
async def get_all_articles(
    current_admin: UserResponse = Depends(get_current_admin),
    db = Depends(get_mongo_db)
):
    """Get all articles including drafts (Admin only)."""
    articles = await db["articles"].find().sort("created_at", -1).to_list(100)
    for a in articles:
        a["_id"] = str(a["_id"])
    return articles

@router.post("/articles", response_model=dict)
async def create_article(
    article: ArticleCreate,
    current_admin: UserResponse = Depends(get_current_admin),
    db = Depends(get_mongo_db)
):
    """Admin creates a new article."""
    new_article = MongoArticle(
        **article.model_dump(),
        author_id=str(current_admin.id)
    )
    art_dict = new_article.model_dump()
    await db["articles"].insert_one(art_dict)
    try:
        from app.api.routes.admin import record_admin_audit
        await record_admin_audit(db, current_admin, "CREATE_ARTICLE", "article", art_dict["id"], {"title": article.title})
    except Exception:
        pass
    art_dict["_id"] = str(art_dict.pop("_id", None))
    return art_dict

@router.put("/articles/{article_id}", response_model=dict)
async def update_article(
    article_id: str,
    article_update: ArticleUpdate,
    current_admin: UserResponse = Depends(get_current_admin),
    db = Depends(get_mongo_db)
):
    """Admin updates an article."""
    existing = await db["articles"].find_one({"id": article_id})
    if not existing:
        raise HTTPException(status_code=404, detail="Article not found")

    update_data = article_update.model_dump(exclude_unset=True)
    update_data["updated_at"] = datetime.now(timezone.utc)
    
    if update_data:
        await db["articles"].update_one(
            {"id": article_id},
            {"$set": update_data}
        )
        try:
            from app.api.routes.admin import record_admin_audit
            await record_admin_audit(db, current_admin, "UPDATE_ARTICLE", "article", article_id, {"fields": sorted(update_data.keys())})
        except Exception:
            pass

    updated = await db["articles"].find_one({"id": article_id})
    updated["_id"] = str(updated["_id"])
    return updated

@router.delete("/articles/{article_id}")
async def delete_article(
    article_id: str,
    current_admin: UserResponse = Depends(get_current_admin),
    db = Depends(get_mongo_db)
):
    """Admin deletes an article."""
    result = await db["articles"].delete_one({"id": article_id})
    if result.deleted_count == 0:
        raise HTTPException(status_code=404, detail="Article not found")
    try:
        from app.api.routes.admin import record_admin_audit
        await record_admin_audit(db, current_admin, "DELETE_ARTICLE", "article", article_id)
    except Exception:
        pass
    return {"message": "Article deleted successfully"}


# ── Farmer & Agronomist Community Discussion Hub ─────────────────────────────

class CommunityPostCreate(BaseModel):
    title: str = Field(..., min_length=3, max_length=160)
    content: str = Field(..., min_length=5, max_length=2000)
    crop_tag: Optional[str] = Field(default=None, max_length=60)


class CommunityReplyCreate(BaseModel):
    message: str = Field(..., min_length=2, max_length=1200)


@router.get("/community")
async def list_community_posts(
    crop_tag: Optional[str] = None,
    current_user: UserResponse = Depends(get_current_user),
    db=Depends(get_mongo_db),
):
    """Lists real community questions and field notes posted by farmers and experts."""
    query = {}
    if isinstance(crop_tag, str) and crop_tag.strip():
        query["crop_tag"] = {"$regex": crop_tag.strip(), "$options": "i"}
    posts = await db["community_posts"].find(query).sort("created_at", -1).limit(50).to_list(length=50)
    for p in posts:
        if "_id" in p:
            p["_id"] = str(p["_id"])
    return posts


@router.post("/community", status_code=201)
async def create_community_post(
    payload: CommunityPostCreate,
    current_user: UserResponse = Depends(get_current_user),
    db=Depends(get_mongo_db),
):
    """Publishes a farmer or verified agronomist discussion post."""
    role_val = str(current_user.role.value if hasattr(current_user.role, "value") else current_user.role)
    doc = {
        "id": str(uuid.uuid4()),
        "user_id": str(current_user.id),
        "author_name": current_user.name or "Community Member",
        "author_role": role_val,
        "title": payload.title.strip(),
        "content": payload.content.strip(),
        "crop_tag": payload.crop_tag.strip() if payload.crop_tag else None,
        "replies": [],
        "created_at": datetime.now(timezone.utc).isoformat(),
    }
    await db["community_posts"].insert_one(doc)
    doc.pop("_id", None)
    return doc


@router.post("/community/{post_id}/replies")
async def add_community_reply(
    post_id: str,
    payload: CommunityReplyCreate,
    current_user: UserResponse = Depends(get_current_user),
    db=Depends(get_mongo_db),
):
    """Appends a reply from a farmer or verified expert to a community discussion."""
    existing = await db["community_posts"].find_one({"id": post_id})
    if not existing:
        raise HTTPException(status_code=404, detail="Discussion post not found")
    role_val = str(current_user.role.value if hasattr(current_user.role, "value") else current_user.role)
    reply = {
        "id": str(uuid.uuid4()),
        "user_id": str(current_user.id),
        "author_name": current_user.name or "Community Member",
        "author_role": role_val,
        "message": payload.message.strip(),
        "created_at": datetime.now(timezone.utc).isoformat(),
    }
    await db["community_posts"].update_one({"id": post_id}, {"$push": {"replies": reply}})
    return reply
