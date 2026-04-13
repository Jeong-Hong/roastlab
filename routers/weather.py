"""
외부 온습도 프록시 API
Open-Meteo에서 현재 온도/습도 조회 (30분 캐시, API 키 불필요)
"""
import logging
from datetime import datetime

import httpx
from fastapi import APIRouter

from cache import cache_get, cache_set
from config import settings

logger = logging.getLogger("roastlab")
router = APIRouter()

_WEATHER_TTL = 1800  # 30 min


def fetch_weather_sync() -> dict:
    """동기적으로 날씨 조회 (캐시 우선, 없으면 API 호출). 라우터 외부에서도 사용 가능."""
    cached = cache_get("weather")
    if cached:
        return cached

    try:
        url = (
            f"https://api.open-meteo.com/v1/forecast"
            f"?latitude={settings.WEATHER_LAT}"
            f"&longitude={settings.WEATHER_LON}"
            f"&current=temperature_2m,relative_humidity_2m"
        )
        resp = httpx.get(url, timeout=3)
        if resp.status_code == 200:
            current = resp.json().get("current", {})
            data = {
                "temp": current.get("temperature_2m"),
                "humidity": current.get("relative_humidity_2m"),
                "updated_at": datetime.now().strftime("%H:%M"),
            }
            cache_set("weather", data, ttl=_WEATHER_TTL)
            return data
    except Exception as e:
        logger.warning(f"[날씨] Open-Meteo API 호출 실패: {e}")

    return {"temp": None, "humidity": None, "updated_at": None}


@router.get("/", summary="현재 외부 온습도 조회")
def get_weather():
    """Open-Meteo API로 현재 외부 온도/습도 조회 (30분 캐시)"""
    return fetch_weather_sync()
