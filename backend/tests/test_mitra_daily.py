from types import SimpleNamespace
from unittest.mock import MagicMock, AsyncMock
from datetime import datetime, timedelta, timezone
import pytest
from app.api.routes.chat import ChatRequest
from app.api.routes.assistant_tools import route_question

@pytest.mark.asyncio
@pytest.mark.parametrize("question,previous,collection,offset", [
    ("What should I do today?", "", "crop_tasks", 0),
    ("ನಾಳೆ?", "ನನ್ನ ಕೆಲಸ", "crop_tasks", 1),
    ("कल", "आज क्या करूँ", "crop_tasks", 1),
    ("ivattu enu madbeku", "", "crop_tasks", 0),
    ("Which crop did I scan yesterday?", "", "disease_reports", -1),
    ("ನಿನ್ನೆ", "ನನ್ನ ಸ್ಕ್ಯಾನ್", "disease_reports", -1),
    ("What about tomorrow?", "show my tasks", "crop_tasks", 1),
])
async def test_day_scope(question, previous, collection, offset):
    db = MagicMock()
    cursor = db[collection].find.return_value
    cursor.sort.return_value.to_list = AsyncMock(return_value=[])
    user = SimpleNamespace(id="farmer-a")
    req = ChatRequest(message=question,history=[dict(role="user",content=previous)] if previous else [])
    assert (await route_question(req,user,db,"en"))["needs_permission"]
    db[collection].find.assert_not_called()
    req.use_farm_context=True
    assert (await route_question(req,user,db,"en"))["state"] == "empty"
    query = db[collection].find.call_args.args[0]
    assert query["user_id"] == "farmer-a"
    if collection == "crop_tasks":
        assert query["is_completed"] is False
    window=query["scheduled_date" if collection=="crop_tasks" else "created_at"]
    midnight=datetime.now(timezone(timedelta(hours=5,minutes=30))).replace(hour=0,minute=0,second=0,microsecond=0)
    assert window["$gte"] == midnight+timedelta(days=offset)
    assert window["$lt"] - window["$gte"] == timedelta(days=1)

@pytest.mark.asyncio
@pytest.mark.parametrize("text", ["Add ₹500 fertilizer expense", "₹೫೦೦ ಖರ್ಚು ಸೇರಿಸಿ", "₹५०० खर्च दर्ज करें"])
async def test_draft_never_writes_or_reads_balances(text):
    db = MagicMock()
    req = ChatRequest(message=text, use_farm_context=True)
    result = await route_question(req, SimpleNamespace(id="a"),db,"en")
    assert result["params"] == {"entry_review": True}
    assert result["intent"] == "finance"
    assert "rows" not in result
    assert (await route_question(req,None,db,"en"))["actions"][0] == "login"
    db.__getitem__.assert_not_called()
