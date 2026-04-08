"""생두 (GreenBean) 스키마"""
from datetime import datetime
from typing import List, Optional

from pydantic import BaseModel, Field


class GreenBeanCreate(BaseModel):
    supplier_ids: List[int] = Field(..., min_length=1, description="생두사 ID 목록")
    name: str = Field(..., min_length=1, max_length=100, description="생두명")
    processing_method: Optional[str] = Field(None, max_length=50, description="가공방식")
    price_per_kg: float = Field(default=0, ge=0, description="참고 가격(원/kg)")

class GreenBeanUpdate(BaseModel):
    name: Optional[str] = Field(None, min_length=1, max_length=100)
    processing_method: Optional[str] = Field(None, max_length=50)
    price_per_kg: Optional[float] = Field(None, ge=0)
    is_active: Optional[bool] = None

class GreenBeanResponse(BaseModel):
    id: int
    supplier_ids: List[int] = []
    supplier_names: List[str] = []
    name: str
    processing_method: Optional[str] = None
    price_per_kg: float
    is_active: bool
    created_at: datetime

    model_config = {"from_attributes": True}
