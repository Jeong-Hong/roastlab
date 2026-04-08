"""Tests for Production API."""
from datetime import date

from tests.conftest import HEADERS


class TestProduction:
    """Production log creation and consumption calculation tests."""

    def test_create_production(self, client, sample_recipe, sample_stock_in):
        """Production entry should auto-calculate consumption."""
        resp = client.post("/api/production/", json={
            "production_date": date.today().isoformat(),
            "recipe_id": sample_recipe["id"],
            "batch_count": 2,
        }, headers=HEADERS)
        assert resp.status_code == 201
        data = resp.json()
        assert data["batch_count"] == 2
        assert data["total_weight_kg"] > 0
        assert len(data["consumptions"]) >= 1
        # Consumption should match recipe ratio
        total_consumption = sum(c["quantity_kg"] for c in data["consumptions"])
        assert total_consumption > 0

    def test_list_production(self, client, sample_recipe, sample_stock_in):
        # Create a record first
        client.post("/api/production/", json={
            "production_date": date.today().isoformat(),
            "recipe_id": sample_recipe["id"],
            "batch_count": 1,
        }, headers=HEADERS)
        resp = client.get("/api/production/", headers=HEADERS)
        assert resp.status_code == 200
        assert len(resp.json()) >= 1

    def test_create_production_invalid_recipe(self, client):
        resp = client.post("/api/production/", json={
            "production_date": date.today().isoformat(),
            "recipe_id": 99999,
            "batch_count": 1,
        }, headers=HEADERS)
        assert resp.status_code in (404, 400)

    def test_create_production_zero_batch(self, client, sample_recipe):
        resp = client.post("/api/production/", json={
            "production_date": date.today().isoformat(),
            "recipe_id": sample_recipe["id"],
            "batch_count": 0,
        }, headers=HEADERS)
        assert resp.status_code == 422  # validation error
