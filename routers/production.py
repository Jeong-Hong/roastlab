"""
생산(Production) API
생산 입력 → 소비량 자동 계산 → DailyConsumption 생성
"""
from datetime import date
from typing import List
from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.orm import Session, joinedload
from sqlalchemy import func

from database import get_db
from models import ProductionLog, DailyConsumption, BlendRecipe, RecipeItem, GreenBean, Roaster, DailyShipment, StockIn
from schemas import ProductionCreate, ProductionResponse, ConsumptionDetail
from utils import check_closing_lock, audit_log
from cache import cache_invalidate

router = APIRouter()


def _log(db, entity_id, entity_name, action, detail):
    """Shorthand for production audit log."""
    audit_log(db, "production", entity_id, entity_name, action, detail)


def _build_response(log: ProductionLog, db: Session) -> ProductionResponse:
    """생산 기록 응답 객체 생성"""
    recipe = log.recipe
    roaster = recipe.roaster if recipe else None
    total_weight = 0
    if recipe:
        # 블렌딩 배출량 우선, 없으면 로스터 기본값
        output_per_batch = recipe.output_weight_kg or (roaster.output_weight_kg if roaster else 0)
        total_weight = log.batch_count * output_per_batch

    consumptions = []
    for c in log.consumptions:
        bean = c.green_bean
        # 스냅샷 배합비 우선, 없으면 현재 레시피에서 찾기
        ratio = c.ratio_pct if c.ratio_pct is not None else 0
        if ratio == 0 and recipe:
            for item in recipe.items:
                if item.green_bean_id == c.green_bean_id:
                    ratio = item.ratio_pct
                    break
        consumptions.append(ConsumptionDetail(
            green_bean_id=c.green_bean_id,
            green_bean_name=bean.name if bean else "",
            supplier_name=bean.supplier.name if bean and bean.supplier else "",
            ratio_pct=ratio,
            quantity_kg=c.quantity_kg,
        ))

    return ProductionResponse(
        id=log.id,
        production_date=log.production_date,
        recipe_id=log.recipe_id,
        recipe_name=recipe.name if recipe else "",
        roaster_name=roaster.name if roaster else "",
        batch_count=log.batch_count,
        total_weight_kg=total_weight,
        consumptions=consumptions,
        created_at=log.created_at,
    )


@router.get("/", response_model=List[ProductionResponse], summary="생산 기록 목록 조회")
def list_production(
    production_date: date = Query(None, description="생산일 필터"),
    db: Session = Depends(get_db),
):
    """생산 기록 목록 조회"""
    query = db.query(ProductionLog).options(
        joinedload(ProductionLog.recipe).joinedload(BlendRecipe.roaster),
        joinedload(ProductionLog.recipe).joinedload(BlendRecipe.items),
        joinedload(ProductionLog.consumptions).joinedload(DailyConsumption.green_bean).joinedload(GreenBean.supplier),
    )
    if production_date:
        query = query.filter(ProductionLog.production_date == production_date)
    logs = query.order_by(ProductionLog.production_date.desc(), ProductionLog.id.desc()).all()
    return [_build_response(log, db) for log in logs]


@router.get("/{log_id}", response_model=ProductionResponse, summary="생산 기록 상세 조회")
def get_production(log_id: int, db: Session = Depends(get_db)):
    """생산 기록 상세 조회"""
    log = db.query(ProductionLog).options(
        joinedload(ProductionLog.recipe).joinedload(BlendRecipe.roaster),
        joinedload(ProductionLog.recipe).joinedload(BlendRecipe.items),
        joinedload(ProductionLog.consumptions).joinedload(DailyConsumption.green_bean).joinedload(GreenBean.supplier),
    ).filter(ProductionLog.id == log_id).first()
    if not log:
        raise HTTPException(status_code=404, detail="생산 기록을 찾을 수 없습니다")
    return _build_response(log, db)


@router.post("/check-stock", summary="생산 전 재고 체크")
def check_stock(data: ProductionCreate, db: Session = Depends(get_db)):
    """
    재고 체크만 수행 (저장하지 않음)
    부족 시 422 에러, 충분하면 200 반환
    """
    recipe = db.query(BlendRecipe).options(
        joinedload(BlendRecipe.roaster),
        joinedload(BlendRecipe.items).joinedload(RecipeItem.green_bean),
    ).filter(BlendRecipe.id == data.recipe_id).first()
    if not recipe:
        raise HTTPException(status_code=404, detail="레시피를 찾을 수 없습니다")
    if not recipe.roaster:
        raise HTTPException(status_code=400, detail="레시피에 로스터가 설정되지 않았습니다")

    batch_weight = recipe.roaster.batch_weight_kg
    shortages = []
    for item in recipe.items:
        need_kg = round(data.batch_count * batch_weight * (item.ratio_pct / 100), 2)
        bean = item.green_bean
        total_in = db.query(
            func.coalesce(func.sum(StockIn.quantity_kg), 0)
        ).filter(StockIn.green_bean_id == bean.id).scalar()
        total_out = db.query(
            func.coalesce(func.sum(DailyConsumption.quantity_kg), 0)
        ).filter(DailyConsumption.green_bean_id == bean.id).scalar()
        current_stock = round(total_in - total_out, 2)
        if need_kg > current_stock:
            shortages.append({
                "bean_name": bean.name if bean else f"ID:{item.green_bean_id}",
                "current_stock": current_stock,
                "need_kg": need_kg,
                "shortage": round(need_kg - current_stock, 2),
            })
    if shortages:
        raise HTTPException(
            status_code=422,
            detail={
                "message": "재고가 부족한 생두가 있습니다.",
                "shortages": shortages,
            }
        )
    return {"status": "ok"}


@router.post("/", response_model=ProductionResponse, status_code=201, summary="생산 입력")
def create_production(data: ProductionCreate, db: Session = Depends(get_db)):
    """
    생산 입력
    → 레시피 배합비 × 배치 수 × 로스터 투입량으로 소비량 자동 계산
    → DailyConsumption 자동 생성
    """
    # 결산 잠금 체크 (과거 날짜 입력 시)
    check_closing_lock(db, data.production_date)

    # 레시피 및 로스터 확인
    recipe = db.query(BlendRecipe).options(
        joinedload(BlendRecipe.roaster),
        joinedload(BlendRecipe.items).joinedload(RecipeItem.green_bean).joinedload(GreenBean.supplier),
    ).filter(BlendRecipe.id == data.recipe_id).first()
    if not recipe:
        raise HTTPException(status_code=404, detail="레시피를 찾을 수 없습니다")
    if not recipe.is_active:
        raise HTTPException(status_code=400, detail="비활성 레시피로는 생산할 수 없습니다")
    if not recipe.roaster:
        raise HTTPException(status_code=400, detail="레시피에 로스터가 설정되지 않았습니다")

    batch_weight = recipe.roaster.batch_weight_kg

    # 재고 부족 경고 (force=False일 때만 체크)
    if not data.force:
        shortages = []
        for item in recipe.items:
            need_kg = round(data.batch_count * batch_weight * (item.ratio_pct / 100), 2)
            bean = item.green_bean
            total_in = db.query(
                func.coalesce(func.sum(StockIn.quantity_kg), 0)
            ).filter(StockIn.green_bean_id == bean.id).scalar()
            total_out = db.query(
                func.coalesce(func.sum(DailyConsumption.quantity_kg), 0)
            ).filter(DailyConsumption.green_bean_id == bean.id).scalar()
            current_stock = round(total_in - total_out, 2)
            if need_kg > current_stock:
                shortages.append({
                    "bean_name": bean.name if bean else f"ID:{item.green_bean_id}",
                    "current_stock": current_stock,
                    "need_kg": need_kg,
                    "shortage": round(need_kg - current_stock, 2),
                })
        if shortages:
            raise HTTPException(
                status_code=422,
                detail={
                    "message": "재고가 부족한 생두가 있습니다. 강제 진행하려면 확인을 눌러주세요.",
                    "shortages": shortages,
                }
            )

    # 생산 기록 생성
    log = ProductionLog(
        production_date=data.production_date,
        recipe_id=data.recipe_id,
        batch_count=data.batch_count,
    )
    db.add(log)
    db.flush()

    # 소비량 자동 계산 및 DailyConsumption 생성
    # 소비량(kg) = 배치 수 × 로스터 배치 투입량(kg) × 배합비(%) / 100
    for item in recipe.items:
        consumption_kg = data.batch_count * batch_weight * (item.ratio_pct / 100)
        consumption = DailyConsumption(
            production_log_id=log.id,
            green_bean_id=item.green_bean_id,
            quantity_kg=round(consumption_kg, 2),
            ratio_pct=item.ratio_pct,
        )
        db.add(consumption)

    # 블렌딩 배출량 우선, 없으면 로스터 기본값
    output_per_batch = recipe.output_weight_kg or recipe.roaster.output_weight_kg
    total_weight = data.batch_count * output_per_batch
    _log(db, log.id, recipe.name, "create",
         f"생산 입력: {data.production_date} / {recipe.name} / {data.batch_count}배치 / {total_weight:.1f}kg")

    db.commit()

    # 다시 로드
    log = db.query(ProductionLog).options(
        joinedload(ProductionLog.recipe).joinedload(BlendRecipe.roaster),
        joinedload(ProductionLog.recipe).joinedload(BlendRecipe.items),
        joinedload(ProductionLog.consumptions).joinedload(DailyConsumption.green_bean).joinedload(GreenBean.supplier),
    ).filter(ProductionLog.id == log.id).first()
    cache_invalidate("dashboard:")
    return _build_response(log, db)


@router.put("/{log_id}", summary="생산 기록 수정")
def update_production(log_id: int, batch_count: int = Query(..., ge=1), db: Session = Depends(get_db)):
    """
    생산 기록 수정 (배치 수 변경)
    → 기존 소비량 삭제 후 새 배치 수로 재계산
    """
    log = db.query(ProductionLog).options(
        joinedload(ProductionLog.recipe).joinedload(BlendRecipe.roaster),
        joinedload(ProductionLog.recipe).joinedload(BlendRecipe.items).joinedload(RecipeItem.green_bean),
        joinedload(ProductionLog.consumptions),
    ).filter(ProductionLog.id == log_id).first()
    if not log:
        raise HTTPException(status_code=404, detail="생산 기록을 찾을 수 없습니다")

    # 결산 잠금 체크
    check_closing_lock(db, log.production_date)

    old_count = log.batch_count
    if old_count == batch_count:
        return _build_response(log, db)

    recipe = log.recipe
    roaster = recipe.roaster if recipe else None
    batch_weight = roaster.batch_weight_kg if roaster else 0

    # 기존 소비량 삭제
    for c in log.consumptions:
        db.delete(c)
    db.flush()

    # 새 배치 수로 소비량 재계산
    log.batch_count = batch_count
    if recipe:
        for item in recipe.items:
            consumption_kg = batch_count * batch_weight * (item.ratio_pct / 100)
            db.add(DailyConsumption(
                production_log_id=log.id,
                green_bean_id=item.green_bean_id,
                quantity_kg=round(consumption_kg, 2),
                ratio_pct=item.ratio_pct,
            ))

    recipe_name = recipe.name if recipe else ""
    _log(db, log.id, recipe_name, "update",
         f"배치 수 수정: {old_count} → {batch_count} ({log.production_date})")

    db.commit()

    # 다시 로드
    log = db.query(ProductionLog).options(
        joinedload(ProductionLog.recipe).joinedload(BlendRecipe.roaster),
        joinedload(ProductionLog.recipe).joinedload(BlendRecipe.items),
        joinedload(ProductionLog.consumptions).joinedload(DailyConsumption.green_bean).joinedload(GreenBean.supplier),
    ).filter(ProductionLog.id == log_id).first()
    return _build_response(log, db)


@router.delete("/{log_id}", summary="생산 기록 삭제")
def delete_production(log_id: int, db: Session = Depends(get_db)):
    """생산 기록 삭제 (소비 기록도 함께 삭제됨)"""
    log = db.query(ProductionLog).options(
        joinedload(ProductionLog.recipe),
    ).filter(ProductionLog.id == log_id).first()
    if not log:
        raise HTTPException(status_code=404, detail="생산 기록을 찾을 수 없습니다")

    # 결산 잠금 체크
    _check_closing_lock(db, log.production_date)

    recipe_name = log.recipe.name if log.recipe else ""
    _log(db, log.id, recipe_name, "delete",
         f"생산 삭제: {log.production_date} / {recipe_name} / {log.batch_count}배치")

    db.delete(log)
    db.commit()
    return {"message": "삭제되었습니다"}


# ── 일일 출고량 ──

@router.get("/shipment/", summary="출고량 조회")
def get_shipment(shipment_date: date = Query(...), db: Session = Depends(get_db)):
    """특정 날짜의 출고량 조회"""
    record = db.query(DailyShipment).filter(DailyShipment.shipment_date == shipment_date).first()
    return {"shipment_date": str(shipment_date), "quantity_kg": record.quantity_kg if record else 0}


@router.post("/shipment/", summary="출고량 저장")
def save_shipment(shipment_date: date = Query(...), quantity_kg: float = Query(..., ge=0), db: Session = Depends(get_db)):
    """출고량 저장 (upsert — 날짜당 1건)"""
    record = db.query(DailyShipment).filter(DailyShipment.shipment_date == shipment_date).first()
    if record:
        record.quantity_kg = quantity_kg
    else:
        record = DailyShipment(shipment_date=shipment_date, quantity_kg=quantity_kg)
        db.add(record)
    db.commit()
    return {"shipment_date": str(shipment_date), "quantity_kg": quantity_kg}
