"""
블렌딩 레시피(BlendRecipe) CRUD API
배합비 관리 + 원가 계산 포함
"""
from typing import List
from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session, joinedload

from database import get_db
from models import BlendRecipe, RecipeItem, GreenBean, Roaster, CostHistory
from schemas import RecipeCreate, RecipeUpdate, RecipeResponse, RecipeItemResponse
from utils import audit_log

router = APIRouter()


def _log(db, entity_id, entity_name, action, detail):
    """Shorthand for recipe audit log."""
    audit_log(db, "recipe", entity_id, entity_name, action, detail)


def _calc_costs(recipe: BlendRecipe, db: Session) -> tuple:
    """
    배치 원가 및 kg당 원가 계산
    - 같은 이름의 활성 생두가 있으면 그 단가를 사용
    - cost_per_batch = Σ(투입량 × 배합비% / 100 × 생두 kg당 가격)
    - cost_per_kg = cost_per_batch / 배출량
    """
    if not recipe.roaster or not recipe.items:
        return 0, 0
    batch_weight = recipe.roaster.batch_weight_kg
    output_weight = recipe.roaster.output_weight_kg
    # Pre-cache active beans by name to avoid N+1 queries
    bean_names = [item.green_bean.name for item in recipe.items if item.green_bean]
    active_beans = {b.name: b for b in db.query(GreenBean).filter(
        GreenBean.name.in_(bean_names), GreenBean.is_active == True
    ).all()} if bean_names else {}
    total = 0
    for item in recipe.items:
        bean = item.green_bean
        if bean:
            active_bean = active_beans.get(bean.name)
            price = active_bean.price_per_kg if active_bean else bean.price_per_kg
            total += batch_weight * (item.ratio_pct / 100) * price
    cost_per_batch = round(total, 0)
    cost_per_kg = round(total / output_weight, 0) if output_weight > 0 else 0
    return cost_per_batch, cost_per_kg


def _build_response(recipe: BlendRecipe, db: Session) -> RecipeResponse:
    """레시피 응답 객체 생성 (활성 생두 정보 우선 사용)"""
    items = []
    # Pre-cache active beans by name to avoid N+1 queries
    bean_names = [item.green_bean.name for item in recipe.items if item.green_bean]
    active_beans = {b.name: b for b in db.query(GreenBean).filter(
        GreenBean.name.in_(bean_names), GreenBean.is_active == True
    ).all()} if bean_names else {}
    for item in recipe.items:
        bean = item.green_bean
        if bean:
            active_bean = active_beans.get(bean.name)
            display_bean = active_bean if active_bean else bean
            items.append(RecipeItemResponse(
                id=item.id,
                green_bean_id=display_bean.id,
                green_bean_name=display_bean.name,
                supplier_name=display_bean.supplier.name if display_bean.supplier else "",
                ratio_pct=item.ratio_pct,
            ))
        else:
            items.append(RecipeItemResponse(
                id=item.id,
                green_bean_id=item.green_bean_id,
                green_bean_name="",
                supplier_name="",
                ratio_pct=item.ratio_pct,
            ))
    cost_per_batch, cost_per_kg = _calc_costs(recipe, db)
    return RecipeResponse(
        id=recipe.id,
        name=recipe.name,
        description=recipe.description or "",
        roaster_id=recipe.roaster_id,
        roaster_name=recipe.roaster.name if recipe.roaster else "",
        batch_weight_kg=recipe.roaster.batch_weight_kg if recipe.roaster else 0,
        is_active=recipe.is_active,
        tag=recipe.tag,
        items=items,
        cost_per_batch=cost_per_batch,
        cost_per_kg=cost_per_kg,
        output_weight_kg=recipe.output_weight_kg,
        sort_order=recipe.sort_order or 0,
        created_at=recipe.created_at,
    )


@router.get("/", response_model=List[RecipeResponse], summary="레시피 목록 조회")
def list_recipes(
    active_only: bool = False,
    db: Session = Depends(get_db),
):
    """레시피 목록 조회"""
    query = db.query(BlendRecipe).options(
        joinedload(BlendRecipe.roaster),
        joinedload(BlendRecipe.items).joinedload(RecipeItem.green_bean).joinedload(GreenBean.supplier),
    )
    if active_only:
        query = query.filter(BlendRecipe.is_active == True)
    recipes = query.order_by(BlendRecipe.name).all()
    return [_build_response(r, db) for r in recipes]


@router.get("/{recipe_id}", response_model=RecipeResponse, summary="레시피 상세 조회")
def get_recipe(recipe_id: int, db: Session = Depends(get_db)):
    """레시피 상세 조회"""
    recipe = db.query(BlendRecipe).options(
        joinedload(BlendRecipe.roaster),
        joinedload(BlendRecipe.items).joinedload(RecipeItem.green_bean).joinedload(GreenBean.supplier),
    ).filter(BlendRecipe.id == recipe_id).first()
    if not recipe:
        raise HTTPException(status_code=404, detail="레시피를 찾을 수 없습니다")
    return _build_response(recipe, db)


@router.post("/", response_model=RecipeResponse, status_code=201, summary="레시피 생성")
def create_recipe(data: RecipeCreate, db: Session = Depends(get_db)):
    """레시피 생성"""
    # 로스터 확인
    roaster = db.query(Roaster).filter(Roaster.id == data.roaster_id).first()
    if not roaster:
        raise HTTPException(status_code=404, detail="로스터를 찾을 수 없습니다")

    # 배합비 합계 검증
    total_pct = sum(item.ratio_pct for item in data.items)
    if abs(total_pct - 100) > 0.01:
        raise HTTPException(status_code=400, detail=f"배합비 합계가 100%여야 합니다 (현재: {total_pct}%)")

    # 생두 존재 확인
    for item in data.items:
        bean = db.query(GreenBean).filter(GreenBean.id == item.green_bean_id).first()
        if not bean:
            raise HTTPException(status_code=404, detail=f"생두 ID {item.green_bean_id}를 찾을 수 없습니다")

    recipe = BlendRecipe(name=data.name, description=data.description, roaster_id=data.roaster_id, output_weight_kg=data.output_weight_kg)
    db.add(recipe)
    db.flush()

    item_details = []
    for item in data.items:
        bean = db.query(GreenBean).filter(GreenBean.id == item.green_bean_id).first()
        recipe_item = RecipeItem(
            recipe_id=recipe.id,
            green_bean_id=item.green_bean_id,
            ratio_pct=item.ratio_pct,
        )
        db.add(recipe_item)
        item_details.append(f"{bean.name}({item.ratio_pct}%)" if bean else f"ID:{item.green_bean_id}({item.ratio_pct}%)")

    roaster_name = roaster.name if roaster else ""
    _log(db, recipe.id, data.name, "create",
         f"레시피 등록 (로스터: {roaster_name}, 배합: {', '.join(item_details)})")

    db.commit()

    # 다시 로드
    recipe = db.query(BlendRecipe).options(
        joinedload(BlendRecipe.roaster),
        joinedload(BlendRecipe.items).joinedload(RecipeItem.green_bean).joinedload(GreenBean.supplier),
    ).filter(BlendRecipe.id == recipe.id).first()
    return _build_response(recipe, db)


@router.put("/{recipe_id}", response_model=RecipeResponse, summary="레시피 수정")
def update_recipe(recipe_id: int, data: RecipeUpdate, db: Session = Depends(get_db)):
    """레시피 수정 (이름, 로스터, 활성상태, 배합비)"""
    recipe = db.query(BlendRecipe).options(
        joinedload(BlendRecipe.items).joinedload(RecipeItem.green_bean).joinedload(GreenBean.supplier),
    ).filter(BlendRecipe.id == recipe_id).first()
    if not recipe:
        raise HTTPException(status_code=404, detail="레시피를 찾을 수 없습니다")

    update_data = data.model_dump(exclude_unset=True)
    changes = []

    if "name" in update_data and update_data["name"] != recipe.name:
        changes.append(f"이름: {recipe.name} → {update_data['name']}")

    if "description" in update_data and update_data["description"] != (recipe.description or ""):
        old_desc = recipe.description or "(없음)"
        new_desc = update_data["description"] or "(없음)"
        changes.append(f"설명: {old_desc} → {new_desc}")

    if "roaster_id" in update_data:
        roaster = db.query(Roaster).filter(Roaster.id == update_data["roaster_id"]).first()
        if not roaster:
            raise HTTPException(status_code=404, detail="로스터를 찾을 수 없습니다")
        if update_data["roaster_id"] != recipe.roaster_id:
            old_roaster = db.query(Roaster).filter(Roaster.id == recipe.roaster_id).first()
            changes.append(f"로스터: {old_roaster.name if old_roaster else '-'} → {roaster.name}")

    if "is_active" in update_data and update_data["is_active"] != recipe.is_active:
        old_status = "활성" if recipe.is_active else "비활성"
        new_status = "활성" if update_data["is_active"] else "비활성"
        bean_info = []
        for item in recipe.items:
            if item.green_bean:
                supplier = item.green_bean.supplier.name if item.green_bean.supplier else ""
                bean_info.append(f"[{supplier}] {item.green_bean.name}" if supplier else item.green_bean.name)
        bean_summary = f" (구성: {', '.join(bean_info)})" if bean_info else ""
        changes.append(f"상태: {old_status} → {new_status}{bean_summary}")

    if "tag" in update_data:
        old_tag = recipe.tag or "(없음)"
        new_tag = update_data["tag"] or "(없음)"
        tag_labels = {"blend": "블렌드", "discontinued": "단종", "(없음)": "없음"}
        if old_tag != new_tag:
            changes.append(f"태그: {tag_labels.get(old_tag, old_tag)} → {tag_labels.get(new_tag, new_tag)}")

    if "output_weight_kg" in update_data:
        old_val = recipe.output_weight_kg
        new_val = update_data["output_weight_kg"]
        if old_val != new_val:
            changes.append(f"배출량: {old_val or '로스터 기본값'} → {new_val or '로스터 기본값'}")

    # 배합 항목 변경 — 실제 변경 시에만 로그 기록 및 DB 반영
    if "items" in update_data and update_data["items"] is not None:
        items_data = update_data.pop("items")
        total_pct = sum(item["ratio_pct"] for item in items_data)
        if abs(total_pct - 100) > 0.01:
            raise HTTPException(status_code=400, detail=f"배합비 합계가 100%여야 합니다 (현재: {total_pct}%)")

        # 기존 배합을 {(bean_id, ratio)} 셋으로 변환하여 비교
        old_set = {(item.green_bean_id, round(item.ratio_pct, 2)) for item in recipe.items}
        new_set = {(item["green_bean_id"], round(item["ratio_pct"], 2)) for item in items_data}

        if old_set != new_set:
            # 실제로 배합이 변경된 경우에만 로그 & DB 반영
            old_details = []
            for item in recipe.items:
                if item.green_bean:
                    supplier = item.green_bean.supplier.name if item.green_bean.supplier else ""
                    prefix = f"[{supplier}] " if supplier else ""
                    old_details.append(f"{prefix}{item.green_bean.name}({item.ratio_pct}%)")
                else:
                    old_details.append(f"ID:{item.green_bean_id}({item.ratio_pct}%)")

            new_details = []
            for item in items_data:
                bean = db.query(GreenBean).options(
                    joinedload(GreenBean.supplier)
                ).filter(GreenBean.id == item["green_bean_id"]).first()
                if bean:
                    supplier = bean.supplier.name if bean.supplier else ""
                    prefix = f"[{supplier}] " if supplier else ""
                    new_details.append(f"{prefix}{bean.name}({item['ratio_pct']}%)")
                else:
                    new_details.append(f"ID:{item['green_bean_id']}({item['ratio_pct']}%)")

            changes.append(f"배합: {', '.join(old_details)} → {', '.join(new_details)}")

            # 기존 항목 삭제 후 새로 추가
            for old_item in recipe.items:
                db.delete(old_item)
            db.flush()

            for item in items_data:
                recipe_item = RecipeItem(
                    recipe_id=recipe.id,
                    green_bean_id=item["green_bean_id"],
                    ratio_pct=item["ratio_pct"],
                )
                db.add(recipe_item)

    # 나머지 필드 업데이트
    for key, value in update_data.items():
        if key != "items":
            setattr(recipe, key, value)

    if changes:
        action = "toggle_active" if any("상태" in c for c in changes) else "update"
        _log(db, recipe.id, recipe.name, action, ", ".join(changes))

    # 배합비 변경 시 원가 변동 이력 기록
    if any("배합" in c for c in changes):
        db.flush()  # 새 배합 항목 반영
        # 레시피 다시 로드 (새 배합비 반영)
        db.refresh(recipe)
        recipe = db.query(BlendRecipe).options(
            joinedload(BlendRecipe.roaster),
            joinedload(BlendRecipe.items).joinedload(RecipeItem.green_bean),
        ).filter(BlendRecipe.id == recipe.id).first()
        cost_per_batch, cost_per_kg = _calc_costs(recipe, db)
        # 마지막 기록과 비교
        from sqlalchemy import desc
        last = db.query(CostHistory).filter(
            CostHistory.recipe_id == recipe.id
        ).order_by(desc(CostHistory.created_at)).first()
        if not last or last.cost_per_kg != cost_per_kg:
            reason = next((c for c in changes if "배합" in c), "배합비 변경")
            db.add(CostHistory(
                recipe_id=recipe.id,
                cost_per_kg=cost_per_kg,
                reason=reason,
            ))

    db.commit()

    recipe = db.query(BlendRecipe).options(
        joinedload(BlendRecipe.roaster),
        joinedload(BlendRecipe.items).joinedload(RecipeItem.green_bean).joinedload(GreenBean.supplier),
    ).filter(BlendRecipe.id == recipe.id).first()
    return _build_response(recipe, db)


@router.delete("/{recipe_id}", summary="레시피 삭제")
def delete_recipe(recipe_id: int, db: Session = Depends(get_db)):
    """레시피 삭제 (생산 이력이 없는 경우만)"""
    recipe = db.query(BlendRecipe).filter(BlendRecipe.id == recipe_id).first()
    if not recipe:
        raise HTTPException(status_code=404, detail="레시피를 찾을 수 없습니다")
    if recipe.production_logs:
        raise HTTPException(
            status_code=400,
            detail="생산 이력이 있어 삭제할 수 없습니다. 비활성으로 전환하세요."
        )

    _log(db, recipe.id, recipe.name, "delete", f"레시피 삭제: {recipe.name}")

    db.delete(recipe)
    db.commit()
    return {"message": "삭제되었습니다"}


@router.get("/export/print-excel", summary="블렌딩 Mix Chart 엑셀 다운로드")
def export_recipe_print_excel(db: Session = Depends(get_db)):
    """
    인쇄용 블렌딩 Mix Chart 엑셀 다운로드
    세로 나열 레이아웃
    각 카드: 생두명 | 투입량 | 누적 | 종량
    """
    from io import BytesIO
    from openpyxl import Workbook
    from openpyxl.styles import Font, PatternFill, Alignment, Border, Side
    from openpyxl.utils import get_column_letter
    from fastapi.responses import StreamingResponse

    from sqlalchemy import or_

    # 활성 레시피만 조회 (단종 제외), sort_order 기반 정렬
    recipes = db.query(BlendRecipe).options(
        joinedload(BlendRecipe.roaster),
        joinedload(BlendRecipe.items).joinedload(RecipeItem.green_bean).joinedload(GreenBean.supplier),
    ).filter(
        BlendRecipe.is_active == True,
        or_(BlendRecipe.tag == None, BlendRecipe.tag != 'discontinued'),
    ).order_by(BlendRecipe.sort_order, BlendRecipe.name).all()

    # 로스터별 그룹핑
    roaster_groups = {}
    for recipe in recipes:
        roaster_name = recipe.roaster.name if recipe.roaster else "미지정"
        if roaster_name not in roaster_groups:
            roaster_groups[roaster_name] = []
        roaster_groups[roaster_name].append(recipe)

    # 로스터 정렬 순서
    roaster_order = ['g60', 'p25', 'l12', 'stronghold']
    sorted_roasters = sorted(roaster_groups.keys(), key=lambda n: (
        next((i for i, k in enumerate(roaster_order) if k in n.lower()), 999),
        n
    ))

    wb = Workbook()
    wb.remove(wb.active)

    # ── 스타일 정의 ──
    green_fill = PatternFill(start_color="C6EFCE", end_color="C6EFCE", fill_type="solid")
    green_font = Font(bold=True, size=16, color="006100")
    header_font = Font(bold=True, size=16, color="006100")
    data_font = Font(size=16, color="333333")
    data_font_bold = Font(bold=True, size=16, color="333333")
    title_font = Font(bold=True, size=18, color="333333")
    thin_border = Border(
        left=Side(style="thin", color="B0B0B0"),
        right=Side(style="thin", color="B0B0B0"),
        top=Side(style="thin", color="B0B0B0"),
        bottom=Side(style="thin", color="B0B0B0"),
    )

    # 카드 레이아웃 상수
    CARD_COLS = 4       # 생두명, 투입량, 누적, 종량
    GAP_ROWS = 1        # 카드 사이 빈 행
    MAX_COLS = 3        # 한 줄에 최대 3개 블렌딩
    GAP_COLS = 1        # 카드 블록 사이 빈 컬럼
    BLOCK_WIDTH = CARD_COLS + GAP_COLS  # 5컬럼/블렌드 블록

    for roaster_name in sorted_roasters:
        group_recipes = roaster_groups[roaster_name]
        sheet_name = roaster_name[:31]
        ws = wb.create_sheet(title=sheet_name)

        # 인쇄 설정
        ws.sheet_properties.pageSetUpPr.fitToPage = True
        ws.page_setup.orientation = 'landscape'
        ws.page_setup.paperSize = ws.PAPERSIZE_A4
        ws.page_setup.fitToWidth = 1
        ws.page_setup.fitToHeight = 0
        ws.page_margins.left = 0.3
        ws.page_margins.right = 0.3
        ws.page_margins.top = 0.4
        ws.page_margins.bottom = 0.3

        # 로스터 정보
        roaster = group_recipes[0].roaster if group_recipes else None
        batch_weight = roaster.batch_weight_kg if roaster else 0

        # 블렌딩 데이터 전처리 (생두 정보 + 투입량 계산)
        blend_data = []
        for recipe in group_recipes:
            sorted_items = sorted(recipe.items, key=lambda x: x.ratio_pct, reverse=True)

            # Collect bean names
            bean_names = []
            for item in sorted_items:
                bean = item.green_bean
                if bean:
                    active_bean = db.query(GreenBean).filter(
                        GreenBean.name == bean.name,
                        GreenBean.is_active == True,
                    ).first()
                    display_bean = active_bean if active_bean else bean
                    bean_names.append(display_bean.name)
                else:
                    bean_names.append("-")

            # Distribute weights: round smaller items, largest absorbs remainder
            if batch_weight > 0:
                raw = [batch_weight * item.ratio_pct / 100 for item in sorted_items]
                max_idx = raw.index(max(raw))
                target = round(batch_weight, 1)
                distributed = [round(v, 1) if i != max_idx else 0 for i, v in enumerate(raw)]
                others_sum = sum(distributed)
                distributed[max_idx] = round(target - others_sum, 1)
            else:
                distributed = [0] * len(sorted_items)

            items = []
            cumulative = 0
            for i, item in enumerate(sorted_items):
                input_kg = distributed[i]
                cumulative = round(cumulative + input_kg, 1)
                items.append({
                    "name": bean_names[i],
                    "input_kg": input_kg,
                    "cumulative": cumulative,
                })
            blend_data.append({
                "recipe_name": recipe.name,
                "items": items,
                "total": round(batch_weight, 1),
            })

        # ── 가로 MAX_COLS개씩 배치 후 아래로 줄바꿈 ──
        row_band_start = 2  # 첫 행 띄우기

        for card_idx, blend in enumerate(blend_data):
            col_pos = card_idx % MAX_COLS   # 가로 위치 (0, 1, 2)
            row_band = card_idx // MAX_COLS  # 몇 번째 줄 그룹인지

            # 같은 줄 그룹 내에서 이전 카드들의 최대 높이를 계산하여 시작 행 결정
            if col_pos == 0:
                if row_band == 0:
                    row_band_start = 2
                else:
                    # 이전 줄 그룹의 최대 카드 높이 기준으로 다음 줄 시작위치 계산
                    prev_band_start_idx = (row_band - 1) * MAX_COLS
                    prev_band_end_idx = min(row_band * MAX_COLS, len(blend_data))
                    max_height = 0
                    for pi in range(prev_band_start_idx, prev_band_end_idx):
                        card_height = 1 + len(blend_data[pi]["items"]) + GAP_ROWS
                        if card_height > max_height:
                            max_height = card_height
                    row_band_start = row_band_start + max_height

            current_row = row_band_start
            col_start = 2 + col_pos * BLOCK_WIDTH  # 첫 열 띄우기

            # ── 블렌딩 이름 헤더 (초록 배경) ──
            r = current_row
            name_cell = ws.cell(row=r, column=col_start, value=blend["recipe_name"])
            name_cell.font = green_font
            name_cell.fill = green_fill
            name_cell.border = thin_border
            name_cell.alignment = Alignment(vertical="center")
            ws.row_dimensions[r].height = 26.5

            # 나머지 헤더 컬럼: 투입량, 누적, 종량
            col_headers = ["투입량", "누적", "총량"]
            for ci, ch in enumerate(col_headers):
                cell = ws.cell(row=r, column=col_start + 1 + ci, value=ch)
                cell.font = header_font
                cell.fill = green_fill
                cell.border = thin_border
                cell.alignment = Alignment(horizontal="center", vertical="center")

            # ── 데이터 행 ──
            for item_idx, item in enumerate(blend["items"]):
                dr = r + 1 + item_idx
                is_last = (item_idx == len(blend["items"]) - 1)
                ws.row_dimensions[dr].height = 26.5

                # 생두명
                c1 = ws.cell(row=dr, column=col_start, value=item["name"])
                c1.font = data_font
                c1.border = thin_border
                c1.alignment = Alignment(vertical="center")

                # 투입량
                c2 = ws.cell(row=dr, column=col_start + 1, value=item["input_kg"])
                c2.font = data_font_bold
                c2.number_format = '0.0'
                c2.alignment = Alignment(horizontal="right", vertical="center")
                c2.border = thin_border

                # 누적
                c3 = ws.cell(row=dr, column=col_start + 2, value=item["cumulative"])
                c3.font = data_font
                c3.number_format = '0.0'
                c3.alignment = Alignment(horizontal="right", vertical="center")
                c3.border = thin_border

                # 종량 (마지막 항목만 표시)
                c4 = ws.cell(row=dr, column=col_start + 3)
                if is_last:
                    c4.value = blend["total"]
                    c4.font = data_font_bold
                    c4.number_format = '0.0'
                c4.alignment = Alignment(horizontal="right", vertical="center")
                c4.border = thin_border

        # ── 열 너비 설정 ──
        ws.column_dimensions[get_column_letter(1)].width = 2  # 여백 열
        total_col_groups = min(MAX_COLS, len(blend_data))
        for cg in range(total_col_groups):
            base = 2 + cg * BLOCK_WIDTH
            ws.column_dimensions[get_column_letter(base)].width = 24       # 생두명
            ws.column_dimensions[get_column_letter(base + 1)].width = 10   # 투입량
            ws.column_dimensions[get_column_letter(base + 2)].width = 10   # 누적
            ws.column_dimensions[get_column_letter(base + 3)].width = 10   # 종량
            if GAP_COLS > 0:
                ws.column_dimensions[get_column_letter(base + 4)].width = 2    # 간격

    # 시트가 없으면 기본 시트
    if not wb.sheetnames:
        ws = wb.create_sheet(title="블렌딩 없음")
        ws['A1'] = "등록된 활성 블렌딩이 없습니다."

    # 파일 저장 → 스트리밍 응답
    buf = BytesIO()
    wb.save(buf)
    buf.seek(0)

    from datetime import date
    today = date.today()
    filename = f"블렌딩_배합표_{today.strftime('%Y%m%d')}.xlsx"
    from urllib.parse import quote
    encoded_filename = quote(filename)
    ascii_fallback = f"blend_recipe_{today.strftime('%Y%m%d')}.xlsx"

    return StreamingResponse(
        buf,
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={
            "Content-Disposition": f'attachment; filename="{ascii_fallback}"; filename*=UTF-8\'\'{encoded_filename}'
        },
    )

