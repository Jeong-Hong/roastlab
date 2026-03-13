"""
생산 일지(Production Journal) API
생산 입력 데이터를 일/월/연/기간 단위로 조회
"""
from datetime import date, datetime
from typing import List, Optional
from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session, joinedload
from sqlalchemy import func, extract, cast, Date

from database import get_db
from models import ProductionLog, DailyConsumption, BlendRecipe, Roaster, DailyShipment

router = APIRouter(prefix="/api/journal", tags=["journal"])


@router.get("/", summary="생산 일지 조회")
def get_journal(
    mode: str = Query("day", description="day|month|year|range"),
    date_str: Optional[str] = Query(None, alias="date", description="YYYY-MM-DD (day 모드)"),
    year: Optional[int] = Query(None),
    month: Optional[int] = Query(None, ge=1, le=12),
    start_date: Optional[str] = Query(None, description="YYYY-MM-DD (range 모드)"),
    end_date: Optional[str] = Query(None, description="YYYY-MM-DD (range 모드)"),
    recipe_id: Optional[int] = Query(None, description="블렌딩 필터"),
    db: Session = Depends(get_db),
):
    """생산 일지 조회"""
    query = db.query(ProductionLog).options(
        joinedload(ProductionLog.recipe).joinedload(BlendRecipe.roaster),
        joinedload(ProductionLog.consumptions),
    )

    # 블렌딩 필터
    if recipe_id:
        query = query.filter(ProductionLog.recipe_id == recipe_id)

    # 기간 필터 적용
    if mode == "day":
        if date_str:
            target = datetime.strptime(date_str, "%Y-%m-%d").date()
        else:
            target = date.today()
        query = query.filter(ProductionLog.production_date == target)

    elif mode == "month":
        y = year or date.today().year
        m = month or date.today().month
        query = query.filter(
            extract("year", ProductionLog.production_date) == y,
            extract("month", ProductionLog.production_date) == m,
        )

    elif mode == "year":
        y = year or date.today().year
        query = query.filter(
            extract("year", ProductionLog.production_date) == y,
        )

    elif mode == "range":
        if start_date:
            s = datetime.strptime(start_date, "%Y-%m-%d").date()
            query = query.filter(ProductionLog.production_date >= s)
        if end_date:
            e = datetime.strptime(end_date, "%Y-%m-%d").date()
            query = query.filter(ProductionLog.production_date <= e)

    logs = query.order_by(ProductionLog.production_date, ProductionLog.id).all()

    # 응답 빌드
    items = []
    for log in logs:
        input_kg = sum(c.quantity_kg for c in log.consumptions)
        recipe = log.recipe
        roaster = recipe.roaster if recipe else None

        # 생산량 = batch_count * 배출량 (블렌딩 개별 값 우선, 없으면 로스터 기본값)
        output_per_batch = None
        if recipe and recipe.output_weight_kg:
            output_per_batch = recipe.output_weight_kg
        elif roaster and roaster.output_weight_kg:
            output_per_batch = roaster.output_weight_kg

        if output_per_batch:
            output_kg = log.batch_count * output_per_batch
        else:
            output_kg = input_kg * 0.85  # 폴백: 기본 감모율 15%

        items.append({
            "id": log.id,
            "date": str(log.production_date),
            "recipe_name": recipe.name if recipe else "-",
            "batch_count": log.batch_count,
            "input_kg": round(input_kg, 2),
            "output_kg": round(output_kg, 2),
        })

    # 합계
    total_batches = sum(i["batch_count"] for i in items)
    total_input = round(sum(i["input_kg"] for i in items), 2)
    total_output = round(sum(i["output_kg"] for i in items), 2)

    # 해당 기간 출고량 합계
    dates_in_items = set(i["date"] for i in items)
    all_dates = set()
    for log in logs:
        all_dates.add(log.production_date)
    # 조회 기간에 맞는 출고량
    ship_query = db.query(func.coalesce(func.sum(DailyShipment.quantity_kg), 0))
    if mode == "day":
        ship_query = ship_query.filter(DailyShipment.shipment_date == target)
    elif mode == "month":
        from calendar import monthrange
        _, last_day = monthrange(y, m)
        ship_query = ship_query.filter(
            DailyShipment.shipment_date >= date(y, m, 1),
            DailyShipment.shipment_date <= date(y, m, last_day),
        )
    elif mode == "year":
        ship_query = ship_query.filter(
            extract('year', DailyShipment.shipment_date) == y,
        )
    elif mode == "range" and start_date and end_date:
        ship_query = ship_query.filter(
            DailyShipment.shipment_date >= datetime.strptime(start_date, "%Y-%m-%d").date(),
            DailyShipment.shipment_date <= datetime.strptime(end_date, "%Y-%m-%d").date(),
        )
    total_shipment = round(ship_query.scalar() or 0, 1)

    return {
        "summary": {
            "total_records": len(items),
            "total_batches": total_batches,
            "total_input_kg": total_input,
            "total_output_kg": total_output,
            "total_shipment_kg": total_shipment,
        },
        "items": items,
    }
