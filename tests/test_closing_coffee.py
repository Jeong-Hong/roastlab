"""Tests for Coffee (finished product) Closing + Stock-In API."""
from tests.conftest import HEADERS


class TestCoffeeClosing:
    """Coffee closing preview, actual stock, confirm, unconfirm tests."""

    def test_coffee_preview(self, client):
        resp = client.get("/api/closing/coffee", params={
            "year": 2026, "month": 3,
        }, headers=HEADERS)
        assert resp.status_code == 200
        data = resp.json()
        assert "system_production" in data
        assert "details" in data

    def test_update_coffee_actual_stock(self, client):
        resp = client.put("/api/closing/coffee/actual-stock", json={
            "year": 2026,
            "month": 3,
            "actual_stock": 500.0,
        }, headers=HEADERS)
        assert resp.status_code == 200
        data = resp.json()
        assert data["actual_stock"] == 500.0

    def test_confirm_coffee_closing(self, client):
        resp = client.post("/api/closing/coffee/confirm", json={
            "year": 2026,
            "month": 3,
            "actual_stock": 450.0,
        }, headers=HEADERS)
        assert resp.status_code == 200
        data = resp.json()
        assert data["is_confirmed"] is True

    def test_unconfirm_coffee_closing(self, client):
        # Confirm first
        client.post("/api/closing/coffee/confirm", json={
            "year": 2026, "month": 2, "actual_stock": 300.0,
        }, headers=HEADERS)
        # Then unconfirm
        resp = client.post("/api/closing/coffee/unconfirm", params={
            "year": 2026, "month": 2,
        }, headers=HEADERS)
        assert resp.status_code == 200
        assert "취소" in resp.json().get("message", "")

    def test_unconfirm_not_found(self, client):
        resp = client.post("/api/closing/coffee/unconfirm", params={
            "year": 2020, "month": 1,
        }, headers=HEADERS)
        assert resp.status_code == 404


class TestClosingStockIn:
    """Closing page stock-in history query tests."""

    def test_get_stock_in_history(self, client, sample_stock_in):
        resp = client.get("/api/closing/stock-in", params={
            "year": 2026, "month": 3,
        }, headers=HEADERS)
        assert resp.status_code == 200
        data = resp.json()
        assert "items" in data
        assert "total_quantity" in data
        assert "total_price" in data
