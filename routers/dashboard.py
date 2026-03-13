"""
대시보드(Dashboard) API
요약 통계, 전월 비교, 요일별 생산 패턴, 블렌딩별 생산 추이,
주간 생산량, 최근 활동, 재고 알림, 월간 소비량
"""
from datetime import date, timedelta, datetime
from calendar import monthrange
from collections import defaultdict
import holidays
from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session, joinedload
from sqlalchemy import func, extract

# 한국 공휴일 (자동 확장)
_kr_holidays = holidays.KR()


def _is_business_day(d: date) -> bool:
    """주말·공휴일 제외 영업일 판별"""
    return d.weekday() < 5 and d not in _kr_holidays


def _count_business_days(start: date, end: date) -> int:
    """start~end 사이 영업일 수 (양 끝 포함)"""
    count = 0
    cur = start
    while cur <= end:
        if _is_business_day(cur):
            count += 1
        cur += timedelta(days=1)
    return count


def _add_business_days(start: date, biz_days: int) -> date:
    """start 이후 n영업일 뒤의 날짜 반환"""
    remaining = int(biz_days)
    cur = start
    while remaining > 0:
        cur += timedelta(days=1)
        if _is_business_day(cur):
            remaining -= 1
    return cur

from database import get_db
from models import (
    ProductionLog, BlendRecipe, Roaster, StockIn, GreenBean,
    DailyConsumption, DailyShipment, Supplier
)

router = APIRouter()

# ── 커피지수 / 환율 전광판 프록시 ──
import httpx
import time as _time
from cache import cache_get, cache_set, cache_invalidate

_TICKER_TTL = 600  # 10 min


@router.get("/ticker", summary="커피 선물/환율 실시간 조회")
async def get_ticker():
    """커피 선물(KC=F) + USD/KRW 환율 프록시 (10분 캐시)"""
    now = _time.time()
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


def _calc_production_for_range(db: Session, start: date, end: date):
    """기간 내 생산량·투입량 계산"""
    logs = db.query(ProductionLog).options(
        joinedload(ProductionLog.recipe).joinedload(BlendRecipe.roaster),
    ).filter(
        ProductionLog.production_date >= start,
        ProductionLog.production_date <= end,
    ).all()

    production_kg = 0
    input_kg = 0
    for log in logs:
        recipe = log.recipe
        roaster = recipe.roaster if recipe else None
        if recipe and roaster:
            batch_weight = roaster.batch_weight_kg
            output_per_batch = recipe.output_weight_kg or (roaster.output_weight_kg if roaster else 0)
            production_kg += log.batch_count * output_per_batch
            input_kg += log.batch_count * batch_weight

    yield_pct = round((production_kg / input_kg) * 100, 1) if input_kg > 0 else 0
    return logs, round(production_kg, 1), round(input_kg, 1), yield_pct


def _calc_shipment_for_range(db: Session, start: date, end: date):
    """기간 내 출고량 계산"""
    return db.query(
        func.coalesce(func.sum(DailyShipment.quantity_kg), 0)
    ).filter(
        DailyShipment.shipment_date >= start,
        DailyShipment.shipment_date <= end,
    ).scalar()


@router.get("/activities", summary="최근 활동 내역 조회")
def get_all_activities(
    type: str = "all",
    limit: int = 100,
    db: Session = Depends(get_db),
):
    """전체 활동 이력 (자세히 보기)"""
    activities = []

    if type in ("all", "production"):
        prods = db.query(ProductionLog).options(
            joinedload(ProductionLog.recipe),
        ).order_by(ProductionLog.created_at.desc()).limit(limit).all()
        for log in prods:
            recipe_name = log.recipe.name if log.recipe else "알 수 없음"
            activities.append({
                "type": "production",
                "description": f"{recipe_name} {log.batch_count}배치 생산",
                "date": str(log.production_date),
                "time": _fmt_time(log.created_at),
            })

    if type in ("all", "stock_in"):
        stocks = db.query(StockIn).options(
            joinedload(StockIn.green_bean),
        ).order_by(StockIn.created_at.desc()).limit(limit).all()
        for s in stocks:
            bean_name = s.green_bean.name if s.green_bean else "알 수 없음"
            activities.append({
                "type": "stock_in",
                "description": f"{bean_name} {s.quantity_kg}kg 입고",
                "date": str(s.date),
                "time": _fmt_time(s.created_at),
            })

    activities.sort(key=lambda x: x["time"], reverse=True)
    return activities


@router.get("/", summary="대시보드 요약 정보")
def get_dashboard(db: Session = Depends(get_db)):
    """대시보드 요약 정보 (60초 캐시)"""
    cached = cache_get("dashboard:stats")
    if cached:
        return cached

    today = date.today()
    month_start = today.replace(day=1)

    # ── 이번 달 생산량 & 투입량 ──
    monthly_logs, monthly_production_kg, monthly_input_kg, monthly_yield = \
        _calc_production_for_range(db, month_start, today)

    # ── 이번 달 출고량 ──
    monthly_shipment = round(_calc_shipment_for_range(db, month_start, today), 1)

    # ── 전월 데이터 ──
    prev_month_end = month_start - timedelta(days=1)
    prev_month_start = prev_month_end.replace(day=1)

    _, prev_production_kg, prev_input_kg, prev_yield = \
        _calc_production_for_range(db, prev_month_start, prev_month_end)
    prev_shipment = round(_calc_shipment_for_range(db, prev_month_start, prev_month_end), 1)

    # 증감률 계산
    def _change_pct(current, previous):
        if previous == 0:
            return None  # 전월 데이터 없음
        return round((current - previous) / previous * 100, 1)

    # 활성 레시피 수
    active_recipes = db.query(func.count(BlendRecipe.id)).filter(
        BlendRecipe.is_active == True
    ).scalar()

    stats = {
        "monthly_production_kg": monthly_production_kg,
        "monthly_shipment_kg": monthly_shipment,
        "monthly_yield": monthly_yield,
        "active_recipe_count": active_recipes,
        # 전월 비교
        "prev_production_kg": prev_production_kg,
        "prev_shipment_kg": prev_shipment,
        "prev_yield": prev_yield,
        "change_production_pct": _change_pct(monthly_production_kg, prev_production_kg),
        "change_shipment_pct": _change_pct(monthly_shipment, prev_shipment),
        "change_yield_pct": _change_pct(monthly_yield, prev_yield),
    }

    # ── 주간 생산량 (최근 7일) ──
    weekly = []
    for i in range(6, -1, -1):
        d = today - timedelta(days=i)
        day_logs = [l for l in monthly_logs if l.production_date == d]
        # 기간 밖이면 별도 조회
        if d < month_start:
            day_logs = db.query(ProductionLog).options(
                joinedload(ProductionLog.recipe).joinedload(BlendRecipe.roaster),
            ).filter(ProductionLog.production_date == d).all()

        day_kg = 0
        for log in day_logs:
            recipe = log.recipe
            roaster = recipe.roaster if recipe else None
            if recipe and roaster:
                output_per_batch = recipe.output_weight_kg or (roaster.output_weight_kg if roaster else 0)
                day_kg += log.batch_count * output_per_batch

        weekly.append({"date": str(d), "production_kg": round(day_kg, 1)})

    # ── 최근 활동 (최신 10건) ──
    activities = []

    recent_prod = db.query(ProductionLog).options(
        joinedload(ProductionLog.recipe),
    ).order_by(ProductionLog.created_at.desc()).limit(5).all()
    for log in recent_prod:
        recipe_name = log.recipe.name if log.recipe else "알 수 없음"
        activities.append({
            "type": "production",
            "description": f"{recipe_name} {log.batch_count}배치 생산",
            "time": _fmt_time(log.created_at),
        })

    recent_stock = db.query(StockIn).options(
        joinedload(StockIn.green_bean),
    ).order_by(StockIn.created_at.desc()).limit(5).all()
    for s in recent_stock:
        bean_name = s.green_bean.name if s.green_bean else "알 수 없음"
        activities.append({
            "type": "stock_in",
            "description": f"{bean_name} {s.quantity_kg}kg 입고",
            "time": _fmt_time(s.created_at),
        })

    activities.sort(key=lambda x: x["time"], reverse=True)
    activities = activities[:10]

    # ── 재고 알림 ──
    stock_alerts = _calc_stock_alerts(db, today)

    # ── 월간 생두별 소비량 ──
    monthly_consumption = _calc_monthly_consumption(db, month_start, today)

    # ── 요일별 생산 패턴 (최근 90일) ──
    weekday_pattern = _calc_weekday_pattern(db, today)

    # ── 블렌딩별 생산 추이 (최근 6개월) ──
    recipe_trend = _calc_recipe_trend(db, today)

    result = {
        "stats": stats,
        "weekly_production": weekly,
        "recent_activities": activities,
        "stock_alerts": stock_alerts,
        "monthly_consumption": monthly_consumption,
        "weekday_pattern": weekday_pattern,
        "recipe_trend": recipe_trend,
    }

    cache_set("dashboard:stats", result, ttl=60)
    return result


def _fmt_time(dt):
    """datetime -> 표시용 문자열"""
    if not dt:
        return ""
    if isinstance(dt, datetime):
        return dt.strftime("%m/%d %H:%M")
    return str(dt)


def _calc_stock_alerts(db: Session, today: date):
    """생두별 현재 재고, 영업일 기준 일평균 소비, 잔여 영업일 및 소진 예상일 계산"""
    from models import MonthlyClosing
    beans = db.query(GreenBean).options(
        joinedload(GreenBean.supplier),
    ).filter(GreenBean.is_active == True).all()

    thirty_days_ago = today - timedelta(days=30)
    biz_days_in_period = _count_business_days(thirty_days_ago, today)
    if biz_days_in_period == 0:
        biz_days_in_period = 1  # 0으로 나누기 방지

    alerts = []
    for bean in beans:
        # 가장 최근 확정 결산 찾기
        latest_closing = db.query(MonthlyClosing).filter(
            MonthlyClosing.green_bean_id == bean.id,
            MonthlyClosing.is_confirmed == True,
        ).order_by(MonthlyClosing.year.desc(), MonthlyClosing.month.desc()).first()

        if latest_closing:
            # 확정 결산 이후 시작일 계산
            closing_year = latest_closing.year
            closing_month = latest_closing.month
            if closing_month == 12:
                after_date = date(closing_year + 1, 1, 1)
            else:
                after_date = date(closing_year, closing_month + 1, 1)

            base_stock = latest_closing.carryover or 0

            # 확정 이후 입고
            post_in = db.query(
                func.coalesce(func.sum(StockIn.quantity_kg), 0)
            ).filter(
                StockIn.green_bean_id == bean.id,
                StockIn.date >= after_date,
            ).scalar()

            # 확정 이후 소비
            post_consumed = db.query(
                func.coalesce(func.sum(DailyConsumption.quantity_kg), 0)
            ).join(ProductionLog).filter(
                DailyConsumption.green_bean_id == bean.id,
                ProductionLog.production_date >= after_date,
            ).scalar()

            current_stock = round(base_stock + post_in - post_consumed, 1)
        else:
            # 확정 결산 없음: 기존 방식 (전체 입고 - 전체 소비)
            total_in = db.query(
                func.coalesce(func.sum(StockIn.quantity_kg), 0)
            ).filter(StockIn.green_bean_id == bean.id).scalar()

            total_consumed = db.query(
                func.coalesce(func.sum(DailyConsumption.quantity_kg), 0)
            ).filter(DailyConsumption.green_bean_id == bean.id).scalar()

            current_stock = round(total_in - total_consumed, 1)

        recent_consumed = db.query(
            func.coalesce(func.sum(DailyConsumption.quantity_kg), 0)
        ).join(ProductionLog).filter(
            DailyConsumption.green_bean_id == bean.id,
            ProductionLog.production_date >= thirty_days_ago,
        ).scalar()

        # 영업일 기준 일평균
        daily_avg = round(recent_consumed / biz_days_in_period, 2) if recent_consumed > 0 else 0

        # 실데이터가 없지만 이어받은 일평균이 있으면 사용
        inherited = False
        if daily_avg == 0 and bean.inherited_daily_avg and bean.inherited_daily_avg > 0:
            daily_avg = bean.inherited_daily_avg
            inherited = True

        biz_days_remaining = round(current_stock / daily_avg, 0) if daily_avg > 0 else 999

        # 소진 예상일 (영업일 기준으로 계산한 실제 캘린더 날짜)
        depletion_date = None
        if biz_days_remaining < 999:
            depletion_date = _add_business_days(today, int(biz_days_remaining))

        # 소비 데이터가 전혀 없고 이어받은 값도 없으면 "no_data" 상태
        total_consumed_all = db.query(
            func.coalesce(func.sum(DailyConsumption.quantity_kg), 0)
        ).filter(DailyConsumption.green_bean_id == bean.id).scalar()
        if total_consumed_all == 0 and recent_consumed == 0 and not inherited:
            status = "no_data"
        elif biz_days_remaining <= 7:
            status = "danger"
        elif biz_days_remaining <= 14:
            status = "warning"
        else:
            status = "safe"

        supplier_name = bean.supplier.name if bean.supplier else ""

        alerts.append({
            "bean_id": bean.id,
            "bean_name": bean.name,
            "supplier_name": supplier_name,
            "current_stock_kg": current_stock,
            "daily_avg_kg": daily_avg,
            "days_remaining": int(biz_days_remaining) if biz_days_remaining < 999 else None,
            "depletion_date": str(depletion_date) if depletion_date else None,
            "status": status,
            "inherited": inherited,
        })

    status_order = {"danger": 0, "warning": 1, "no_data": 2, "safe": 3}
    alerts.sort(key=lambda x: (status_order[x["status"]], x["days_remaining"] or 999))

    return alerts


def _calc_monthly_consumption(db: Session, month_start: date, today: date):
    """이번 달 생두별 소비량 집계"""
    results = db.query(
        GreenBean.id,
        GreenBean.name,
        Supplier.name.label("supplier_name"),
        func.round(func.sum(DailyConsumption.quantity_kg), 1).label("total_kg"),
    ).join(
        DailyConsumption, DailyConsumption.green_bean_id == GreenBean.id,
    ).join(
        ProductionLog, ProductionLog.id == DailyConsumption.production_log_id,
    ).outerjoin(
        Supplier, Supplier.id == GreenBean.supplier_id,
    ).filter(
        ProductionLog.production_date >= month_start,
        ProductionLog.production_date <= today,
    ).group_by(
        GreenBean.id, GreenBean.name, Supplier.name,
    ).order_by(
        func.sum(DailyConsumption.quantity_kg).desc(),
    ).all()

    return [{
        "bean_name": r.name,
        "supplier_name": r.supplier_name or "",
        "total_kg": float(r.total_kg or 0),
    } for r in results]


def _calc_weekday_pattern(db: Session, today: date):
    """최근 90일간 요일별 평균 생산량·출고량·배치 수"""
    ninety_days_ago = today - timedelta(days=90)

    logs = db.query(ProductionLog).options(
        joinedload(ProductionLog.recipe).joinedload(BlendRecipe.roaster),
    ).filter(
        ProductionLog.production_date >= ninety_days_ago,
        ProductionLog.production_date <= today,
    ).all()

    # 요일별 생산량·배치 수 집계 (0=월, 6=일)
    weekday_totals = defaultdict(float)
    weekday_batches = defaultdict(int)
    weekday_dates = defaultdict(set)  # 해당 요일에 실제 생산한 날 수

    for log in logs:
        recipe = log.recipe
        roaster = recipe.roaster if recipe else None
        if recipe and roaster:
            output_per_batch = recipe.output_weight_kg or (roaster.output_weight_kg if roaster else 0)
            kg = log.batch_count * output_per_batch
            wd = log.production_date.weekday()  # 0=월 ... 6=일
            weekday_totals[wd] += kg
            weekday_batches[wd] += log.batch_count
            weekday_dates[wd].add(log.production_date)

    # 요일별 출고량 집계
    shipments = db.query(DailyShipment).filter(
        DailyShipment.shipment_date >= ninety_days_ago,
        DailyShipment.shipment_date <= today,
    ).all()

    weekday_ship_totals = defaultdict(float)
    weekday_ship_dates = defaultdict(set)

    for s in shipments:
        wd = s.shipment_date.weekday()
        weekday_ship_totals[wd] += s.quantity_kg
        weekday_ship_dates[wd].add(s.shipment_date)

    day_names = ["월", "화", "수", "목", "금", "토", "일"]
    pattern = []
    for i in range(7):
        total_prod = round(weekday_totals.get(i, 0), 1)
        total_ship = round(weekday_ship_totals.get(i, 0), 1)
        prod_days = len(weekday_dates.get(i, set()))
        ship_days = len(weekday_ship_dates.get(i, set()))
        avg_prod = round(total_prod / prod_days, 1) if prod_days > 0 else 0
        avg_ship = round(total_ship / ship_days, 1) if ship_days > 0 else 0
        total_batches = weekday_batches.get(i, 0)
        avg_batches = round(total_batches / prod_days, 1) if prod_days > 0 else 0
        pattern.append({
            "day": day_names[i],
            "avg_kg": avg_prod,
            "total_kg": total_prod,
            "production_days": prod_days,
            "avg_ship_kg": avg_ship,
            "total_ship_kg": total_ship,
            "ship_days": ship_days,
            "avg_batches": avg_batches,
            "total_batches": total_batches,
        })

    return pattern


def _calc_recipe_trend(db: Session, today: date):
    """최근 3개월(1분기) 블렌딩별 월간 생산량 추이"""
    # 3개월 전 1일부터
    month_start = today.replace(day=1)
    start_date = month_start
    for _ in range(2):
        start_date = (start_date - timedelta(days=1)).replace(day=1)

    logs = db.query(ProductionLog).options(
        joinedload(ProductionLog.recipe).joinedload(BlendRecipe.roaster),
    ).filter(
        ProductionLog.production_date >= start_date,
        ProductionLog.production_date <= today,
    ).all()

    # 월 리스트 생성
    months = []
    cur = start_date
    while cur <= month_start:
        months.append(f"{cur.year}-{cur.month:02d}")
        # 다음달 1일로 이동
        if cur.month == 12:
            cur = cur.replace(year=cur.year + 1, month=1)
        else:
            cur = cur.replace(month=cur.month + 1)

    # 블렌딩별 월별 생산량·배치 수 집계
    recipe_monthly = defaultdict(lambda: defaultdict(float))
    recipe_batches = defaultdict(lambda: defaultdict(int))
    recipe_names = {}

    for log in logs:
        recipe = log.recipe
        roaster = recipe.roaster if recipe else None
        if recipe and roaster:
            output_per_batch = recipe.output_weight_kg or (roaster.output_weight_kg if roaster else 0)
            kg = log.batch_count * output_per_batch
            month_key = f"{log.production_date.year}-{log.production_date.month:02d}"
            recipe_monthly[recipe.id][month_key] += kg
            recipe_batches[recipe.id][month_key] += log.batch_count
            recipe_names[recipe.id] = recipe.name

    # 시리즈 데이터 구성 (생산량 총합 기준 상위 10개)
    recipe_totals = {rid: sum(m.values()) for rid, m in recipe_monthly.items()}
    top_recipe_ids = sorted(recipe_totals, key=recipe_totals.get, reverse=True)[:10]

    series = []
    for rid in top_recipe_ids:
        data = [round(recipe_monthly[rid].get(m, 0), 1) for m in months]
        batches = [recipe_batches[rid].get(m, 0) for m in months]
        series.append({
            "name": recipe_names[rid],
            "data": data,
            "batches": batches,
        })

    # 월 라벨 형식 변환 (2025-09 -> 9월)
    month_labels = [f"{int(m.split('-')[1])}월" for m in months]

    return {
        "months": month_labels,
        "months_raw": months,
        "series": series,
    }
