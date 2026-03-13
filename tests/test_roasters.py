"""Tests for Roaster CRUD API."""
from tests.conftest import HEADERS


class TestRoasterCRUD:
    """Roaster create, read, update, delete tests."""

    def test_create_roaster(self, client):
        resp = client.post("/api/roasters/", json={
            "name": "프로밧 P25",
            "batch_weight_kg": 25.0,
            "output_weight_kg": 21.0,
        }, headers=HEADERS)
        assert resp.status_code == 201
        data = resp.json()
        assert data["name"] == "프로밧 P25"
        assert data["batch_weight_kg"] == 25.0
        assert data["output_weight_kg"] == 21.0

    def test_create_duplicate_roaster(self, client, sample_roaster):
        resp = client.post("/api/roasters/", json={
            "name": sample_roaster["name"],
            "batch_weight_kg": 5.0,
            "output_weight_kg": 4.0,
        }, headers=HEADERS)
        assert resp.status_code == 400

    def test_list_roasters(self, client, sample_roaster):
        resp = client.get("/api/roasters/", headers=HEADERS)
        assert resp.status_code == 200
        assert len(resp.json()) >= 1

    def test_get_roaster(self, client, sample_roaster):
        resp = client.get(f"/api/roasters/{sample_roaster['id']}", headers=HEADERS)
        assert resp.status_code == 200
        assert resp.json()["name"] == sample_roaster["name"]

    def test_update_roaster(self, client, sample_roaster):
        resp = client.put(f"/api/roasters/{sample_roaster['id']}", json={
            "name": "수정된 로스터",
            "batch_weight_kg": 12.0,
        }, headers=HEADERS)
        assert resp.status_code == 200
        assert resp.json()["name"] == "수정된 로스터"

    def test_delete_roaster(self, client, sample_roaster):
        resp = client.delete(f"/api/roasters/{sample_roaster['id']}", headers=HEADERS)
        assert resp.status_code == 200
