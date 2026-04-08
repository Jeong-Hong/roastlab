"""
ROAST LAB - 커피 로스팅 생산/재고 관리 시스템
FastAPI 앱 진입점
"""
from contextlib import asynccontextmanager
import logging
import os
import time
import traceback

from logging_config import setup_logging

# Initialize logging system before anything else
setup_logging()

from fastapi import FastAPI, HTTPException, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
from fastapi.responses import FileResponse, JSONResponse

from database import engine, Base
from backup import create_backup, list_backups, start_daily_backup_scheduler
from config import settings as app_settings

# 테이블 자동 생성
from models import (
    Supplier, GreenBean, GreenBeanSupplier, Roaster, BlendRecipe, RecipeItem,
    ProductionLog, StockIn, DailyConsumption, MonthlyClosing,
    Simulation, SimulationItem, AuditLog, CostHistory, GreenBeanPriceLog,
    TodoItem, AppSettings, ShipmentNameMapping, ShipmentDetail
)
Base.metadata.create_all(bind=engine)

# 기존 테이블에 누락된 컬럼 자동 추가
def _ensure_columns():
    import sqlite3
    db_path = os.path.join(os.path.dirname(__file__), 'roastlab.db')
    if not os.path.exists(db_path):
        return
    conn = sqlite3.connect(db_path)
    cursor = conn.cursor()
    # blend_recipes 테이블 존재 확인
    cursor.execute("SELECT name FROM sqlite_master WHERE type='table' AND name='blend_recipes'")
    if not cursor.fetchone():
        conn.close()
        return
    # blend_recipes 테이블에 sort_order 컬럼 추가
    cursor.execute("PRAGMA table_info(blend_recipes)")
    columns = [col[1] for col in cursor.fetchall()]
    if 'sort_order' not in columns:
        cursor.execute("ALTER TABLE blend_recipes ADD COLUMN sort_order INTEGER DEFAULT 0")
        conn.commit()
    conn.close()

_ensure_columns()

# 라우터 임포트
from routers import (
    suppliers, green_beans, roasters, recipes,
    forecast, shipment, production, stock, closing, closing_coffee, closing_excel,
    simulation, dashboard, ticker, audit_log,
    consumption_analysis, cost_analysis, journal, market_price, todos, settings,
    chat, shipment_upload, roasting
)

logger = logging.getLogger("roastlab")


@asynccontextmanager
async def lifespan(app: FastAPI):
    """Startup / shutdown lifecycle."""
    # Startup: auto backup + daily scheduler
    path = create_backup()
    if path:
        logger.info(f"[백업] DB 자동 백업 완료: {path}")
    start_daily_backup_scheduler()
    yield
    # Shutdown: nothing to clean up


app = FastAPI(
    title="ROAST LAB",
    description="커피 로스팅 생산/재고 관리 시스템 API",
    version="1.0.0",
    lifespan=lifespan,
)

# CORS
app.add_middleware(
    CORSMiddleware,
    allow_origins=app_settings.CORS_ORIGINS,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# API Key authentication middleware
_PUBLIC_PREFIXES = ("/static", "/docs", "/openapi.json", "/redoc")


@app.middleware("http")
async def api_key_auth(request: Request, call_next):
    """Require API key for /api/* endpoints (external requests only)."""
    path = request.url.path
    # Allow public paths and frontend root
    if path == "/" or any(path.startswith(p) for p in _PUBLIC_PREFIXES):
        return await call_next(request)
    # Check API key for /api/* routes
    if path.startswith("/api/"):
        # Allow requests from the frontend served by this server (same host)
        referer = request.headers.get("referer", "")
        request_host = request.headers.get("host", "")
        is_same_origin = request_host and request_host in referer
        if not is_same_origin:
            key = request.headers.get("X-API-Key") or request.query_params.get("api_key")
            if key != app_settings.API_KEY:
                return JSONResponse(
                    status_code=403,
                    content={"detail": "유효하지 않은 API Key입니다."},
                )
    return await call_next(request)


# Request/response logging middleware
@app.middleware("http")
async def request_logging(request: Request, call_next):
    """Log every API request with method, path, status, and duration."""
    path = request.url.path
    # Skip static file requests to reduce noise
    if path.startswith("/static") or path == "/":
        return await call_next(request)

    start = time.perf_counter()
    try:
        response = await call_next(request)
        duration_ms = (time.perf_counter() - start) * 1000
        log_level = logging.WARNING if response.status_code >= 400 else logging.INFO
        logger.log(
            log_level,
            "%s %s → %d (%.1fms)",
            request.method, path, response.status_code, duration_ms,
        )
        return response
    except Exception as exc:
        duration_ms = (time.perf_counter() - start) * 1000
        logger.error(
            "%s %s → 500 (%.1fms) %s",
            request.method, path, duration_ms, str(exc),
        )
        raise


# Global exception handler for unhandled errors
@app.exception_handler(Exception)
async def global_exception_handler(request: Request, exc: Exception):
    """Catch unhandled exceptions, log full traceback, return 500."""
    logger.error(
        "Unhandled exception on %s %s:\n%s",
        request.method, request.url.path, traceback.format_exc(),
    )
    return JSONResponse(
        status_code=500,
        content={"detail": "서버 내부 오류가 발생했습니다."},
    )


# API 라우터 등록
app.include_router(suppliers.router, prefix="/api/suppliers", tags=["생두사"])
app.include_router(green_beans.router, prefix="/api/green-beans", tags=["생두"])
app.include_router(roasters.router, prefix="/api/roasters", tags=["로스터"])
app.include_router(recipes.router, prefix="/api/recipes", tags=["레시피"])
app.include_router(forecast.router, prefix="/api/production", tags=["생산예측"])
app.include_router(shipment.router, prefix="/api/production", tags=["출고"])
app.include_router(production.router, prefix="/api/production", tags=["생산"])
app.include_router(stock.router, prefix="/api/stock", tags=["입고/재고"])
app.include_router(closing.router, prefix="/api/closing", tags=["월말결산-생두"])
app.include_router(closing_coffee.router, prefix="/api/closing", tags=["월말결산-원두"])
app.include_router(closing_excel.router, prefix="/api/closing", tags=["월말결산-엑셀"])
app.include_router(simulation.router, prefix="/api/simulation", tags=["R&D 시뮬레이션"])
app.include_router(roasting.router, prefix="/api/roasting", tags=["로스팅"])
app.include_router(dashboard.router, prefix="/api/dashboard", tags=["대시보드"])
app.include_router(ticker.router, prefix="/api/dashboard", tags=["대시보드"])
app.include_router(audit_log.router, prefix="/api/audit-log", tags=["변경 이력"])
app.include_router(consumption_analysis.router, prefix="/api/consumption-analysis", tags=["소비 분석"])
app.include_router(cost_analysis.router, prefix="/api/cost-analysis", tags=["원가 관리"])
app.include_router(journal.router)
app.include_router(market_price.router, prefix="/api/market-price", tags=["시장단가"])
app.include_router(todos.router, prefix="/api/todos", tags=["To-Do"])
app.include_router(settings.router, prefix="/api/settings", tags=["설정"])
app.include_router(chat.router, prefix="/api/chat", tags=["AI 채팅"])
app.include_router(shipment_upload.router, prefix="/api/shipment", tags=["출고일지"])

# 정적 파일 서빙 (프론트엔드)
static_dir = os.path.join(os.path.dirname(__file__), "static")
if os.path.exists(static_dir):
    app.mount("/static", StaticFiles(directory=static_dir), name="static")

    @app.get("/")
    async def serve_frontend():
        return FileResponse(os.path.join(static_dir, "index.html"))





# ── 백업 API ──
@app.post("/api/admin/backup")
def manual_backup():
    """수동 DB 백업"""
    path = create_backup()
    if not path:
        raise HTTPException(status_code=500, detail="DB 파일을 찾을 수 없습니다")
    return {"message": "백업 완료", "path": os.path.basename(path)}


@app.get("/api/admin/backups")
def get_backups():
    """백업 목록 조회"""
    return list_backups()




if __name__ == "__main__":
    import uvicorn
    uvicorn.run("main:app", host="0.0.0.0", port=8000, reload=True, reload_excludes=["logs/*"])
