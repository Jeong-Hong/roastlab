"""로스터 (Roaster) 스키마"""
from datetime import datetime
from typing import Optional

from pydantic import BaseModel, Field


class RoasterCreate(BaseModel):
    name: str = Field(..., min_length=1, max_length=100, description="로스터명")
    batch_weight_kg: float = Field(..., gt=0, description="배치당 투입량(kg)")
    output_weight_kg: float = Field(..., gt=0, description="배치당 배출량(kg)")

class RoasterUpdate(BaseModel):
    name: Optional[str] = Field(None, min_length=1, max_length=100)
    batch_weight_kg: Optional[float] = Field(None, gt=0)
    output_weight_kg: Optional[float] = Field(None, gt=0)

class RoasterResponse(BaseModel):
    id: int
    name: str
    batch_weight_kg: float
    output_weight_kg: float = 0
    created_at: datetime

    model_config = {"from_attributes": True}
