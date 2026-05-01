"""
SQLAlchemy 데이터 모델 정의
커피 로스팅 생산/재고 관리 시스템의 모든 테이블
"""
from datetime import date, datetime

from sqlalchemy import Boolean, Column, Date, DateTime, Float, ForeignKey, Integer, String, Text, UniqueConstraint, func
from sqlalchemy.orm import relationship

from database import Base


class Supplier(Base):
    """생두사 (Green Bean Supplier)"""
    __tablename__ = "suppliers"

    id = Column(Integer, primary_key=True, index=True)
    name = Column(String(100), nullable=False, unique=True)
    contact = Column(String(100), default="")
    note = Column(Text, default="")
    created_at = Column(DateTime, default=datetime.now, server_default=func.now())

    # 관계
    green_beans = relationship("GreenBean", back_populates="supplier")


class GreenBeanSupplier(Base):
    """생두-생두사 다대다 연결 테이블"""
    __tablename__ = "green_bean_suppliers"

    id = Column(Integer, primary_key=True, index=True)
    green_bean_id = Column(Integer, ForeignKey("green_beans.id"), nullable=False, index=True)
    supplier_id = Column(Integer, ForeignKey("suppliers.id"), nullable=False, index=True)


class GreenBean(Base):
    """생두 (Green Bean)"""
    __tablename__ = "green_beans"

    id = Column(Integer, primary_key=True, index=True)
    supplier_id = Column(Integer, ForeignKey("suppliers.id"), nullable=True, index=True)  # 레거시 호환 (첫번째 생두사)
    name = Column(String(100), nullable=False)
    processing_method = Column(String(50), nullable=True)  # 가공방식 (Washed, Natural 등)
    price_per_kg = Column(Float, default=0)  # 참고 가격 (최신 입고가로 자동 갱신)
    is_active = Column(Boolean, default=False)
    inherited_daily_avg = Column(Float, nullable=True)  # 대체 시 이전 생두에서 이어받은 일평균 소비량(kg)
    created_at = Column(DateTime, default=datetime.now, server_default=func.now())

    # 관계
    supplier = relationship("Supplier", back_populates="green_beans")
    suppliers = relationship("Supplier", secondary="green_bean_suppliers", viewonly=True)
    recipe_items = relationship("RecipeItem", back_populates="green_bean")
    stock_ins = relationship("StockIn", back_populates="green_bean")
    daily_consumptions = relationship("DailyConsumption", back_populates="green_bean")
    monthly_closings = relationship("MonthlyClosing", back_populates="green_bean")
    simulation_items = relationship("SimulationItem", back_populates="green_bean")


class Roaster(Base):
    """로스터 (Roasting Machine)"""
    __tablename__ = "roasters"

    id = Column(Integer, primary_key=True, index=True)
    name = Column(String(100), nullable=False, unique=True)
    batch_weight_kg = Column(Float, nullable=False)  # 배치당 투입량(kg)
    output_weight_kg = Column(Float, nullable=False, default=0)  # 배치당 배출량(kg)
    created_at = Column(DateTime, default=datetime.now, server_default=func.now())

    # 관계
    recipes = relationship("BlendRecipe", back_populates="roaster")
    simulations = relationship("Simulation", back_populates="roaster")


class BlendRecipe(Base):
    """블렌딩 레시피"""
    __tablename__ = "blend_recipes"

    id = Column(Integer, primary_key=True, index=True)
    name = Column(String(100), nullable=False)
    description = Column(Text, default="")  # 레시피 설명
    roaster_id = Column(Integer, ForeignKey("roasters.id"), nullable=False, index=True)
    is_active = Column(Boolean, default=True)
    tag = Column(String(20), nullable=True, default=None)  # 'blend', 'discontinued', null
    output_weight_kg = Column(Float, nullable=True, default=None)  # 블렌딩별 배출량(kg), null이면 로스터 기본값 사용
    sort_order = Column(Integer, default=0)  # 정렬 순서 (낮을수록 먼저)
    created_at = Column(DateTime, default=datetime.now, server_default=func.now())

    # 관계
    roaster = relationship("Roaster", back_populates="recipes")
    items = relationship("RecipeItem", back_populates="recipe", cascade="all, delete-orphan")
    production_logs = relationship("ProductionLog", back_populates="recipe")


class RecipeItem(Base):
    """레시피 배합 항목 (생두별 배합비)"""
    __tablename__ = "recipe_items"

    id = Column(Integer, primary_key=True, index=True)
    recipe_id = Column(Integer, ForeignKey("blend_recipes.id"), nullable=False, index=True)
    green_bean_id = Column(Integer, ForeignKey("green_beans.id"), nullable=False, index=True)
    ratio_pct = Column(Float, nullable=False)  # 배합비(%)

    # 관계
    recipe = relationship("BlendRecipe", back_populates="items")
    green_bean = relationship("GreenBean", back_populates="recipe_items")


class ProductionLog(Base):
    """생산 기록"""
    __tablename__ = "production_logs"

    id = Column(Integer, primary_key=True, index=True)
    production_date = Column(Date, nullable=False, default=date.today, index=True)
    recipe_id = Column(Integer, ForeignKey("blend_recipes.id"), nullable=False, index=True)
    batch_count = Column(Integer, nullable=False)
    created_at = Column(DateTime, default=datetime.now, server_default=func.now())

    # 관계
    recipe = relationship("BlendRecipe", back_populates="production_logs")
    consumptions = relationship("DailyConsumption", back_populates="production_log", cascade="all, delete-orphan")


class StockIn(Base):
    """입고 기록"""
    __tablename__ = "stock_ins"

    id = Column(Integer, primary_key=True, index=True)
    date = Column(Date, nullable=False, default=date.today, index=True)
    green_bean_id = Column(Integer, ForeignKey("green_beans.id"), nullable=False, index=True)
    quantity_kg = Column(Float, nullable=False)
    price_per_kg = Column(Float, nullable=False)  # 입고 시점 단가
    total_price = Column(Float, nullable=False)    # 총액 (quantity × price)
    note = Column(Text, default="")
    created_at = Column(DateTime, default=datetime.now, server_default=func.now())

    # 관계
    green_bean = relationship("GreenBean", back_populates="stock_ins")


class DailyConsumption(Base):
    """일일 소비 기록 (생산 시 자동 생성)"""
    __tablename__ = "daily_consumptions"

    id = Column(Integer, primary_key=True, index=True)
    production_log_id = Column(Integer, ForeignKey("production_logs.id"), nullable=False, index=True)
    green_bean_id = Column(Integer, ForeignKey("green_beans.id"), nullable=False, index=True)
    quantity_kg = Column(Float, nullable=False)  # 소비량(kg)
    ratio_pct = Column(Float, nullable=True)     # 생산 시점 배합비(%) 스냅샷

    # 관계
    production_log = relationship("ProductionLog", back_populates="consumptions")
    green_bean = relationship("GreenBean", back_populates="daily_consumptions")


class MonthlyClosing(Base):
    """월말 결산"""
    __tablename__ = "monthly_closings"

    id = Column(Integer, primary_key=True, index=True)
    year = Column(Integer, nullable=False, index=True)
    month = Column(Integer, nullable=False, index=True)
    green_bean_id = Column(Integer, ForeignKey("green_beans.id"), nullable=False, index=True)
    system_stock = Column(Float, default=0)           # 기재고 (시스템 계산)
    actual_stock = Column(Float, nullable=True)        # 실재고 (수기 입력)
    variance = Column(Float, default=0)                # 오차 = 기재고 - 실재고
    accounting_consumption = Column(Float, default=0)  # 회계반영 소비량
    carryover = Column(Float, default=0)               # 익월이월 = 실재고
    is_confirmed = Column(Boolean, default=False)      # 결산 확정 여부
    created_at = Column(DateTime, default=datetime.now, server_default=func.now())

    # 관계
    green_bean = relationship("GreenBean", back_populates="monthly_closings")

    __table_args__ = (
        UniqueConstraint('year', 'month', 'green_bean_id', name='uq_closing_period_bean'),
    )


class MonthlyClosingCoffee(Base):
    """월말 결산 - 원두(완제품)"""
    __tablename__ = "monthly_closings_coffee"

    id = Column(Integer, primary_key=True, index=True)
    year = Column(Integer, nullable=False, index=True)
    month = Column(Integer, nullable=False, index=True)
    system_production = Column(Float, default=0)        # 기생산량 (시스템 계산)
    actual_stock = Column(Float, nullable=True)          # 실생산재고 (수기 입력)
    variance = Column(Float, default=0)                  # 오차 = 기생산량 - 실생산재고
    is_confirmed = Column(Boolean, default=False)        # 결산 확정 여부
    manual_prev_carryover = Column(Float, nullable=True)  # 수동 전월이월 (최초 설정용)
    shipment_correction = Column(Float, default=1.0)      # 출고 보정값 (포장 오차 보정 계수)
    sample_kg = Column(Float, default=0)                  # 샘플 차감
    triple_a_free_kg = Column(Float, default=0)           # 트리플에이 무상지원 차감
    showroom_kg = Column(Float, default=0)                # 쇼룸 차감
    tasting_kg = Column(Float, default=0)                 # 테이스팅 차감
    created_at = Column(DateTime, default=datetime.now, server_default=func.now())

    __table_args__ = (
        UniqueConstraint('year', 'month', name='uq_closing_coffee_period'),
    )


class BeanCalcRecord(Base):
    """재고 계산기 저장 기록 (40kg/60kg 통 합산 결과)"""
    __tablename__ = "bean_calc_records"

    id = Column(Integer, primary_key=True, index=True)
    created_at = Column(DateTime, default=datetime.now, server_default=func.now(), index=True)
    total_kg = Column(Float, nullable=False, default=0)         # 전체 순중량 합계
    bin40_count = Column(Integer, nullable=False, default=0)    # 40kg 통 유효 개수
    bin40_net = Column(Float, nullable=False, default=0)        # 40kg 통 순중량 합
    bin60_count = Column(Integer, nullable=False, default=0)    # 60kg 통 유효 개수
    bin60_net = Column(Float, nullable=False, default=0)        # 60kg 통 순중량 합
    memo = Column(String(200), default="")                       # 메모 (옵션)


class Simulation(Base):
    """R&D 블렌딩 시뮬레이션"""
    __tablename__ = "simulations"

    id = Column(Integer, primary_key=True, index=True)
    name = Column(String(200), nullable=False)
    base_recipe_id = Column(Integer, ForeignKey("blend_recipes.id"), nullable=True)
    roaster_id = Column(Integer, ForeignKey("roasters.id"), nullable=False)
    status = Column(String(20), default="실험중")  # 실험중 / 채택 / 폐기
    note = Column(Text, default="")
    created_at = Column(DateTime, default=datetime.now, server_default=func.now())

    # 관계
    base_recipe = relationship("BlendRecipe")
    roaster = relationship("Roaster", back_populates="simulations")
    items = relationship("SimulationItem", back_populates="simulation", cascade="all, delete-orphan")


class SimulationItem(Base):
    """시뮬레이션 배합 항목"""
    __tablename__ = "simulation_items"

    id = Column(Integer, primary_key=True, index=True)
    simulation_id = Column(Integer, ForeignKey("simulations.id"), nullable=False)
    green_bean_id = Column(Integer, ForeignKey("green_beans.id"), nullable=True)
    ratio_pct = Column(Float, nullable=False)  # 배합비(%)
    custom_bean_name = Column(String(100), nullable=True)  # 직접입력 생두명
    custom_price_per_kg = Column(Float, nullable=True)  # 직접입력 단가

    # 관계
    simulation = relationship("Simulation", back_populates="items")
    green_bean = relationship("GreenBean", back_populates="simulation_items")


class User(Base):
    """사용자 계정"""
    __tablename__ = "users"

    id = Column(Integer, primary_key=True, index=True)
    username = Column(String(50), nullable=False, unique=True, index=True)
    hashed_password = Column(String(200), nullable=False)
    display_name = Column(String(100), default="")
    role = Column(String(20), nullable=False, default="user")  # "admin" or "user"
    is_active = Column(Boolean, default=True)
    must_change_password = Column(Boolean, default=False)
    created_at = Column(DateTime, default=datetime.now, server_default=func.now())
    updated_at = Column(DateTime, default=datetime.now, onupdate=datetime.now)


class AuditLog(Base):
    """변경 이력 로그"""
    __tablename__ = "audit_logs"

    id = Column(Integer, primary_key=True, index=True)
    entity_type = Column(String(50), nullable=False, index=True)   # "green_bean" 등
    entity_id = Column(Integer, nullable=True)          # 대상 ID
    entity_name = Column(String(200), default="")       # 대상 이름 (표시용)
    action = Column(String(50), nullable=False, index=True)         # create/update/price_change/supplier_change/toggle_active
    detail = Column(Text, default="")                   # 변경 상세 내용
    username = Column(String(50), default="")            # 작업자
    created_at = Column(DateTime, default=datetime.now, server_default=func.now(), index=True)


class CostHistory(Base):
    """레시피 원가 변동 이력"""
    __tablename__ = "cost_history"

    id = Column(Integer, primary_key=True, index=True)
    recipe_id = Column(Integer, ForeignKey("blend_recipes.id"), nullable=False, index=True)
    cost_per_kg = Column(Float, nullable=False)          # 해당 시점의 원가
    reason = Column(String(300), default="")              # 변경 사유
    created_at = Column(DateTime, default=datetime.now, server_default=func.now())

    # 관계
    recipe = relationship("BlendRecipe", backref="cost_history")


class GreenBeanPriceLog(Base):
    """생두 시세 기록 (시장단가 조사)"""
    __tablename__ = "green_bean_price_logs"

    id = Column(Integer, primary_key=True, index=True)
    green_bean_name = Column(String(100), nullable=False)   # 생두명 (텍스트)
    supplier_name = Column(String(100), nullable=False)     # 생두사명 (텍스트)
    survey_date = Column(Date, nullable=False, index=True)
    price_per_kg = Column(Float, nullable=False)
    note = Column(Text, default="")
    created_at = Column(DateTime, default=datetime.now, server_default=func.now())

    __table_args__ = (
        UniqueConstraint('green_bean_name', 'supplier_name', 'survey_date',
                         name='uq_price_log_bean_supplier_date'),
    )


class DailyShipment(Base):
    """일일 원두 출고량"""
    __tablename__ = "daily_shipments"

    id = Column(Integer, primary_key=True, index=True)
    shipment_date = Column(Date, nullable=False, unique=True)  # 날짜당 1건
    quantity_kg = Column(Float, nullable=False, default=0)  # 출고량(kg)
    created_at = Column(DateTime, server_default=func.now())


class ShipmentNameMapping(Base):
    """출고일지 엑셀 상품명 ↔ BlendRecipe 매핑"""
    __tablename__ = "shipment_name_mappings"

    id = Column(Integer, primary_key=True, index=True)
    excel_name = Column(String(200), nullable=False, unique=True)
    recipe_id = Column(Integer, ForeignKey("blend_recipes.id"), nullable=False, index=True)
    created_at = Column(DateTime, server_default=func.now())

    recipe = relationship("BlendRecipe")


class ShipmentDetail(Base):
    """블렌딩별 일일 출고 상세"""
    __tablename__ = "shipment_details"

    id = Column(Integer, primary_key=True, index=True)
    shipment_date = Column(Date, nullable=False, index=True)
    recipe_id = Column(Integer, ForeignKey("blend_recipes.id"), nullable=False, index=True)
    quantity_kg = Column(Float, nullable=False, default=0)
    excel_name = Column(String(200), default="")
    created_at = Column(DateTime, server_default=func.now())

    recipe = relationship("BlendRecipe")

    __table_args__ = (
        UniqueConstraint('shipment_date', 'recipe_id', name='uq_shipment_date_recipe'),
    )


class ShipmentUploadLog(Base):
    """출고일지 업로드 파일 이력"""
    __tablename__ = "shipment_upload_logs"

    id = Column(Integer, primary_key=True, index=True)
    filename = Column(String(300), nullable=False)
    total_rows = Column(Integer, default=0)
    matched_rows = Column(Integer, default=0)
    saved_rows = Column(Integer, default=0)
    unmatched_rows = Column(Integer, default=0)
    date_range = Column(String(50), default="")
    uploaded_at = Column(DateTime, default=datetime.now, server_default=func.now())


class TodoItem(Base):
    """대시보드 To-Do 항목"""
    __tablename__ = "todo_items"

    id = Column(Integer, primary_key=True, index=True)
    content = Column(Text, nullable=False)
    is_done = Column(Boolean, default=False)
    # 인덱스는 _ensure_columns() 마이그레이션의 idx_todos_scheduled_date로 관리 (index=True 금지)
    scheduled_date = Column(Date, nullable=True)
    created_at = Column(DateTime, default=datetime.now, server_default=func.now())


class AppSettings(Base):
    """앱 설정 (key-value 저장소)"""
    __tablename__ = "app_settings"

    id = Column(Integer, primary_key=True, index=True)
    key = Column(String(100), nullable=False, unique=True)
    value = Column(Text, default="")
    updated_at = Column(DateTime, default=datetime.now, onupdate=datetime.now)


class ForecastSnapshot(Base):
    """예측 스냅샷 (정확도 추적용)"""
    __tablename__ = "forecast_snapshots"

    id = Column(Integer, primary_key=True, index=True)
    created_at = Column(DateTime, default=datetime.now, server_default=func.now())
    forecast_week_start = Column(Date, nullable=False)  # target week Monday
    recipe_id = Column(Integer, ForeignKey("blend_recipes.id"), nullable=False)
    predicted_kg = Column(Float, nullable=False)

    recipe = relationship("BlendRecipe")

    __table_args__ = (
        UniqueConstraint('forecast_week_start', 'recipe_id',
                         name='uq_forecast_snapshot_week_recipe'),
    )


# ──────────────────────────────────────────────
# 로스팅 프로파일
# ──────────────────────────────────────────────

class RoastingPlan(Base):
    """당일 로스팅 생산 계획"""
    __tablename__ = "roasting_plans"

    id = Column(Integer, primary_key=True, index=True)
    date = Column(Date, nullable=False, index=True)
    roaster_id = Column(Integer, ForeignKey("roasters.id"), nullable=False)
    recipe_id = Column(Integer, ForeignKey("blend_recipes.id"), nullable=False)
    user_id = Column(Integer, ForeignKey("users.id"), nullable=False, index=True)
    batch_count = Column(Integer, nullable=False, default=1)
    completed_count = Column(Integer, default=0)
    sort_order = Column(Integer, default=0)
    created_at = Column(DateTime, default=datetime.now, server_default=func.now())

    roaster = relationship("Roaster")
    recipe = relationship("BlendRecipe")
    user = relationship("User")

    __table_args__ = (
        UniqueConstraint('date', 'roaster_id', 'recipe_id', 'user_id', name='uq_roasting_plan_day'),
    )


class Operator(Base):
    """로스팅 담당자"""
    __tablename__ = "operators"

    id = Column(Integer, primary_key=True, index=True)
    name = Column(String(100), nullable=False, unique=True)
    created_at = Column(DateTime, default=datetime.now, server_default=func.now())

    sessions = relationship("RoastingSession", back_populates="operator")


class RoastingSession(Base):
    """로스팅 세션 (1배치 = 1세션)"""
    __tablename__ = "roasting_sessions"

    id = Column(Integer, primary_key=True, index=True)
    date = Column(Date, nullable=False, index=True)
    operator_id = Column(Integer, ForeignKey("operators.id"), nullable=False)
    roaster_id = Column(Integer, ForeignKey("roasters.id"), nullable=False)
    recipe_id = Column(Integer, ForeignKey("blend_recipes.id"), nullable=False)
    user_id = Column(Integer, ForeignKey("users.id"), nullable=False, index=True)

    # 머신 설정
    damper = Column(Float, nullable=True)
    drum = Column(Float, nullable=True)
    blower = Column(Float, nullable=True)
    input_temp = Column(Float, nullable=True)
    start_heat = Column(Float, nullable=True)
    bbp = Column(Float, nullable=True)
    dc = Column(Float, nullable=True)

    # 외부 환경
    weather_temp = Column(Float, nullable=True)
    weather_humidity = Column(Float, nullable=True)

    in_weight = Column(Float, nullable=True)
    timer_offset_seconds = Column(Integer, default=0)
    memo = Column(Text, default="")

    started_at = Column(DateTime, nullable=False, default=datetime.now)
    ended_at = Column(DateTime, nullable=True)
    develop_time = Column(Integer, nullable=True)  # seconds (1차크랙→종료)

    is_confirmed = Column(Boolean, default=False)  # 가입력(false) / 확정(true)
    created_at = Column(DateTime, default=datetime.now, server_default=func.now())

    operator = relationship("Operator", back_populates="sessions")
    roaster = relationship("Roaster")
    recipe = relationship("BlendRecipe")
    user = relationship("User")
    logs = relationship("SessionLog", back_populates="session", cascade="all, delete-orphan")
    events = relationship("SessionEvent", back_populates="session", cascade="all, delete-orphan")
    heat_slots = relationship("SessionHeatSlot", back_populates="session", cascade="all, delete-orphan")


class SessionLog(Base):
    """로스팅 온도 로그 (분 단위)"""
    __tablename__ = "session_logs"

    id = Column(Integer, primary_key=True, index=True)
    session_id = Column(Integer, ForeignKey("roasting_sessions.id", ondelete="CASCADE"), nullable=False, index=True)
    elapsed_seconds = Column(Integer, nullable=False)
    temp = Column(Float, nullable=True)
    ror = Column(Float, nullable=True)
    heat_input = Column(Float, nullable=True)

    session = relationship("RoastingSession", back_populates="logs")

    __table_args__ = (
        UniqueConstraint('session_id', 'elapsed_seconds', name='uq_session_log_time'),
    )


class SessionEvent(Base):
    """로스팅 이벤트 (TP, 화력변경, 1차크랙, 종료)"""
    __tablename__ = "session_events"

    id = Column(Integer, primary_key=True, index=True)
    session_id = Column(Integer, ForeignKey("roasting_sessions.id", ondelete="CASCADE"), nullable=False, index=True)
    event_type = Column(String(20), nullable=False)  # TP / HEAT_CHANGE / FIRST_CRACK / END
    elapsed_seconds = Column(Integer, nullable=False)
    temp = Column(Float, nullable=True)
    value = Column(Float, nullable=True)
    memo = Column(Text, default="")

    session = relationship("RoastingSession", back_populates="events")


class SessionHeatSlot(Base):
    """로스팅 화력/온도 슬롯 (시간 개념 없는 수동 기록)"""
    __tablename__ = "session_heat_slots"

    id = Column(Integer, primary_key=True, index=True)
    session_id = Column(Integer, ForeignKey("roasting_sessions.id", ondelete="CASCADE"), nullable=False, index=True)
    slot_index = Column(Integer, nullable=False)
    temp = Column(Float, nullable=True)
    heat = Column(Float, nullable=True)

    session = relationship("RoastingSession", back_populates="heat_slots")

    __table_args__ = (
        UniqueConstraint('session_id', 'slot_index', name='uq_session_heat_slot'),
    )

