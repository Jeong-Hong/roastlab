"""Tests for R&D Simulation API."""
from tests.conftest import HEADERS


class TestSimulation:
    """Simulation CRUD and status management tests."""

    def test_create_simulation(self, client, sample_roaster, sample_green_bean):
        resp = client.post("/api/simulation/", json={
            "name": "시뮬 테스트 블렌드",
            "roaster_id": sample_roaster["id"],
            "note": "R&D 테스트",
            "items": [
                {"green_bean_id": sample_green_bean["id"], "ratio_pct": 100}
            ],
        }, headers=HEADERS)
        assert resp.status_code == 201
        data = resp.json()
        assert data["name"] == "시뮬 테스트 블렌드"
        assert data["status"] == "실험중"
        assert len(data["items"]) == 1

    def test_list_simulations(self, client, sample_roaster, sample_green_bean):
        # Create one
        client.post("/api/simulation/", json={
            "name": "리스트 테스트 시뮬",
            "roaster_id": sample_roaster["id"],
            "items": [
                {"green_bean_id": sample_green_bean["id"], "ratio_pct": 100}
            ],
        }, headers=HEADERS)
        resp = client.get("/api/simulation/", headers=HEADERS)
        assert resp.status_code == 200
        assert len(resp.json()) >= 1

    def test_get_simulation(self, client, sample_roaster, sample_green_bean):
        create = client.post("/api/simulation/", json={
            "name": "상세 테스트 시뮬",
            "roaster_id": sample_roaster["id"],
            "items": [
                {"green_bean_id": sample_green_bean["id"], "ratio_pct": 100}
            ],
        }, headers=HEADERS)
        sim_id = create.json()["id"]
        resp = client.get(f"/api/simulation/{sim_id}", headers=HEADERS)
        assert resp.status_code == 200
        assert resp.json()["name"] == "상세 테스트 시뮬"

    def test_update_simulation_status(self, client, sample_roaster, sample_green_bean):
        create = client.post("/api/simulation/", json={
            "name": "상태 변경 시뮬",
            "roaster_id": sample_roaster["id"],
            "items": [
                {"green_bean_id": sample_green_bean["id"], "ratio_pct": 100}
            ],
        }, headers=HEADERS)
        sim_id = create.json()["id"]
        resp = client.put(f"/api/simulation/{sim_id}", json={
            "status": "폐기",
        }, headers=HEADERS)
        assert resp.status_code == 200
        assert resp.json()["status"] == "폐기"

    def test_delete_simulation(self, client, sample_roaster, sample_green_bean):
        create = client.post("/api/simulation/", json={
            "name": "삭제 테스트 시뮬",
            "roaster_id": sample_roaster["id"],
            "items": [
                {"green_bean_id": sample_green_bean["id"], "ratio_pct": 100}
            ],
        }, headers=HEADERS)
        sim_id = create.json()["id"]
        resp = client.delete(f"/api/simulation/{sim_id}", headers=HEADERS)
        assert resp.status_code == 200

    def test_get_simulation_not_found(self, client):
        resp = client.get("/api/simulation/99999", headers=HEADERS)
        assert resp.status_code == 404
