"""생산 기록 (ProductionLog) 스키마"""
from datetime import date, datetime
from typing import List

from pydantic import BaseModel, Field


class ProductionCreate(BaseModel):
    production_date: date = Field(default_factory=date.today, description="생산일")
    recipe_id: int = Field(..., description="레시피 ID")
    batch_count: int = Field(..., gt=0, description="배치 수")
    force: bool = Field(default=False, description="재고 부족 경고 무시")

class ConsumptionDetail(BaseModel):
    green_bean_id: int
    green_bean_name: str = ""
    supplier_name: str = ""
    ratio_pct: float
    quantity_kg: float

class ProductionResponse(BaseModel):
    id: int
    production_date: date
    recipe_id: int
    recipe_name: str = ""
    roaster_name: str = ""
    batch_count: int
    total_weight_kg: float = 0
    consumptions: List[ConsumptionDetail] = []
    created_at: datetime

    model_config = {"from_attributes": True}
