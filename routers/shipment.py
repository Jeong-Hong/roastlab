"""
일일 출고량(DailyShipment) API
날짜별 출고량 조회/저장
"""
from datetime import date

from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session

from database import get_db
from models import DailyShipment

router = APIRouter()


@router.get("/shipment/", summary="출고량 조회")
def get_shipment(shipment_date: date = Query(...), db: Session = Depends(get_db)):
    """특정 날짜의 출고량 조회"""
    record = db.query(DailyShipment).filter(DailyShipment.shipment_date == shipment_date).first()
    return {"shipment_date": str(shipment_date), "quantity_kg": record.quantity_kg if record else 0}


@router.post("/shipment/", summary="출고량 저장")
def save_shipment(shipment_date: date = Query(...), quantity_kg: float = Query(..., ge=0), db: Session = Depends(get_db)):
    """출고량 저장 (upsert — 날짜당 1건)"""
    record = db.query(DailyShipment).filter(DailyShipment.shipment_date == shipment_date).first()
    if record:
        record.quantity_kg = quantity_kg
    else:
        record = DailyShipment(shipment_date=shipment_date, quantity_kg=quantity_kg)
        db.add(record)
    db.commit()
    return {"shipment_date": str(shipment_date), "quantity_kg": quantity_kg}
