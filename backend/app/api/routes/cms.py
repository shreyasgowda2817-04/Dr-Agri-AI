import re
import uuid
from fastapi import APIRouter, Depends, HTTPException, Query
from typing import List, Optional
from pydantic import BaseModel, Field
from datetime import datetime, timezone
from app.core.database import get_mongo_db
from app.api.dependencies import get_current_user, get_current_admin
from app.models.user import UserResponse
from app.models.mongo_models import MongoArticle

router = APIRouter()

VALID_REVIEW_STATUSES = {
    "Draft",
    "Agricultural verification",
    "Editorial review",
    "Approved",
    "Published",
    "Updated",
    "Archived",
}


def _slugify(text: str) -> str:
    clean = re.sub(r"[^a-z0-9]+", "-", (text or "").strip().lower()).strip("-")
    return clean[:90] or f"article-{str(uuid.uuid4())[:8]}"


class ArticleCreate(BaseModel):
    title: str
    content: str
    article_type: str = "News"
    is_published: bool = False
    image_url: Optional[str] = None
    tags: List[str] = []
    slug: Optional[str] = None
    language: str = "en"
    translation_group: Optional[str] = None
    meta_title: Optional[str] = None
    meta_description: Optional[str] = None
    canonical_url: Optional[str] = None
    og_image_url: Optional[str] = None
    alt_text: Optional[str] = None
    crop_name: Optional[str] = None
    disease_name: Optional[str] = None
    symptoms: Optional[str] = None
    causes: Optional[str] = None
    preventive_info: Optional[str] = None
    expert_guidance: Optional[str] = None
    reference_urls: List[str] = []
    related_slugs: List[str] = []
    author_name: Optional[str] = None
    reviewer_name: Optional[str] = None
    review_status: Optional[str] = None
    indexing_status: Optional[str] = None


class ArticleUpdate(BaseModel):
    title: Optional[str] = None
    content: Optional[str] = None
    article_type: Optional[str] = None
    is_published: Optional[bool] = None
    image_url: Optional[str] = None
    tags: Optional[List[str]] = None
    slug: Optional[str] = None
    language: Optional[str] = None
    translation_group: Optional[str] = None
    meta_title: Optional[str] = None
    meta_description: Optional[str] = None
    canonical_url: Optional[str] = None
    og_image_url: Optional[str] = None
    alt_text: Optional[str] = None
    crop_name: Optional[str] = None
    disease_name: Optional[str] = None
    symptoms: Optional[str] = None
    causes: Optional[str] = None
    preventive_info: Optional[str] = None
    expert_guidance: Optional[str] = None
    reference_urls: Optional[List[str]] = None
    related_slugs: Optional[List[str]] = None
    author_name: Optional[str] = None
    reviewer_name: Optional[str] = None
    review_status: Optional[str] = None
    indexing_status: Optional[str] = None


@router.get("/articles", response_model=List[dict])
async def get_published_articles(
    language: Optional[str] = Query(default=None),
    article_type: Optional[str] = Query(default=None),
    db = Depends(get_mongo_db)
):
    """Get all published articles for farmers/public."""
    query = {"is_published": True, "review_status": {"$ne": "Archived"}}
    if language and language.strip().lower() in {"en", "kn", "hi"}:
        query["language"] = language.strip().lower()
    if article_type and article_type.strip():
        query["article_type"] = article_type.strip()
    articles = await db["articles"].find(query).sort("created_at", -1).to_list(100)
    for a in articles:
        a["_id"] = str(a["_id"])
    return articles


@router.get("/articles/by-slug/{slug}", response_model=dict)
async def get_published_article_by_slug(
    slug: str,
    language: Optional[str] = Query(default=None),
    db = Depends(get_mongo_db),
):
    """Public SEO lookup by clean URL slug. Never returns drafts or unverified archived items."""
    clean_slug = _slugify(slug)
    query = {"slug": clean_slug, "is_published": True, "review_status": {"$ne": "Archived"}}
    if language and language.strip().lower() in {"en", "kn", "hi"}:
        lang_doc = await db["articles"].find_one({**query, "language": language.strip().lower()})
        if lang_doc:
            lang_doc["_id"] = str(lang_doc["_id"])
            return lang_doc
    article = await db["articles"].find_one(query)
    if not article:
        raise HTTPException(status_code=404, detail="Published article not found")
    article["_id"] = str(article["_id"])
    return article


@router.get("/articles/seo-feed", response_model=List[dict])
async def get_published_seo_feed(db = Depends(get_mongo_db)):
    """Lightweight feed of published, indexable slugs and timestamps for sitemap generation."""
    query = {
        "is_published": True,
        "review_status": {"$ne": "Archived"},
        "indexing_status": {"$ne": "noindex"},
        "slug": {"$exists": True, "$ne": None},
    }
    docs = await db["articles"].find(query).sort("updated_at", -1).to_list(500)
    out = []
    for doc in docs:
        slug_val = doc.get("slug")
        if not slug_val:
            continue
        out.append({
            "slug": slug_val,
            "language": doc.get("language") or "en",
            "article_type": doc.get("article_type") or "Guide",
            "updated_at": (doc.get("updated_at") or doc.get("created_at")),
        })
    return out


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
    """Admin creates a new article with SEO metadata and editorial status."""
    data = article.model_dump()
    data["slug"] = _slugify(data.get("slug") or data["title"])
    data["language"] = (data.get("language") or "en").strip().lower()
    if data["language"] not in {"en", "kn", "hi"}:
        data["language"] = "en"

    status_val = data.get("review_status")
    if status_val not in VALID_REVIEW_STATUSES:
        status_val = "Published" if data.get("is_published") else "Draft"
    data["review_status"] = status_val

    if not data.get("indexing_status"):
        data["indexing_status"] = "index" if data.get("is_published") and status_val in {"Published", "Updated", "Approved"} else "noindex"

    published_at = datetime.now(timezone.utc) if data.get("is_published") else None

    new_article = MongoArticle(
        **data,
        author_id=str(current_admin.id),
        published_at=published_at,
    )
    art_dict = new_article.model_dump()
    await db["articles"].insert_one(art_dict)
    try:
        from app.api.routes.admin import record_admin_audit
        await record_admin_audit(
            db,
            current_admin,
            "CREATE_ARTICLE",
            "article",
            art_dict["id"],
            {"title": article.title, "slug": data["slug"], "review_status": status_val},
        )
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
    """Admin updates an article and preserves editorial SEO transitions."""
    existing = await db["articles"].find_one({"id": article_id})
    if not existing:
        raise HTTPException(status_code=404, detail="Article not found")

    update_data = article_update.model_dump(exclude_unset=True)
    if "slug" in update_data and update_data["slug"]:
        update_data["slug"] = _slugify(update_data["slug"])
    if "language" in update_data and update_data["language"]:
        lang_val = update_data["language"].strip().lower()
        update_data["language"] = lang_val if lang_val in {"en", "kn", "hi"} else "en"
    if "review_status" in update_data and update_data["review_status"] not in VALID_REVIEW_STATUSES:
        update_data["review_status"] = existing.get("review_status") or "Draft"

    will_publish = update_data.get("is_published", existing.get("is_published", False))
    if will_publish and not existing.get("published_at"):
        update_data["published_at"] = datetime.now(timezone.utc)
    if will_publish and "review_status" not in update_data and existing.get("review_status") == "Draft":
        update_data["review_status"] = "Published"
    if not will_publish and "indexing_status" not in update_data:
        update_data["indexing_status"] = "noindex"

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
