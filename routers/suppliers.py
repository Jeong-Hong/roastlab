"""
생두사(Supplier) CRUD API + 변경 이력 로깅
"""
from typing import List
from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from database import get_db
from models import Supplier
from schemas import SupplierCreate, SupplierUpdate, SupplierResponse
from utils import audit_log

router = APIRouter()


def _log(db: Session, entity_id: int, entity_name: str, action: str, detail: str):
    """Shorthand for supplier audit log."""
    audit_log(db, "supplier", entity_id, entity_name, action, detail)


@router.get("/", response_model=List[SupplierResponse], summary="생두사 목록 조회")
def list_suppliers(db: Session = Depends(get_db)):
    """생두사 목록 조회"""
    return db.query(Supplier).order_by(Supplier.id).all()


@router.get("/{supplier_id}", response_model=SupplierResponse, summary="생두사 상세 조회")
def get_supplier(supplier_id: int, db: Session = Depends(get_db)):
    """생두사 상세 조회"""
    supplier = db.query(Supplier).filter(Supplier.id == supplier_id).first()
    if not supplier:
        raise HTTPException(status_code=404, detail="생두사를 찾을 수 없습니다")
    return supplier


@router.post("/", response_model=SupplierResponse, status_code=201, summary="생두사 등록")
def create_supplier(data: SupplierCreate, db: Session = Depends(get_db)):
    """생두사 등록"""
    existing = db.query(Supplier).filter(Supplier.name == data.name).first()
    if existing:
        raise HTTPException(status_code=400, detail="이미 등록된 생두사명입니다")
    supplier = Supplier(**data.model_dump())
    db.add(supplier)
    db.flush()

    _log(db, supplier.id, supplier.name, "create",
         f"생두사 등록: {supplier.name}")

    db.commit()
    db.refresh(supplier)
    return supplier


@router.put("/{supplier_id}", response_model=SupplierResponse, summary="생두사 정보 수정")
def update_supplier(supplier_id: int, data: SupplierUpdate, db: Session = Depends(get_db)):
    """생두사 정보 수정"""
    supplier = db.query(Supplier).filter(Supplier.id == supplier_id).first()
    if not supplier:
        raise HTTPException(status_code=404, detail="생두사를 찾을 수 없습니다")
    update_data = data.model_dump(exclude_unset=True)

    changes = []
    if "name" in update_data and update_data["name"] != supplier.name:
        if db.query(Supplier).filter(
            Supplier.name == update_data["name"],
            Supplier.id != supplier_id
        ).first():
            raise HTTPException(status_code=400, detail="이미 등록된 생두사명입니다")
        changes.append(f"이름: {supplier.name} → {update_data['name']}")

    if "contact" in update_data and update_data.get("contact") != getattr(supplier, "contact", None):
        changes.append(f"연락처 변경")

    for key, value in update_data.items():
        setattr(supplier, key, value)

    if changes:
        _log(db, supplier.id, supplier.name, "update", ", ".join(changes))

    db.commit()
    db.refresh(supplier)
    return supplier


@router.delete("/{supplier_id}", summary="생두사 삭제")
def delete_supplier(supplier_id: int, db: Session = Depends(get_db)):
    """생두사 삭제 (연관 생두가 없는 경우만)"""
    supplier = db.query(Supplier).filter(Supplier.id == supplier_id).first()
    if not supplier:
        raise HTTPException(status_code=404, detail="생두사를 찾을 수 없습니다")
    if supplier.green_beans:
        raise HTTPException(
            status_code=400,
            detail="등록된 생두가 있어 삭제할 수 없습니다. 먼저 생두를 비활성화하세요."
        )

    _log(db, supplier.id, supplier.name, "delete",
         f"생두사 삭제: {supplier.name}")

    db.delete(supplier)
    db.commit()
    return {"message": "삭제되었습니다"}
