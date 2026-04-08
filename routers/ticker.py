"""
커피 선물/환율 전광판 프록시 API
Yahoo Finance에서 KC=F, USDKRW=X 실시간 조회 (10분 캐시)
"""
from datetime import datetime

import httpx
from fastapi import APIRouter

from cache import cache_get, cache_set

router = APIRouter()

_TICKER_TTL = 600  # 10 min


@router.get("/ticker", summary="커피 선물/환율 실시간 조회")
async def get_ticker():
    """커피 선물(KC=F) + USD/KRW 환율 프록시 (10분 캐시)"""
    cached = cache_get("ticker")
    if cached:
        return cached

    symbols = ["KC=F", "USDKRW=X"]
    results = {}

    async with httpx.AsyncClient(timeout=10, headers={
        "User-Agent": "Mozilla/5.0"
    }) as client:
        for sym in symbols:
            try:
                url = f"https://query1.finance.yahoo.com/v8/finance/chart/{sym}"
                resp = await client.get(url)
                if resp.status_code == 200:
                    chart = resp.json().get("chart", {}).get("result", [{}])[0]
                    meta = chart.get("meta", {})
                    price = meta.get("regularMarketPrice", 0)
                    prev_close = meta.get("chartPreviousClose", 0)
                    change = round(price - prev_close, 2) if prev_close else 0
                    change_pct = round((change / prev_close) * 100, 2) if prev_close else 0
                    results[sym] = {
                        "price": price,
                        "prev_close": prev_close,
                        "change": change,
                        "change_pct": change_pct,
                        "currency": meta.get("currency", ""),
                    }
            except Exception:
                results[sym] = None

    data = {
        "coffee": results.get("KC=F"),
        "usdkrw": results.get("USDKRW=X"),
        "updated_at": datetime.now().strftime("%H:%M"),
    }
    cache_set("ticker", data, ttl=_TICKER_TTL)
    return data
