"""공통 스키마: 변경 이력, 시장단가, To-Do"""
from datetime import date, datetime
from typing import Optional

from pydantic import BaseModel, Field


# 변경 이력 (Audit Log)
class AuditLogResponse(BaseModel):
    id: int
    entity_type: str
    entity_id: Optional[int] = None
    entity_name: str = ""
    action: str
    detail: str = ""
    created_at: datetime

    model_config = {"from_attributes": True}


# 시장단가 (GreenBeanPriceLog)
class PriceLogCreate(BaseModel):
    green_bean_name: str = Field(..., min_length=1, max_length=100, description="생두명")
    supplier_name: str = Field(..., min_length=1, max_length=100, description="생두사명")
    survey_date: date = Field(default_factory=date.today, description="조사일")
    price_per_kg: float = Field(..., gt=0, description="조사 단가(원/kg)")
    note: str = Field(default="", description="메모")

class PriceLogResponse(BaseModel):
    id: int
    green_bean_name: str
    supplier_name: str
    survey_date: date
    price_per_kg: float
    note: str = ""
    created_at: datetime

    model_config = {"from_attributes": True}


# To-Do
class TodoCreate(BaseModel):
    content: str = Field(..., min_length=1, max_length=500, description="할 일 내용")
    scheduled_date: Optional[date] = Field(None, description="예정일 (YYYY-MM-DD), 생략 시 미지정")

class TodoUpdate(BaseModel):
    """부분 업데이트. 필드 생략 = 변경 없음, null 전송 = 값 비우기 (라우터에서 model_fields_set으로 구분)."""
    content: Optional[str] = Field(None, min_length=1, max_length=500)
    is_done: Optional[bool] = None
    scheduled_date: Optional[date] = Field(None, description="예정일. null 명시 시 미지정으로 이동")

class TodoResponse(BaseModel):
    id: int
    content: str
    is_done: bool
    scheduled_date: Optional[date] = None
    created_at: datetime

    model_config = {"from_attributes": True}
