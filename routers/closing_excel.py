"""
월말 결산 엑셀 내보내기 API
생두 결산 + 원두 결산 + 입고 내역 3개 시트
"""
from io import BytesIO
from urllib.parse import quote

from fastapi import APIRouter, Depends, Query
from fastapi.responses import StreamingResponse
from sqlalchemy.orm import Session, joinedload
from sqlalchemy import extract

from database import get_db
from models import GreenBean, StockIn, MonthlyClosingCoffee

from routers.closing import get_closing_preview
from routers.closing_coffee import _calc_system_production

router = APIRouter()


@router.get("/export-excel", summary="월말 결산 엑셀 다운로드")
def export_closing_excel(
    year: int = Query(...),
    month: int = Query(..., ge=1, le=12),
    db: Session = Depends(get_db),
):
    """
    월말 결산 엑셀 다운로드
    """
    from openpyxl import Workbook
    from openpyxl.styles import Font, PatternFill, Alignment, Border, Side
    from openpyxl.utils import get_column_letter

    # 결산 데이터 조회 (기존 함수 재활용)
    data = get_closing_preview(year, month, db)

    wb = Workbook()
    ws = wb.active
    ws.title = f"{year}년 {month}월 결산"

    # 스타일 정의
    header_font = Font(bold=True, size=11, color="FFFFFF")
    header_fill = PatternFill(start_color="2D2D2D", end_color="2D2D2D", fill_type="solid")
    gold_font = Font(bold=True, size=11, color="D4A843")
    total_fill = PatternFill(start_color="F5F0E0", end_color="F5F0E0", fill_type="solid")
    thin_border = Border(
        left=Side(style="thin"),
        right=Side(style="thin"),
        top=Side(style="thin"),
        bottom=Side(style="thin"),
    )
    num_fmt = '#,##0.0'
    won_fmt = '#,##0'

    # 타이틀
    ws.merge_cells('A1:L1')
    title_cell = ws['A1']
    title_cell.value = f"월말 결산 — {year}년 {month}월"
    title_cell.font = Font(bold=True, size=14)
    title_cell.alignment = Alignment(horizontal="center")
    ws.row_dimensions[1].height = 30

    # 헤더 (3행)
    headers = [
        "공급업체", "생두명", "총사용량(kg)", "기재고(kg)",
        "실재고(kg)", "오차(kg)", "단가(원/kg)",
        "회계반영소비(kg)", "소비금액(원)",
        "익월이월(kg)", "재고금액(원)", "상태"
    ]
    for col, h in enumerate(headers, 1):
        cell = ws.cell(row=3, column=col, value=h)
        cell.font = header_font
        cell.fill = header_fill
        cell.alignment = Alignment(horizontal="center", vertical="center")
        cell.border = thin_border
    ws.row_dimensions[3].height = 22

    # 데이터 행
    for i, item in enumerate(data):
        row = i + 4
        values = [
            item.supplier_name or "-",
            item.green_bean_name or "-",
            item.month_consumption or 0,
            item.system_stock or 0,
            item.actual_stock if item.actual_stock is not None else "",
            item.variance or 0,
            item.price_per_kg or 0,
            item.accounting_consumption or 0,
            item.consumption_cost or 0,
            item.carryover or 0,
            item.inventory_cost or 0,
            "확정" if item.is_confirmed else "미확정",
        ]
        for col, val in enumerate(values, 1):
            cell = ws.cell(row=row, column=col, value=val)
            cell.border = thin_border
            if col in (3, 4, 5, 6, 8, 10):  # kg numbers
                cell.number_format = num_fmt
                cell.alignment = Alignment(horizontal="right")
            elif col in (7, 9, 11):  # amounts
                cell.number_format = won_fmt
                cell.alignment = Alignment(horizontal="right")
            # 소비금액 — 연한 살구색
            if col == 9:
                cell.fill = PatternFill(start_color="FDE9D9", end_color="FDE9D9", fill_type="solid")
            # 재고금액 — 연한 민트색
            elif col == 11:
                cell.fill = PatternFill(start_color="D9F0E3", end_color="D9F0E3", fill_type="solid")
        # 비활성 생두 표시
        if not item.is_bean_active:
            inactive_font = Font(italic=True, color="999999")
            ws.cell(row=row, column=1).font = inactive_font
            ws.cell(row=row, column=2).font = inactive_font

    # 합계 행
    total_row = len(data) + 4
    label_cell = ws.cell(row=total_row, column=1, value="합계")
    label_cell.font = Font(bold=True, size=11)
    label_cell.alignment = Alignment(horizontal="left")
    label_cell.fill = total_fill
    label_cell.border = thin_border

    ws.cell(row=total_row, column=2).fill = total_fill
    ws.cell(row=total_row, column=2).border = thin_border

    col_sums = {
        3: sum(i.month_consumption or 0 for i in data),
        4: sum(i.system_stock or 0 for i in data),
        5: sum((i.actual_stock or 0) for i in data if i.actual_stock is not None),
        6: sum(i.variance or 0 for i in data),
        7: 0,
        8: sum(i.accounting_consumption or 0 for i in data),
        9: sum(i.consumption_cost or 0 for i in data),
        10: sum(i.carryover or 0 for i in data),
        11: sum(i.inventory_cost or 0 for i in data),
    }
    for col, val in col_sums.items():
        cell = ws.cell(row=total_row, column=col, value=val if val else "")
        cell.font = Font(bold=True)
        cell.fill = total_fill
        cell.border = thin_border
        cell.alignment = Alignment(horizontal="right")
        if col in (9, 11):
            cell.number_format = won_fmt
        elif col in (3, 4, 5, 6, 8, 10):
            cell.number_format = num_fmt

    ws.cell(row=total_row, column=12).fill = total_fill
    ws.cell(row=total_row, column=12).border = thin_border

    col_widths = [12, 18, 13, 13, 13, 11, 13, 15, 15, 13, 15, 9]
    for i, w in enumerate(col_widths, 1):
        ws.column_dimensions[get_column_letter(i)].width = w

    # ── 원두 결산 시트 ──
    coffee_calc = _calc_system_production(year, month, db)
    coffee_closing = db.query(MonthlyClosingCoffee).filter(
        MonthlyClosingCoffee.year == year,
        MonthlyClosingCoffee.month == month,
    ).first()

    ws2 = wb.create_sheet(title=f"원두 결산")
    ws2.merge_cells('A1:C1')
    t2 = ws2['A1']
    t2.value = f"원두 결산 — {year}년 {month}월"
    t2.font = Font(bold=True, size=14)
    t2.alignment = Alignment(horizontal="center")
    ws2.row_dimensions[1].height = 30

    summary_labels = ["기생산량(kg)", "실생산재고(kg)", "오차(kg)", "상태"]
    actual = coffee_closing.actual_stock if coffee_closing else None
    variance = round(coffee_calc["total"] - (actual or 0), 2) if actual is not None else 0
    confirmed = coffee_closing.is_confirmed if coffee_closing else False
    summary_values = [
        coffee_calc["total"],
        actual if actual is not None else "",
        variance,
        "확정" if confirmed else "미확정",
    ]
    for col, (label, val) in enumerate(zip(summary_labels, summary_values), 1):
        lc = ws2.cell(row=3, column=col, value=label)
        lc.font = header_font
        lc.fill = header_fill
        lc.alignment = Alignment(horizontal="center")
        lc.border = thin_border
        vc = ws2.cell(row=4, column=col, value=val)
        vc.border = thin_border
        vc.alignment = Alignment(horizontal="right")
        if col in (1, 2, 3):
            vc.number_format = num_fmt

    ws2.cell(row=6, column=1, value="블렌딩별 생산량 세부").font = Font(bold=True, size=11)
    detail_headers = ["블렌드명", "로스터", "생산량(kg)"]
    for col, h in enumerate(detail_headers, 1):
        c = ws2.cell(row=7, column=col, value=h)
        c.font = header_font
        c.fill = header_fill
        c.alignment = Alignment(horizontal="center")
        c.border = thin_border

    for i, d in enumerate(coffee_calc["details"]):
        row = i + 8
        ws2.cell(row=row, column=1, value=d["name"]).border = thin_border
        ws2.cell(row=row, column=2, value=d["roaster_name"]).border = thin_border
        kgc = ws2.cell(row=row, column=3, value=d["total_kg"])
        kgc.border = thin_border
        kgc.number_format = num_fmt
        kgc.alignment = Alignment(horizontal="right")

    for c in range(1, 4):
        ws2.column_dimensions[get_column_letter(c)].width = 20

    # ── 입고 내역 시트 ──
    stock_records = db.query(StockIn).options(
        joinedload(StockIn.green_bean).joinedload(GreenBean.supplier),
    ).filter(
        extract("year", StockIn.date) == year,
        extract("month", StockIn.date) == month,
    ).order_by(StockIn.date, StockIn.id).all()

    ws3 = wb.create_sheet(title="입고 내역")
    ws3.merge_cells('A1:G1')
    t3 = ws3['A1']
    t3.value = f"입고 내역 — {year}년 {month}월"
    t3.font = Font(bold=True, size=14)
    t3.alignment = Alignment(horizontal="center")
    ws3.row_dimensions[1].height = 30

    stock_headers = ["입고일", "공급업체", "생두명", "수량(kg)", "단가(원/kg)", "합계(원)", "비고"]
    for col, h in enumerate(stock_headers, 1):
        cell = ws3.cell(row=3, column=col, value=h)
        cell.font = header_font
        cell.fill = header_fill
        cell.alignment = Alignment(horizontal="center", vertical="center")
        cell.border = thin_border
    ws3.row_dimensions[3].height = 22

    total_qty = 0
    total_amt = 0
    for i, rec in enumerate(stock_records):
        row = i + 4
        bean_name = rec.green_bean.name if rec.green_bean else ""
        supplier_name = rec.green_bean.supplier.name if rec.green_bean and rec.green_bean.supplier else ""
        values = [
            rec.date.strftime("%Y-%m-%d") if rec.date else "",
            supplier_name,
            bean_name,
            rec.quantity_kg,
            rec.price_per_kg,
            rec.total_price,
            rec.note or "",
        ]
        for col, val in enumerate(values, 1):
            cell = ws3.cell(row=row, column=col, value=val)
            cell.border = thin_border
            if col == 4:
                cell.number_format = num_fmt
                cell.alignment = Alignment(horizontal="right")
            elif col in (5, 6):
                cell.number_format = won_fmt
                cell.alignment = Alignment(horizontal="right")
        total_qty += rec.quantity_kg
        total_amt += rec.total_price

    if stock_records:
        st_row = len(stock_records) + 4
        st_label = ws3.cell(row=st_row, column=1, value="합계")
        st_label.font = Font(bold=True, size=11)
        st_label.alignment = Alignment(horizontal="left")
        st_label.fill = total_fill
        st_label.border = thin_border
        for c in range(2, 4):
            ws3.cell(row=st_row, column=c).fill = total_fill
            ws3.cell(row=st_row, column=c).border = thin_border
        qty_cell = ws3.cell(row=st_row, column=4, value=round(total_qty, 2))
        qty_cell.font = Font(bold=True)
        qty_cell.fill = total_fill
        qty_cell.border = thin_border
        qty_cell.number_format = num_fmt
        qty_cell.alignment = Alignment(horizontal="right")
        ws3.cell(row=st_row, column=5).fill = total_fill
        ws3.cell(row=st_row, column=5).border = thin_border
        amt_cell = ws3.cell(row=st_row, column=6, value=round(total_amt, 0))
        amt_cell.font = Font(bold=True)
        amt_cell.fill = total_fill
        amt_cell.border = thin_border
        amt_cell.number_format = won_fmt
        amt_cell.alignment = Alignment(horizontal="right")
        ws3.cell(row=st_row, column=7).fill = total_fill
        ws3.cell(row=st_row, column=7).border = thin_border

    stock_col_widths = [13, 14, 18, 12, 14, 14, 18]
    for i, w in enumerate(stock_col_widths, 1):
        ws3.column_dimensions[get_column_letter(i)].width = w

    # 파일 저장 → 스트리밍 응답
    buf = BytesIO()
    wb.save(buf)
    buf.seek(0)

    filename = f"로스팅-{year}년_{month}월-생두_소비_재고_세부사용.xlsx"
    encoded_filename = quote(filename)
    ascii_fallback = f"closing_{year}_{month}.xlsx"

    return StreamingResponse(
        buf,
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={
            "Content-Disposition": f"attachment; filename=\"{ascii_fallback}\"; filename*=UTF-8''{encoded_filename}"
        },
    )
