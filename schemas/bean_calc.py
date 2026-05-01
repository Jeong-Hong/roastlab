"""재고 계산기 저장 기록 스키마"""
from datetime import datetime
from typing import List, Optional

from pydantic import BaseModel, Field


class BeanCalcRecordCreate(BaseModel):
    total_kg: float = Field(..., ge=0)
    bin40_count: int = Field(..., ge=0)
    bin40_net: float = Field(..., ge=0)
    bin60_count: int = Field(..., ge=0)
    bin60_net: float = Field(..., ge=0)
    memo: Optional[str] = ""


class BeanCalcRecordResponse(BaseModel):
    id: int
    created_at: datetime
    total_kg: float
    bin40_count: int
    bin40_net: float
    bin60_count: int
    bin60_net: float
    memo: str = ""

    model_config = {"from_attributes": True}


class BeanCalcRecordList(BaseModel):
    items: List[BeanCalcRecordResponse]
    total: int
    page: int
    size: int
    total_pages: int
