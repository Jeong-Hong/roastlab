"""
ROAST LAB - 커피 로스팅 생산/재고 관리 시스템
FastAPI 앱 진입점
"""
import logging
import os
import time
import traceback
from contextlib import asynccontextmanager

from logging_config import setup_logging

# Initialize logging system before anything else
setup_logging()

from fastapi import FastAPI, HTTPException, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles

# 모델 import → Base에 테이블 메타데이터 등록
import models  # noqa: F401
from backup import create_backup, list_backups, start_daily_backup_scheduler
from config import settings as app_settings
from database import Base, engine

# 테이블 자동 생성
Base.metadata.create_all(bind=engine)

# 기존 테이블에 누락된 컬럼 자동 추가
def _ensure_columns():
    import sqlite3
    db_path = os.path.join(os.path.dirname(__file__), 'roastlab.db')
    if not os.path.exists(db_path):
        return
    conn = sqlite3.connect(db_path)
    cursor = conn.cursor()
    # blend_recipes.sort_order
    cursor.execute("SELECT name FROM sqlite_master WHERE type='table' AND name='blend_recipes'")
    if cursor.fetchone():
        cursor.execute("PRAGMA table_info(blend_recipes)")
        columns = [col[1] for col in cursor.fetchall()]
        if 'sort_order' not in columns:
            cursor.execute("ALTER TABLE blend_recipes ADD COLUMN sort_order INTEGER DEFAULT 0")
            conn.commit()

    # audit_logs.username
    cursor.execute("SELECT name FROM sqlite_master WHERE type='table' AND name='audit_logs'")
    if cursor.fetchone():
        cursor.execute("PRAGMA table_info(audit_logs)")
        audit_cols = [col[1] for col in cursor.fetchall()]
        if 'username' not in audit_cols:
            cursor.execute("ALTER TABLE audit_logs ADD COLUMN username TEXT DEFAULT ''")
            conn.commit()

    # users.must_change_password
    cursor.execute("SELECT name FROM sqlite_master WHERE type='table' AND name='users'")
    if cursor.fetchone():
        cursor.execute("PRAGMA table_info(users)")
        user_cols = [col[1] for col in cursor.fetchall()]
        if 'must_change_password' not in user_cols:
            cursor.execute("ALTER TABLE users ADD COLUMN must_change_password BOOLEAN DEFAULT 0")
            conn.commit()

    # roasting_sessions.weather_temp / weather_humidity
    cursor.execute("SELECT name FROM sqlite_master WHERE type='table' AND name='roasting_sessions'")
    if cursor.fetchone():
        cursor.execute("PRAGMA table_info(roasting_sessions)")
        rs_cols = [col[1] for col in cursor.fetchall()]
        if 'weather_temp' not in rs_cols:
            cursor.execute("ALTER TABLE roasting_sessions ADD COLUMN weather_temp REAL")
            conn.commit()
        if 'weather_humidity' not in rs_cols:
            cursor.execute("ALTER TABLE roasting_sessions ADD COLUMN weather_humidity REAL")
            conn.commit()

    # session_heat_slots 테이블 생성 (신규)
    cursor.execute("SELECT name FROM sqlite_master WHERE type='table' AND name='session_heat_slots'")
    if not cursor.fetchone():
        cursor.execute("""
            CREATE TABLE session_heat_slots (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                session_id INTEGER NOT NULL,
                slot_index INTEGER NOT NULL,
                temp REAL,
                heat REAL,
                UNIQUE(session_id, slot_index),
                FOREIGN KEY(session_id) REFERENCES roasting_sessions(id) ON DELETE CASCADE
            )
        """)
        cursor.execute("CREATE INDEX idx_session_heat_slots_session_id ON session_heat_slots(session_id)")
        conn.commit()

    # roasting_sessions.user_id (사용자 격리)
    # 기존 데이터는 admin(id=1)으로 귀속. admin 사용자가 없으면 스킵(신규 DB 케이스).
    cursor.execute("SELECT name FROM sqlite_master WHERE type='table' AND name='roasting_sessions'")
    if cursor.fetchone():
        cursor.execute("PRAGMA table_info(roasting_sessions)")
        rs_cols = [col[1] for col in cursor.fetchall()]
        if 'user_id' not in rs_cols:
            cursor.execute(
                "ALTER TABLE roasting_sessions ADD COLUMN user_id INTEGER NOT NULL DEFAULT 1 "
                "REFERENCES users(id)"
            )
            cursor.execute(
                "CREATE INDEX IF NOT EXISTS ix_roasting_sessions_user_id "
                "ON roasting_sessions(user_id)"
            )
            conn.commit()

    # roasting_plans.user_id (+ UNIQUE 제약 재구성)
    # SQLite는 DROP CONSTRAINT 미지원이라 테이블 재생성 방식 사용
    cursor.execute("SELECT name FROM sqlite_master WHERE type='table' AND name='roasting_plans'")
    if cursor.fetchone():
        cursor.execute("PRAGMA table_info(roasting_plans)")
        rp_cols = [col[1] for col in cursor.fetchall()]
        if 'user_id' not in rp_cols:
            cursor.execute("""
                CREATE TABLE roasting_plans_new (
                    id INTEGER NOT NULL PRIMARY KEY,
                    date DATE NOT NULL,
                    roaster_id INTEGER NOT NULL,
                    recipe_id INTEGER NOT NULL,
                    user_id INTEGER NOT NULL DEFAULT 1,
                    batch_count INTEGER NOT NULL,
                    completed_count INTEGER,
                    sort_order INTEGER,
                    created_at DATETIME DEFAULT (CURRENT_TIMESTAMP),
                    CONSTRAINT uq_roasting_plan_day UNIQUE (date, roaster_id, recipe_id, user_id),
                    FOREIGN KEY(roaster_id) REFERENCES roasters (id),
                    FOREIGN KEY(recipe_id) REFERENCES blend_recipes (id),
                    FOREIGN KEY(user_id) REFERENCES users (id)
                )
            """)
            cursor.execute("""
                INSERT INTO roasting_plans_new
                    (id, date, roaster_id, recipe_id, user_id,
                     batch_count, completed_count, sort_order, created_at)
                SELECT id, date, roaster_id, recipe_id, 1,
                       batch_count, completed_count, sort_order, created_at
                FROM roasting_plans
            """)
            cursor.execute("DROP TABLE roasting_plans")
            cursor.execute("ALTER TABLE roasting_plans_new RENAME TO roasting_plans")
            cursor.execute("CREATE INDEX IF NOT EXISTS ix_roasting_plans_date ON roasting_plans(date)")
            cursor.execute("CREATE INDEX IF NOT EXISTS ix_roasting_plans_id ON roasting_plans(id)")
            cursor.execute("CREATE INDEX IF NOT EXISTS ix_roasting_plans_user_id ON roasting_plans(user_id)")
            conn.commit()

    # todo_items.scheduled_date (달력 기능)
    cursor.execute("SELECT name FROM sqlite_master WHERE type='table' AND name='todo_items'")
    if cursor.fetchone():
        cursor.execute("PRAGMA table_info(todo_items)")
        todo_cols = [col[1] for col in cursor.fetchall()]
        if 'scheduled_date' not in todo_cols:
            cursor.execute("ALTER TABLE todo_items ADD COLUMN scheduled_date DATE")
            cursor.execute(
                "CREATE INDEX IF NOT EXISTS idx_todos_scheduled_date "
                "ON todo_items(scheduled_date)"
            )
            conn.commit()

    # bean_calc_records 테이블 (재고 계산기 저장 기록)
    cursor.execute("SELECT name FROM sqlite_master WHERE type='table' AND name='bean_calc_records'")
    if not cursor.fetchone():
        cursor.execute("""
            CREATE TABLE bean_calc_records (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
                total_kg REAL NOT NULL DEFAULT 0,
                bin40_count INTEGER NOT NULL DEFAULT 0,
                bin40_net REAL NOT NULL DEFAULT 0,
                bin60_count INTEGER NOT NULL DEFAULT 0,
                bin60_net REAL NOT NULL DEFAULT 0,
                memo VARCHAR(200) DEFAULT ''
            )
        """)
        cursor.execute(
            "CREATE INDEX IF NOT EXISTS ix_bean_calc_records_created_at "
            "ON bean_calc_records(created_at)"
        )
        conn.commit()

    # monthly_closings_coffee.shipment_correction / 차감 항목 (포장 오차 + 샘플/무상/쇼룸/테이스팅)
    cursor.execute("SELECT name FROM sqlite_master WHERE type='table' AND name='monthly_closings_coffee'")
    if cursor.fetchone():
        cursor.execute("PRAGMA table_info(monthly_closings_coffee)")
        coffee_cols = [col[1] for col in cursor.fetchall()]
        if 'shipment_correction' not in coffee_cols:
            cursor.execute(
                "ALTER TABLE monthly_closings_coffee "
                "ADD COLUMN shipment_correction REAL DEFAULT 1.0"
            )
            conn.commit()
        for col_name in ('sample_kg', 'triple_a_free_kg', 'showroom_kg', 'tasting_kg'):
            if col_name not in coffee_cols:
                cursor.execute(
                    f"ALTER TABLE monthly_closings_coffee "
                    f"ADD COLUMN {col_name} REAL DEFAULT 0"
                )
                conn.commit()

    conn.close()

_ensure_columns()

# 라우터 임포트
from routers import (
    audit_log,
    auth,
    bean_calc,
    chat,
    closing,
    closing_coffee,
    closing_excel,
    consumption_analysis,
    cost_analysis,
    dashboard,
    forecast,
    green_beans,
    journal,
    market_price,
    production,
    recipes,
    roasters,
    roasting,
    settings,
    shipment,
    shipment_upload,
    simulation,
    stock,
    suppliers,
    ticker,
    todos,
    weather,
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

    # 기본 admin 계정 자동 생성 (테스트 환경에서는 건너뛰기)
    import os
    if not os.environ.get("TESTING"):
        import secrets

        from auth import hash_password
        from database import SessionLocal
        from models import User
        db = SessionLocal()
        try:
            if not db.query(User).filter(User.username == "admin").first():
                initial_pw = secrets.token_urlsafe(12)
                db.add(User(
                    username="admin",
                    hashed_password=hash_password(initial_pw),
                    display_name="관리자",
                    role="admin",
                    is_active=True,
                    must_change_password=True,
                ))
                db.commit()
                logger.warning("[인증] 기본 admin 계정 생성 완료")
                logger.warning(f"[인증] 초기 비밀번호: {initial_pw}")
                logger.warning("[인증] 로그인 후 반드시 비밀번호를 변경하세요!")
        finally:
            db.close()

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

# JWT 인증 미들웨어
_PUBLIC_PREFIXES = ("/static", "/docs", "/openapi.json", "/redoc")
_AUTH_EXEMPT_PATHS = ("/api/auth/login",)


@app.middleware("http")
async def jwt_auth_middleware(request: Request, call_next):
    """JWT 토큰 기반 인증 + 역할별 경로 제한"""
    path = request.url.path

    # 공개 경로: 인증 불필요
    if path == "/" or any(path.startswith(p) for p in _PUBLIC_PREFIXES):
        return await call_next(request)

    # 로그인 엔드포인트: 인증 불필요
    if any(path == p for p in _AUTH_EXEMPT_PATHS):
        return await call_next(request)

    # /api/* 경로: JWT 토큰 필수
    if path.startswith("/api/"):
        from jose import JWTError
        from jose import jwt as jose_jwt

        from auth import is_path_allowed_for_user
        from cache import cache_get, cache_set
        from models import User

        auth_header = request.headers.get("Authorization", "")
        token = auth_header[7:] if auth_header.startswith("Bearer ") else None

        if not token:
            return JSONResponse(status_code=401, content={"detail": "인증이 필요합니다."})

        try:
            payload = jose_jwt.decode(
                token, app_settings.JWT_SECRET_KEY,
                algorithms=[app_settings.JWT_ALGORITHM]
            )
            username = payload.get("sub")
            if not username:
                return JSONResponse(status_code=401, content={"detail": "유효하지 않은 토큰입니다."})
        except JWTError:
            return JSONResponse(status_code=401, content={"detail": "유효하지 않은 토큰입니다."})

        # DB에서 사용자 활성 상태 확인 (30초 캐시)
        cache_key = f"user_active:{username}"
        cached = cache_get(cache_key)
        if cached is None:
            from database import get_db as _get_db
            # 테스트 환경에서는 dependency_overrides를 통해 테스트 DB 사용
            db_gen = app.dependency_overrides.get(_get_db, _get_db)()
            db = next(db_gen)
            try:
                user = db.query(User).filter(User.username == username).first()
                if not user or not user.is_active:
                    return JSONResponse(status_code=401, content={"detail": "비활성화된 계정입니다."})
                cached = {"role": user.role, "is_active": True, "must_change_password": bool(user.must_change_password)}
                cache_set(cache_key, cached, ttl=30)
            finally:
                try:
                    next(db_gen, None)
                except StopIteration:
                    pass
        elif not cached.get("is_active"):
            return JSONResponse(status_code=401, content={"detail": "비활성화된 계정입니다."})

        role = cached["role"]

        # 비밀번호 강제 변경 필요 시, 비밀번호 변경/로그아웃 외 API 차단
        if cached.get("must_change_password") and path not in ("/api/auth/me/password", "/api/auth/me"):
            return JSONResponse(status_code=403, content={"detail": "비밀번호 변경이 필요합니다."})

        # 역할별 경로 제한
        if role != "admin" and not is_path_allowed_for_user(path, request.method):
            return JSONResponse(status_code=403, content={"detail": "접근 권한이 없습니다."})

        # 요청에 사용자 정보 첨부
        request.state.username = username
        request.state.role = role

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
app.include_router(auth.router, prefix="/api/auth", tags=["인증"])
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
app.include_router(weather.router, prefix="/api/weather", tags=["날씨"])
app.include_router(audit_log.router, prefix="/api/audit-log", tags=["변경 이력"])
app.include_router(consumption_analysis.router, prefix="/api/consumption-analysis", tags=["소비 분석"])
app.include_router(cost_analysis.router, prefix="/api/cost-analysis", tags=["원가 관리"])
app.include_router(journal.router)
app.include_router(market_price.router, prefix="/api/market-price", tags=["시장단가"])
app.include_router(todos.router, prefix="/api/todos", tags=["To-Do"])
app.include_router(bean_calc.router, prefix="/api/bean-calc", tags=["재고 계산기"])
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
