"""
재고 계산기 저장 기록 API
40kg/60kg 통 합산 결과를 월별로 저장/조회
"""
import math
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import extract
from sqlalchemy.orm import Session

from database import get_db
from models import BeanCalcRecord
from schemas import BeanCalcRecordCreate, BeanCalcRecordList, BeanCalcRecordResponse

router = APIRouter()


@router.post("/", response_model=BeanCalcRecordResponse, status_code=201, summary="재고 계산 기록 저장")
def create_record(payload: BeanCalcRecordCreate, db: Session = Depends(get_db)):
    record = BeanCalcRecord(
        total_kg=payload.total_kg,
        bin40_count=payload.bin40_count,
        bin40_net=payload.bin40_net,
        bin60_count=payload.bin60_count,
        bin60_net=payload.bin60_net,
        memo=(payload.memo or "")[:200],
    )
    db.add(record)
    db.commit()
    db.refresh(record)
    return record


@router.get("/", response_model=BeanCalcRecordList, summary="재고 계산 기록 목록 (월별 + 페이지네이션)")
def list_records(
    year: Optional[int] = Query(None),
    month: Optional[int] = Query(None, ge=1, le=12),
    page: int = Query(1, ge=1),
    size: int = Query(10, ge=1, le=100),
    db: Session = Depends(get_db),
):
    q = db.query(BeanCalcRecord)
    if year is not None:
        q = q.filter(extract("year", BeanCalcRecord.created_at) == year)
    if month is not None:
        q = q.filter(extract("month", BeanCalcRecord.created_at) == month)

    total = q.count()
    items = (
        q.order_by(BeanCalcRecord.created_at.desc())
        .offset((page - 1) * size)
        .limit(size)
        .all()
    )
    total_pages = max(1, math.ceil(total / size)) if total else 0
    return {
        "items": items,
        "total": total,
        "page": page,
        "size": size,
        "total_pages": total_pages,
    }


@router.delete("/{record_id}", status_code=204, summary="재고 계산 기록 삭제")
def delete_record(record_id: int, db: Session = Depends(get_db)):
    record = db.query(BeanCalcRecord).filter(BeanCalcRecord.id == record_id).first()
    if not record:
        raise HTTPException(status_code=404, detail="기록을 찾을 수 없습니다.")
    db.delete(record)
    db.commit()
    return None
