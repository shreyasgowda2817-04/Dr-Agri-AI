from types import SimpleNamespace
from unittest.mock import AsyncMock

import pytest
from fastapi import HTTPException
from pymongo.errors import DuplicateKeyError

from app.api.routes import admin


@pytest.mark.asyncio
@pytest.mark.parametrize("scenario", ["taken", "race", "unchanged", "new", "other_index", "deleted"])
async def test_admin_expert_email(monkeypatch, scenario):
    audit = AsyncMock()
    monkeypatch.setattr(admin, "record_admin_audit", audit)
    expert = {"id": "expert", "_id": "key", "name": "Expert", "email": "old@example.org",
              "role": "AGRONOMY_EXPERT", "languages": "Kannada"}
    email = "old@example.org" if scenario == "unchanged" else "new@example.org"
    users = AsyncMock()
    owner = {"id":"someone"} if scenario == "taken" else expert if scenario == "unchanged" else None
    users.find_one.side_effect = [expert, owner, {**expert, "email":email, "languages":"English"}]
    users.update_one.return_value = SimpleNamespace(matched_count=int(scenario != "deleted"))
    if scenario in ("race", "other_index"):
        key = "email" if scenario == "race" else "phone"
        users.update_one.side_effect = DuplicateKeyError("private data", details={"keyPattern":{key:1}})
    update = admin.UserAdminUpdate(email=" " + email.upper() + " ", languages="English")
    args = ("expert", update, SimpleNamespace(id="admin"), {"users":users})
    if scenario in ("new", "unchanged"):
        result = await admin.update_user(*args)
        assert result["email"] == email and result["languages"] == "English"
        users.update_one.assert_awaited_once_with({"_id":"key"}, {"$set":{"email":email, "languages":"English"}})
        audit.assert_awaited_once()
    else:
        with pytest.raises(HTTPException) as failed:
            await admin.update_user(*args)
        assert failed.value.status_code == (404 if scenario == "deleted" else 409)
        assert ("email" in failed.value.detail) == (scenario in ("race","taken"))
        assert "private data" not in failed.value.detail
        audit.assert_not_awaited()
        if scenario == "taken":
            users.update_one.assert_not_awaited()
