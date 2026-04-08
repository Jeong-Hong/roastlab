"""생두사 (Supplier) 스키마"""
from datetime import datetime
from typing import Optional

from pydantic import BaseModel, Field


class SupplierCreate(BaseModel):
    name: str = Field(..., min_length=1, max_length=100, description="생두사명")
    contact: str = Field(default="", max_length=100, description="연락처")
    note: str = Field(default="", description="비고")

class SupplierUpdate(BaseModel):
    name: Optional[str] = Field(None, min_length=1, max_length=100)
    contact: Optional[str] = Field(None, max_length=100)
    note: Optional[str] = None

class SupplierResponse(BaseModel):
    id: int
    name: str
    contact: str
    note: str
    created_at: datetime

    model_config = {"from_attributes": True}
