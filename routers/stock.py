"""
입고(StockIn) + 재고(Inventory) API
입고 등록 → 생두 참고가격 자동 갱신
재고 현황 = 전월이월 + 당월입고 - 당월소비
"""
from datetime import date
from typing import List
from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.orm import Session, joinedload
from sqlalchemy import func, extract, or_
from cache import cache_invalidate

from database import get_db
from models import StockIn, GreenBean, Supplier, DailyConsumption, MonthlyClosing, ProductionLog
from routers.cost_analysis import record_cost_change
from schemas import (
    StockInCreate, StockInResponse,
    InventoryItem, InventorySummary
)
from utils import check_closing_lock, audit_log
from stock_calc import calc_monthly_stock

router = APIRouter()


def _log(db, entity_id, entity_name, action, detail):
    """Shorthand for stock_in audit log."""
    audit_log(db, "stock_in", entity_id, entity_name, action, detail)


# ──────────────────────────────────────────────
# 입고 관리
# ──────────────────────────────────────────────
@router.get("/in/monthly-summary", summary="당월 매입 요약")
def monthly_stock_summary(db: Session = Depends(get_db)):
    """당월 매입 요약 (매입금액 합계, 건수, 수량)"""
    today = date.today()
    total_amount = db.query(func.coalesce(func.sum(StockIn.total_price), 0)).filter(
        extract("year", StockIn.date) == today.year,
        extract("month", StockIn.date) == today.month,
    ).scalar()
    total_count = db.query(func.count(StockIn.id)).filter(
        extract("year", StockIn.date) == today.year,
        extract("month", StockIn.date) == today.month,
    ).scalar()
    total_qty = db.query(func.coalesce(func.sum(StockIn.quantity_kg), 0)).filter(
        extract("year", StockIn.date) == today.year,
        extract("month", StockIn.date) == today.month,
    ).scalar()
    return {
        "year": today.year,
        "month": today.month,
        "total_amount": float(total_amount),
        "total_count": int(total_count),
        "total_qty_kg": float(total_qty),
    }


@router.get("/in", summary="입고 이력 조회")
def list_stock_in(
    green_bean_id: int = Query(None, description="생두 필터"),
    supplier_id: int = Query(None, description="공급업체 필터"),
    search: str = Query(None, description="생두명/공급업체 검색"),
    limit: int = Query(20, ge=1, le=200, description="조회 건수"),
    offset: int = Query(0, ge=0, description="오프셋"),
    db: Session = Depends(get_db),
):
    """입고 이력 조회 (페이지네이션)"""
    query = db.query(StockIn).options(
        joinedload(StockIn.green_bean).joinedload(GreenBean.supplier),
    )
    if green_bean_id:
        query = query.filter(StockIn.green_bean_id == green_bean_id)
    if supplier_id:
        query = query.join(StockIn.green_bean).filter(GreenBean.supplier_id == supplier_id)
    if search:
        search_term = f"%{search}%"
        query = query.join(StockIn.green_bean).outerjoin(GreenBean.supplier).filter(
            or_(
                GreenBean.name.ilike(search_term),
                Supplier.name.ilike(search_term),
            )
        )
    total = query.count()
    records = query.order_by(StockIn.date.desc(), StockIn.id.desc()).offset(offset).limit(limit).all()

    items = []
    for r in records:
        items.append(StockInResponse(
            id=r.id,
            stock_date=r.date,
            green_bean_id=r.green_bean_id,
            green_bean_name=r.green_bean.name if r.green_bean else "",
            supplier_name=r.green_bean.supplier.name if r.green_bean and r.green_bean.supplier else "",
            quantity_kg=r.quantity_kg,
            price_per_kg=r.price_per_kg,
            total_price=r.total_price,
            note=r.note,
            created_at=r.created_at,
        ))
    return {"items": items, "total": total}


@router.post("/in", response_model=StockInResponse, status_code=201, summary="입고 등록")
def create_stock_in(data: StockInCreate, db: Session = Depends(get_db)):
    """
    입고 등록
    → 총액 자동 계산
    → 생두 마스터의 참고 가격을 최신 입고가로 자동 갱신
    """
    bean = db.query(GreenBean).options(
        joinedload(GreenBean.supplier)
    ).filter(GreenBean.id == data.green_bean_id).first()
    if not bean:
        raise HTTPException(status_code=404, detail="생두를 찾을 수 없습니다")

    # 결산 잠금 체크 (과거 날짜 입고 시)
    check_closing_lock(db, data.stock_date)

    total_price = round(data.quantity_kg * data.price_per_kg, 0)

    # 가중평균 계산을 위해 현재 재고량 먼저 조회
    current_stock_qty = round(
        db.query(func.coalesce(func.sum(StockIn.quantity_kg), 0))
        .filter(StockIn.green_bean_id == bean.id).scalar()
        - db.query(func.coalesce(func.sum(DailyConsumption.quantity_kg), 0))
        .filter(DailyConsumption.green_bean_id == bean.id).scalar()
    , 2)

    # 가중평균 단가 계산
    if current_stock_qty > 0 and bean.price_per_kg and bean.price_per_kg > 0:
        existing_value = current_stock_qty * bean.price_per_kg
        new_value = data.quantity_kg * data.price_per_kg
        total_qty = current_stock_qty + data.quantity_kg
        new_avg_price = round((existing_value + new_value) / total_qty, 0)
    else:
        new_avg_price = data.price_per_kg

    # 입고 기록 생성
    stock_in = StockIn(
        date=data.stock_date,
        green_bean_id=data.green_bean_id,
        quantity_kg=data.quantity_kg,
        price_per_kg=data.price_per_kg,
        total_price=total_price,
        note=data.note,
    )
    db.add(stock_in)

    # 생두 마스터 참고 가격 갱신 (가중평균법)
    bean.price_per_kg = new_avg_price

    db.flush()

    supplier_name = bean.supplier.name if bean.supplier else ""
    _log(db, stock_in.id, bean.name, "create",
         f"입고: [{supplier_name}] {bean.name} / {data.quantity_kg}kg / {data.price_per_kg:,.0f}원/kg")

    # 원가 이력 기록
    record_cost_change(db, bean.id, f"{bean.name} 입고 ({data.price_per_kg:,.0f}원/kg)")

    db.commit()
    db.refresh(stock_in)
    cache_invalidate("dashboard:")

    return StockInResponse(
        id=stock_in.id,
        stock_date=stock_in.date,
        green_bean_id=stock_in.green_bean_id,
        green_bean_name=bean.name,
        supplier_name=bean.supplier.name if bean.supplier else "",
        quantity_kg=stock_in.quantity_kg,
        price_per_kg=stock_in.price_per_kg,
        total_price=stock_in.total_price,
        note=stock_in.note,
        created_at=stock_in.created_at,
    )


@router.delete("/in/{stock_in_id}", summary="입고 기록 삭제")
def delete_stock_in(stock_in_id: int, db: Session = Depends(get_db)):
    """입고 기록 삭제"""
    record = db.query(StockIn).options(
        joinedload(StockIn.green_bean).joinedload(GreenBean.supplier),
    ).filter(StockIn.id == stock_in_id).first()
    if not record:
        raise HTTPException(status_code=404, detail="입고 기록을 찾을 수 없습니다")

    # 결산 잠금 체크
    check_closing_lock(db, record.date)

    bean_name = record.green_bean.name if record.green_bean else ""
    supplier_name = record.green_bean.supplier.name if record.green_bean and record.green_bean.supplier else ""
    _log(db, record.id, bean_name, "delete",
         f"입고 삭제: [{supplier_name}] {bean_name} / {record.quantity_kg}kg")

    db.delete(record)
    db.commit()
    return {"message": "삭제되었습니다"}


# ──────────────────────────────────────────────
# 전체 누적 재고 (결산 반영)
# ──────────────────────────────────────────────
@router.get("/stock-totals", summary="전체 누적 재고 조회")
def get_stock_totals(db: Session = Depends(get_db)):
    """NOTE: 성능 최적화를 위해 배치 GROUP BY 쿼리 사용.
    개별 생두 재고 로직은 stock_calc.calc_closing_aware_stock과 동일.
    All green beans' cumulative stock (closing-aware).
    If a confirmed closing exists: carryover + post-closing stock_in - post-closing consumption.
    Otherwise: total stock_in - total consumption.
    Used by the replacement modal's stock badge display.
    """
    # Collect all green bean IDs that have any stock activity
    in_totals = (
        db.query(
            StockIn.green_bean_id,
            func.coalesce(func.sum(StockIn.quantity_kg), 0).label("total_in"),
        )
        .group_by(StockIn.green_bean_id)
        .all()
    )
    out_totals = (
        db.query(
            DailyConsumption.green_bean_id,
            func.coalesce(func.sum(DailyConsumption.quantity_kg), 0).label("total_out"),
        )
        .group_by(DailyConsumption.green_bean_id)
        .all()
    )
    in_map = {row.green_bean_id: float(row.total_in) for row in in_totals}
    out_map = {row.green_bean_id: float(row.total_out) for row in out_totals}

    # Also include beans that only have closing records (no stock_in/consumption)
    closing_beans = (
        db.query(MonthlyClosing.green_bean_id)
        .filter(MonthlyClosing.is_confirmed == True, MonthlyClosing.carryover > 0)
        .distinct()
        .all()
    )

    all_ids = set(in_map.keys()) | set(out_map.keys()) | {r[0] for r in closing_beans}

    # Get latest confirmed closing for each bean
    latest_closings = {}
    closings = (
        db.query(MonthlyClosing)
        .filter(MonthlyClosing.is_confirmed == True)
        .order_by(MonthlyClosing.year.desc(), MonthlyClosing.month.desc())
        .all()
    )
    for c in closings:
        if c.green_bean_id not in latest_closings:
            latest_closings[c.green_bean_id] = c

    result = {}
    for gid in all_ids:
        closing = latest_closings.get(gid)
        if closing:
            # Calculate next month start date from closing period
            cy, cm = closing.year, closing.month
            if cm == 12:
                next_start = date(cy + 1, 1, 1)
            else:
                next_start = date(cy, cm + 1, 1)

            # Post-closing stock in
            post_in = db.query(
                func.coalesce(func.sum(StockIn.quantity_kg), 0)
            ).filter(
                StockIn.green_bean_id == gid,
                StockIn.date >= next_start,
            ).scalar()

            # Post-closing consumption
            post_out = db.query(
                func.coalesce(func.sum(DailyConsumption.quantity_kg), 0)
            ).join(ProductionLog).filter(
                DailyConsumption.green_bean_id == gid,
                ProductionLog.production_date >= next_start,
            ).scalar()

            result[str(gid)] = round(closing.carryover + float(post_in) - float(post_out), 2)
        else:
            # No confirmed closing: simple cumulative calculation
            result[str(gid)] = round(in_map.get(gid, 0) - out_map.get(gid, 0), 2)

    return result


# ──────────────────────────────────────────────
# 재고 현황
# ──────────────────────────────────────────────
@router.get("/inventory", response_model=InventorySummary, summary="재고 현황 조회")
def get_inventory(
    year: int = Query(None, description="기준 연도"),
    month: int = Query(None, description="기준 월"),
    db: Session = Depends(get_db),
):
    """
    재고 현황 조회
    현재 재고 = 전월이월(결산 확정값) + 당월 입고 - 당월 소비
    결산 미완료 시 전체 누적으로 계산
    """
    today = date.today()
    if not year:
        year = today.year
    if not month:
        month = today.month

    # 활성 생두 조회 (공급업체별 → 생두명 순 정렬)
    beans = db.query(GreenBean).options(
        joinedload(GreenBean.supplier)
    ).filter(GreenBean.is_active == True).outerjoin(Supplier).order_by(Supplier.name, GreenBean.name).all()

    items = []
    total_stock = 0
    total_in = 0
    total_consumption = 0

    for bean in beans:
        raw = calc_monthly_stock(db, bean.id, year, month)
        prev_carryover = raw["prev_carryover"]
        month_in_val = raw["month_in"]
        month_cons_val = raw["month_cons"]
        current = raw["system_stock"]

        items.append(InventoryItem(
            green_bean_id=bean.id,
            green_bean_name=bean.name,
            supplier_name=bean.supplier.name if bean.supplier else "",
            price_per_kg=bean.price_per_kg or 0,
            previous_carryover=round(prev_carryover, 2),
            month_stock_in=round(month_in_val, 2),
            month_consumption=round(month_cons_val, 2),
            current_stock=round(current, 2),
        ))

        total_stock += current
        total_in += month_in_val
        total_consumption += month_cons_val

    return InventorySummary(
        total_stock_kg=round(total_stock, 2),
        month_stock_in_kg=round(total_in, 2),
        month_consumption_kg=round(total_consumption, 2),
        items=items,
    )
