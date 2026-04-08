"""
Shipment Upload API — Excel-based shipment journal upload & name mapping
"""
import io
import re
import logging
from datetime import date, datetime
from typing import List, Optional

from fastapi import APIRouter, Depends, File, HTTPException, Query, UploadFile
from pydantic import BaseModel
from sqlalchemy.orm import Session, joinedload
from sqlalchemy import func

from database import get_db
from models import ShipmentNameMapping, ShipmentDetail, ShipmentUploadLog, BlendRecipe

logger = logging.getLogger("roastlab")
router = APIRouter()


# ── Schemas ──

class MappingOut(BaseModel):
    id: int
    excel_name: str
    recipe_id: int
    recipe_name: str

    class Config:
        from_attributes = True


class MappingCreate(BaseModel):
    excel_name: str
    recipe_id: int


class UploadResult(BaseModel):
    total_rows: int
    matched_rows: int
    unmatched_rows: int
    saved_rows: int
    unmatched_names: List[str]
    date_range: Optional[str] = None


# ── Name Mapping CRUD ──

@router.get("/mappings", response_model=List[MappingOut], summary="매핑 목록 조회")
def list_mappings(db: Session = Depends(get_db)):
    rows = (
        db.query(ShipmentNameMapping)
        .options(joinedload(ShipmentNameMapping.recipe))
        .order_by(ShipmentNameMapping.excel_name)
        .all()
    )
    return [
        MappingOut(
            id=r.id,
            excel_name=r.excel_name,
            recipe_id=r.recipe_id,
            recipe_name=r.recipe.name if r.recipe else "",
        )
        for r in rows
    ]


@router.post("/mappings", summary="매핑 추가/수정")
def upsert_mapping(data: MappingCreate, db: Session = Depends(get_db)):
    recipe = db.query(BlendRecipe).filter(BlendRecipe.id == data.recipe_id).first()
    if not recipe:
        raise HTTPException(status_code=404, detail="블렌딩을 찾을 수 없습니다")

    existing = (
        db.query(ShipmentNameMapping)
        .filter(ShipmentNameMapping.excel_name == data.excel_name)
        .first()
    )
    if existing:
        existing.recipe_id = data.recipe_id
    else:
        existing = ShipmentNameMapping(excel_name=data.excel_name, recipe_id=data.recipe_id)
        db.add(existing)
    db.commit()
    return {"message": "매핑 저장 완료", "excel_name": data.excel_name, "recipe_id": data.recipe_id}


@router.delete("/mappings/{mapping_id}", summary="매핑 삭제")
def delete_mapping(mapping_id: int, db: Session = Depends(get_db)):
    row = db.query(ShipmentNameMapping).filter(ShipmentNameMapping.id == mapping_id).first()
    if not row:
        raise HTTPException(status_code=404, detail="매핑을 찾을 수 없습니다")
    db.delete(row)
    db.commit()
    return {"message": "삭제 완료"}


# ── Excel Upload ──

def _normalize_name(name: str) -> str:
    """Remove leading number prefix like '01. ' and strip whitespace."""
    cleaned = re.sub(r'^\d+\.\s*', '', str(name).strip())
    return re.sub(r'\s+', '', cleaned)


def _find_header_row(rows: list) -> tuple:
    """Find the row containing the expected headers."""
    target_headers = {"공급처 상품명", "출고량", "주문일"}
    for idx, row in enumerate(rows):
        cell_values = [str(c).strip() for c in row if c is not None]
        found = sum(1 for h in target_headers if any(h in v for v in cell_values))
        if found >= 2:
            col_map = {}
            for col_idx, cell in enumerate(row):
                val = str(cell).strip() if cell else ""
                if "공급처" in val and "상품명" in val:
                    col_map["product_name"] = col_idx
                elif "출고량" in val:
                    col_map["quantity"] = col_idx
                elif "주문일" in val:
                    col_map["order_date"] = col_idx
            # Fallback: if "공급처 상품명" not found, use "상품명"
            if "product_name" not in col_map:
                for col_idx, cell in enumerate(row):
                    val = str(cell).strip() if cell else ""
                    if "상품명" in val and col_idx not in col_map.values():
                        col_map["product_name"] = col_idx
                        break
            if len(col_map) >= 2:
                return idx, col_map
    return -1, {}


@router.post("/upload", response_model=UploadResult, summary="출고일지 엑셀 업로드")
async def upload_shipment_excel(
    file: UploadFile = File(...),
    db: Session = Depends(get_db),
):
    if not file.filename or not (file.filename.endswith('.xlsx') or file.filename.endswith('.xls')):
        raise HTTPException(status_code=400, detail="엑셀 파일(.xlsx, .xls)만 업로드 가능합니다")

    # Extract date from filename (e.g. "260310 원두일지 통합.xlsx" -> 2026-03-10)
    filename_date = None
    fname = file.filename.rsplit('.', 1)[0]  # remove extension
    date_match = re.search(r'(\d{6})', fname)
    if date_match:
        raw = date_match.group(1)
        try:
            yy, mm, dd = int(raw[:2]), int(raw[2:4]), int(raw[4:6])
            year = 2000 + yy if yy < 100 else yy
            filename_date = date(year, mm, dd)
            logger.info(f"[출고일지] 파일명에서 날짜 추출: {filename_date} ({file.filename})")
        except (ValueError, OverflowError):
            pass

    content = await file.read()

    try:
        import openpyxl
        wb = openpyxl.load_workbook(io.BytesIO(content), read_only=True, data_only=True)
        ws = wb.active
        rows = list(ws.iter_rows(values_only=True))
    except Exception:
        try:
            import xlrd
            wb_xls = xlrd.open_workbook(file_contents=content)
            ws_xls = wb_xls.sheet_by_index(0)
            rows = [ws_xls.row_values(i) for i in range(ws_xls.nrows)]
        except Exception as e:
            raise HTTPException(status_code=400, detail=f"엑셀 파일 읽기 실패: {str(e)}")

    header_idx, col_map = _find_header_row(rows)
    if header_idx < 0 or "product_name" not in col_map:
        raise HTTPException(
            status_code=400,
            detail="필수 헤더를 찾을 수 없습니다 (공급처 상품명, 출고량)"
        )

    # Load existing mappings
    mappings = {m.excel_name: m.recipe_id for m in db.query(ShipmentNameMapping).all()}
    # Also build normalized mapping for fallback
    norm_mappings = {}
    for excel_name, recipe_id in mappings.items():
        norm_mappings[_normalize_name(excel_name)] = recipe_id

    total_rows = 0
    matched_rows = 0
    unmatched_names = set()
    saved_count = 0
    all_dates = []
    aggregated = {}

    data_rows = rows[header_idx + 1:]
    for row in data_rows:
        if not row or all(c is None or str(c).strip() == "" for c in row):
            continue

        product_name_raw = row[col_map["product_name"]] if col_map.get("product_name") is not None and col_map["product_name"] < len(row) else None
        quantity_raw = row[col_map["quantity"]] if col_map.get("quantity") is not None and col_map["quantity"] < len(row) else None

        if not product_name_raw or not quantity_raw:
            continue

        product_name = str(product_name_raw).strip()
        if not product_name:
            continue

        total_rows += 1

        # Parse quantity
        try:
            qty = float(str(quantity_raw).replace(",", "").strip())
        except (ValueError, TypeError):
            continue
        if qty <= 0:
            continue

        # Use filename date; fall back to column date if filename has none
        order_date = filename_date
        if not order_date:
            date_raw = row[col_map.get("order_date", -1)] if col_map.get("order_date") is not None and col_map["order_date"] < len(row) else None
            if date_raw:
                if isinstance(date_raw, datetime):
                    order_date = date_raw.date()
                elif isinstance(date_raw, date):
                    order_date = date_raw
                else:
                    for fmt in ("%Y-%m-%d", "%Y/%m/%d", "%Y.%m.%d"):
                        try:
                            order_date = datetime.strptime(str(date_raw).strip(), fmt).date()
                            break
                        except ValueError:
                            continue

        if not order_date:
            continue

        # Match product name to recipe_id
        recipe_id = mappings.get(product_name)
        if recipe_id is None:
            norm = _normalize_name(product_name)
            recipe_id = norm_mappings.get(norm)

        if recipe_id is None:
            unmatched_names.add(product_name)
            continue

        matched_rows += 1
        all_dates.append(order_date)

        # Aggregate quantity by (date, recipe_id) — sum ALL product variants
        key = (order_date, recipe_id)
        if key not in aggregated:
            aggregated[key] = {"qty": 0.0, "name": product_name}
        aggregated[key]["qty"] += qty

    # Delete existing data for dates in this upload, then insert fresh
    upload_dates = set(k[0] for k in aggregated.keys())
    if upload_dates:
        db.query(ShipmentDetail).filter(
            ShipmentDetail.shipment_date.in_(upload_dates)
        ).delete(synchronize_session=False)

    for (ship_date, rid), data in aggregated.items():
        total_qty = data["qty"]
        pname = data["name"]
        db.add(ShipmentDetail(
            shipment_date=ship_date,
            recipe_id=rid,
            quantity_kg=total_qty,
            excel_name=pname,
        ))
        saved_count += 1

    db.commit()

    date_range = None
    if all_dates:
        min_d, max_d = min(all_dates), max(all_dates)
        date_range = f"{min_d} ~ {max_d}"

    # Save upload log
    db.add(ShipmentUploadLog(
        filename=file.filename or "unknown",
        total_rows=total_rows,
        matched_rows=matched_rows,
        saved_rows=saved_count,
        unmatched_rows=len(unmatched_names),
        date_range=date_range or "",
    ))
    db.commit()

    logger.info(f"[출고일지] 업로드 완료: total={total_rows}, matched={matched_rows}, saved={saved_count}")

    return UploadResult(
        total_rows=total_rows,
        matched_rows=matched_rows,
        unmatched_rows=len(unmatched_names),
        saved_rows=saved_count,
        unmatched_names=sorted(unmatched_names),
        date_range=date_range,
    )


# ── Shipment Detail Query ──

@router.delete("/details/all", summary="출고 데이터 전체 삭제")
def delete_all_shipment_details(db: Session = Depends(get_db)):
    count = db.query(ShipmentDetail).count()
    db.query(ShipmentDetail).delete()
    db.query(ShipmentUploadLog).delete()
    db.commit()
    logger.info(f"[출고일지] 전체 삭제: {count}건")
    return {"message": f"출고 데이터 {count}건 삭제 완료", "deleted_count": count}


@router.delete("/details/{detail_id}", summary="출고 데이터 개별 삭제")
def delete_shipment_detail(detail_id: int, db: Session = Depends(get_db)):
    row = db.query(ShipmentDetail).filter(ShipmentDetail.id == detail_id).first()
    if not row:
        raise HTTPException(status_code=404, detail="해당 데이터를 찾을 수 없습니다")
    db.delete(row)
    db.commit()
    logger.info(f"[출고일지] 개별 삭제: id={detail_id}")
    return {"message": "삭제 완료"}


@router.get("/uploads", summary="업로드 파일 이력 조회")
def list_upload_logs(
    page: int = Query(1, ge=1, description="페이지 번호"),
    page_size: int = Query(15, ge=1, le=100, description="페이지 크기"),
    db: Session = Depends(get_db),
):
    query = db.query(ShipmentUploadLog).order_by(ShipmentUploadLog.uploaded_at.desc())
    total = query.count()
    offset = (page - 1) * page_size
    rows = query.offset(offset).limit(page_size).all()
    return {
        "items": [
            {
                "id": r.id,
                "filename": r.filename,
                "total_rows": r.total_rows,
                "matched_rows": r.matched_rows,
                "saved_rows": r.saved_rows,
                "unmatched_rows": r.unmatched_rows,
                "date_range": r.date_range,
                "uploaded_at": r.uploaded_at.strftime("%Y-%m-%d %H:%M") if r.uploaded_at else "",
            }
            for r in rows
        ],
        "total": total,
        "page": page,
        "page_size": page_size,
    }


@router.get("/details", summary="블렌딩별 출고 상세 조회")
def list_shipment_details(
    start_date: Optional[str] = Query(None, description="시작일 YYYY-MM-DD"),
    end_date: Optional[str] = Query(None, description="종료일 YYYY-MM-DD"),
    recipe_id: Optional[int] = Query(None),
    page: int = Query(1, ge=1, description="페이지 번호"),
    page_size: int = Query(15, ge=1, le=100, description="페이지 크기"),
    db: Session = Depends(get_db),
):
    query = (
        db.query(ShipmentDetail)
        .options(joinedload(ShipmentDetail.recipe))
        .order_by(ShipmentDetail.shipment_date.desc())
    )
    if start_date:
        query = query.filter(ShipmentDetail.shipment_date >= datetime.strptime(start_date, "%Y-%m-%d").date())
    if end_date:
        query = query.filter(ShipmentDetail.shipment_date <= datetime.strptime(end_date, "%Y-%m-%d").date())
    if recipe_id:
        query = query.filter(ShipmentDetail.recipe_id == recipe_id)

    total = query.count()
    offset = (page - 1) * page_size
    rows = query.offset(offset).limit(page_size).all()

    return {
        "items": [
            {
                "id": r.id,
                "date": str(r.shipment_date),
                "recipe_id": r.recipe_id,
                "recipe_name": r.recipe.name if r.recipe else "",
                "quantity_kg": r.quantity_kg,
                "excel_name": r.excel_name,
            }
            for r in rows
        ],
        "total": total,
        "page": page,
        "page_size": page_size,
    }
