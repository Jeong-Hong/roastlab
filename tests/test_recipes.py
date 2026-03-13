"""Tests for Recipe CRUD API."""
from tests.conftest import HEADERS


class TestRecipeCRUD:
    """Recipe create, read, update, delete tests."""

    def test_create_recipe(self, client, sample_roaster, sample_green_bean):
        resp = client.post("/api/recipes/", json={
            "name": "모닝 블렌드",
            "description": "아침용 밸런스 블렌드",
            "roaster_id": sample_roaster["id"],
            "items": [
                {"green_bean_id": sample_green_bean["id"], "ratio_pct": 100}
            ],
        }, headers=HEADERS)
        assert resp.status_code == 201
        data = resp.json()
        assert data["name"] == "모닝 블렌드"
        assert len(data["items"]) == 1
        assert data["items"][0]["ratio_pct"] == 100

    def test_create_recipe_invalid_ratio(self, client, sample_roaster, sample_green_bean):
        """Ratio must sum to 100%."""
        resp = client.post("/api/recipes/", json={
            "name": "잘못된 블렌드",
            "roaster_id": sample_roaster["id"],
            "items": [
                {"green_bean_id": sample_green_bean["id"], "ratio_pct": 50}
            ],
        }, headers=HEADERS)
        assert resp.status_code in (400, 422)

    def test_list_recipes(self, client, sample_recipe):
        resp = client.get("/api/recipes/", headers=HEADERS)
        assert resp.status_code == 200
        data = resp.json()
        assert len(data) >= 1

    def test_get_recipe(self, client, sample_recipe):
        resp = client.get(f"/api/recipes/{sample_recipe['id']}", headers=HEADERS)
        assert resp.status_code == 200
        assert resp.json()["name"] == sample_recipe["name"]

    def test_update_recipe(self, client, sample_recipe):
        resp = client.put(f"/api/recipes/{sample_recipe['id']}", json={
            "name": "수정된 블렌드",
            "description": "설명 수정",
        }, headers=HEADERS)
        assert resp.status_code == 200
        assert resp.json()["name"] == "수정된 블렌드"

    def test_toggle_recipe_active(self, client, sample_recipe):
        resp = client.put(f"/api/recipes/{sample_recipe['id']}", json={
            "is_active": False,
        }, headers=HEADERS)
        assert resp.status_code == 200
        assert resp.json()["is_active"] is False

    def test_delete_recipe(self, client, sample_recipe):
        resp = client.delete(f"/api/recipes/{sample_recipe['id']}", headers=HEADERS)
        assert resp.status_code == 200
