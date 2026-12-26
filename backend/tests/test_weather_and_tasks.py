from datetime import datetime, timedelta, timezone
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock, patch

import pytest

from app.api.routes.calendar import (
    CropTaskCreate,
    CropTaskUpdate,
    complete_task,
    create_task,
    get_tasks,
    predict_calendar_shifts,
    update_task,
)
from app.api.routes.weather import (
    WEATHER_CACHE,
    WeatherData,
    compute_agricultural_summary,
    get_weather_for_user_internal,
)
from app.models.user import UserResponse


def _make_farmer():
    return UserResponse(
        id="farmer-w1",
        name="Basavaraj",
        email="basava@agri.test",
        role="FARMER",
        location="Mandya, Karnataka",
        village="Maddur",
        district="Mandya",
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


@pytest.mark.asyncio
async def test_weather_uses_open_meteo_fallback_without_owm_key():
    WEATHER_CACHE.clear()
    farmer = _make_farmer()
    db = _make_mock_db()
    plot_docs = [
        {"id": "plot-2", "user_id": "farmer-w1", "name": "East Plot", "latitude": 12.58, "longitude": 77.04, "location_name": "Maddur"}
    ]
    db["farm_plots"].find.return_value = _make_cursor(plot_docs)

    fake_om = WeatherData(
        temperature=29.5,
        feels_like=31.0,
        humidity=62,
        rainfall=0.0,
        wind_speed=2.4,
        weather_condition="Clear sky",
        cloud_coverage=15,
        rain_probability=10.0,
        forecast="Clear sky",
        retrieved_at=1000.0,
        fetched_at="2026-12-19T06:00:00Z",
        is_stale=False,
        location_name="Maddur",
        source="Open-Meteo",
    )

    with patch("app.api.routes.weather.settings.OPENWEATHERMAP_API_KEY", None), patch(
        "app.api.routes.weather.fetch_weather_from_open_meteo",
        AsyncMock(return_value=fake_om),
    ) as mock_om:
        w = await get_weather_for_user_internal(farmer, db, farm_id="plot-2")
        assert w is not None
        assert w.source == "Open-Meteo"
        assert w.location_name == "Maddur"
        assert w.temperature == 29.5
        mock_om.assert_awaited_once()
        assert mock_om.call_args[0][0] == 12.58
        assert mock_om.call_args[0][1] == 77.04


def test_compute_agricultural_summary_spray_window_and_risk():
    calm_forecast = {
        "current": {"temperature_2m": 26, "relative_humidity_2m": 60, "wind_speed_10m": 7, "precipitation": 0},
        "daily": {"precipitation_probability_max": [15], "uv_index_max": [6.5]},
        "hourly": {
            "time": [f"2026-12-19T{h:02d}:00" for h in range(6, 19)],
            "precipitation_probability": [10] * 13,
            "wind_speed_10m": [8, 8, 9, 10, 18, 19, 20, 19, 18, 16, 12, 10, 9],
            "temperature_2m": [22, 24, 26, 28, 30, 32, 33, 33, 32, 31, 29, 27, 25],
        },
    }
    summary = compute_agricultural_summary(calm_forecast)
    assert summary["spray_safe_now"] is True
    assert summary["best_spray_window"] == "06:00 - 10:00"
    assert summary["irrigation_need"] == "moderate"
    assert summary["fungal_risk"] == "low"
    assert summary["uv_max"] == 6.5

    rainy_humid_forecast = {
        "current": {"temperature_2m": 24, "relative_humidity_2m": 88, "wind_speed_10m": 22, "precipitation": 2.1},
        "daily": {"precipitation_probability_max": [85], "uv_index_max": [2.0]},
        "hourly": {
            "time": [f"2026-12-19T{h:02d}:00" for h in range(6, 18)],
            "precipitation_probability": [80] * 12,
            "wind_speed_10m": [22] * 12,
            "temperature_2m": [24] * 12,
        },
    }
    storm_summary = compute_agricultural_summary(rainy_humid_forecast)
    assert storm_summary["spray_safe_now"] is False
    assert storm_summary["best_spray_window"] is None
    assert storm_summary["irrigation_need"] == "low"
    assert storm_summary["fungal_risk"] == "high"
    assert storm_summary["high_wind"] is True


@pytest.mark.asyncio
async def test_tasks_edit_undo_and_recurring_auto_schedule():
    farmer = _make_farmer()
    store = {}
    db = _make_mock_db()

    async def fake_insert(doc):
        store[doc["id"]] = dict(doc)

    async def fake_find_one(filt):
        tid = filt.get("id")
        doc = store.get(tid)
        if doc and doc.get("user_id") == filt.get("user_id"):
            return dict(doc)
        return None

    async def fake_update(filt, update):
        tid = filt.get("id")
        doc = store.get(tid)
        if doc and doc.get("user_id") == filt.get("user_id"):
            doc.update(update.get("$set", {}))
            return SimpleNamespace(matched_count=1)
        return SimpleNamespace(matched_count=0)

    db["crops"].find_one = AsyncMock(return_value={"id": "c1", "user_id": farmer.id, "farm_id": "p1", "crop_name": "Tomato"})
    db["crop_tasks"].insert_one = AsyncMock(side_effect=fake_insert)
    db["crop_tasks"].find_one = AsyncMock(side_effect=fake_find_one)
    db["crop_tasks"].update_one = AsyncMock(side_effect=fake_update)
    db["farm_plots"].find.return_value = _make_cursor([{"id": "p1", "name": "River Plot"}])

    created = await create_task(
        CropTaskCreate(
            crop_id="c1",
            farm_id="p1",
            task_type="Spray",
            title="Neem oil spray",
            description="3ml/L early morning",
            priority="high",
            recurrence="every_3_days",
        ),
        current_user=farmer,
        db=db,
    )
    assert created["priority"] == "high"
    assert created["recurrence"] == "every_3_days"

    # Complete recurring task -> marks completed & spawns next +3 days occurrence
    done_res = await complete_task(created["id"], current_user=farmer, db=db)
    assert done_res["is_completed"] is True
    next_id = done_res["next_task_id"]
    assert next_id is not None and next_id in store
    assert store[next_id]["is_completed"] is False
    assert store[next_id]["recurrence"] == "every_3_days"

    # Undo completion & edit title
    edited = await update_task(
        created["id"],
        CropTaskUpdate(title="Neem oil spray (Updated)", is_completed=False),
        current_user=farmer,
        db=db,
    )
    assert edited["is_completed"] is False
    assert edited["title"] == "Neem oil spray (Updated)"

    # Verify get_tasks attaches plot_name
    db["crop_tasks"].find.return_value = _make_cursor(list(store.values()))
    fetched = await get_tasks(farm_id=None, include_completed=True, status_filter=None, current_user=farmer, db=db)
    assert all(t["plot_name"] == "River Plot" for t in fetched)


@pytest.mark.asyncio
async def test_calendar_predict_generates_stage_tasks_and_shifts_for_rain_and_wind():
    farmer = _make_farmer()
    inserted_batches = []
    updated_calls = []

    db = _make_mock_db()
    db["crops"].find.return_value = _make_cursor([
        {"id": "crop-flower", "user_id": farmer.id, "farm_id": "plot-m", "crop_name": "Tomato", "crop_stage": "Flowering"}
    ])

    now_utc = datetime.now(timezone.utc)
    generated_docs = []

    async def fake_insert_many(docs):
        for d in docs:
            d.setdefault("created_at", now_utc)
            generated_docs.append(dict(d))
            inserted_batches.append(dict(d))

    async def fake_update_one(filt, update):
        updated_calls.append((filt["id"], update["$set"]))
        return SimpleNamespace(matched_count=1)

    find_call_count = {"n": 0}

    def fake_find_tasks(query):
        find_call_count["n"] += 1
        if find_call_count["n"] == 1:
            return _make_cursor([])
        return _make_cursor(generated_docs)

    db["crop_tasks"].find.side_effect = fake_find_tasks
    db["crop_tasks"].insert_many = AsyncMock(side_effect=fake_insert_many)
    db["crop_tasks"].update_one = AsyncMock(side_effect=fake_update_one)
    db["farm_plots"].find_one = AsyncMock(return_value={"id": "plot-m", "user_id": farmer.id, "latitude": 12.52, "longitude": 76.90})

    rain_wind_metrics = {
        "description": "rain",
        "will_rain": True,
        "high_wind": True,
        "high_heat": False,
        "rain_probability": 80.0,
        "wind_speed_kmh": 21.0,
        "temp_max": 28.0,
        "source": "Open-Meteo",
    }

    with patch("app.api.routes.calendar._fetch_plot_weather_metrics", AsyncMock(return_value=rain_wind_metrics)):
        res = await predict_calendar_shifts(farm_id=None, current_user=farmer, db=db)

    assert res["tasks_created"] == 3  # Flowering generates Water + Spray + Fertilize
    assert res["tasks_shifted"] == 3  # All 3 shifted under rain & wind
    reasons = [upd["reason"] for _, upd in updated_calls]
    assert any("Delayed by 2 days" in r for r in reasons)
    assert any("runoff" in r for r in reasons)
    assert any("Delayed by 1 day" in r and "wind" in r for r in reasons)
