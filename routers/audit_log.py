"""
변경 이력(Audit Log) 조회 API
"""
from typing import List
from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session

from database import get_db
from models import AuditLog
from schemas import AuditLogResponse

router = APIRouter()


@router.get("/", summary="변경 이력 목록 조회")
def list_audit_logs(
    entity_type: str = Query(None, description="엔티티 타입 필터 (green_bean 등)"),
    entity_id: int = Query(None, description="엔티티 ID 필터"),
    limit: int = Query(20, ge=1, le=200, description="조회 건수"),
    offset: int = Query(0, ge=0, description="오프셋"),
    db: Session = Depends(get_db),
):
    """변경 이력 목록 조회 (최신순, 페이지네이션)"""
    query = db.query(AuditLog)
    if entity_type:
        query = query.filter(AuditLog.entity_type == entity_type)
    if entity_id is not None:
        query = query.filter(AuditLog.entity_id == entity_id)
    total = query.count()
    logs = query.order_by(AuditLog.created_at.desc()).offset(offset).limit(limit).all()
    return {"items": [AuditLogResponse.model_validate(l) for l in logs], "total": total}

