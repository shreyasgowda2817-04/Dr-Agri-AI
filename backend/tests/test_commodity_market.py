from datetime import datetime, timedelta, timezone
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock, patch

import pytest

from fastapi import UploadFile

from app.api.routes.commodity import (
    PredictionRequest,
    PriceAlertCreate,
    create_price_alert,
    delete_price_alert,
    get_commodity_catalog,
    get_commodity_rates,
    get_crop_prediction,
    get_distinct_commodities,
    list_price_alerts,
)
from app.api.routes.admin import import_market_prices_csv, trigger_admin_market_sync
from app.models.user import UserResponse
from app.services.forecasting import MarketForecastingService


def _make_farmer():
    return UserResponse(
        id="farmer-m1",
        name="Ramesh",
        email="ramesh@agri.test",
        role="FARMER",
        location="Bengaluru, Karnataka",
    )


def _make_cursor(docs):
    cur = MagicMock()
    cur.sort = MagicMock(return_value=cur)
    cur.to_list = AsyncMock(return_value=docs)
    return cur


def _make_mock_db():
    cols = {}
    db = MagicMock()
    db.__getitem__.side_effect = lambda name: cols.setdefault(name, MagicMock())
    return db


def _build_price_history(days=45, market="K.R. Market", commodity="Potato", base=1400, source="Agmarknet Official Live API"):
    start = datetime(2026, 11, 1)
    rows = []
    for i in range(days):
        modal = base + (i * 8) + ((i % 5) * 15)
        rows.append({
            "state": "Karnataka",
            "district": "Bengaluru",
            "market": market,
            "commodity": commodity,
            "variety": "Jyoti",
            "grade": "FAQ",
            "min_price": modal - 120,
            "max_price": modal + 140,
            "modal_price": modal,
            "unit": "Quintal",
            "date": start + timedelta(days=i),
            "source": source,
        })
    return rows


@pytest.mark.asyncio
async def test_potato_forecast_and_multi_step_horizon():
    db = _make_mock_db()
    rows = _build_price_history(days=45, market="K.R. Market", commodity="Potato", base=1500)
    db["market_prices"].find_one = AsyncMock(return_value=rows[-1])
    db["market_prices"].find.return_value = _make_cursor(rows)

    res = await get_crop_prediction(
        PredictionRequest(
            crop="Potato",
            state="Karnataka",
            district="Bengaluru",
            market="K.R. Market",
            horizonDays=14,
        ),
        db=db,
    )

    assert res["predictionAvailable"] is True
    assert res["crop"] == "Potato"
    assert res["horizonDays"] == 14
    pred_points = [p for p in res["chart_data"] if p.get("type") == "Prediction"]
    assert len(pred_points) == 14
    assert res["latestMarketPrice"] > 0
    assert res["predictedPrice"] > 0
    assert res["recommendation"] in ("HOLD", "SELL NOW", "STABLE")
    assert res["isDemoSeed"] is False


@pytest.mark.asyncio
async def test_rates_endpoint_aggregates_without_ml_and_flags_seed_honestly():
    db = _make_mock_db()
    rows_kr = list(reversed(_build_price_history(days=3, market="K.R. Market", commodity="Tomato", base=2400, source="Agmarknet (Demo Seed)")))
    rows_ys = list(reversed(_build_price_history(days=3, market="Yeshwanthpur", commodity="Tomato", base=2800, source="Agmarknet (Demo Seed)")))
    db["market_prices"].find.return_value = _make_cursor(rows_kr + rows_ys)

    with patch("app.services.forecasting.settings.DATA_GOV_API_KEY", None):
        out = await get_commodity_rates(
            state="Karnataka",
            crop="Tomato",
            district=None,
            market=None,
            search=None,
            sync_live=False,
            db=db,
        )

    assert len(out["rates"]) == 2
    # Sorted descending by modal_price
    assert out["rates"][0]["market"] == "Yeshwanthpur"
    assert out["summary"]["highest_market"] == "Yeshwanthpur"
    assert out["summary"]["lowest_market"] == "K.R. Market"
    assert out["summary"]["markets_count"] == 2
    assert out["summary"]["is_demo_seed"] is True
    assert out["summary"]["live_api_configured"] is False
    assert out["rates"][0]["change_pct"] is not None


@pytest.mark.asyncio
async def test_sync_live_agmarknet_when_api_key_configured():
    db = _make_mock_db()
    db["market_prices"].update_one = AsyncMock()
    svc = MarketForecastingService()

    # Without API key -> does not call HTTP and reports live_api_configured=False
    with patch("app.services.forecasting.settings.DATA_GOV_API_KEY", None):
        no_key_res = await svc.sync_live_agmarknet_rates(state="Karnataka", commodity="Onion", db=db)
        assert no_key_res["live_api_configured"] is False
        assert no_key_res["synced"] == 0

    fake_ogd_resp = MagicMock()
    fake_ogd_resp.status_code = 200
    fake_ogd_resp.json.return_value = {
        "records": [
            {
                "state": "Karnataka",
                "district": "Hubballi-Dharwad",
                "market": "Amargol APMC",
                "commodity": "Onion",
                "variety": "Telagi",
                "grade": "FAQ",
                "arrival_date": "19/12/2026",
                "min_price": "1900",
                "max_price": "2400",
                "modal_price": "2250",
            }
        ]
    }
    mock_client = MagicMock()
    mock_client.__aenter__ = AsyncMock(return_value=mock_client)
    mock_client.__aexit__ = AsyncMock(return_value=False)
    mock_client.get = AsyncMock(return_value=fake_ogd_resp)

    with patch("app.services.forecasting.settings.DATA_GOV_API_KEY", "test-ogd-key"), patch(
        "app.services.forecasting.httpx.AsyncClient",
        return_value=mock_client,
    ):
        sync_res = await svc.sync_live_agmarknet_rates(state="Karnataka", commodity="Onion", db=db)
        assert sync_res["live_api_configured"] is True
        assert sync_res["synced"] == 1
        db["market_prices"].update_one.assert_awaited_once()
        upserted_doc = db["market_prices"].update_one.call_args[0][1]["$set"]
        assert upserted_doc["modal_price"] == 2250.0
        assert upserted_doc["source"] == "Agmarknet Official Live API"


@pytest.mark.asyncio
async def test_price_alerts_crud_triggers_market_notification_and_enforces_ownership():
    farmer = _make_farmer()
    db = _make_mock_db()
    alerts_store = {}

    async def insert_alert(doc):
        alerts_store[doc["id"]] = dict(doc)

    async def delete_alert_op(filt):
        aid = filt["id"]
        if aid in alerts_store and alerts_store[aid]["user_id"] == filt["user_id"]:
            del alerts_store[aid]
            return SimpleNamespace(deleted_count=1)
        return SimpleNamespace(deleted_count=0)

    db["price_alerts"].insert_one = AsyncMock(side_effect=insert_alert)
    db["price_alerts"].delete_one = AsyncMock(side_effect=delete_alert_op)
    # A current price alert requires a dated, official, per-quintal observation.
    today = datetime.now(timezone(timedelta(hours=5, minutes=30))).date()
    quote = {"modal_price": 2950, "source": "Agmarknet Official Live API",
             "date": datetime.combine(today, datetime.min.time()), "unit": "quintal"}
    db["market_prices"].find_one = AsyncMock(return_value=quote)

    with patch("app.services.notification_service.send_notification", AsyncMock()) as mock_notify:
        created = await create_price_alert(
            PriceAlertCreate(
                crop="Tomato",
                state="Karnataka",
                district="Bengaluru",
                market="Yeshwanthpur",
                target_price=2800,
                condition="above",
            ),
            current_user=farmer,
            db=db,
        )

    assert created["triggered_now"] is True
    assert created["current_price"] == 2950
    mock_notify.assert_awaited_once()
    assert mock_notify.call_args.kwargs["category"] == "market"

    # List returns persisted alert enriched with current rate
    db["price_alerts"].find.return_value = _make_cursor(list(alerts_store.values()))
    listed = await list_price_alerts(current_user=farmer, db=db)
    assert len(listed["alerts"]) == 1
    assert listed["alerts"][0]["id"] == created["id"]
    assert listed["alerts"][0]["current_price"] == 2950
    assert listed["alerts"][0]["price_date"] == today.isoformat()

    # A prior-day observation must never trigger or be shown as a current price.
    db["market_prices"].find_one.return_value = {**quote, "date": quote["date"] - timedelta(days=1)}
    stale = await list_price_alerts(current_user=farmer, db=db)
    assert stale["alerts"][0]["current_price"] is None
    assert stale["alerts"][0]["triggered_now"] is False
    with patch("app.services.notification_service.send_notification", AsyncMock()) as stale_notify:
        stale_created = await create_price_alert(
            PriceAlertCreate(crop="Tomato", state="Karnataka", district="Bengaluru",
                             market="Yeshwanthpur", target_price=2800, condition="above"),
            current_user=farmer, db=db,
        )
        assert stale_created["triggered_now"] is False
        assert stale_created["current_price"] is None
        stale_notify.assert_not_awaited()

    # Another farmer cannot delete this alert
    other_farmer = UserResponse(id="other-f", name="Suresh", email="s@agri.test", role="FARMER")
    with pytest.raises(Exception):
        await delete_price_alert(created["id"], current_user=other_farmer, db=db)

    # Owner can delete cleanly
    del_res = await delete_price_alert(created["id"], current_user=farmer, db=db)
    assert del_res["status"] == "deleted"


@pytest.mark.asyncio
async def test_paginated_agmarknet_sync_retry_and_deduplication():
    db = _make_mock_db()
    db["market_prices"].update_one = AsyncMock()
    db["market_sync_status"].update_one = AsyncMock()
    svc = MarketForecastingService()

    retry_503 = MagicMock(status_code=503)
    page_1 = MagicMock(status_code=200)
    page_1.json.return_value = {
        "total": 3,
        "records": [
            {
                "state": "Karnataka",
                "district": "Mandya",
                "market": "Mandya APMC",
                "commodity": "Ragi",
                "variety": "Indaf",
                "grade": "FAQ",
                "arrival_date": "19/12/2026",
                "min_price": "3200",
                "max_price": "3550",
                "modal_price": "3400",
            },
            {
                "state": "Karnataka",
                "district": "Shivamogga",
                "market": "Shivamogga APMC",
                "commodity": "Arecanut",
                "variety": "Rashi",
                "grade": "Best",
                "arrival_date": "19/12/2026",
                "min_price": "45000",
                "max_price": "51000",
                "modal_price": "48500",
            },
        ],
    }
    page_2 = MagicMock(status_code=200)
    page_2.json.return_value = {
        "total": 3,
        "records": [
            # Duplicate entry across page boundary should be deduplicated
            {
                "state": "Karnataka",
                "district": "Mandya",
                "market": "Mandya APMC",
                "commodity": "Ragi",
                "variety": "Indaf",
                "grade": "FAQ",
                "arrival_date": "19/12/2026",
                "min_price": "3200",
                "max_price": "3550",
                "modal_price": "3400",
            },
            {
                "state": "Karnataka",
                "district": "Tumakuru",
                "market": "Tiptur APMC",
                "commodity": "Coconut",
                "variety": "Copra Ball",
                "grade": "A",
                "arrival_date": "19/12/2026",
                "min_price": "11500",
                "max_price": "12400",
                "modal_price": "12000",
            },
        ],
    }

    mock_client = MagicMock()
    mock_client.__aenter__ = AsyncMock(return_value=mock_client)
    mock_client.__aexit__ = AsyncMock(return_value=False)
    mock_client.get = AsyncMock(side_effect=[retry_503, page_1, page_2])

    with patch("app.services.forecasting.settings.DATA_GOV_API_KEY", "test-ogd-key"), patch(
        "app.services.forecasting.httpx.AsyncClient",
        return_value=mock_client,
    ):
        res = await svc.sync_live_agmarknet_rates(limit=2, max_pages=5, db=db)

    assert res["live_api_configured"] is True
    assert res["status"] == "ok"
    assert res["pages_fetched"] == 2
    assert res["synced"] == 3
    assert db["market_prices"].update_one.await_count == 3
    synced_crops = [call[0][1]["$set"]["commodity"] for call in db["market_prices"].update_one.call_args_list]
    assert set(synced_crops) == {"Ragi", "Arecanut", "Coconut"}
    db["market_sync_status"].update_one.assert_awaited()


@pytest.mark.asyncio
async def test_dynamic_catalog_and_separation_of_price_lookup_vs_ml_prediction():
    db = _make_mock_db()
    potato_rows = _build_price_history(days=35, market="K.R. Market", commodity="Potato", base=1500)
    regional_rows = [
        {
            "state": "Karnataka",
            "district": "Mandya",
            "market": "Mandya APMC",
            "commodity": "Ragi",
            "variety": "GPU-28",
            "grade": "FAQ",
            "min_price": 3200,
            "max_price": 3500,
            "modal_price": 3350,
            "unit": "Quintal",
            "date": datetime(2026, 12, 18),
            "source": "Agmarknet Official Live API",
        },
        {
            "state": "Karnataka",
            "district": "Shivamogga",
            "market": "Shivamogga APMC",
            "commodity": "Arecanut",
            "variety": "Bette",
            "grade": "Select",
            "min_price": 46000,
            "max_price": 50000,
            "modal_price": 48200,
            "unit": "Quintal",
            "date": datetime(2026, 12, 18),
            "source": "Agmarknet Official Live API",
        },
        {
            "state": "Maharashtra",
            "district": "Nashik",
            "market": "Lasalgaon APMC",
            "commodity": "Soyabean",
            "variety": "Yellow",
            "grade": "FAQ",
            "min_price": 4200,
            "max_price": 4550,
            "modal_price": 4400,
            "unit": "Quintal",
            "date": datetime(2026, 12, 18),
            "source": "Agmarknet Official Live API",
        },
    ]
    all_docs = potato_rows + regional_rows
    db["market_prices"].aggregate.return_value = MagicMock()
    db["market_prices"].find.return_value = _make_cursor(all_docs)
    db["market_sync_status"].find_one = AsyncMock(return_value=None)

    with patch("app.services.forecasting.settings.DATA_GOV_API_KEY", None):
        catalog = await get_commodity_catalog(refresh=True, db=db)

    assert "Karnataka" in catalog["states"]
    assert "Maharashtra" in catalog["states"]
    assert set(["Ragi", "Arecanut", "Potato", "Soyabean"]).issubset(set(catalog["commodities"]))
    assert set(["Ragi", "Arecanut", "Potato"]).issubset(set(catalog["commodities_by_state"]["Karnataka"]))
    assert catalog["prediction_supported_commodities"] == ["Potato"]
    assert "Bette" in catalog["varieties_by_commodity"]["Arecanut"]

    # Ragi has only 1 historical record: price lookup succeeds honestly, ML forecast requires 30+ days
    db["market_prices"].find.return_value = _make_cursor([regional_rows[0]])
    with patch("app.services.forecasting.settings.DATA_GOV_API_KEY", None):
        ragi_rates = await get_commodity_rates(state="Karnataka", crop="Ragi", db=db)

    assert len(ragi_rates["rates"]) == 1
    assert ragi_rates["rates"][0]["commodity"] == "Ragi"
    assert ragi_rates["rates"][0]["prediction_eligible"] is False
    assert ragi_rates["rates"][0]["price_status"] == "recorded"
    assert ragi_rates["summary"]["showing_previously_recorded"] is True

    db["market_prices"].find_one = AsyncMock(return_value=regional_rows[0])
    db["market_prices"].find.return_value = _make_cursor([regional_rows[0]])
    with patch("app.services.forecasting.settings.DATA_GOV_API_KEY", None):
        ragi_pred = await get_crop_prediction(
            PredictionRequest(
                crop="Ragi",
                state="Karnataka",
                district="Mandya",
                market="Mandya APMC",
            ),
            db=db,
        )
    assert ragi_pred["predictionAvailable"] is False
    assert ragi_pred["errorCode"] == "INSUFFICIENT_HISTORY"


@pytest.mark.asyncio
async def test_admin_commodity_sync_reports_config_warning_when_key_missing():
    admin = UserResponse(id="adm-1", name="Admin", email="admin@agri.test", role="ADMIN")
    db = _make_mock_db()
    db["market_sync_status"].update_one = AsyncMock()

    with patch("app.services.forecasting.settings.DATA_GOV_API_KEY", None), patch(
        "app.api.routes.admin.record_admin_audit", AsyncMock()
    ) as mock_audit:
        res = await trigger_admin_market_sync(current_admin=admin, db=db)

    assert res["live_api_configured"] is False
    assert "DATA_GOV_API_KEY" in res["config_warning"]
    mock_audit.assert_awaited_once()


@pytest.mark.asyncio
async def test_distinct_commodities_endpoint_and_bengaluru_district_filter():
    db = _make_mock_db()
    db["market_prices"].distinct = AsyncMock(return_value=["Arecanut", "Banana", "Ragi", "Tomato"])

    distinct_out = await get_distinct_commodities(state="Karnataka", district="Bengaluru", market=None, db=db)
    assert distinct_out["commodities"] == ["Arecanut", "Banana", "Ragi", "Tomato"]
    assert distinct_out["count"] == 4

    # Verify /rates strictly filters district=Bengaluru and excludes Mysuru rows even with fallback cursor
    bengaluru_rows = [
        {
            "state": "Karnataka",
            "district": "Bengaluru",
            "market": "Yeshwanthpur",
            "commodity": "Tomato",
            "min_price": 1700,
            "max_price": 2100,
            "modal_price": 1900,
            "unit": "Quintal",
            "date": datetime(2026, 12, 18),
            "source": "Agmarknet Official Live API",
        }
    ]
    db["market_prices"].aggregate.return_value = MagicMock()
    db["market_prices"].find.return_value = _make_cursor(bengaluru_rows)
    db["market_sync_status"].find_one = AsyncMock(return_value=None)

    with patch("app.services.forecasting.settings.DATA_GOV_API_KEY", None):
        blr_rates = await get_commodity_rates(state="Karnataka", district="Bengaluru", db=db)

    query_arg = db["market_prices"].find.call_args[0][0]
    assert query_arg["state"].pattern.lower() == "^karnataka$"
    assert query_arg["district"].pattern.lower() == "^bengaluru$"
    assert len(blr_rates["rates"]) == 1
    assert all(r["district"] == "Bengaluru" for r in blr_rates["rates"])


@pytest.mark.asyncio
async def test_verified_historical_csv_import_validates_and_audits():
    import io

    admin = UserResponse(id="adm-csv", name="Admin", email="admin@agri.test", role="ADMIN")
    db = _make_mock_db()
    db["market_prices"].update_one = AsyncMock()
    db["market_sync_status"].update_one = AsyncMock()

    csv_body = (
        "State,District,Market,Commodity,Variety,Grade,Arrival_Date,Min_Price,Max_Price,Modal_Price\n"
        "Karnataka,Mandya,Mandya APMC,Ragi,Indaf,FAQ,2026-12-15,3100,3500,3350\n"
        "Karnataka,Shivamogga,Shivamogga APMC,Arecanut,Rashi,Best,15/12/2026,45000,51000,48000\n"
        "Karnataka,Mandya,Mandya APMC,Tomato,Local,FAQ,bad-date,1000,1500,1200\n"
        "Karnataka,Mandya,Mandya APMC,Onion,Local,FAQ,2026-12-15,2000,1800,1900\n"
    )
    upload = UploadFile(filename="karnataka_agmarknet.csv", file=io.BytesIO(csv_body.encode("utf-8")))

    with patch("app.api.routes.admin.record_admin_audit", AsyncMock()) as mock_audit:
        res = await import_market_prices_csv(file=upload, current_admin=admin, db=db)

    assert res["imported"] == 2
    assert res["skipped"] == 2
    assert len(res["errors"]) == 2
    assert db["market_prices"].update_one.await_count == 2
    mock_audit.assert_awaited_once()
    assert mock_audit.call_args.kwargs["action"] == "IMPORT_MARKET_CSV"


@pytest.mark.asyncio
async def test_categories_multilingual_search_and_api_failure_recovery():
    from app.services.forecasting import classify_commodity_category

    assert classify_commodity_category("Ragi") == "Cereals"
    assert classify_commodity_category("Tomato") == "Vegetables"
    assert classify_commodity_category("Mango") == "Fruits"
    assert classify_commodity_category("Tur (Arhar)") == "Pulses"
    assert classify_commodity_category("Turmeric") == "Spices"
    assert classify_commodity_category("Jasmine") == "Flowers"
    assert classify_commodity_category("Groundnut") == "Oilseeds"
    assert classify_commodity_category("Arecanut") == "Commercial Crops"

    db = _make_mock_db()
    rows = [
        {
            "state": "Karnataka",
            "district": "Mandya",
            "market": "Mandya APMC",
            "commodity": "Ragi",
            "variety": "Indaf",
            "grade": "FAQ",
            "min_price": 3200,
            "max_price": 3500,
            "modal_price": 3350,
            "unit": "Quintal",
            "date": datetime(2026, 12, 18),
            "source": "Agmarknet Official Live API",
        },
        {
            "state": "Karnataka",
            "district": "Mysuru",
            "market": "Devaraja Market",
            "commodity": "Jasmine",
            "variety": "Mallige",
            "grade": "FAQ",
            "min_price": 12000,
            "max_price": 16000,
            "modal_price": 14000,
            "unit": "Quintal",
            "date": datetime(2026, 12, 18),
            "source": "Agmarknet Official Live API",
        },
    ]
    db["market_prices"].aggregate.return_value = MagicMock()
    db["market_prices"].find.return_value = _make_cursor(rows)
    db["market_sync_status"].find_one = AsyncMock(return_value=None)

    # Kannada search 'ರಾಗಿ' matches 'Ragi', Hindi search 'चमेली' matches 'Jasmine'
    with patch("app.services.forecasting.settings.DATA_GOV_API_KEY", None):
        kn_rates = await get_commodity_rates(state="Karnataka", search="ರಾಗಿ", db=db)
        hi_rates = await get_commodity_rates(state="Karnataka", search="चमेली", category="Flowers", db=db)

    assert len(kn_rates["rates"]) == 1
    assert kn_rates["rates"][0]["commodity"] == "Ragi"
    assert kn_rates["rates"][0]["category"] == "Cereals"
    assert len(hi_rates["rates"]) == 1
    assert hi_rates["rates"][0]["commodity"] == "Jasmine"
    assert hi_rates["rates"][0]["category"] == "Flowers"

    # API Failure (401) -> logs error status -> Recovery (200) -> logs ok status
    svc = MarketForecastingService()
    db["market_prices"].update_one = AsyncMock()
    db["market_sync_status"].update_one = AsyncMock()
    db["market_sync_logs"].insert_one = AsyncMock()

    fail_client = MagicMock()
    fail_client.__aenter__ = AsyncMock(return_value=fail_client)
    fail_client.__aexit__ = AsyncMock(return_value=False)
    fail_client.get = AsyncMock(return_value=MagicMock(status_code=401))

    with patch("app.services.forecasting.settings.DATA_GOV_API_KEY", "test-key"), patch(
        "app.services.forecasting.httpx.AsyncClient",
        return_value=fail_client,
    ):
        fail_res = await svc.sync_live_agmarknet_rates(db=db)
    assert fail_res["status"] == "error"
    assert fail_res["error"] == "HTTP 401"
    db["market_sync_logs"].insert_one.assert_awaited()

    ok_resp = MagicMock(status_code=200)
    ok_resp.json.return_value = {
        "total": 1,
        "records": [
            {
                "state": "Karnataka",
                "district": "Bengaluru",
                "market": "KR Market",
                "commodity": "Jasmine",
                "variety": "Kakada",
                "grade": "A",
                "arrival_date": "19/12/2026",
                "min_price": "13000",
                "max_price": "17000",
                "modal_price": "15000",
            }
        ],
    }
    ok_client = MagicMock()
    ok_client.__aenter__ = AsyncMock(return_value=ok_client)
    ok_client.__aexit__ = AsyncMock(return_value=False)
    ok_client.get = AsyncMock(return_value=ok_resp)

    with patch("app.services.forecasting.settings.DATA_GOV_API_KEY", "test-key"), patch(
        "app.services.forecasting.httpx.AsyncClient",
        return_value=ok_client,
    ):
        rec_res = await svc.sync_live_agmarknet_rates(db=db)
    assert rec_res["status"] == "ok"
    assert rec_res["synced"] == 1

    # Multi-crop prediction & insufficient history check
    ragi_history = _build_price_history(days=40, market="Mandya APMC", commodity="Ragi", base=3200)
    db["market_prices"].find_one = AsyncMock(return_value=ragi_history[-1])
    db["market_prices"].find.return_value = _make_cursor(ragi_history)
    ragi_ok = await get_crop_prediction(
        PredictionRequest(crop="Ragi", state="Karnataka", district="Mandya", market="Mandya APMC"),
        db=db,
    )
    assert ragi_ok["predictionAvailable"] is True
    assert ragi_ok["crop"] == "Ragi"

    db["market_prices"].find_one = AsyncMock(return_value=rows[1])
    db["market_prices"].find.return_value = _make_cursor([rows[1]])
    with patch("app.services.forecasting.settings.DATA_GOV_API_KEY", None):
        jasmine_short = await get_crop_prediction(
            PredictionRequest(crop="Jasmine", state="Karnataka", district="Mysuru", market="Devaraja Market"),
            db=db,
        )
    assert jasmine_short["predictionAvailable"] is False
    assert "Insufficient historical data" in jasmine_short["message"]


@pytest.mark.asyncio
async def test_forecast_auto_hydrates_historical_ogd_series_when_history_short():
    db = _make_mock_db()
    hist_records = []
    start = datetime(2026, 11, 1)
    for i in range(40):
        d = (start + timedelta(days=i)).strftime("%d/%m/%Y")
        hist_records.append({
            "State": "Karnataka",
            "District": "Bengaluru",
            "Market": "Binny Mill (FF&V) Bengaluru APMC",
            "Commodity": "Banana",
            "Variety": "Elakki Bale",
            "Grade": "Local",
            "Arrival_Date": d,
            "Min_Price": 3200 + (i * 10),
            "Max_Price": 5200 + (i * 10),
            "Modal_Price": 4200 + (i * 10),
        })

    converted_docs = [
        {
            "state": r["State"],
            "district": r["District"],
            "market": r["Market"],
            "commodity": r["Commodity"],
            "modal_price": r["Modal_Price"],
            "min_price": r["Min_Price"],
            "max_price": r["Max_Price"],
            "unit": "Quintal",
            "date": start + timedelta(days=i),
            "source": "Agmarknet Historical OGD API",
        }
        for i, r in enumerate(hist_records)
    ]

    db["market_prices"].find_one = AsyncMock(return_value=converted_docs[-1])
    db["market_prices"].update_one = AsyncMock()
    db["market_prices"].find.side_effect = [
        _make_cursor([converted_docs[-1]]),  # initial 1-day cache
        _make_cursor(converted_docs),       # post-hydration 40-day series
    ]

    probe_resp = MagicMock(status_code=200)
    probe_resp.json.return_value = {"total": len(hist_records), "records": hist_records}
    mock_client = MagicMock()
    mock_client.__aenter__ = AsyncMock(return_value=mock_client)
    mock_client.__aexit__ = AsyncMock(return_value=False)
    mock_client.get = AsyncMock(return_value=probe_resp)

    with patch("app.services.forecasting.settings.DATA_GOV_API_KEY", "test-key"), patch(
        "app.services.forecasting.httpx.AsyncClient",
        return_value=mock_client,
    ):
        res = await get_crop_prediction(
            PredictionRequest(
                crop="Banana",
                state="Karnataka",
                district="Bengaluru",
                market="Binny Mill (FF&V) Bengaluru APMC",
                horizonDays=7,
            ),
            db=db,
        )

    assert res["predictionAvailable"] is True
    assert res["crop"] == "Banana"
    assert res["historicalObservations"] == 40
    assert db["market_prices"].update_one.await_count == 40


@pytest.mark.asyncio
async def test_nlp_commodity_search_synonyms_typos_plurals_and_stopword_queries():
    from app.services.forecasting import resolve_multilingual_search_terms

    # Natural-language sentence with stopwords + regional synonym
    terms_aalu = resolve_multilingual_search_terms("what is the aalu price today")
    assert "potato" in terms_aalu
    assert "aloo" in terms_aalu

    # Typo tolerance via Damerau-Levenshtein (transposed letters)
    terms_typo = resolve_multilingual_search_terms("tomtao rates")
    assert "tomato" in terms_typo

    # Endpoint search on natural-language, synonym, typo, and Kannada/Hindi queries
    db = _make_mock_db()
    docs = [
        {"commodity": "Arecanut(Betelnut/Supari)"},
        {"commodity": "Bhindi(Ladies Finger)"},
        {"commodity": "Onion"},
        {"commodity": "Potato"},
        {"commodity": "Ragi(Finger Millet)"},
        {"commodity": "Tomato"},
    ]
    db["market_prices"].distinct = AsyncMock(return_value=[d["commodity"] for d in docs])

    # Regional transliteration 'bhindi price' -> Bhindi(Ladies Finger)
    res_bhindi = await get_distinct_commodities(state="Karnataka", search="show bhindi price today", db=db)
    assert res_bhindi["commodities"] == ["Bhindi(Ladies Finger)"]

    # Typo 'onoin' -> Onion
    res_onion = await get_distinct_commodities(state="Karnataka", search="onoin", db=db)
    assert res_onion["commodities"] == ["Onion"]

    # Synonym + Karnataka script 'ಅಡಿಕೆ ದರ ತೋರಿಸು' -> Arecanut(Betelnut/Supari)
    res_adike = await get_distinct_commodities(state="Karnataka", search="ಅಡಿಕೆ ದರ ತೋರಿಸು", db=db)
    assert res_adike["commodities"] == ["Arecanut(Betelnut/Supari)"]

    # Plural 'potatoes' -> Potato
    res_potato = await get_distinct_commodities(state="Karnataka", search="potatoes", db=db)
    assert res_potato["commodities"] == ["Potato"]

@pytest.mark.asyncio
async def test_one_mandi_reporting_two_crops_has_no_mixed_price_comparison():
    db = _make_mock_db()
    rows = []
    for crop in ("Tomato", "Onion"):
        rows.extend(_build_price_history(days=1, market="K.R. Market", commodity=crop, base=2400, source="Agmarknet"))
    db["market_prices"].find.return_value = _make_cursor(rows)
    result = await get_commodity_rates(state="Karnataka", crop=None, district=None, market=None, search=None, sync_live=False, db=db)
    summary = result["summary"]
    assert summary["total_results"] == 2
    assert summary["markets_count"] == 1
    assert summary["latest_date"]
    for field in ("highest_price", "lowest_price", "average_modal_price"):
        assert summary[field] is None
