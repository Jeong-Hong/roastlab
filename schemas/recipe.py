"""블렌딩 레시피 (BlendRecipe) + 배합 항목 (RecipeItem) 스키마"""
from datetime import datetime
from typing import List, Optional

from pydantic import BaseModel, Field


class RecipeItemCreate(BaseModel):
    green_bean_id: int
    ratio_pct: float = Field(..., gt=0, le=100, description="배합비(%)")

class RecipeItemResponse(BaseModel):
    id: int
    green_bean_id: int
    green_bean_name: str = ""
    supplier_name: str = ""
    ratio_pct: float

    model_config = {"from_attributes": True}


class RecipeCreate(BaseModel):
    name: str = Field(..., min_length=1, max_length=100, description="블렌딩명")
    description: str = Field(default="", description="레시피 설명")
    roaster_id: int = Field(..., description="로스터 ID")
    items: List[RecipeItemCreate] = Field(..., min_length=1, description="배합 항목 (합계 100%)")
    output_weight_kg: Optional[float] = Field(None, description="블렌딩별 배출량(kg), 미입력 시 로스터 기본값")
    tag: Optional[str] = Field(None, description="태그 (blend, discontinued)")

class RecipeUpdate(BaseModel):
    name: Optional[str] = Field(None, min_length=1, max_length=100)
    description: Optional[str] = None
    roaster_id: Optional[int] = None
    is_active: Optional[bool] = None
    items: Optional[List[RecipeItemCreate]] = None
    output_weight_kg: Optional[float] = None
    tag: Optional[str] = None

class RecipeResponse(BaseModel):
    id: int
    name: str
    description: str = ""
    roaster_id: int
    roaster_name: str = ""
    batch_weight_kg: float = 0
    is_active: bool
    tag: Optional[str] = None
    items: List[RecipeItemResponse] = []
    cost_per_batch: float = 0
    cost_per_kg: float = 0
    output_weight_kg: Optional[float] = None
    sort_order: int = 0
    created_at: datetime

    model_config = {"from_attributes": True}
