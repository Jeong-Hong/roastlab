"""Tests for Green Bean CRUD API."""
from tests.conftest import HEADERS


class TestGreenBeanCRUD:
    """Green bean create, read, update tests."""

    def test_create_green_bean(self, client, sample_supplier):
        resp = client.post("/api/green-beans/", json={
            "supplier_ids": [sample_supplier["id"]],
            "name": "콜롬비아 수프리모",
            "processing_method": "Washed",
            "price_per_kg": 14000,
        }, headers=HEADERS)
        assert resp.status_code == 201
        data = resp.json()
        assert data["name"] == "콜롬비아 수프리모"
        assert data["is_active"] is False  # default inactive

    def test_list_green_beans(self, client, sample_green_bean):
        resp = client.get("/api/green-beans/", headers=HEADERS)
        assert resp.status_code == 200
        data = resp.json()
        assert len(data) >= 1

    def test_get_green_bean(self, client, sample_green_bean):
        resp = client.get(f"/api/green-beans/{sample_green_bean['id']}", headers=HEADERS)
        assert resp.status_code == 200
        assert resp.json()["name"] == sample_green_bean["name"]

    def test_update_green_bean(self, client, sample_green_bean):
        resp = client.put(f"/api/green-beans/{sample_green_bean['id']}", json={
            "name": "수정된 생두",
            "price_per_kg": 15000,
        }, headers=HEADERS)
        assert resp.status_code == 200
        assert resp.json()["name"] == "수정된 생두"
        assert resp.json()["price_per_kg"] == 15000

    def test_toggle_active(self, client, sample_green_bean):
        bean_id = sample_green_bean["id"]
        # Activate
        resp = client.put(f"/api/green-beans/{bean_id}/toggle-active", headers=HEADERS)
        assert resp.status_code == 200
        assert resp.json()["is_active"] is True
        # Deactivate
        resp = client.put(f"/api/green-beans/{bean_id}/toggle-active", headers=HEADERS)
        assert resp.status_code == 200
        assert resp.json()["is_active"] is False

    def test_get_green_bean_not_found(self, client):
        resp = client.get("/api/green-beans/99999", headers=HEADERS)
        assert resp.status_code == 404
