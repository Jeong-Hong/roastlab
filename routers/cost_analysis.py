"""
원가 관리 (Cost Analysis) API
블렌드별 원가 계산, 직전/현재 가격 비교, 이익률 분석, 원가 이력 추적

계산 공식 (레시피 관리 탭과 동일):
  cost_per_batch = Σ(batch_weight × 배합비% / 100 × 생두 kg당 가격)
  cost_per_kg = cost_per_batch / output_weight
"""
from fastapi import APIRouter, Depends
from fastapi.responses import StreamingResponse
from sqlalchemy.orm import Session, joinedload
from sqlalchemy import desc
import re
import io
from datetime import date as dt_date

from database import get_db
from models import BlendRecipe, RecipeItem, GreenBean, StockIn, AuditLog, CostHistory

router = APIRouter()

FIXED_MARGIN = 6500  # 고정 마진 (원)


def _calc_recipe_cost(recipe, db: Session, price_override: dict = None) -> float:
    """
    레시피의 kg당 원가 계산 (recipes.py의 _calc_costs와 동일한 로직).
    price_override: {bean_id: price} 형태로 특정 생두의 가격을 오버라이드 가능.
    """
    if not recipe.roaster or not recipe.items:
        return 0.0
    batch_weight = recipe.roaster.batch_weight_kg
    output_weight = recipe.roaster.output_weight_kg
    if not output_weight or output_weight <= 0:
        return 0.0

    # Pre-cache active beans by name to avoid N+1 queries
    bean_names = [item.green_bean.name for item in recipe.items if item.green_bean]
    active_beans = {b.name: b for b in db.query(GreenBean).filter(
        GreenBean.name.in_(bean_names), GreenBean.is_active == True
    ).all()} if bean_names else {}

    total = 0.0
    for item in recipe.items:
        bean = item.green_bean
        if not bean:
            continue
        active_bean = active_beans.get(bean.name)
        price = active_bean.price_per_kg if active_bean else bean.price_per_kg

        if price_override and bean.id in price_override:
            price = price_override[bean.id]

        total += batch_weight * (item.ratio_pct / 100.0) * price

    return round(total / output_weight, 0)


# ============================================
# 원가 기록 유틸 (다른 라우터에서 호출 가능)
# ============================================
def record_cost_change(db: Session, bean_id: int, reason: str):
    """
    특정 생두 가격 변경 시, 해당 생두를 사용하는 모든 활성 레시피의 원가를 계산하여 기록.
    """
    recipes = (
        db.query(BlendRecipe)
        .filter(BlendRecipe.is_active == True)
        .join(RecipeItem)
        .filter(RecipeItem.green_bean_id == bean_id)
        .options(
            joinedload(BlendRecipe.items).joinedload(RecipeItem.green_bean),
            joinedload(BlendRecipe.roaster),
        )
        .all()
    )

    for recipe in recipes:
        cost = _calc_recipe_cost(recipe, db)

        # 마지막 기록과 같은 원가면 스킵
        last = (
            db.query(CostHistory)
            .filter(CostHistory.recipe_id == recipe.id)
            .order_by(desc(CostHistory.created_at))
            .first()
        )
        if last and last.cost_per_kg == cost:
            continue

        db.add(CostHistory(
            recipe_id=recipe.id,
            cost_per_kg=cost,
            reason=reason,
        ))


def _get_previous_price(db: Session, bean: GreenBean) -> float:
    """생두의 직전 가격을 조회 (AuditLog 또는 StockIn 기반)"""
    current_price = bean.price_per_kg or 0

    # 1. AuditLog에서 가장 최근 price_change 이벤트 찾기
    audit = (
        db.query(AuditLog)
        .filter(
            AuditLog.entity_type == "green_bean",
            AuditLog.entity_id == bean.id,
            AuditLog.action == "price_change",
        )
        .order_by(desc(AuditLog.created_at))
        .first()
    )
    if audit and audit.detail:
        m = re.search(r"단가:\s*([\d,]+)\s*→", audit.detail)
        if m:
            try:
                return float(m.group(1).replace(",", ""))
            except ValueError:
                pass

    # 2. StockIn에서 직전 입고가
    recent_stocks = (
        db.query(StockIn.price_per_kg)
        .filter(StockIn.green_bean_id == bean.id)
        .order_by(desc(StockIn.date), desc(StockIn.id))
        .limit(10)
        .all()
    )
    for (price,) in recent_stocks:
        if price != current_price:
            return price

    return current_price


# ============================================
# API 엔드포인트
# ============================================
@router.get("/", summary="블렌드별 원가 분석")
def get_cost_analysis(db: Session = Depends(get_db)):
    """블렌드별 원가 분석"""
    recipes = (
        db.query(BlendRecipe)
        .filter(BlendRecipe.is_active == True)
        .options(
            joinedload(BlendRecipe.items)
            .joinedload(RecipeItem.green_bean)
            .joinedload(GreenBean.supplier),
            joinedload(BlendRecipe.roaster),
        )
        .all()
    )

    result = []
    prev_price_cache = {}

    # CostHistory에서 각 레시피의 최근 2건씩 미리 조회
    from sqlalchemy import func as sa_func
    cost_hist_map = {}  # recipe_id -> [newest, second_newest, ...]
    for recipe in recipes:
        recent = (
            db.query(CostHistory)
            .filter(CostHistory.recipe_id == recipe.id)
            .order_by(desc(CostHistory.created_at))
            .limit(2)
            .all()
        )
        cost_hist_map[recipe.id] = recent

    for recipe in recipes:
        # 현재 원가 (레시피 탭과 동일한 로직)
        current_cost = _calc_recipe_cost(recipe, db)

        # 직전 원가: CostHistory에서 현재 원가와 다른 기록 우선, 없으면 폴백
        hist = cost_hist_map.get(recipe.id, [])
        previous_cost = None
        # CostHistory에서 현재 원가와 다른 가장 최근 기록을 직전 원가로 사용
        for h in hist:
            if h.cost_per_kg != current_cost:
                previous_cost = h.cost_per_kg
                break
        if previous_cost is None:
            # CostHistory에 원가 변동 기록이 없음 → 생두별 이전가격 폴백
            prev_prices = {}
            for item in recipe.items:
                bean = item.green_bean
                if not bean:
                    continue
                if bean.id not in prev_price_cache:
                    prev_price_cache[bean.id] = _get_previous_price(db, bean)
                prev_prices[bean.id] = prev_price_cache[bean.id]
            previous_cost = _calc_recipe_cost(recipe, db, price_override=prev_prices)

        cost_change = round(current_cost - previous_cost, 0)
        change_rate = round((cost_change / previous_cost * 100), 1) if previous_cost else 0
        recommended_price = round(current_cost + FIXED_MARGIN, 0)
        profit_rate = round((FIXED_MARGIN / recommended_price * 100), 1) if recommended_price else 0

        result.append({
            "recipe_id": recipe.id,
            "blend_name": recipe.name,
            "roaster_name": recipe.roaster.name if recipe.roaster else "",
            "previous_cost": previous_cost,
            "current_cost": current_cost,
            "cost_change": cost_change,
            "change_rate": change_rate,
            "recommended_price": recommended_price,
            "profit_rate": profit_rate,
        })

    # 로스터 우선순위 정렬: G60 → P25 → L12 → Stronghold
    roaster_order = {"G60": 0, "P25": 1, "L12": 2, "Stronghold": 3}
    result.sort(key=lambda x: roaster_order.get(x["roaster_name"], 99))

    return result


@router.get("/history/{recipe_id}", summary="레시피 원가 변동 이력 조회")
def get_cost_history(recipe_id: int, db: Session = Depends(get_db)):
    """특정 레시피의 원가 변동 이력 조회 (배합 생두+생두사 정보 포함)"""
    history = (
        db.query(CostHistory)
        .filter(CostHistory.recipe_id == recipe_id)
        .order_by(desc(CostHistory.created_at))
        .limit(50)
        .all()
    )

    # Current recipe composition (bean + supplier info)
    recipe = (
        db.query(BlendRecipe)
        .filter(BlendRecipe.id == recipe_id)
        .options(
            joinedload(BlendRecipe.items)
            .joinedload(RecipeItem.green_bean)
            .joinedload(GreenBean.suppliers),
        )
        .first()
    )
    beans_info = []
    if recipe:
        for item in recipe.items:
            bean = item.green_bean
            if not bean:
                continue
            supplier_names = [s.name for s in bean.suppliers] if bean.suppliers else []
            beans_info.append({
                "bean_name": bean.name,
                "supplier_names": supplier_names,
                "ratio_pct": item.ratio_pct,
            })

    return {
        "history": [
            {
                "id": h.id,
                "cost_per_kg": h.cost_per_kg,
                "reason": h.reason,
                "created_at": h.created_at.isoformat(),
            }
            for h in history
        ],
        "beans": beans_info,
    }


@router.get("/export", summary="원가 분석 엑셀 다운로드")
def export_cost_excel(db: Session = Depends(get_db)):
    """원가 분석 데이터를 스타일 적용된 xlsx로 다운로드 (로스터별 산출식 포함)"""
    from openpyxl import Workbook
    from openpyxl.styles import Font, PatternFill, Alignment, Border, Side
    from openpyxl.utils import get_column_letter
    from models import Roaster

    # 원가 분석 데이터
    cost_data = get_cost_analysis(db)

    # 로스터기 정보
    roasters = db.query(Roaster).all()

    wb = Workbook()
    ws = wb.active
    ws.title = "원가분석"

    # 스타일 정의
    header_fill = PatternFill(start_color="2C3E50", end_color="2C3E50", fill_type="solid")
    formula_header_fill = PatternFill(start_color="1A5276", end_color="1A5276", fill_type="solid")
    header_font = Font(name="맑은 고딕", size=11, bold=True, color="FFFFFF")
    data_font = Font(name="맑은 고딕", size=10)
    formula_val_font = Font(name="맑은 고딕", size=10, color="566573")
    thin_border = Border(
        left=Side(style="thin", color="D5D8DC"),
        right=Side(style="thin", color="D5D8DC"),
        top=Side(style="thin", color="D5D8DC"),
        bottom=Side(style="thin", color="D5D8DC"),
    )
    center_align = Alignment(horizontal="center", vertical="center")
    right_align = Alignment(horizontal="right", vertical="center")
    left_align = Alignment(horizontal="left", vertical="center")

    # 메인 헤더 (A~H)
    headers = ["블렌드명", "로스터", "직전 원가(원/kg)", "현재 원가(원/kg)",
               "원가변화(원)", "변동률(%)", "권장판매가(원)", "이익률(%)"]
    for col, h in enumerate(headers, 1):
        cell = ws.cell(row=1, column=col, value=h)
        cell.fill = header_fill
        cell.font = header_font
        cell.border = thin_border
        cell.alignment = center_align

    # 산출식 헤더 (J~L) — I열은 빈 구분
    formula_headers = ["로스터기", "투입 / 배출", "원가 산출 공식"]
    for col, h in enumerate(formula_headers, 10):
        cell = ws.cell(row=1, column=col, value=h)
        cell.fill = formula_header_fill
        cell.font = header_font
        cell.border = thin_border
        cell.alignment = center_align

    # 데이터 행
    up_fill = PatternFill(start_color="FDEDEC", end_color="FDEDEC", fill_type="solid")
    down_fill = PatternFill(start_color="EBF5FB", end_color="EBF5FB", fill_type="solid")
    up_font = Font(name="맑은 고딕", size=10, color="E74C3C")
    down_font = Font(name="맑은 고딕", size=10, color="2980B9")

    for row_idx, item in enumerate(cost_data, 2):
        change = item["cost_change"]
        row_fill = up_fill if change > 0 else (down_fill if change < 0 else None)
        change_font = up_font if change > 0 else (down_font if change < 0 else data_font)

        values = [
            item["blend_name"],
            item["roaster_name"],
            item["previous_cost"],
            item["current_cost"],
            item["cost_change"],
            item["change_rate"],
            item["recommended_price"],
            item["profit_rate"],
        ]
        for col, val in enumerate(values, 1):
            cell = ws.cell(row=row_idx, column=col, value=val)
            cell.font = change_font if 5 <= col <= 6 else data_font
            cell.border = thin_border
            if col <= 2:
                cell.alignment = left_align
            elif col in (6, 8):
                cell.alignment = right_align
                cell.number_format = '0.0"%"'
            else:
                cell.alignment = right_align
                cell.number_format = '#,##0'
            if row_fill and 5 <= col <= 6:
                cell.fill = row_fill

    # ── 로스터별 산출식 (J~L, 로스터 수만큼) ──
    for r_idx, roaster in enumerate(roasters, 2):
        batch_w = roaster.batch_weight_kg or 0
        output_w = roaster.output_weight_kg or 0

        cell = ws.cell(row=r_idx, column=10, value=roaster.name)
        cell.font = Font(name="맑은 고딕", size=10, bold=True, color="2C3E50")
        cell.border = thin_border
        cell.alignment = left_align

        cell = ws.cell(row=r_idx, column=11, value=f"투입 {batch_w}kg → 배출 {output_w}kg")
        cell.font = formula_val_font
        cell.border = thin_border
        cell.alignment = center_align

        formula = f"Σ({batch_w} × 배합비% × 생두단가) ÷ {output_w}kg"
        cell = ws.cell(row=r_idx, column=12, value=formula)
        cell.font = formula_val_font
        cell.border = thin_border
        cell.alignment = left_align

    # 열 너비
    col_widths = {1: 18, 2: 12, 3: 16, 4: 16, 5: 14, 6: 12, 7: 16, 8: 12,
                  9: 3, 10: 16, 11: 22, 12: 38}
    for c, w in col_widths.items():
        ws.column_dimensions[get_column_letter(c)].width = w

    # 행 높이
    ws.row_dimensions[1].height = 28
    for r in range(2, max(len(cost_data), len(roasters)) + 2):
        ws.row_dimensions[r].height = 24

    # 파일 생성
    output = io.BytesIO()
    wb.save(output)
    output.seek(0)

    today = dt_date.today().isoformat()
    filename = f"cost_analysis_{today}.xlsx"
    return StreamingResponse(
        output,
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )
