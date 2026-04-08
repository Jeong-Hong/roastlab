"""R&D 시뮬레이션 스키마"""
from datetime import datetime
from typing import List, Optional

from pydantic import BaseModel, Field


class SimulationItemCreate(BaseModel):
    green_bean_id: Optional[int] = None
    ratio_pct: float = Field(..., gt=0, le=100)
    custom_bean_name: Optional[str] = Field(None, max_length=100)
    custom_price_per_kg: Optional[float] = Field(None, ge=0)

class SimulationCreate(BaseModel):
    name: str = Field(..., min_length=1, max_length=200)
    base_recipe_id: Optional[int] = None
    roaster_id: int
    note: str = Field(default="")
    items: List[SimulationItemCreate] = Field(..., min_length=1)

class SimulationUpdate(BaseModel):
    name: Optional[str] = Field(None, min_length=1, max_length=200)
    roaster_id: Optional[int] = None
    status: Optional[str] = None
    note: Optional[str] = None
    items: Optional[List[SimulationItemCreate]] = None

class SimulationItemResponse(BaseModel):
    green_bean_id: Optional[int] = None
    green_bean_name: str = ""
    supplier_name: str = ""
    ratio_pct: float
    cost_contribution: float = 0
    is_custom: bool = False
    custom_bean_name: Optional[str] = None
    custom_price_per_kg: Optional[float] = None

    model_config = {"from_attributes": True}

class SimulationResponse(BaseModel):
    id: int
    name: str
    base_recipe_id: Optional[int] = None
    base_recipe_name: str = ""
    roaster_id: int
    roaster_name: str = ""
    status: str
    note: str
    items: List[SimulationItemResponse] = []
    cost_per_batch: float = 0
    cost_per_kg: float = 0
    created_at: datetime

    model_config = {"from_attributes": True}
