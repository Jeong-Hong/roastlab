"""
시장단가(생두 시세 조사) API — 텍스트 입력 방식
"""
from datetime import date
from typing import List, Optional

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import desc, distinct
from sqlalchemy.orm import Session

from database import get_db
from models import GreenBeanPriceLog
from schemas import PriceLogCreate, PriceLogResponse

router = APIRouter()


# ── 조사일 목록 조회 (드롭다운용) ──
@router.get("/dates", summary="조사일 목록 조회")
def list_survey_dates(db: Session = Depends(get_db)):
    """등록된 조사일 목록 (최신순)"""
    rows = (
        db.query(distinct(GreenBeanPriceLog.survey_date))
        .order_by(desc(GreenBeanPriceLog.survey_date))
        .all()
    )
    return [r[0].isoformat() for r in rows]


# ── 시세 등록 (동일 생두명+생두사명+조사일이면 업데이트) ──
@router.post("/", response_model=PriceLogResponse, summary="시세 등록/수정")
def create_price_log(data: PriceLogCreate, db: Session = Depends(get_db)):
    existing = (
        db.query(GreenBeanPriceLog)
        .filter_by(
            green_bean_name=data.green_bean_name.strip(),
            supplier_name=data.supplier_name.strip(),
            survey_date=data.survey_date,
        )
        .first()
    )

    if existing:
        existing.price_per_kg = data.price_per_kg
        existing.note = data.note
        db.commit()
        db.refresh(existing)
        return existing
    else:
        log = GreenBeanPriceLog(
            green_bean_name=data.green_bean_name.strip(),
            supplier_name=data.supplier_name.strip(),
            survey_date=data.survey_date,
            price_per_kg=data.price_per_kg,
            note=data.note,
        )
        db.add(log)
        db.commit()
        db.refresh(log)
        return log


# ── 시세 목록 조회 ──
@router.get("/", response_model=List[PriceLogResponse], summary="시세 목록 조회")
def list_price_logs(
    survey_date: Optional[str] = Query(None, description="조사일 필터 (YYYY-MM-DD)"),
    db: Session = Depends(get_db),
):
    q = db.query(GreenBeanPriceLog)
    if survey_date:
        q = q.filter(GreenBeanPriceLog.survey_date == survey_date)
    q = q.order_by(desc(GreenBeanPriceLog.survey_date), GreenBeanPriceLog.supplier_name, GreenBeanPriceLog.green_bean_name)
    return q.all()


# ── 시세 수정 ──
@router.put("/{log_id}", response_model=PriceLogResponse, summary="시세 수정")
def update_price_log(log_id: int, data: PriceLogCreate, db: Session = Depends(get_db)):
    log = db.get(GreenBeanPriceLog, log_id)
    if not log:
        raise HTTPException(status_code=404, detail="시세 기록을 찾을 수 없습니다")
    log.green_bean_name = data.green_bean_name.strip()
    log.supplier_name = data.supplier_name.strip()
    log.survey_date = data.survey_date
    log.price_per_kg = data.price_per_kg
    log.note = data.note
    db.commit()
    db.refresh(log)
    return log


# ── 시세 삭제 ──
@router.delete("/{log_id}", summary="시세 삭제")
def delete_price_log(log_id: int, db: Session = Depends(get_db)):
    log = db.get(GreenBeanPriceLog, log_id)
    if not log:
        raise HTTPException(status_code=404, detail="시세 기록을 찾을 수 없습니다")
    db.delete(log)
    db.commit()
    return {"message": "삭제 완료"}


# ── 비교표 데이터 ──
@router.get("/compare", summary="시세 비교표 데이터")
def compare_prices(
    date1: Optional[str] = Query(None, description="비교 기준일 1 (최신)"),
    date2: Optional[str] = Query(None, description="비교 기준일 2 (이전)"),
    db: Session = Depends(get_db),
):
    # 조사일 목록
    all_dates = (
        db.query(distinct(GreenBeanPriceLog.survey_date))
        .order_by(desc(GreenBeanPriceLog.survey_date))
        .all()
    )
    dates = [r[0] for r in all_dates]

    if not dates:
        return {"dates": [], "date1": None, "date2": None, "items": []}

    d1 = date.fromisoformat(date1) if date1 else dates[0]
    d2 = date.fromisoformat(date2) if date2 else (dates[1] if len(dates) > 1 else None)

    # date1 기록
    logs1 = (
        db.query(GreenBeanPriceLog)
        .filter(GreenBeanPriceLog.survey_date == d1)
        .all()
    )

    # date2 기록 (있으면)
    logs2_map = {}
    if d2:
        logs2 = (
            db.query(GreenBeanPriceLog)
            .filter(GreenBeanPriceLog.survey_date == d2)
            .all()
        )
        for l in logs2:
            logs2_map[(l.green_bean_name, l.supplier_name)] = l.price_per_kg

    items = []
    for log in logs1:
        prev_price = logs2_map.get((log.green_bean_name, log.supplier_name))
        change_pct = None
        if prev_price and prev_price > 0:
            change_pct = round((log.price_per_kg - prev_price) / prev_price * 100, 1)

        items.append({
            "id": log.id,
            "green_bean_name": log.green_bean_name,
            "supplier_name": log.supplier_name,
            "survey_date": log.survey_date.isoformat(),
            "price1": log.price_per_kg,
            "price2": prev_price,
            "change_pct": change_pct,
            "note": log.note,
        })

    # 정렬: 생두사 → 생두명
    items.sort(key=lambda x: (x["supplier_name"], x["green_bean_name"]))

    return {
        "dates": [d.isoformat() for d in dates],
        "date1": d1.isoformat() if d1 else None,
        "date2": d2.isoformat() if d2 else None,
        "items": items,
    }
