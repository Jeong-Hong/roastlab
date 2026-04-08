"""월말 결산 스키마 (생두 + 원두)"""
from typing import List, Optional

from pydantic import BaseModel, Field


# 생두 결산
class ClosingItemUpdate(BaseModel):
    green_bean_id: int
    actual_stock: float = Field(..., ge=0, description="실재고(kg)")

class ClosingActualStockUpdate(BaseModel):
    green_bean_id: int
    actual_stock: Optional[float] = Field(None, ge=0, description="실재고(kg)")
    year: int
    month: int

class ClosingItemResponse(BaseModel):
    id: int
    green_bean_id: int
    green_bean_name: str = ""
    supplier_name: str = ""
    is_bean_active: bool = True
    price_per_kg: float = 0
    month_consumption: float = 0
    system_stock: float
    actual_stock: Optional[float] = None
    variance: Optional[float] = None
    accounting_consumption: Optional[float] = None
    consumption_cost: Optional[float] = None
    carryover: Optional[float] = None
    inventory_cost: Optional[float] = None
    is_confirmed: bool

    model_config = {"from_attributes": True}

class ClosingConfirm(BaseModel):
    year: int
    month: int
    items: List[ClosingItemUpdate]


# 원두 결산
class CoffeeClosingResponse(BaseModel):
    id: int = 0
    year: int
    month: int
    system_production: float = 0
    actual_stock: Optional[float] = None
    variance: float = 0
    is_confirmed: bool = False
    details: list = []

class CoffeeClosingActualUpdate(BaseModel):
    year: int
    month: int
    actual_stock: Optional[float] = Field(None, ge=0)

class CoffeeClosingConfirm(BaseModel):
    year: int
    month: int
    actual_stock: float = Field(..., ge=0)
