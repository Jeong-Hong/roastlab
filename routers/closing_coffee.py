"""
원두(완제품) 결산 API + 입고내역 조회
"""
from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.orm import Session, joinedload
from sqlalchemy import extract

from database import get_db
from models import (
    MonthlyClosingCoffee, ProductionLog, BlendRecipe, StockIn,
    GreenBean, AuditLog, DailyShipment
)
from schemas import CoffeeClosingActualUpdate, CoffeeClosingConfirm

router = APIRouter()


def _calc_system_production(year: int, month: int, db: Session) -> dict:
    """
    당월 원두 기재고 계산 (블렌딩별 세부 포함)
    기재고 = 전월이월(실생산재고) + 당월생산량
    전월 확정 결산이 없으면 수동 전월이월 값을 사용
    """
    prev_month = month - 1
    prev_year = year
    if prev_month == 0:
        prev_month = 12
        prev_year = year - 1

    prev_closing = db.query(MonthlyClosingCoffee).filter(
        MonthlyClosingCoffee.year == prev_year,
        MonthlyClosingCoffee.month == prev_month,
        MonthlyClosingCoffee.is_confirmed == True,
    ).first()

    has_prev_closing = prev_closing is not None

    if has_prev_closing:
        prev_carryover = prev_closing.actual_stock or 0
    else:
        # No confirmed prev closing: check manual_prev_carryover on current month record
        current_record = db.query(MonthlyClosingCoffee).filter(
            MonthlyClosingCoffee.year == year,
            MonthlyClosingCoffee.month == month,
        ).first()
        prev_carryover = (current_record.manual_prev_carryover or 0) if current_record else 0

    from sqlalchemy.orm import joinedload as jl
    logs = db.query(ProductionLog).options(
        jl(ProductionLog.recipe).joinedload(BlendRecipe.roaster)
    ).filter(
        extract("year", ProductionLog.production_date) == year,
        extract("month", ProductionLog.production_date) == month,
    ).all()

    details = {}
    month_production = 0.0
    for log in logs:
        recipe = log.recipe
        if not recipe:
            continue
        output = recipe.output_weight_kg or (recipe.roaster.output_weight_kg if recipe.roaster else 0)
        produced = log.batch_count * output
        month_production += produced
        if recipe.id not in details:
            details[recipe.id] = {
                "recipe_id": recipe.id,
                "name": recipe.name,
                "roaster_name": recipe.roaster.name if recipe.roaster else "",
                "batch_count": 0,
                "total_kg": 0,
            }
        details[recipe.id]["batch_count"] += log.batch_count
        details[recipe.id]["total_kg"] += produced

    detail_list = sorted(details.values(), key=lambda d: (d["roaster_name"], d["name"]))
    for d in detail_list:
        d["total_kg"] = round(d["total_kg"], 2)

    # 당월 출고량 (DailyShipment 합계)
    month_shipment = 0.0
    shipments = db.query(DailyShipment).filter(
        extract("year", DailyShipment.shipment_date) == year,
        extract("month", DailyShipment.shipment_date) == month,
    ).all()
    for s in shipments:
        month_shipment += s.quantity_kg

    system_stock = round(prev_carryover + month_production - month_shipment, 2)

    return {
        "prev_carryover": round(prev_carryover, 2),
        "month_production": round(month_production, 2),
        "month_shipment": round(month_shipment, 2),
        "total": system_stock,
        "details": detail_list,
        "has_prev_closing": has_prev_closing,
    }


@router.get("/coffee", summary="원두 결산 미리보기")
def get_coffee_closing_preview(
    year: int = Query(...),
    month: int = Query(..., ge=1, le=12),
    db: Session = Depends(get_db),
):
    """원두 결산 미리보기"""
    calc = _calc_system_production(year, month, db)

    existing = db.query(MonthlyClosingCoffee).filter(
        MonthlyClosingCoffee.year == year,
        MonthlyClosingCoffee.month == month,
    ).first()

    manual_prev = existing.manual_prev_carryover if existing else None

    if existing:
        return {
            "id": existing.id,
            "year": year, "month": month,
            "prev_carryover": calc["prev_carryover"],
            "month_production": calc["month_production"],
            "month_shipment": calc["month_shipment"],
            "system_production": calc["total"],
            "actual_stock": existing.actual_stock,
            "variance": round(calc["total"] - (existing.actual_stock or 0), 2) if existing.actual_stock is not None else 0,
            "is_confirmed": existing.is_confirmed,
            "details": calc["details"],
            "has_prev_closing": calc["has_prev_closing"],
            "manual_prev_carryover": manual_prev,
        }
    return {
        "id": 0,
        "year": year, "month": month,
        "prev_carryover": calc["prev_carryover"],
        "month_production": calc["month_production"],
        "month_shipment": calc["month_shipment"],
        "system_production": calc["total"],
        "actual_stock": None,
        "variance": 0,
        "is_confirmed": False,
        "details": calc["details"],
        "has_prev_closing": calc["has_prev_closing"],
        "manual_prev_carryover": manual_prev,
    }


@router.put("/coffee/actual-stock", summary="원두 실생산재고 입력/수정")
def update_coffee_actual_stock(data: CoffeeClosingActualUpdate, db: Session = Depends(get_db)):
    """원두 실생산재고 입력/수정"""
    calc = _calc_system_production(data.year, data.month, db)

    existing = db.query(MonthlyClosingCoffee).filter(
        MonthlyClosingCoffee.year == data.year,
        MonthlyClosingCoffee.month == data.month,
    ).first()

    variance = round(calc["total"] - (data.actual_stock or 0), 2) if data.actual_stock is not None else 0

    if existing:
        existing.system_production = calc["total"]
        existing.actual_stock = data.actual_stock
        existing.variance = variance
    else:
        db.add(MonthlyClosingCoffee(
            year=data.year, month=data.month,
            system_production=calc["total"],
            actual_stock=data.actual_stock,
            variance=variance,
        ))
    db.commit()
    return get_coffee_closing_preview(data.year, data.month, db)


@router.post("/coffee/confirm", summary="원두 결산 확정")
def confirm_coffee_closing(data: CoffeeClosingConfirm, db: Session = Depends(get_db)):
    """원두 결산 확정"""
    calc = _calc_system_production(data.year, data.month, db)
    variance = round(calc["total"] - data.actual_stock, 2)

    existing = db.query(MonthlyClosingCoffee).filter(
        MonthlyClosingCoffee.year == data.year,
        MonthlyClosingCoffee.month == data.month,
    ).first()

    if existing:
        existing.system_production = calc["total"]
        existing.actual_stock = data.actual_stock
        existing.variance = variance
        existing.is_confirmed = True
    else:
        db.add(MonthlyClosingCoffee(
            year=data.year, month=data.month,
            system_production=calc["total"],
            actual_stock=data.actual_stock,
            variance=variance,
            is_confirmed=True,
        ))

    db.add(AuditLog(
        entity_type="closing_coffee", entity_id=0,
        entity_name=f"{data.year}년 {data.month}월 원두 결산",
        action="confirm",
        detail=f"기생산량: {calc['total']}kg, 실생산재고: {data.actual_stock}kg, 오차: {variance}kg",
    ))
    db.commit()
    return get_coffee_closing_preview(data.year, data.month, db)


@router.post("/coffee/unconfirm", summary="원두 결산 확정 취소")
def unconfirm_coffee_closing(
    year: int = Query(...),
    month: int = Query(..., ge=1, le=12),
    db: Session = Depends(get_db),
):
    """원두 결산 확정 취소"""
    existing = db.query(MonthlyClosingCoffee).filter(
        MonthlyClosingCoffee.year == year,
        MonthlyClosingCoffee.month == month,
        MonthlyClosingCoffee.is_confirmed == True,
    ).first()
    if not existing:
        raise HTTPException(status_code=404, detail=f"{year}년 {month}월 확정된 원두 결산이 없습니다.")

    existing.is_confirmed = False
    db.add(AuditLog(
        entity_type="closing_coffee", entity_id=0,
        entity_name=f"{year}년 {month}월 원두 결산",
        action="unconfirm",
        detail=f"{year}년 {month}월 원두 결산 확정 취소",
    ))
    db.commit()
    return {"message": f"{year}년 {month}월 원두 결산이 취소되었습니다."}


@router.put("/coffee/manual-carryover", summary="원두 수동 전월이월 입력")
def update_manual_prev_carryover(
    year: int,
    month: int,
    manual_prev_carryover: float,
    db: Session = Depends(get_db),
):
    """전월 확정 결산이 없을 때 수동으로 전월이월 값을 설정"""
    existing = db.query(MonthlyClosingCoffee).filter(
        MonthlyClosingCoffee.year == year,
        MonthlyClosingCoffee.month == month,
    ).first()

    if existing:
        if existing.is_confirmed:
            raise HTTPException(status_code=400, detail="이미 확정된 결산은 수동 이월을 변경할 수 없습니다.")
        existing.manual_prev_carryover = manual_prev_carryover
    else:
        db.add(MonthlyClosingCoffee(
            year=year, month=month,
            manual_prev_carryover=manual_prev_carryover,
        ))

    db.commit()
    return get_coffee_closing_preview(year, month, db)


# ============================================
# 입고내역 조회 (결산 페이지용)
# ============================================

@router.get("/stock-in", summary="결산 페이지용 입고내역 조회")
def get_closing_stock_in(
    year: int = Query(...),
    month: int = Query(..., ge=1, le=12),
    db: Session = Depends(get_db),
):
    """결산 페이지용 해당 월 입고내역 조회"""
    records = db.query(StockIn).options(
        joinedload(StockIn.green_bean).joinedload(GreenBean.supplier),
    ).filter(
        extract("year", StockIn.date) == year,
        extract("month", StockIn.date) == month,
    ).order_by(StockIn.date, StockIn.id).all()

    items = []
    for r in records:
        items.append({
            "id": r.id,
            "stock_date": r.date.isoformat() if r.date else None,
            "green_bean_name": r.green_bean.name if r.green_bean else "",
            "supplier_name": r.green_bean.supplier.name if r.green_bean and r.green_bean.supplier else "",
            "quantity_kg": r.quantity_kg,
            "price_per_kg": r.price_per_kg,
            "total_price": r.total_price,
            "note": r.note or "",
        })

    return {
        "items": items,
        "total_quantity": round(sum(i["quantity_kg"] for i in items), 2),
        "total_price": round(sum(i["total_price"] for i in items), 0),
    }
