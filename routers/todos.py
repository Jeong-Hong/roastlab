"""
To-Do CRUD API
대시보드 To-Do 리스트 관리
"""
from typing import List

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from database import get_db
from models import AuditLog, TodoItem
from schemas import TodoCreate, TodoResponse, TodoUpdate

router = APIRouter()


@router.get("/", response_model=List[TodoResponse], summary="할 일 목록 조회")
def get_todos(db: Session = Depends(get_db)):
    """할 일 목록 조회 (미완료 우선, 생성일 역순)"""
    return (
        db.query(TodoItem)
        .order_by(TodoItem.is_done.asc(), TodoItem.created_at.desc())
        .all()
    )


@router.post("/", response_model=TodoResponse, status_code=201, summary="할 일 추가")
def create_todo(payload: TodoCreate, db: Session = Depends(get_db)):
    """할 일 추가 (선택: 예정일)"""
    item = TodoItem(content=payload.content, scheduled_date=payload.scheduled_date)
    db.add(item)
    db.flush()
    detail = f'할 일 추가: "{payload.content}"'
    if payload.scheduled_date is not None:
        _d = payload.scheduled_date
        detail += f" (예정일 {_d.month}/{_d.day})"
    db.add(AuditLog(
        entity_type="todo", entity_id=item.id,
        entity_name=payload.content[:80],
        action="create", detail=detail,
    ))
    db.commit()
    db.refresh(item)
    return item


@router.put("/{todo_id}", response_model=TodoResponse, summary="할 일 수정")
def update_todo(todo_id: int, payload: TodoUpdate, db: Session = Depends(get_db)):
    """할 일 수정 (내용 또는 완료 상태)"""
    item = db.get(TodoItem, todo_id)
    if not item:
        raise HTTPException(status_code=404, detail="항목을 찾을 수 없습니다")
    if payload.content is not None and payload.content != item.content:
        old_content = item.content
        item.content = payload.content
        db.add(AuditLog(
            entity_type="todo", entity_id=item.id,
            entity_name=payload.content[:80],
            action="update", detail=f'할 일 수정: "{old_content}" → "{payload.content}"',
        ))
    if payload.is_done is not None:
        old_done = item.is_done
        item.is_done = payload.is_done
        if old_done != payload.is_done:
            action = "complete" if payload.is_done else "reopen"
            label = "완료" if payload.is_done else "미완료로 변경"
            db.add(AuditLog(
                entity_type="todo", entity_id=item.id,
                entity_name=item.content[:80],
                action=action, detail=f'할 일 {label}: "{item.content}"',
            ))
    db.commit()
    db.refresh(item)
    return item


@router.delete("/{todo_id}", summary="할 일 삭제")
def delete_todo(todo_id: int, db: Session = Depends(get_db)):
    """할 일 삭제 (영구 삭제)"""
    item = db.get(TodoItem, todo_id)
    if not item:
        raise HTTPException(status_code=404, detail="항목을 찾을 수 없습니다")
    db.add(AuditLog(
        entity_type="todo", entity_id=item.id,
        entity_name=item.content[:80],
        action="delete", detail=f'할 일 삭제: "{item.content}"',
    ))
    db.delete(item)
    db.commit()
    return {"message": "삭제 완료"}

