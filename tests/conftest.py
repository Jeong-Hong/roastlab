"""
Test configuration and shared fixtures.
Uses an in-memory SQLite database so production data is never touched.
"""
import os
import sys

# Ensure the project root is importable
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

# 테스트 환경 표시 — lifespan에서 실제 DB 시딩 방지
os.environ["TESTING"] = "1"

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from database import Base, get_db
from main import app

# In-memory SQLite using StaticPool (Windows compatible)
test_engine = create_engine(
    "sqlite://",
    connect_args={"check_same_thread": False},
    poolclass=StaticPool,
)
TestSessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=test_engine)


def override_get_db():
    """Yield a test DB session."""
    db = TestSessionLocal()
    try:
        yield db
    finally:
        db.close()


app.dependency_overrides[get_db] = override_get_db

# 테이블 생성 + admin 사용자 + JWT 토큰 — 모듈 로드 시 즉시 실행
Base.metadata.create_all(bind=test_engine)

from auth import create_access_token, hash_password
from models import User

_db = TestSessionLocal()
_db.add(User(
    username="admin",
    hashed_password=hash_password("admin"),
    display_name="테스트 관리자",
    role="admin",
    is_active=True,
))
_db.commit()
_db.close()

_token = create_access_token({"sub": "admin", "role": "admin"})
HEADERS = {"Authorization": f"Bearer {_token}"}


@pytest.fixture(scope="session", autouse=True)
def setup_database():
    """Tables already created at module level; just handle teardown."""
    yield
    Base.metadata.drop_all(bind=test_engine)


@pytest.fixture(autouse=True)
def clean_tables():
    """Clean all table data between tests, preserving schema. users 테이블은 보존."""
    yield
    with test_engine.connect() as conn:
        for table in reversed(Base.metadata.sorted_tables):
            if table.name == "users":
                continue  # admin 사용자 보존
            conn.execute(table.delete())
        conn.commit()


@pytest.fixture()
def db():
    """Provide a DB session for direct DB access in tests."""
    session = TestSessionLocal()
    yield session
    session.close()


@pytest.fixture()
def client():
    """Provide a TestClient with auth headers."""
    with TestClient(app) as c:
        yield c


# ──────────────────────────────────────────────
# Sample data fixtures
# ──────────────────────────────────────────────

@pytest.fixture()
def sample_supplier(client):
    """Create and return a sample supplier."""
    resp = client.post("/api/suppliers/", json={
        "name": "테스트 생두사",
        "contact": "02-1234-5678",
        "note": "테스트용",
    }, headers=HEADERS)
    assert resp.status_code == 201
    return resp.json()


@pytest.fixture()
def sample_green_bean(client, sample_supplier):
    """Create and return a sample green bean."""
    resp = client.post("/api/green-beans/", json={
        "supplier_ids": [sample_supplier["id"]],
        "name": "에티오피아 예가체프 G2",
        "processing_method": "Washed",
        "price_per_kg": 12000,
    }, headers=HEADERS)
    assert resp.status_code == 201
    return resp.json()


@pytest.fixture()
def sample_roaster(client):
    """Create and return a sample roaster."""
    resp = client.post("/api/roasters/", json={
        "name": "테스트 로스터",
        "batch_weight_kg": 10.0,
        "output_weight_kg": 8.5,
    }, headers=HEADERS)
    assert resp.status_code == 201
    return resp.json()


@pytest.fixture()
def sample_recipe(client, sample_roaster, sample_green_bean):
    """Create and return a sample recipe (single-origin 100%)."""
    resp = client.post("/api/recipes/", json={
        "name": "테스트 블렌드",
        "description": "테스트용 단일 원두 레시피",
        "roaster_id": sample_roaster["id"],
        "items": [
            {"green_bean_id": sample_green_bean["id"], "ratio_pct": 100}
        ],
    }, headers=HEADERS)
    assert resp.status_code == 201
    return resp.json()


@pytest.fixture()
def sample_stock_in(client, sample_green_bean):
    """Create and return a sample stock-in record."""
    resp = client.post("/api/stock/in", json={
        "green_bean_id": sample_green_bean["id"],
        "quantity_kg": 100.0,
        "price_per_kg": 12000,
        "note": "테스트 입고",
    }, headers=HEADERS)
    assert resp.status_code == 201
    return resp.json()
