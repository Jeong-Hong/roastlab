"""
R&D 블렌딩 시뮬레이션 API
시뮬레이션 CRUD + 원가 계산 + 레시피 채택
"""
from typing import List
from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session, joinedload

from database import get_db
from models import (
    Simulation, SimulationItem, GreenBean, Roaster,
    BlendRecipe, RecipeItem
)
from schemas import (
    SimulationCreate, SimulationUpdate, SimulationResponse,
    SimulationItemResponse, RecipeResponse
)

router = APIRouter()


def _build_response(sim: Simulation, db: Session) -> SimulationResponse:
    """시뮬레이션 응답 객체 생성 (원가 계산 포함)"""
    roaster = sim.roaster
    batch_weight = roaster.batch_weight_kg if roaster else 0

    items = []
    total_cost = 0

    for item in sim.items:
        bean = item.green_bean
        cost = 0
        is_custom = item.green_bean_id is None
        bean_name = ""
        supplier_name = ""

        if is_custom:
            # Custom bean: use directly entered name and price
            bean_name = item.custom_bean_name or "직접입력 생두"
            if batch_weight > 0 and item.custom_price_per_kg:
                cost = batch_weight * (item.ratio_pct / 100) * item.custom_price_per_kg
        elif bean and batch_weight > 0:
            bean_name = bean.name
            supplier_name = bean.supplier.name if bean.supplier else ""
            # Prefer active bean price with same name
            active_bean = db.query(GreenBean).filter(
                GreenBean.name == bean.name,
                GreenBean.is_active == True,
            ).first()
            price = active_bean.price_per_kg if active_bean else bean.price_per_kg
            cost = batch_weight * (item.ratio_pct / 100) * price

        total_cost += cost

        items.append(SimulationItemResponse(
            green_bean_id=item.green_bean_id,
            green_bean_name=bean_name,
            supplier_name=supplier_name,
            ratio_pct=item.ratio_pct,
            cost_contribution=round(cost, 0),
            is_custom=is_custom,
            custom_bean_name=item.custom_bean_name,
            custom_price_per_kg=item.custom_price_per_kg,
        ))

    cost_per_batch = round(total_cost, 0)
    output_weight = roaster.output_weight_kg if roaster else 0
    cost_per_kg = round(total_cost / output_weight, 0) if output_weight > 0 else 0

    base_recipe_name = ""
    if sim.base_recipe:
        base_recipe_name = sim.base_recipe.name

    return SimulationResponse(
        id=sim.id,
        name=sim.name,
        base_recipe_id=sim.base_recipe_id,
        base_recipe_name=base_recipe_name,
        roaster_id=sim.roaster_id,
        roaster_name=roaster.name if roaster else "",
        status=sim.status,
        note=sim.note,
        items=items,
        cost_per_batch=cost_per_batch,
        cost_per_kg=cost_per_kg,
        created_at=sim.created_at,
    )


def _validate_sim_item(item) -> None:
    """Validate simulation item has either green_bean_id or custom fields"""
    has_bean = item.green_bean_id is not None
    has_custom = item.custom_bean_name and item.custom_price_per_kg is not None
    if not has_bean and not has_custom:
        raise HTTPException(
            status_code=400,
            detail="각 항목은 생두를 선택하거나, 생두명과 단가를 직접 입력해야 합니다",
        )


def _create_sim_item(sim_id: int, item_data) -> SimulationItem:
    """Create SimulationItem from schema data"""
    if isinstance(item_data, dict):
        return SimulationItem(
            simulation_id=sim_id,
            green_bean_id=item_data.get("green_bean_id"),
            ratio_pct=item_data["ratio_pct"],
            custom_bean_name=item_data.get("custom_bean_name"),
            custom_price_per_kg=item_data.get("custom_price_per_kg"),
        )
    return SimulationItem(
        simulation_id=sim_id,
        green_bean_id=item_data.green_bean_id,
        ratio_pct=item_data.ratio_pct,
        custom_bean_name=item_data.custom_bean_name,
        custom_price_per_kg=item_data.custom_price_per_kg,
    )


@router.get("/", response_model=List[SimulationResponse], summary="시뮬레이션 목록 조회")
def list_simulations(db: Session = Depends(get_db)):
    """시뮬레이션 목록 조회"""
    sims = db.query(Simulation).options(
        joinedload(Simulation.roaster),
        joinedload(Simulation.base_recipe),
        joinedload(Simulation.items).joinedload(SimulationItem.green_bean).joinedload(GreenBean.supplier),
    ).order_by(Simulation.created_at.desc()).all()
    return [_build_response(s, db) for s in sims]


@router.get("/{sim_id}", response_model=SimulationResponse, summary="시뮬레이션 상세 조회")
def get_simulation(sim_id: int, db: Session = Depends(get_db)):
    """시뮬레이션 상세 조회"""
    sim = db.query(Simulation).options(
        joinedload(Simulation.roaster),
        joinedload(Simulation.base_recipe),
        joinedload(Simulation.items).joinedload(SimulationItem.green_bean).joinedload(GreenBean.supplier),
    ).filter(Simulation.id == sim_id).first()
    if not sim:
        raise HTTPException(status_code=404, detail="시뮬레이션을 찾을 수 없습니다")
    return _build_response(sim, db)


@router.post("/", response_model=SimulationResponse, status_code=201, summary="시뮬레이션 생성")
def create_simulation(data: SimulationCreate, db: Session = Depends(get_db)):
    """시뮬레이션 생성"""
    roaster = db.query(Roaster).filter(Roaster.id == data.roaster_id).first()
    if not roaster:
        raise HTTPException(status_code=404, detail="로스터를 찾을 수 없습니다")

    total_pct = sum(item.ratio_pct for item in data.items)
    if abs(total_pct - 100) > 0.01:
        raise HTTPException(status_code=400, detail=f"배합비 합계가 100%여야 합니다 (현재: {total_pct}%)")

    for item in data.items:
        _validate_sim_item(item)

    sim = Simulation(
        name=data.name,
        base_recipe_id=data.base_recipe_id,
        roaster_id=data.roaster_id,
        note=data.note,
    )
    db.add(sim)
    db.flush()

    for item in data.items:
        db.add(_create_sim_item(sim.id, item))

    db.commit()

    sim = db.query(Simulation).options(
        joinedload(Simulation.roaster),
        joinedload(Simulation.base_recipe),
        joinedload(Simulation.items).joinedload(SimulationItem.green_bean).joinedload(GreenBean.supplier),
    ).filter(Simulation.id == sim.id).first()
    return _build_response(sim, db)


@router.put("/{sim_id}", response_model=SimulationResponse, summary="시뮬레이션 수정")
def update_simulation(sim_id: int, data: SimulationUpdate, db: Session = Depends(get_db)):
    """시뮬레이션 수정"""
    sim = db.query(Simulation).options(
        joinedload(Simulation.items),
    ).filter(Simulation.id == sim_id).first()
    if not sim:
        raise HTTPException(status_code=404, detail="시뮬레이션을 찾을 수 없습니다")

    update_data = data.model_dump(exclude_unset=True)

    if "items" in update_data and update_data["items"] is not None:
        items_data = update_data.pop("items")
        total_pct = sum(i["ratio_pct"] for i in items_data)
        if abs(total_pct - 100) > 0.01:
            raise HTTPException(status_code=400, detail=f"배합비 합계가 100%여야 합니다 (현재: {total_pct}%)")

        for old in sim.items:
            db.delete(old)
        db.flush()

        for i in items_data:
            has_bean = i.get("green_bean_id") is not None
            has_custom = i.get("custom_bean_name") and i.get("custom_price_per_kg") is not None
            if not has_bean and not has_custom:
                raise HTTPException(
                    status_code=400,
                    detail="각 항목은 생두를 선택하거나, 생두명과 단가를 직접 입력해야 합니다",
                )
            db.add(_create_sim_item(sim.id, i))

    for key, value in update_data.items():
        if key != "items":
            setattr(sim, key, value)

    db.commit()

    sim = db.query(Simulation).options(
        joinedload(Simulation.roaster),
        joinedload(Simulation.base_recipe),
        joinedload(Simulation.items).joinedload(SimulationItem.green_bean).joinedload(GreenBean.supplier),
    ).filter(Simulation.id == sim.id).first()
    return _build_response(sim, db)


@router.post("/{sim_id}/adopt", summary="시뮬레이션 레시피 채택")
def adopt_as_recipe(sim_id: int, db: Session = Depends(get_db)):
    """
    시뮬레이션을 정식 레시피로 채택
    → 새 BlendRecipe 생성 + 시뮬레이션 상태를 '채택'으로 변경
    커스텀(직접입력) 생두가 포함된 시뮬레이션은 채택 불가
    """
    sim = db.query(Simulation).options(
        joinedload(Simulation.items),
    ).filter(Simulation.id == sim_id).first()
    if not sim:
        raise HTTPException(status_code=404, detail="시뮬레이션을 찾을 수 없습니다")
    if sim.status == "채택":
        raise HTTPException(status_code=400, detail="이미 채택된 시뮬레이션입니다")

    # Block adoption if custom beans exist
    custom_items = [i for i in sim.items if i.green_bean_id is None]
    if custom_items:
        names = ", ".join(i.custom_bean_name or "?" for i in custom_items)
        raise HTTPException(
            status_code=400,
            detail=f"직접입력 생두({names})가 포함되어 있어 채택할 수 없습니다. 생두관리에서 등록 후 교체해주세요.",
        )

    # 새 레시피 생성
    recipe = BlendRecipe(
        name=sim.name,
        roaster_id=sim.roaster_id,
        is_active=True,
    )
    db.add(recipe)
    db.flush()

    for item in sim.items:
        recipe_item = RecipeItem(
            recipe_id=recipe.id,
            green_bean_id=item.green_bean_id,
            ratio_pct=item.ratio_pct,
        )
        db.add(recipe_item)

    # 시뮬레이션 상태 변경
    sim.status = "채택"
    db.commit()

    return {
        "message": f"'{sim.name}'이(가) 정식 레시피로 채택되었습니다",
        "recipe_id": recipe.id,
    }


@router.post("/batch-delete", summary="시뮬레이션 일괄 삭제")
def batch_delete_simulations(ids: list[int], db: Session = Depends(get_db)):
    """여러 시뮬레이션을 한 번에 삭제"""
    sims = db.query(Simulation).filter(Simulation.id.in_(ids)).all()
    if not sims:
        raise HTTPException(status_code=404, detail="삭제할 시뮬레이션이 없습니다")
    for sim in sims:
        db.delete(sim)
    db.commit()
    return {"message": f"{len(sims)}개 삭제되었습니다", "deleted_count": len(sims)}


@router.delete("/{sim_id}", summary="시뮬레이션 삭제")
def delete_simulation(sim_id: int, db: Session = Depends(get_db)):
    """시뮬레이션 삭제"""
    sim = db.query(Simulation).filter(Simulation.id == sim_id).first()
    if not sim:
        raise HTTPException(status_code=404, detail="시뮬레이션을 찾을 수 없습니다")
    db.delete(sim)
    db.commit()
    return {"message": "삭제되었습니다"}
