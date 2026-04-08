"""
생두 재고 계산 공통 유틸리티.
3가지 패턴을 통합하여 중복 제거:
  - cumulative: 전체 입고 - 전체 소비
  - closing_aware: 확정 결산 이월 + 이후 입출고
  - monthly: 전월이월 + 당월입고 - 당월소비
모든 함수는 raw float를 반환하며, 반올림은 호출자가 결정.
"""
from datetime import date

from sqlalchemy import extract, func
from sqlalchemy.orm import Session

from models import DailyConsumption, MonthlyClosing, ProductionLog, StockIn


def calc_cumulative_stock(db: Session, green_bean_id: int) -> float:
    """전체 입고 - 전체 소비 (단순 누적)."""
    total_in = db.query(
        func.coalesce(func.sum(StockIn.quantity_kg), 0)
    ).filter(StockIn.green_bean_id == green_bean_id).scalar()

    total_out = db.query(
        func.coalesce(func.sum(DailyConsumption.quantity_kg), 0)
    ).filter(DailyConsumption.green_bean_id == green_bean_id).scalar()

    return float(total_in) - float(total_out)


def calc_closing_aware_stock(db: Session, green_bean_id: int) -> float:
    """
    확정 결산이 있으면 이월 + 이후 입출고, 없으면 cumulative 폴백.
    대시보드 재고 알림, stock-totals 등에서 사용.
    """
    latest_closing = db.query(MonthlyClosing).filter(
        MonthlyClosing.green_bean_id == green_bean_id,
        MonthlyClosing.is_confirmed == True,
    ).order_by(
        MonthlyClosing.year.desc(), MonthlyClosing.month.desc()
    ).first()

    if not latest_closing:
        return calc_cumulative_stock(db, green_bean_id)

    cy, cm = latest_closing.year, latest_closing.month
    if cm == 12:
        after_date = date(cy + 1, 1, 1)
    else:
        after_date = date(cy, cm + 1, 1)

    base = latest_closing.carryover or 0

    post_in = db.query(
        func.coalesce(func.sum(StockIn.quantity_kg), 0)
    ).filter(
        StockIn.green_bean_id == green_bean_id,
        StockIn.date >= after_date,
    ).scalar()

    post_out = db.query(
        func.coalesce(func.sum(DailyConsumption.quantity_kg), 0)
    ).join(ProductionLog).filter(
        DailyConsumption.green_bean_id == green_bean_id,
        ProductionLog.production_date >= after_date,
    ).scalar()

    return float(base) + float(post_in) - float(post_out)


def calc_monthly_stock(
    db: Session, green_bean_id: int, year: int, month: int
) -> dict:
    """
    월별 재고 계산: 전월이월 + 당월입고 - 당월소비.
    결산 미리보기, 재고 현황 조회에서 사용.
    반환: {prev_carryover, month_in, month_cons, system_stock} (raw float)
    """
    prev_month = month - 1
    prev_year = year
    if prev_month == 0:
        prev_month = 12
        prev_year = year - 1

    prev_closing = db.query(MonthlyClosing).filter(
        MonthlyClosing.green_bean_id == green_bean_id,
        MonthlyClosing.year == prev_year,
        MonthlyClosing.month == prev_month,
        MonthlyClosing.is_confirmed == True,
    ).first()

    if prev_closing:
        prev_carryover = float(prev_closing.carryover)
    else:
        month_start = date(year, month, 1)
        total_in = db.query(
            func.coalesce(func.sum(StockIn.quantity_kg), 0)
        ).filter(
            StockIn.green_bean_id == green_bean_id,
            StockIn.date < month_start,
        ).scalar()
        total_out = db.query(
            func.coalesce(func.sum(DailyConsumption.quantity_kg), 0)
        ).join(ProductionLog).filter(
            DailyConsumption.green_bean_id == green_bean_id,
            ProductionLog.production_date < month_start,
        ).scalar()
        prev_carryover = float(total_in) - float(total_out)

    month_in = float(db.query(
        func.coalesce(func.sum(StockIn.quantity_kg), 0)
    ).filter(
        StockIn.green_bean_id == green_bean_id,
        extract("year", StockIn.date) == year,
        extract("month", StockIn.date) == month,
    ).scalar())

    month_cons = float(db.query(
        func.coalesce(func.sum(DailyConsumption.quantity_kg), 0)
    ).join(ProductionLog).filter(
        DailyConsumption.green_bean_id == green_bean_id,
        extract("year", ProductionLog.production_date) == year,
        extract("month", ProductionLog.production_date) == month,
    ).scalar())

    return {
        "prev_carryover": prev_carryover,
        "month_in": month_in,
        "month_cons": month_cons,
        "system_stock": prev_carryover + month_in - month_cons,
    }
