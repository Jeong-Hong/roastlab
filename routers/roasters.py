"""
로스터(Roaster) CRUD API
"""
from typing import List

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from database import get_db
from models import Roaster
from schemas import RoasterCreate, RoasterResponse, RoasterUpdate

router = APIRouter()


@router.get("/", response_model=List[RoasterResponse], summary="로스터 목록 조회")
def list_roasters(db: Session = Depends(get_db)):
    """로스터 목록 조회"""
    return db.query(Roaster).order_by(Roaster.name).all()


@router.get("/{roaster_id}", response_model=RoasterResponse, summary="로스터 상세 조회")
def get_roaster(roaster_id: int, db: Session = Depends(get_db)):
    """로스터 상세 조회"""
    roaster = db.query(Roaster).filter(Roaster.id == roaster_id).first()
    if not roaster:
        raise HTTPException(status_code=404, detail="로스터를 찾을 수 없습니다")
    return roaster


@router.post("/", response_model=RoasterResponse, status_code=201, summary="로스터 등록")
def create_roaster(data: RoasterCreate, db: Session = Depends(get_db)):
    """로스터 등록"""
    existing = db.query(Roaster).filter(Roaster.name == data.name).first()
    if existing:
        raise HTTPException(status_code=400, detail="이미 등록된 로스터명입니다")
    roaster = Roaster(**data.model_dump())
    db.add(roaster)
    db.commit()
    db.refresh(roaster)
    return roaster


@router.put("/{roaster_id}", response_model=RoasterResponse, summary="로스터 정보 수정")
def update_roaster(roaster_id: int, data: RoasterUpdate, db: Session = Depends(get_db)):
    """로스터 정보 수정"""
    roaster = db.query(Roaster).filter(Roaster.id == roaster_id).first()
    if not roaster:
        raise HTTPException(status_code=404, detail="로스터를 찾을 수 없습니다")
    update_data = data.model_dump(exclude_unset=True)
    for key, value in update_data.items():
        setattr(roaster, key, value)
    db.commit()
    db.refresh(roaster)
    return roaster


@router.delete("/{roaster_id}", summary="로스터 삭제")
def delete_roaster(roaster_id: int, db: Session = Depends(get_db)):
    """로스터 삭제 (연관 레시피가 없는 경우만)"""
    roaster = db.query(Roaster).filter(Roaster.id == roaster_id).first()
    if not roaster:
        raise HTTPException(status_code=404, detail="로스터를 찾을 수 없습니다")
    if roaster.recipes:
        raise HTTPException(
            status_code=400,
            detail="연관 레시피가 있어 삭제할 수 없습니다."
        )
    db.delete(roaster)
    db.commit()
    return {"message": "삭제되었습니다"}
