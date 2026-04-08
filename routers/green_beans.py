"""
생두(GreenBean) CRUD API + 변경 이력 로깅
"""
from typing import List

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.orm import Session, joinedload

from database import get_db
from models import BlendRecipe, DailyConsumption, GreenBean, GreenBeanSupplier, ProductionLog, RecipeItem, Supplier
from routers.cost_analysis import record_cost_change
from schemas import GreenBeanCreate, GreenBeanResponse, GreenBeanUpdate
from utils import audit_log

router = APIRouter()


def _bean_response(bean: GreenBean) -> GreenBeanResponse:
    """GreenBean ORM → GreenBeanResponse 변환 헬퍼"""
    return GreenBeanResponse(
        id=bean.id,
        supplier_ids=[s.id for s in bean.suppliers],
        supplier_names=[s.name for s in bean.suppliers],
        name=bean.name,
        processing_method=bean.processing_method,
        price_per_kg=bean.price_per_kg,
        is_active=bean.is_active,
        created_at=bean.created_at,
    )


def _log(db: Session, entity_id: int, entity_name: str, action: str, detail: str):
    """Shorthand for green_bean audit log."""
    audit_log(db, "green_bean", entity_id, entity_name, action, detail)


@router.get("/", response_model=List[GreenBeanResponse], summary="생두 목록 조회")
def list_green_beans(
    active_only: bool = Query(False, description="활성 생두만 조회"),
    supplier_id: int = Query(None, description="생두사 필터"),
    db: Session = Depends(get_db),
):
    """생두 목록 조회"""
    query = db.query(GreenBean).options(joinedload(GreenBean.suppliers)).outerjoin(
        Supplier, Supplier.id == GreenBean.supplier_id
    )
    if active_only:
        query = query.filter(GreenBean.is_active == True)
    if supplier_id:
        query = query.filter(
            GreenBean.suppliers.any(Supplier.id == supplier_id)
        )
    beans = query.order_by(Supplier.name, GreenBean.name).all()
    return [_bean_response(b) for b in beans]


@router.get("/{bean_id}", response_model=GreenBeanResponse, summary="생두 상세 조회")
def get_green_bean(bean_id: int, db: Session = Depends(get_db)):
    """생두 상세 조회"""
    bean = db.query(GreenBean).options(
        joinedload(GreenBean.suppliers)
    ).filter(GreenBean.id == bean_id).first()
    if not bean:
        raise HTTPException(status_code=404, detail="생두를 찾을 수 없습니다")
    return _bean_response(bean)


@router.post("/", response_model=GreenBeanResponse, status_code=201, summary="생두 등록")
def create_green_bean(data: GreenBeanCreate, db: Session = Depends(get_db)):
    """생두 등록"""
    suppliers = db.query(Supplier).filter(Supplier.id.in_(data.supplier_ids)).all()
    if len(suppliers) != len(data.supplier_ids):
        raise HTTPException(status_code=404, detail="존재하지 않는 생두사가 포함되어 있습니다")

    bean = GreenBean(
        name=data.name,
        processing_method=data.processing_method,
        price_per_kg=data.price_per_kg,
        supplier_id=data.supplier_ids[0],  # 레거시 호환: 첫번째 생두사
    )
    db.add(bean)
    db.flush()  # bean.id 확보

    # 다대다 연결
    for sid in data.supplier_ids:
        db.add(GreenBeanSupplier(green_bean_id=bean.id, supplier_id=sid))

    supplier_names = [s.name for s in suppliers]
    _log(db, bean.id, bean.name, "create",
         f"생두 추가: [{', '.join(supplier_names)}] {bean.name} / 단가 {data.price_per_kg:,.0f}원/kg")

    db.commit()
    db.refresh(bean)

    bean = db.query(GreenBean).options(
        joinedload(GreenBean.suppliers)
    ).filter(GreenBean.id == bean.id).first()
    return _bean_response(bean)


@router.put("/{bean_id}", response_model=GreenBeanResponse, summary="생두 정보 수정")
def update_green_bean(bean_id: int, data: GreenBeanUpdate, db: Session = Depends(get_db)):
    """생두 정보 수정 (이름, 가격, 활성상태)"""
    bean = db.query(GreenBean).options(
        joinedload(GreenBean.suppliers)
    ).filter(GreenBean.id == bean_id).first()
    if not bean:
        raise HTTPException(status_code=404, detail="생두를 찾을 수 없습니다")

    update_data = data.model_dump(exclude_unset=True)
    changes = []

    # 변경 내용 비교
    if "name" in update_data and update_data["name"] != bean.name:
        changes.append(f"이름: {bean.name} → {update_data['name']}")
    if "price_per_kg" in update_data and update_data["price_per_kg"] != bean.price_per_kg:
        old_price = bean.price_per_kg or 0
        supplier_names = [s.name for s in bean.suppliers] if bean.suppliers else []
        prefix = f"[{', '.join(supplier_names)}] " if supplier_names else ""
        changes.append(f"{prefix}단가: {old_price:,.0f} → {update_data['price_per_kg']:,.0f}원/kg")

    for key, value in update_data.items():
        setattr(bean, key, value)

    if changes:
        action = "price_change" if any("단가" in c for c in changes) else "update"
        _log(db, bean.id, bean.name, action, ", ".join(changes))
        # 가격 변경 시 원가 이력 기록
        if action == "price_change":
            record_cost_change(db, bean.id, f"{bean.name} 단가 변경")

    db.commit()
    db.refresh(bean)
    return _bean_response(bean)


@router.put("/{bean_id}/toggle-active", summary="생두 활성/비활성 전환")
def toggle_active(
    bean_id: int,
    force: bool = Query(False, description="중복 경고 무시하고 강제 활성화"),
    db: Session = Depends(get_db),
):
    """생두 활성/비활성 전환 — 비활성화 시 사용 중인 블렌딩 체크, 활성화 시 동일 이름 중복 체크"""
    bean = db.query(GreenBean).options(
        joinedload(GreenBean.suppliers)
    ).filter(GreenBean.id == bean_id).first()
    if not bean:
        raise HTTPException(status_code=404, detail="생두를 찾을 수 없습니다")

    # 비활성화 시: 사용 중인 블렌딩이 있는지 체크
    if bean.is_active:
        used_items = db.query(RecipeItem).filter(
            RecipeItem.green_bean_id == bean_id
        ).all()
        if used_items:
            recipe_ids = list(set(item.recipe_id for item in used_items))
            recipes = db.query(BlendRecipe).filter(
                BlendRecipe.id.in_(recipe_ids),
                BlendRecipe.is_active == True,
            ).all()
            if recipes:
                return {
                    "needs_replacement": True,
                    "bean_id": bean_id,
                    "bean_name": bean.name,
                    "affected_recipes": [
                        {"id": r.id, "name": r.name} for r in recipes
                    ],
                }

    # 활성화 시: 동일 이름의 다른 활성 생두가 있는지 체크
    if not bean.is_active and not force:
        similar_active = db.query(GreenBean).options(
            joinedload(GreenBean.suppliers)
        ).filter(
            GreenBean.name == bean.name,
            GreenBean.id != bean_id,
            GreenBean.is_active == True,
        ).all()
        if similar_active:
            return {
                "duplicate_warning": True,
                "bean_id": bean_id,
                "bean_name": bean.name,
                "existing_beans": [
                    {
                        "id": b.id,
                        "name": b.name,
                        "supplier_names": [s.name for s in b.suppliers],
                    }
                    for b in similar_active
                ],
            }

    old_status = "활성" if bean.is_active else "비활성"
    bean.is_active = not bean.is_active
    new_status = "활성" if bean.is_active else "비활성"

    supplier_names = [s.name for s in bean.suppliers] if bean.suppliers else []
    prefix = f"[{', '.join(supplier_names)}] " if supplier_names else ""
    _log(db, bean.id, bean.name, "toggle_active",
         f"{prefix}{bean.name}: {old_status} → {new_status}")

    db.commit()
    db.refresh(bean)
    return _bean_response(bean)


@router.put("/{bean_id}/replace-and-deactivate", summary="생두 교체 후 비활성화")
def replace_and_deactivate(
    bean_id: int,
    replacement_id: int = Query(..., description="대체할 생두 ID"),
    db: Session = Depends(get_db),
):
    """블렌딩 배합에서 생두를 교체하고 비활성화 + 소비 패턴 이어받기"""
    from datetime import date, timedelta

    from sqlalchemy import func

    bean = db.query(GreenBean).options(
        joinedload(GreenBean.suppliers)
    ).filter(GreenBean.id == bean_id).first()
    if not bean:
        raise HTTPException(status_code=404, detail="생두를 찾을 수 없습니다")

    replacement = db.query(GreenBean).filter(GreenBean.id == replacement_id).first()
    if not replacement:
        raise HTTPException(status_code=404, detail="대체 생두를 찾을 수 없습니다")

    # ── 대체 생두 재고 검증 (입고 미처리 시 교체 차단) ──
    from models import StockIn
    total_in = db.query(func.coalesce(func.sum(StockIn.quantity_kg), 0)).filter(
        StockIn.green_bean_id == replacement_id
    ).scalar()
    total_out = db.query(func.coalesce(func.sum(DailyConsumption.quantity_kg), 0)).filter(
        DailyConsumption.green_bean_id == replacement_id
    ).scalar()
    current_stock = round(float(total_in) - float(total_out), 2)

    if current_stock <= 0:
        has_stock_history = db.query(StockIn.id).filter(
            StockIn.green_bean_id == replacement_id
        ).first() is not None
        if not has_stock_history:
            raise HTTPException(
                status_code=400,
                detail=f"'{replacement.name}'은(는) 입고 처리가 되지 않았습니다. 입고 처리를 먼저 진행해 주세요.",
            )
        else:
            raise HTTPException(
                status_code=400,
                detail=f"'{replacement.name}'의 현재 재고가 {current_stock}kg으로 부족합니다. 입고 처리를 먼저 진행해 주세요.",
            )

    # 대체 생두가 비활성이면 자동 활성화
    if not replacement.is_active:
        replacement.is_active = True
    items = db.query(RecipeItem).filter(RecipeItem.green_bean_id == bean_id).all()

    # ── 교체 전 원가 스냅샷 기록 (CostHistory에 변동 전 원가 보존) ──
    from sqlalchemy import desc as sa_desc

    from models import CostHistory
    from routers.cost_analysis import _calc_recipe_cost
    affected_recipe_ids = list(set(item.recipe_id for item in items))
    if affected_recipe_ids:
        affected_recipes = (
            db.query(BlendRecipe)
            .filter(BlendRecipe.id.in_(affected_recipe_ids), BlendRecipe.is_active == True)
            .options(
                joinedload(BlendRecipe.items).joinedload(RecipeItem.green_bean),
                joinedload(BlendRecipe.roaster),
            )
            .all()
        )
        # Use original bean's actual price to avoid name-based lookup
        # returning the replacement bean's price for same-name beans
        pre_price_override = {bean_id: bean.price_per_kg or 0}
        for recipe in affected_recipes:
            pre_cost = _calc_recipe_cost(recipe, db, price_override=pre_price_override)
            # Record pre-replacement cost snapshot
            last = (
                db.query(CostHistory)
                .filter(CostHistory.recipe_id == recipe.id)
                .order_by(sa_desc(CostHistory.created_at))
                .first()
            )
            if not last or last.cost_per_kg != pre_cost:
                db.add(CostHistory(
                    recipe_id=recipe.id,
                    cost_per_kg=pre_cost,
                    reason=f"{bean.name} → {replacement.name} 교체 전 원가",
                ))
        db.flush()  # 교체 전 기록을 먼저 저장

    # ── 실제 교체 수행 ──
    replaced_count = 0
    for item in items:
        item.green_bean_id = replacement_id
        replaced_count += 1

    # ── 소비 패턴 이어받기 ──
    today = date.today()
    thirty_days_ago = today - timedelta(days=30)
    recent_consumed = db.query(
        func.coalesce(func.sum(DailyConsumption.quantity_kg), 0)
    ).join(ProductionLog).filter(
        DailyConsumption.green_bean_id == bean_id,
        ProductionLog.production_date >= thirty_days_ago,
    ).scalar()

    if recent_consumed > 0:
        # 실제 소비 데이터가 있으면 영업일 기준 일평균 계산
        biz_days = 0
        cur = thirty_days_ago
        while cur <= today:
            if cur.weekday() < 5:
                biz_days += 1
            cur += timedelta(days=1)
        biz_days = max(biz_days, 1)
        daily_avg = round(recent_consumed / biz_days, 2)
        replacement.inherited_daily_avg = daily_avg
    elif bean.inherited_daily_avg:
        # 이전 생두도 이어받은 값이 있으면 그것을 전달
        replacement.inherited_daily_avg = bean.inherited_daily_avg

    # 비활성화
    bean.is_active = False

    supplier_names = [s.name for s in bean.suppliers] if bean.suppliers else []
    prefix = f"[{', '.join(supplier_names)}] " if supplier_names else ""
    inherited_info = f" (일평균 {replacement.inherited_daily_avg}kg/일 이어받기)" if replacement.inherited_daily_avg else ""
    _log(db, bean.id, bean.name, "replace_deactivate",
         f"{prefix}{bean.name} → {replacement.name} 교체 ({replaced_count}건) 후 비활성화{inherited_info}")

    # 원가 이력 기록 (교체 후 새 원가 — 새 생두의 실제 가격으로 계산)
    if affected_recipe_ids:
        db.flush()  # Ensure replacement is committed to items
        post_price_override = {replacement_id: replacement.price_per_kg or 0}
        for recipe in affected_recipes:
            # Refresh recipe items to reflect replacement
            db.refresh(recipe)
            post_cost = _calc_recipe_cost(recipe, db, price_override=post_price_override)
            last = (
                db.query(CostHistory)
                .filter(CostHistory.recipe_id == recipe.id)
                .order_by(sa_desc(CostHistory.created_at))
                .first()
            )
            if not last or last.cost_per_kg != post_cost:
                db.add(CostHistory(
                    recipe_id=recipe.id,
                    cost_per_kg=post_cost,
                    reason=f"{bean.name} → {replacement.name} 교체",
                ))

    db.commit()
    return {"ok": True, "replaced_count": replaced_count, "inherited_daily_avg": replacement.inherited_daily_avg}


@router.put("/{bean_id}/suppliers", response_model=GreenBeanResponse, summary="생두 공급업체 변경")
def update_bean_suppliers(bean_id: int, supplier_ids: List[int], db: Session = Depends(get_db)):
    """생두의 생두사 목록 변경"""
    bean = db.query(GreenBean).options(
        joinedload(GreenBean.suppliers)
    ).filter(GreenBean.id == bean_id).first()
    if not bean:
        raise HTTPException(status_code=404, detail="생두를 찾을 수 없습니다")

    suppliers = db.query(Supplier).filter(Supplier.id.in_(supplier_ids)).all()
    if len(suppliers) != len(supplier_ids):
        raise HTTPException(status_code=404, detail="존재하지 않는 생두사가 포함되어 있습니다")

    old_names = [s.name for s in bean.suppliers]
    new_names = [s.name for s in suppliers]

    # 기존 연결 삭제 후 재생성
    db.query(GreenBeanSupplier).filter(GreenBeanSupplier.green_bean_id == bean_id).delete()
    for sid in supplier_ids:
        db.add(GreenBeanSupplier(green_bean_id=bean_id, supplier_id=sid))

    # 레거시 호환
    bean.supplier_id = supplier_ids[0] if supplier_ids else None

    if set(old_names) != set(new_names):
        _log(db, bean.id, bean.name, "supplier_change",
             f"공급업체 변경: {', '.join(old_names)} → {', '.join(new_names)}")

    db.commit()

    bean = db.query(GreenBean).options(
        joinedload(GreenBean.suppliers)
    ).filter(GreenBean.id == bean.id).first()
    return _bean_response(bean)
