import time
import urllib.parse
from datetime import datetime, timezone
from typing import Any, Dict, Optional

import httpx
from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel

from app.api.dependencies import get_current_user
from app.core.config import settings
from app.core.database import get_mongo_db
from app.models.user import UserResponse

router = APIRouter()

# In-memory cache keyed by (user_id or location) with stale-fallback support
WEATHER_CACHE: Dict[str, Dict[str, Any]] = {}
FORECAST_CACHE: Dict[str, Dict[str, Any]] = {}
CACHE_TTL = 1800  # 30 minutes


class WeatherData(BaseModel):
    temperature: float
    feels_like: float
    humidity: int
    rainfall: float
    wind_speed: float
    weather_condition: str
    cloud_coverage: int
    rain_probability: float
    forecast: str
    retrieved_at: float
    fetched_at: str
    is_stale: bool = False
    forecast_available: bool = False
    location_name: str
    source: str = "OpenWeatherMap"


async def fetch_weather_from_api(
    lat: float,
    lon: float,
    api_key: str,
    requested_location_name: Optional[str] = None,
) -> Optional[WeatherData]:
    try:
        async with httpx.AsyncClient(timeout=8.0) as client:
            current_url = f"https://api.openweathermap.org/data/2.5/weather?lat={lat}&lon={lon}&appid={api_key}&units=metric"
            current_res = await client.get(current_url)
            if current_res.status_code != 200:
                return None

            current_data = current_res.json()
            forecast_url = f"https://api.openweathermap.org/data/2.5/forecast?lat={lat}&lon={lon}&appid={api_key}&units=metric"
            forecast_res = await client.get(forecast_url)
            forecast_data = forecast_res.json() if forecast_res.status_code == 200 else None

            if any(current_data.get("main", {}).get(k) is None for k in ("temp", "humidity")) or current_data.get("wind", {}).get("speed") is None:
                return None
            temp = current_data["main"]["temp"]
            feels_like = current_data.get("main", {}).get("feels_like", 0)
            humidity = current_data.get("main", {}).get("humidity", 0)
            wind_speed = current_data.get("wind", {}).get("speed", 0)
            clouds = current_data.get("clouds", {}).get("all", 0)

            weather_desc = "Unknown"
            if current_data.get("weather"):
                weather_desc = current_data["weather"][0].get("description", "Unknown").title()

            rain_1h = current_data.get("rain", {}).get("1h", 0)
            location_name = requested_location_name or current_data.get("name", "Unknown Location")

            rain_prob = 0.0
            forecast_desc = "No forecast available"
            forecast_available = False
            if forecast_data and forecast_data.get("list"):
                next_forecast = forecast_data["list"][0]
                raw_pop = next_forecast.get("pop")
                forecast_available = isinstance(raw_pop, (int, float)) and 0 <= raw_pop <= 1
                rain_prob = raw_pop * 100 if forecast_available else 0.0
                if next_forecast.get("weather"):
                    forecast_desc = next_forecast["weather"][0].get("description", "").title()

            now_ts = time.time()
            return WeatherData(
                temperature=temp,
                feels_like=feels_like,
                humidity=humidity,
                rainfall=rain_1h,
                wind_speed=wind_speed,
                weather_condition=weather_desc,
                cloud_coverage=clouds,
                rain_probability=rain_prob,
                forecast=forecast_desc, forecast_available=forecast_available,
                retrieved_at=now_ts,
                fetched_at=datetime.now(timezone.utc).isoformat(),
                is_stale=False,
                location_name=location_name,
            )
    except Exception as e:
        print(f"Error fetching weather: {e}")
        return None


async def geocode_location(location_str: str, api_key: Optional[str] = None):
    if not location_str or not str(location_str).strip():
        return None, None

    if api_key:
        try:
            query = urllib.parse.quote(f"{location_str}, IN")
            url = f"https://api.openweathermap.org/geo/1.0/direct?q={query}&limit=1&appid={api_key}"
            async with httpx.AsyncClient(timeout=6.0) as client:
                res = await client.get(url)
                if res.status_code == 200:
                    data = res.json()
                    if data:
                        return float(data[0]["lat"]), float(data[0]["lon"])
        except Exception as e:
            print(f"OWM geocoding error: {e}")

    # OpenStreetMap Nominatim fallback (works without API key)
    try:
        async with httpx.AsyncClient(timeout=6.0) as client:
            for suffix in ("&countrycodes=in", ""):
                nom_url = (
                    f"https://nominatim.openstreetmap.org/search?format=json&limit=1"
                    f"{suffix}&q={urllib.parse.quote(str(location_str).strip())}"
                )
                nom_res = await client.get(nom_url, headers={"User-Agent": "DrAgriAI/1.0"})
                if nom_res.status_code == 200:
                    nom_data = nom_res.json()
                    if nom_data:
                        return float(nom_data[0]["lat"]), float(nom_data[0]["lon"])
    except Exception as e:
        print(f"Nominatim geocoding error: {e}")
    return None, None


async def fetch_weather_from_open_meteo(
    lat: float,
    lon: float,
    requested_location_name: Optional[str] = None,
) -> Optional[WeatherData]:
    try:
        url = (
            f"https://api.open-meteo.com/v1/forecast?latitude={lat}&longitude={lon}"
            "&current=temperature_2m,relative_humidity_2m,apparent_temperature,precipitation,weather_code,wind_speed_10m,cloud_cover"
            "&hourly=precipitation_probability"
            "&forecast_days=1&timezone=auto"
        )
        async with httpx.AsyncClient(timeout=8.0) as client:
            res = await client.get(url, headers={"User-Agent": "DrAgriAI/1.0"})
            if res.status_code != 200:
                return None
            payload = res.json()
            curr = payload.get("current") or {}
            if any(curr.get(k) is None for k in ("temperature_2m", "relative_humidity_2m", "wind_speed_10m")):
                return None
            hourly = payload.get("hourly") or {}
            current_hour = str(curr.get("time") or "")[:13]
            upcoming = [p for t, p in zip(hourly.get("time") or [], hourly.get("precipitation_probability") or [])
                        if current_hour and str(t)[:13] >= current_hour][:6]
            probs = [p for p in upcoming if isinstance(p, (int, float)) and 0 <= p <= 100]
            rain_prob = float(max(probs)) if probs else 0.0
            w_code = int(curr.get("weather_code") or 0)
            cond_desc = get_weather_code_status(w_code)
            wind_kmh = float(curr.get("wind_speed_10m") or 0.0)
            wind_ms = round(wind_kmh / 3.6, 1)
            now_ts = time.time()
            return WeatherData(
                temperature=float(curr.get("temperature_2m")),
                feels_like=float(curr.get("apparent_temperature") or curr.get("temperature_2m")),
                humidity=int(curr.get("relative_humidity_2m") or 0),
                rainfall=float(curr.get("precipitation") or 0.0),
                wind_speed=wind_ms,
                weather_condition=cond_desc,
                cloud_coverage=int(curr.get("cloud_cover") or 0),
                rain_probability=rain_prob,
                forecast=cond_desc, forecast_available=bool(probs),
                retrieved_at=now_ts,
                fetched_at=datetime.now(timezone.utc).isoformat(),
                is_stale=False,
                location_name=requested_location_name or f"{round(lat, 2)}, {round(lon, 2)}",
                source="Open-Meteo",
            )
    except Exception as e:
        print(f"Open-Meteo weather fallback error: {e}")
        return None


async def get_weather_for_user_internal(
    current_user: UserResponse,
    db,
    override_city: Optional[str] = None,
    farm_id: Optional[str] = None,
) -> Optional[WeatherData]:
    user_id = str(current_user.id)
    cache_key = f"{user_id}:{farm_id or override_city or 'default'}"
    now = time.time()

    cache_entry = WEATHER_CACHE.get(cache_key)
    if cache_entry and (now - cache_entry["timestamp"] < CACHE_TTL):
        return cache_entry["data"]

    api_key = getattr(settings, "OPENWEATHERMAP_API_KEY", None)

    lat, lon = None, None
    location_name = override_city

    if not override_city:
        farm_query = {"user_id": user_id, "id": farm_id} if farm_id else {"user_id": user_id}
        farms = await db["farm_plots"].find(farm_query).to_list(1)
        if farms:
            farm = farms[0]
            lat = farm.get("latitude") if farm.get("latitude") is not None else farm.get("location_lat")
            lon = farm.get("longitude") if farm.get("longitude") is not None else farm.get("location_lon")
            location_name = farm.get("location_name") or farm.get("village") or farm.get("name")
            if lat is not None and lon is not None:
                lat, lon = float(lat), float(lon)

    if lat is None or lon is None:
        if not location_name:
            location_name = current_user.village or current_user.district or current_user.location
        if location_name:
            lat, lon = await geocode_location(location_name, api_key)

    if lat is None or lon is None:
        if cache_entry:
            return cache_entry["data"].model_copy(update={"is_stale": True})
        return None

    weather_data = None
    if api_key:
        weather_data = await fetch_weather_from_api(lat, lon, api_key, requested_location_name=location_name)
    if not weather_data:
        weather_data = await fetch_weather_from_open_meteo(lat, lon, requested_location_name=location_name)

    if weather_data:
        WEATHER_CACHE[cache_key] = {"data": weather_data, "timestamp": now}
        return weather_data

    # Stale cache fallback when weather service is temporarily unavailable (Section 08 guidance)
    if cache_entry:
        return cache_entry["data"].model_copy(update={"is_stale": True})
    return None


@router.get("")
async def get_current_user_weather(
    city: Optional[str] = Query(None, description="Manual village or town selection"),
    farm_id: Optional[str] = Query(None, description="Specific farm plot ID"),
    current_user: UserResponse = Depends(get_current_user),
    db=Depends(get_mongo_db),
):
    weather = await get_weather_for_user_internal(current_user, db, override_city=city, farm_id=farm_id)
    if not weather:
        raise HTTPException(status_code=404, detail="Weather data temporarily unavailable or location invalid.")
    return weather


def get_weather_code_status(code: int) -> str:
    if code == 0:
        return "Clear sky"
    if code in [1, 2, 3]:
        return "Mainly clear, partly cloudy, and overcast"
    if code in [45, 48]:
        return "Fog and depositing rime fog"
    if code in [51, 53, 55]:
        return "Drizzle"
    if code in [56, 57]:
        return "Freezing Drizzle"
    if code in [61, 63, 65]:
        return "Rain"
    if code in [66, 67]:
        return "Freezing Rain"
    if code in [71, 73, 75]:
        return "Snow fall"
    if code == 77:
        return "Snow grains"
    if code in [80, 81, 82]:
        return "Rain showers"
    if code in [85, 86]:
        return "Snow showers"
    if code == 95:
        return "Thunderstorm"
    if code in [96, 99]:
        return "Thunderstorm with hail"
    return "Unknown"


def compute_agricultural_summary(weather_data: Dict[str, Any]) -> Dict[str, Any]:
    """Derives spray window, irrigation urgency, and fungal/heat risk strictly from measured forecast fields."""
    curr = weather_data.get("current") or {}
    hourly = weather_data.get("hourly") or {}
    daily = weather_data.get("daily") or {}

    temp = float(curr.get("temperature_2m") or 0)
    humidity = float(curr.get("relative_humidity_2m") or 0)
    wind = float(curr.get("wind_speed_10m") or 0)
    precip_now = float(curr.get("precipitation") or 0)
    rain_max_today = float((daily.get("precipitation_probability_max") or [0])[0] or 0)
    uv_max = (daily.get("uv_index_max") or [None])[0]

    times = hourly.get("time") or []
    h_rain = hourly.get("precipitation_probability") or []
    h_wind = hourly.get("wind_speed_10m") or []
    h_temp = hourly.get("temperature_2m") or []

    safe_hours = []
    for idx, ts in enumerate(times[:24]):
        try:
            hr = int(str(ts)[11:13])
        except (ValueError, IndexError):
            continue
        if hr < 6 or hr > 18:
            continue
        rp = float(h_rain[idx] if idx < len(h_rain) and h_rain[idx] is not None else 0)
        ws = float(h_wind[idx] if idx < len(h_wind) and h_wind[idx] is not None else wind)
        tp = float(h_temp[idx] if idx < len(h_temp) and h_temp[idx] is not None else temp)
        if rp < 35 and ws <= 15 and tp <= 35:
            safe_hours.append(hr)

    if safe_hours:
        best_start = safe_hours[0]
        best_end = safe_hours[0]
        # Find longest contiguous daytime spray window
        run_start = safe_hours[0]
        run_prev = safe_hours[0]
        best_len = 1
        for h in safe_hours[1:]:
            if h == run_prev + 1:
                run_prev = h
                if (run_prev - run_start + 1) > best_len:
                    best_len = run_prev - run_start + 1
                    best_start, best_end = run_start, run_prev
            else:
                run_start = h
                run_prev = h
        best_spray_window = f"{best_start:02d}:00 - {min(best_end + 1, 19):02d}:00"
    else:
        best_spray_window = None

    spray_safe_now = rain_max_today < 45 and precip_now == 0 and wind <= 15 and temp <= 35

    if rain_max_today > 50 or precip_now > 0.5:
        irrigation_need = "low"
    elif temp > 32 and humidity < 45:
        irrigation_need = "high"
    else:
        irrigation_need = "moderate"

    if humidity > 80 and (rain_max_today > 40 or precip_now > 0):
        fungal_risk = "high"
    elif humidity > 75:
        fungal_risk = "moderate"
    else:
        fungal_risk = "low"

    computed_at = datetime.now(timezone.utc).isoformat()
    if best_spray_window:
        spray_advisory = (
            f"Best spray window today: {best_spray_window} (low wind & dry foliage). "
            "Verify pesticide/fertilizer label instructions before spraying."
        )
    else:
        spray_advisory = (
            "Spray conditions are unfavorable in the current forecast window due to rain, high wind, or heat stress."
        )

    return {
        "spray_safe_now": spray_safe_now,
        "best_spray_window": best_spray_window,
        "spray_advisory": spray_advisory,
        "irrigation_need": irrigation_need,
        "fungal_risk": fungal_risk,
        "heat_stress": temp >= 35,
        "high_wind": wind > 15,
        "uv_max": uv_max,
        "computed_at": computed_at,
        "product_label_limitation": "Weather window guidance only; confirm drift, nozzle, and pre-harvest interval rules on the product label.",
    }


@router.get("/forecast")
async def get_weather_forecast(
    lat: Optional[float] = None,
    lon: Optional[float] = None,
    city: Optional[str] = None,
    refresh: bool = False,
):
    resolved_place = city
    async with httpx.AsyncClient(timeout=10.0) as client:
        if city and (lat is None or lon is None):
            try:
                for suffix in ("&countrycodes=in", ""):
                    geo_url = f"https://nominatim.openstreetmap.org/search?format=json&limit=1{suffix}&q={urllib.parse.quote(city)}"
                    geo_res = await client.get(geo_url, headers={"User-Agent": "DrAgriAI/1.0"})
                    geo_data = geo_res.json() if geo_res.status_code == 200 else []
                    if geo_data:
                        lat = float(geo_data[0]["lat"])
                        lon = float(geo_data[0]["lon"])
                        resolved_place = geo_data[0].get("display_name", city).split(",")[0]
                        break
                if lat is None or lon is None:
                    raise HTTPException(status_code=404, detail="Village or city not found for geocoding")
            except HTTPException:
                raise
            except Exception as e:
                raise HTTPException(status_code=500, detail=f"Geocoding failed: {str(e)}")

        if lat is None or lon is None:
            raise HTTPException(status_code=400, detail="Must provide either lat/lon or city")

        cache_key = f"{round(lat, 2)}:{round(lon, 2)}"
        cached = FORECAST_CACHE.get(cache_key)
        now = time.time()
        if cached and not refresh and (now - cached["timestamp"] < CACHE_TTL):
            data = dict(cached["data"])
            if resolved_place:
                data["location_name"] = resolved_place
            return data

        url = (
            f"https://api.open-meteo.com/v1/forecast?latitude={lat}&longitude={lon}"
            "&current=temperature_2m,relative_humidity_2m,apparent_temperature,is_day,precipitation,weather_code,wind_speed_10m"
            "&hourly=temperature_2m,relative_humidity_2m,precipitation_probability,weather_code,wind_speed_10m"
            "&daily=weather_code,temperature_2m_max,temperature_2m_min,uv_index_max,precipitation_probability_max,sunrise,sunset"
            "&timezone=auto"
        )
        try:
            res = await client.get(url, headers={"User-Agent": "DrAgriAI/1.0"})
            if res.status_code == 200:
                weather_data = res.json()
                weather_data["fetched_at"] = datetime.now(timezone.utc).isoformat()
                weather_data["is_stale"] = False
                weather_data["source"] = "Open-Meteo"
                weather_data["agricultural_summary"] = compute_agricultural_summary(weather_data)
                if resolved_place:
                    weather_data["location_name"] = resolved_place
                FORECAST_CACHE[cache_key] = {"data": weather_data, "timestamp": now}
                return weather_data
        except Exception as e:
            print(f"Open-Meteo error: {e}")

    cached = FORECAST_CACHE.get(cache_key)
    if cached:
        stale = dict(cached["data"])
        stale["is_stale"] = True
        if resolved_place:
            stale["location_name"] = resolved_place
        return stale

    raise HTTPException(status_code=503, detail="Weather forecast service temporarily unavailable")
