"""
Pydantic 스키마 정의
API 요청/응답 데이터 검증
"""
from datetime import date, datetime
from typing import Optional, List
from pydantic import BaseModel, Field


# ──────────────────────────────────────────────
# 생두사 (Supplier)
# ──────────────────────────────────────────────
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


# ──────────────────────────────────────────────
# 생두 (GreenBean)
# ──────────────────────────────────────────────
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


# ──────────────────────────────────────────────
# 로스터 (Roaster)
# ──────────────────────────────────────────────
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


# ──────────────────────────────────────────────
# 레시피 배합 항목 (RecipeItem)
# ──────────────────────────────────────────────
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


# ──────────────────────────────────────────────
# 블렌딩 레시피 (BlendRecipe)
# ──────────────────────────────────────────────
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


# ──────────────────────────────────────────────
# 생산 기록 (ProductionLog)
# ──────────────────────────────────────────────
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


# ──────────────────────────────────────────────
# 입고 기록 (StockIn)
# ──────────────────────────────────────────────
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


# ──────────────────────────────────────────────
# 재고 현황 (Inventory - 조회 전용)
# ──────────────────────────────────────────────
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


# ──────────────────────────────────────────────
# 월말 결산 (MonthlyClosing)
# ──────────────────────────────────────────────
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
    is_bean_active: bool = True  # 생두 활성 여부
    price_per_kg: float = 0  # 단가 (원/kg)
    month_consumption: float = 0  # 당월 총사용량
    system_stock: float
    actual_stock: Optional[float] = None
    variance: Optional[float] = None
    accounting_consumption: Optional[float] = None
    consumption_cost: Optional[float] = None  # 소비금액 = 회계반영소비 × 단가
    carryover: Optional[float] = None
    inventory_cost: Optional[float] = None  # 재고금액 = 익월이월 × 단가
    is_confirmed: bool

    model_config = {"from_attributes": True}

class ClosingConfirm(BaseModel):
    year: int
    month: int
    items: List[ClosingItemUpdate]


# ──────────────────────────────────────────────
# 월말 결산 - 원두 (MonthlyClosingCoffee)
# ──────────────────────────────────────────────
class CoffeeClosingResponse(BaseModel):
    id: int = 0
    year: int
    month: int
    system_production: float = 0       # 기생산량 (시스템 계산)
    actual_stock: Optional[float] = None  # 실생산재고 (수기 입력)
    variance: float = 0                # 오차
    is_confirmed: bool = False
    details: list = []                 # 블렌딩별 세부 (참고용)

class CoffeeClosingActualUpdate(BaseModel):
    year: int
    month: int
    actual_stock: Optional[float] = Field(None, ge=0)

class CoffeeClosingConfirm(BaseModel):
    year: int
    month: int
    actual_stock: float = Field(..., ge=0)


# ──────────────────────────────────────────────
# R&D 시뮬레이션 (Simulation)
# ──────────────────────────────────────────────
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




# ──────────────────────────────────────────────
# 변경 이력 (Audit Log)
# ──────────────────────────────────────────────
class AuditLogResponse(BaseModel):
    id: int
    entity_type: str
    entity_id: Optional[int] = None
    entity_name: str = ""
    action: str
    detail: str = ""
    created_at: datetime

    model_config = {"from_attributes": True}


# ──────────────────────────────────────────────
# 시장단가 (GreenBeanPriceLog)
# ──────────────────────────────────────────────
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


# ──────────────────────────────────────────────
# To-Do (TodoItem)
# ──────────────────────────────────────────────
class TodoCreate(BaseModel):
    content: str = Field(..., min_length=1, max_length=500, description="할 일 내용")

class TodoUpdate(BaseModel):
    content: Optional[str] = Field(None, min_length=1, max_length=500)
    is_done: Optional[bool] = None

class TodoResponse(BaseModel):
    id: int
    content: str
    is_done: bool
    created_at: datetime

    model_config = {"from_attributes": True}
