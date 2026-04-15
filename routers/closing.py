"""
월말 결산(MonthlyClosing) API — 생두 결산
기재고 자동 계산 → 실재고 수기 입력 → 오차/회계반영/익월이월 계산
"""
from datetime import date
from typing import List

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import extract
from sqlalchemy.orm import Session, joinedload

from database import get_db
from models import AuditLog, DailyConsumption, GreenBean, MonthlyClosing, ProductionLog, StockIn
from schemas import (
    ClosingActualStockUpdate,
    ClosingConfirm,
    ClosingItemResponse,
)
from stock_calc import calc_monthly_stock

router = APIRouter()


def _calc_system_stock(bean_id: int, year: int, month: int, db: Session) -> dict:
    """
    생두별 시스템 기재고 계산
    기재고 = 전월이월 + 당월입고 - 당월소비
    """
    raw = calc_monthly_stock(db, bean_id, year, month)
    return {
        "prev_carryover": round(raw["prev_carryover"], 2),
        "month_in": round(raw["month_in"], 2),
        "month_cons": round(raw["month_cons"], 2),
        "system_stock": round(raw["system_stock"], 2),
    }


@router.get("/", response_model=List[ClosingItemResponse], summary="월말 결산 미리보기")
def get_closing_preview(
    year: int = Query(..., description="결산 연도"),
    month: int = Query(..., ge=1, le=12, description="결산 월"),
    db: Session = Depends(get_db),
):
    """
    월말 결산 미리보기
    활성 생두 + 비활성이지만 해당 월 소비 이력이 있는 생두
    + 전월 이월 > 0인 비활성 생두
    + 당월 입고 이력이 있는 비활성 생두 포함
    """
    prev_month = month - 1
    prev_year = year
    if prev_month == 0:
        prev_month = 12
        prev_year = year - 1

    next_month = month + 1
    next_year = year
    if next_month == 13:
        next_month = 1
        next_year = year + 1
    month_end_exclusive = date(next_year, next_month, 1)

    # 해당 월이 이미 확정된 상태(is_confirmed=True 레코드가 하나라도 있음)면
    # "책이 닫힌" 월로 간주하고 DB에 저장된 레코드에 해당하는 생두만 반환한다.
    # 이후에 추가된 생두가 과거 월 화면을 오염시키지 않도록 하기 위한 락이며,
    # 부분 입력 중(is_confirmed=False만 있는 상태)이나 확정 취소 상태는 락되지 않는다.
    month_locked = db.query(MonthlyClosing.id).filter(
        MonthlyClosing.year == year,
        MonthlyClosing.month == month,
        MonthlyClosing.is_confirmed == True,
    ).first() is not None

    if month_locked:
        # 방어적: 확정된 레코드만 lock된 월 스냅샷에 포함.
        # API 직접 호출 등으로 나중에 미확정 레코드가 끼어들어도 preview가 오염되지 않도록 한다.
        stored_bean_ids = [r[0] for r in db.query(MonthlyClosing.green_bean_id).filter(
            MonthlyClosing.year == year,
            MonthlyClosing.month == month,
            MonthlyClosing.is_confirmed == True,
        ).all()]
        all_beans = db.query(GreenBean).options(
            joinedload(GreenBean.supplier)
        ).filter(GreenBean.id.in_(stored_bean_ids)).all() if stored_bean_ids else []
    else:
        # 결산 대상 월 이후에 생성된 생두는 제외 (그 시점엔 존재하지 않았으므로)
        active_beans = db.query(GreenBean).options(
            joinedload(GreenBean.supplier)
        ).filter(
            GreenBean.is_active == True,
            GreenBean.created_at < month_end_exclusive,
        ).all()

        inactive_bean_ids = db.query(DailyConsumption.green_bean_id).join(
            ProductionLog
        ).filter(
            extract("year", ProductionLog.production_date) == year,
            extract("month", ProductionLog.production_date) == month,
        ).distinct().all()
        inactive_bean_ids = {row[0] for row in inactive_bean_ids}

        carryover_bean_ids = db.query(MonthlyClosing.green_bean_id).filter(
            MonthlyClosing.year == prev_year,
            MonthlyClosing.month == prev_month,
            MonthlyClosing.is_confirmed == True,
            MonthlyClosing.carryover > 0,
        ).all()
        carryover_bean_ids = {row[0] for row in carryover_bean_ids}

        # Inactive beans with stock-in in the current month
        stockin_bean_ids = db.query(StockIn.green_bean_id).filter(
            extract("year", StockIn.date) == year,
            extract("month", StockIn.date) == month,
        ).distinct().all()
        stockin_bean_ids = {row[0] for row in stockin_bean_ids}

        active_ids = {b.id for b in active_beans}
        missing_ids = (inactive_bean_ids | carryover_bean_ids | stockin_bean_ids) - active_ids

        inactive_beans = []
        if missing_ids:
            # 활성 경로와 동일한 created_at 컷오프 적용:
            # 결산 대상 월 이후에 생성된 생두가 소급된 과거 날짜 활동(예: 과거 날짜의 StockIn)
            # 을 통해 preview에 다시 끼어드는 것을 차단한다.
            inactive_beans = db.query(GreenBean).options(
                joinedload(GreenBean.supplier)
            ).filter(
                GreenBean.id.in_(missing_ids),
                GreenBean.created_at < month_end_exclusive,
            ).all()

        all_beans = active_beans + inactive_beans

    all_beans.sort(key=lambda b: (b.supplier.name if b.supplier else "", b.name))

    result = []
    for bean in all_beans:
        calc = _calc_system_stock(bean.id, year, month, db)
        price = bean.price_per_kg or 0

        existing = db.query(MonthlyClosing).filter(
            MonthlyClosing.green_bean_id == bean.id,
            MonthlyClosing.year == year,
            MonthlyClosing.month == month,
        ).first()

        if existing:
            acc_cons = existing.accounting_consumption or 0
            carry = existing.carryover or 0
            result.append(ClosingItemResponse(
                id=existing.id,
                green_bean_id=bean.id,
                green_bean_name=bean.name,
                supplier_name=bean.supplier.name if bean.supplier else "",
                is_bean_active=bean.is_active,
                price_per_kg=price,
                month_consumption=calc["month_cons"],
                system_stock=calc["system_stock"],
                actual_stock=existing.actual_stock,
                variance=existing.variance,
                accounting_consumption=acc_cons,
                consumption_cost=round(acc_cons * price, 0),
                carryover=carry,
                inventory_cost=round(carry * price, 0),
                is_confirmed=existing.is_confirmed,
            ))
        else:
            result.append(ClosingItemResponse(
                id=0,
                green_bean_id=bean.id,
                green_bean_name=bean.name,
                supplier_name=bean.supplier.name if bean.supplier else "",
                is_bean_active=bean.is_active,
                price_per_kg=price,
                month_consumption=calc["month_cons"],
                system_stock=calc["system_stock"],
                actual_stock=None,
                variance=0,
                accounting_consumption=0,
                consumption_cost=0,
                carryover=0,
                inventory_cost=0,
                is_confirmed=False,
            ))

    return result


@router.post("/confirm", response_model=List[ClosingItemResponse], summary="월말 결산 확정")
def confirm_closing(data: ClosingConfirm, db: Session = Depends(get_db)):
    """
    월말 결산 확정
    실재고를 입력받아 오차/회계반영 소비량/익월이월 계산
    """
    result = []

    for item in data.items:
        calc = _calc_system_stock(item.green_bean_id, data.year, data.month, db)
        bean = db.query(GreenBean).options(
            joinedload(GreenBean.supplier)
        ).filter(GreenBean.id == item.green_bean_id).first()
        if not bean:
            raise HTTPException(status_code=404, detail=f"생두 ID {item.green_bean_id}를 찾을 수 없습니다")

        variance = round(calc["system_stock"] - item.actual_stock, 2)
        accounting_consumption = round(calc["month_cons"] + variance, 2)
        carryover = item.actual_stock

        existing = db.query(MonthlyClosing).filter(
            MonthlyClosing.green_bean_id == item.green_bean_id,
            MonthlyClosing.year == data.year,
            MonthlyClosing.month == data.month,
        ).first()

        if existing:
            existing.system_stock = calc["system_stock"]
            existing.actual_stock = item.actual_stock
            existing.variance = variance
            existing.accounting_consumption = accounting_consumption
            existing.carryover = carryover
            existing.is_confirmed = True
            closing = existing
        else:
            closing = MonthlyClosing(
                year=data.year,
                month=data.month,
                green_bean_id=item.green_bean_id,
                system_stock=calc["system_stock"],
                actual_stock=item.actual_stock,
                variance=variance,
                accounting_consumption=accounting_consumption,
                carryover=carryover,
                is_confirmed=True,
            )
            db.add(closing)
            db.flush()

        result.append(ClosingItemResponse(
            id=closing.id,
            green_bean_id=bean.id,
            green_bean_name=bean.name,
            supplier_name=bean.supplier.name if bean.supplier else "",
            is_bean_active=bean.is_active,
            price_per_kg=bean.price_per_kg or 0,
            month_consumption=calc["month_cons"],
            system_stock=calc["system_stock"],
            actual_stock=item.actual_stock,
            variance=variance,
            accounting_consumption=accounting_consumption,
            consumption_cost=round(accounting_consumption * (bean.price_per_kg or 0), 0),
            carryover=carryover,
            inventory_cost=round(carryover * (bean.price_per_kg or 0), 0),
            is_confirmed=True,
        ))

    db.commit()
    return result


@router.post("/unconfirm", summary="월말 결산 확정 취소")
def unconfirm_closing(
    year: int = Query(..., description="결산 연도"),
    month: int = Query(..., ge=1, le=12, description="결산 월"),
    db: Session = Depends(get_db),
):
    """
    월말 결산 확정 취소
    이후 월 결산이 확정된 경우 취소 불가 (연쇄 오염 방지)
    """
    next_month = month + 1
    next_year = year
    if next_month > 12:
        next_month = 1
        next_year = year + 1

    future_confirmed = db.query(MonthlyClosing).filter(
        MonthlyClosing.is_confirmed == True,
        (
            (MonthlyClosing.year == next_year) & (MonthlyClosing.month == next_month)
        ) | (
            MonthlyClosing.year > next_year
        ) | (
            (MonthlyClosing.year == next_year) & (MonthlyClosing.month > next_month)
        )
    ).first()

    if future_confirmed:
        raise HTTPException(
            status_code=409,
            detail=f"이후 월({future_confirmed.year}년 {future_confirmed.month}월) 결산이 확정되어 있어 취소할 수 없습니다. 이후 월부터 취소해주세요."
        )

    closings = db.query(MonthlyClosing).filter(
        MonthlyClosing.year == year,
        MonthlyClosing.month == month,
        MonthlyClosing.is_confirmed == True,
    ).all()

    if not closings:
        raise HTTPException(status_code=404, detail=f"{year}년 {month}월 확정된 결산이 없습니다.")

    count = 0
    for closing in closings:
        closing.is_confirmed = False
        count += 1

    db.add(AuditLog(
        entity_type="closing",
        entity_id=0,
        entity_name=f"{year}년 {month}월 결산",
        action="unconfirm",
        detail=f"{year}년 {month}월 결산 확정 취소 ({count}건)",
    ))

    db.commit()
    return {"message": f"{year}년 {month}월 결산 확정이 취소되었습니다.", "count": count}


@router.put("/actual-stock", response_model=List[ClosingItemResponse], summary="실재고 개별 입력/수정")
def update_actual_stock(data: ClosingActualStockUpdate, db: Session = Depends(get_db)):
    """
    실재고 개별 입력/수정
    입력 즉시 오차·회계반영 소비·익월이월 재계산
    """
    calc = _calc_system_stock(data.green_bean_id, data.year, data.month, db)
    bean = db.query(GreenBean).options(
        joinedload(GreenBean.supplier)
    ).filter(GreenBean.id == data.green_bean_id).first()
    if not bean:
        raise HTTPException(status_code=404, detail="생두를 찾을 수 없습니다")

    if data.actual_stock is not None:
        variance = round(calc["system_stock"] - data.actual_stock, 2)
        accounting_consumption = round(calc["month_cons"] + variance, 2)
        carryover = data.actual_stock
    else:
        variance = None
        accounting_consumption = None
        carryover = None

    existing = db.query(MonthlyClosing).filter(
        MonthlyClosing.green_bean_id == data.green_bean_id,
        MonthlyClosing.year == data.year,
        MonthlyClosing.month == data.month,
    ).first()

    if existing:
        existing.system_stock = calc["system_stock"]
        existing.actual_stock = data.actual_stock
        existing.variance = variance
        existing.accounting_consumption = accounting_consumption
        existing.carryover = carryover
    else:
        closing = MonthlyClosing(
            year=data.year,
            month=data.month,
            green_bean_id=data.green_bean_id,
            system_stock=calc["system_stock"],
            actual_stock=data.actual_stock,
            variance=variance,
            accounting_consumption=accounting_consumption,
            carryover=carryover,
            is_confirmed=False,
        )
        db.add(closing)

    db.commit()

    return get_closing_preview(data.year, data.month, db)
