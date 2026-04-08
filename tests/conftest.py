"""
Test configuration and shared fixtures.
Uses an in-memory SQLite database so production data is never touched.
"""
import sys
import os

# Ensure the project root is importable
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, event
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

# Referer header to bypass API key middleware (same-origin check)
# Also include API key as fallback for TestClient host mismatch
HEADERS = {"Referer": "http://localhost:8000/", "X-API-Key": "dev-api-key-change-me"}


@pytest.fixture(scope="session", autouse=True)
def setup_database():
    """Create all tables once per test session."""
    Base.metadata.create_all(bind=test_engine)
    yield
    Base.metadata.drop_all(bind=test_engine)


@pytest.fixture(autouse=True)
def clean_tables():
    """Clean all table data between tests, preserving schema."""
    yield
    with test_engine.connect() as conn:
        for table in reversed(Base.metadata.sorted_tables):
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
