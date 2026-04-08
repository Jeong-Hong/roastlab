"""입고 (StockIn) + 재고 (Inventory) 스키마"""
from datetime import date, datetime
from typing import List

from pydantic import BaseModel, Field


class StockInCreate(BaseModel):
    stock_date: date = Field(default_factory=date.today, description="입고일")
    green_bean_id: int = Field(..., description="생두 ID")
    quantity_kg: float = Field(..., gt=0, description="입고량(kg)")
    price_per_kg: float = Field(..., gt=0, description="입고 단가(원/kg)")
    note: str = Field(default="", description="비고")

class StockInResponse(BaseModel):
    id: int
    stock_date: date
    green_bean_id: int
    green_bean_name: str = ""
    supplier_name: str = ""
    quantity_kg: float
    price_per_kg: float
    total_price: float
    note: str
    created_at: datetime

    model_config = {"from_attributes": True}


class InventoryItem(BaseModel):
    green_bean_id: int
    green_bean_name: str
    supplier_name: str
    price_per_kg: float = 0
    previous_carryover: float
    month_stock_in: float
    month_consumption: float
    current_stock: float

class InventorySummary(BaseModel):
    total_stock_kg: float
    month_stock_in_kg: float
    month_consumption_kg: float
    items: List[InventoryItem]
