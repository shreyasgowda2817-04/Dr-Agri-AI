from datetime import datetime, timezone
from types import SimpleNamespace
from unittest.mock import AsyncMock

import pytest
from fastapi.testclient import TestClient

from app.api.dependencies import get_current_admin
from app.core.database import get_mongo_db
from app.main import app
from app.models.user import UserResponse, UserRole


class InMemoryCursor:
    def __init__(self, docs):
        self._docs = list(docs)

    def sort(self, key, direction=-1):
        reverse = direction < 0
        self._docs.sort(key=lambda d: str(d.get(key) or ""), reverse=reverse)
        return self

    async def to_list(self, length=100):
        return [dict(d, _id=d.get("_id", d.get("id"))) for d in self._docs[:length]]


class InMemoryCollection:
    def __init__(self):
        self.docs = []

    async def insert_one(self, doc):
        copy = dict(doc)
        copy.setdefault("_id", copy.get("id", str(len(self.docs) + 1)))
        self.docs.append(copy)
        return SimpleNamespace(inserted_id=copy["_id"])

    def _matches(self, doc, query):
        for k, v in (query or {}).items():
            if isinstance(v, dict):
                if "$ne" in v and doc.get(k) == v["$ne"]:
                    return False
                if "$exists" in v:
                    has_key = k in doc and doc[k] is not None
                    if bool(v["$exists"]) != has_key:
                        return False
            else:
                if doc.get(k) != v:
                    return False
        return True

    def find(self, query=None):
        matched = [d for d in self.docs if self._matches(d, query or {})]
        return InMemoryCursor(matched)

    async def find_one(self, query):
        for d in self.docs:
            if self._matches(d, query):
                return dict(d, _id=d.get("_id", d.get("id")))
        return None

    async def update_one(self, query, update):
        for d in self.docs:
            if self._matches(d, query):
                if "$set" in update:
                    d.update(update["$set"])
                return SimpleNamespace(matched_count=1, modified_count=1)
        return SimpleNamespace(matched_count=0, modified_count=0)

    async def delete_one(self, query):
        for idx, d in enumerate(self.docs):
            if self._matches(d, query):
                self.docs.pop(idx)
                return SimpleNamespace(deleted_count=1)
        return SimpleNamespace(deleted_count=0)


class InMemoryDB(dict):
    def __missing__(self, key):
        col = InMemoryCollection()
        self[key] = col
        return col


def _admin_user():
    return UserResponse(
        id="admin-1",
        name="SEO Admin",
        email="admin@dragri.ai",
        role=UserRole.ADMIN,
        is_active=True,
    )


def test_cms_seo_fields_draft_exclusion_and_backward_compatibility():
    db = InMemoryDB()
    app.dependency_overrides[get_mongo_db] = lambda: db
    app.dependency_overrides[get_current_admin] = _admin_user

    try:
        client = TestClient(app)

        # 1. Backward compatible creation (minimal original fields only)
        r_min = client.post(
            "/api/v1/cms/articles",
            json={
                "title": "PM Kisan Scheme Update",
                "content": "Annual income support details for farmers.",
                "article_type": "Scheme",
                "is_published": True,
                "tags": ["pm-kisan", "2026"],
            },
        )
        assert r_min.status_code == 200
        min_doc = r_min.json()
        assert min_doc["slug"] == "pm-kisan-scheme-update"
        assert min_doc["review_status"] == "Published"
        assert min_doc["indexing_status"] == "index"

        # 2. Create an unverified Draft article -> MUST NOT be publicly exposed by slug
        r_draft = client.post(
            "/api/v1/cms/articles",
            json={
                "title": "Unverified Draft Blight Note",
                "slug": "unverified-draft-blight-note",
                "content": "Pending agricultural scientist review.",
                "article_type": "Guide",
                "is_published": False,
                "language": "kn",
                "crop_name": "Tomato",
                "review_status": "Agricultural verification",
            },
        )
        assert r_draft.status_code == 200
        assert r_draft.json()["indexing_status"] == "noindex"

        r_public_draft = client.get("/api/v1/cms/articles/by-slug/unverified-draft-blight-note")
        assert r_public_draft.status_code == 404

        # 3. Create published multilingual crop guide with full SEO metadata
        r_pub = client.post(
            "/api/v1/cms/articles",
            json={
                "title": "Ragi Neck Blast Prevention",
                "slug": "ragi-neck-blast-prevention",
                "content": "Select blast-tolerant Ragi varieties from UAS Bengaluru.",
                "article_type": "Guide",
                "is_published": True,
                "language": "en",
                "meta_title": "Ragi Neck Blast Prevention | Dr Agri AI",
                "meta_description": "Verified Ragi Blast symptoms and cultural prevention for Karnataka growers.",
                "crop_name": "Ragi",
                "reference_urls": ["https://uasbangalore.edu.in"],
                "reviewer_name": "Dr Agri AI Agronomy Desk",
                "review_status": "Published",
                "indexing_status": "index",
            },
        )
        assert r_pub.status_code == 200

        r_get_slug = client.get("/api/v1/cms/articles/by-slug/ragi-neck-blast-prevention")
        assert r_get_slug.status_code == 200
        fetched = r_get_slug.json()
        assert fetched["crop_name"] == "Ragi"
        assert fetched["reference_urls"] == ["https://uasbangalore.edu.in"]

        # 4. SEO sitemap feed excludes drafts and includes published guides
        r_feed = client.get("/api/v1/cms/articles/seo-feed")
        assert r_feed.status_code == 200
        slugs = [x["slug"] for x in r_feed.json()]
        assert "ragi-neck-blast-prevention" in slugs
        assert "unverified-draft-blight-note" not in slugs

        # 5. Archive article -> removes from public by-slug lookup & sets noindex on unpublish
        art_id = fetched["id"]
        r_arch = client.put(
            f"/api/v1/cms/articles/{art_id}",
            json={"is_published": False, "review_status": "Archived"},
        )
        assert r_arch.status_code == 200
        assert r_arch.json()["indexing_status"] == "noindex"
        assert client.get("/api/v1/cms/articles/by-slug/ragi-neck-blast-prevention").status_code == 404

        # 6. Verify security & X-Robots-Tag noindex header on API responses
        assert r_feed.headers.get("X-Robots-Tag") == "noindex, nofollow"
    finally:
        app.dependency_overrides.clear()
