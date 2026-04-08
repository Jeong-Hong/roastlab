"""
앱 설정 API + 블렌딩 순서 관리
localStorage 대신 서버 DB에 저장
"""
import json

from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from database import get_db
from models import AppSettings, BlendRecipe

router = APIRouter()


# --- 블렌딩 순서 (recipe-order) ---
# 주의: 구체적 경로를 /{key} 보다 위에 배치해야 경로 충돌 방지

@router.put("/recipe-order/{roaster_name}", summary="블렌딩 순서 저장")
def save_recipe_order(roaster_name: str, body: dict, db: Session = Depends(get_db)):
    """블렌딩 sort_order를 DB에 저장"""
    recipe_ids = body.get("recipe_ids", [])
    for idx, recipe_id in enumerate(recipe_ids):
        recipe = db.query(BlendRecipe).filter(BlendRecipe.id == recipe_id).first()
        if recipe:
            recipe.sort_order = idx
    db.commit()
    return {"message": "순서 저장 완료", "roaster": roaster_name}


@router.get("/recipe-order/{roaster_name}", summary="블렌딩 순서 조회")
def get_recipe_order(roaster_name: str, db: Session = Depends(get_db)):
    """로스터별 블렌딩 순서 조회"""
    recipes = db.query(BlendRecipe).filter(
        BlendRecipe.roaster.has(name=roaster_name)
    ).order_by(BlendRecipe.sort_order, BlendRecipe.name).all()
    return {"roaster": roaster_name, "recipe_ids": [r.id for r in recipes]}


# --- 범용 설정 (key-value) ---

@router.get("/{key}", summary="설정값 조회")
def get_setting(key: str, db: Session = Depends(get_db)):
    """설정값 조회"""
    setting = db.query(AppSettings).filter(AppSettings.key == key).first()
    if not setting:
        return {"key": key, "value": None}
    try:
        return {"key": key, "value": json.loads(setting.value)}
    except (json.JSONDecodeError, TypeError):
        return {"key": key, "value": setting.value}


@router.put("/{key}", summary="설정값 저장")
def set_setting(key: str, body: dict, db: Session = Depends(get_db)):
    """설정값 저장"""
    value = json.dumps(body.get("value", ""), ensure_ascii=False)
    setting = db.query(AppSettings).filter(AppSettings.key == key).first()
    if setting:
        setting.value = value
    else:
        setting = AppSettings(key=key, value=value)
        db.add(setting)
    db.commit()
    return {"key": key, "value": body.get("value")}
