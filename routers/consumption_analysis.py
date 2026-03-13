"""
소비 분석(Consumption Analysis) API
생두사별 생두 × 일별 소비량 그리드 데이터
"""
from datetime import date
from calendar import monthrange
from typing import Optional
from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session, joinedload
from sqlalchemy import func

from database import get_db
from models import DailyConsumption, ProductionLog, GreenBean, Supplier, GreenBeanSupplier, DailyShipment

router = APIRouter()


@router.get("/", summary="소비 분석 그리드 데이터 조회")
def get_consumption_grid(
    year: Optional[int] = Query(None, description="조회 연도"),
    month: Optional[int] = Query(None, ge=1, le=12, description="조회 월"),
    db: Session = Depends(get_db),
):
    """
    소비 분석 그리드 데이터
    행: 생두사 > 생두명 (그룹핑)
    열: 일자
    셀: 소비량(kg)
    """
    today = date.today()
    y = year or today.year
    m = month or today.month

    # 해당 월의 날짜 범위
    _, last_day = monthrange(y, m)
    start_date = date(y, m, 1)
    end_date = date(y, m, last_day)

    # 소비 데이터 조회: DailyConsumption JOIN ProductionLog (날짜 필터)
    consumptions = (
        db.query(
            ProductionLog.production_date,
            DailyConsumption.green_bean_id,
            func.sum(DailyConsumption.quantity_kg).label("total_kg"),
        )
        .join(ProductionLog, DailyConsumption.production_log_id == ProductionLog.id)
        .filter(
            ProductionLog.production_date >= start_date,
            ProductionLog.production_date <= end_date,
        )
        .group_by(ProductionLog.production_date, DailyConsumption.green_bean_id)
        .all()
    )

    # 소비 데이터를 {green_bean_id: {날짜문자열: 수량}} 맵으로 변환
    consumption_map = {}
    for prod_date, bean_id, total_kg in consumptions:
        if bean_id not in consumption_map:
            consumption_map[bean_id] = {}
        consumption_map[bean_id][prod_date.isoformat()] = round(total_kg, 2)

    # 소비 기록이 있는 생두 + 활성 생두 전체 조회
    consumed_bean_ids = set(consumption_map.keys())
    active_beans = db.query(GreenBean).filter(GreenBean.is_active == True).all()
    active_bean_ids = {b.id for b in active_beans}

    # 합집합 (소비 기록이 있거나 활성 상태인 생두 모두)
    all_bean_ids = consumed_bean_ids | active_bean_ids
    beans = db.query(GreenBean).filter(GreenBean.id.in_(all_bean_ids)).all() if all_bean_ids else []

    # 생두사 정보 (GreenBean.supplier 직접 관계 사용)
    # 날짜 목록 생성
    dates = []
    for day in range(1, last_day + 1):
        dates.append(date(y, m, day).isoformat())

    # 행 데이터 구성: 각 생두별 (생두사 포함) 개별 행
    rows = []
    for bean in beans:
        supplier_name = bean.supplier.name if bean.supplier else "-"

        daily = consumption_map.get(bean.id, {})

        # 행 합계
        row_total = sum(daily.values())

        rows.append({
            "green_bean_id": bean.id,
            "green_bean_name": bean.name,
            "supplier_name": supplier_name,
            "is_active": bean.is_active,
            "daily": daily,
            "total": round(row_total, 2),
        })

    # 생두사명 기준 정렬
    rows.sort(key=lambda r: (r["supplier_name"], r["green_bean_name"]))

    # 일별 합계
    date_totals = {}
    for d in dates:
        day_sum = sum(r["daily"].get(d, 0) for r in rows)
        if day_sum > 0:
            date_totals[d] = round(day_sum, 2)

    # 일별 출고량
    shipments_raw = db.query(DailyShipment).filter(
        DailyShipment.shipment_date >= start_date,
        DailyShipment.shipment_date <= end_date,
    ).all()
    shipments = {}
    for s in shipments_raw:
        shipments[s.shipment_date.isoformat()] = s.quantity_kg

    return {
        "year": y,
        "month": m,
        "dates": dates,
        "rows": rows,
        "date_totals": date_totals,
        "grand_total": round(sum(r["total"] for r in rows), 2),
        "shipments": shipments,
    }
