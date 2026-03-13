"""Tests for Stock (StockIn + Inventory) API."""
from tests.conftest import HEADERS


class TestStockIn:
    """Stock-in registration and listing tests."""

    def test_create_stock_in(self, client, sample_green_bean):
        resp = client.post("/api/stock/in", json={
            "green_bean_id": sample_green_bean["id"],
            "quantity_kg": 50.0,
            "price_per_kg": 13000,
            "note": "추가 입고",
        }, headers=HEADERS)
        assert resp.status_code == 201
        data = resp.json()
        assert data["quantity_kg"] == 50.0
        assert data["price_per_kg"] == 13000
        assert data["total_price"] == 50.0 * 13000

    def test_list_stock_in(self, client, sample_stock_in):
        resp = client.get("/api/stock/in", headers=HEADERS)
        assert resp.status_code == 200
        data = resp.json()
        assert len(data) >= 1

    def test_stock_in_invalid_bean(self, client):
        resp = client.post("/api/stock/in", json={
            "green_bean_id": 99999,
            "quantity_kg": 10.0,
            "price_per_kg": 10000,
        }, headers=HEADERS)
        assert resp.status_code in (404, 400)

    def test_stock_in_negative_quantity(self, client, sample_green_bean):
        resp = client.post("/api/stock/in", json={
            "green_bean_id": sample_green_bean["id"],
            "quantity_kg": -10.0,
            "price_per_kg": 10000,
        }, headers=HEADERS)
        assert resp.status_code == 422

    def test_monthly_stock_summary(self, client, sample_stock_in):
        resp = client.get("/api/stock/in/monthly-summary", headers=HEADERS)
        assert resp.status_code == 200
        data = resp.json()
        assert "total_amount" in data
        assert "total_count" in data


class TestInventory:
    """Inventory status query tests."""

    def test_inventory_status(self, client, sample_stock_in):
        resp = client.get("/api/stock/inventory", headers=HEADERS)
        assert resp.status_code == 200
        data = resp.json()
        assert "items" in data
        assert "total_stock_kg" in data
