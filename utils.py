"""
Shared utility functions for routers.
Consolidates duplicated helpers: closing lock check, audit logging.
"""
from datetime import date

from fastapi import HTTPException
from sqlalchemy.orm import Session

from models import AuditLog, MonthlyClosing


def check_closing_lock(db: Session, target_date: date):
    """Block modifications if the month's closing is confirmed."""
    closing = db.query(MonthlyClosing).filter(
        MonthlyClosing.year == target_date.year,
        MonthlyClosing.month == target_date.month,
        MonthlyClosing.is_confirmed == True,
    ).first()
    if closing:
        raise HTTPException(
            status_code=409,
            detail=f"{target_date.year}년 {target_date.month}월은 결산이 확정되어 수정/삭제할 수 없습니다."
        )


def audit_log(
    db: Session,
    entity_type: str,
    entity_id: int,
    entity_name: str,
    action: str,
    detail: str,
    username: str = "",
):
    """Record an audit log entry."""
    db.add(AuditLog(
        entity_type=entity_type,
        entity_id=entity_id,
        entity_name=entity_name,
        action=action,
        detail=detail,
        username=username,
    ))
