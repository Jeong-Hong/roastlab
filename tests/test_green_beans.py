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


class TestReplaceAndDeactivate:
    """Tests for replace-and-deactivate safety checks."""

    def _setup_recipe_with_bean(self, client, supplier_id, bean_name, price=12000):
        """Helper to create a green bean and activate it."""
        resp = client.post("/api/green-beans/", json={
            "supplier_ids": [supplier_id],
            "name": bean_name,
            "processing_method": "Washed",
            "price_per_kg": price,
        }, headers=HEADERS)
        bean = resp.json()
        # Activate the bean
        client.put(f"/api/green-beans/{bean['id']}/toggle-active", headers=HEADERS)
        return bean

    def test_replace_with_no_stock_blocked(self, client, sample_supplier):
        """Replacing with a bean that has no stock should be blocked (400)."""
        bean_a = self._setup_recipe_with_bean(client, sample_supplier["id"], "Bean A")
        bean_b = self._setup_recipe_with_bean(client, sample_supplier["id"], "Bean B")

        # Create a recipe using bean_a
        roaster = client.post("/api/roasters/", json={
            "name": "Test Roaster", "batch_weight_kg": 10.0, "output_weight_kg": 8.5,
        }, headers=HEADERS).json()
        client.post("/api/recipes/", json={
            "name": "Test Blend", "roaster_id": roaster["id"],
            "items": [{"green_bean_id": bean_a["id"], "ratio_pct": 100}],
        }, headers=HEADERS)

        # Try to replace bean_a with bean_b (no stock for bean_b) → must be blocked
        resp = client.put(
            f"/api/green-beans/{bean_a['id']}/replace-and-deactivate?replacement_id={bean_b['id']}",
            headers=HEADERS,
        )
        assert resp.status_code == 400
        assert "입고 처리" in resp.json()["detail"]

    def test_replace_with_stock_ok(self, client, sample_supplier):
        """Replacing with a bean that has stock should proceed without error."""
        bean_a = self._setup_recipe_with_bean(client, sample_supplier["id"], "Bean A")
        bean_b = self._setup_recipe_with_bean(client, sample_supplier["id"], "Bean B")

        # Stock-in for bean_b
        client.post("/api/stock/in", json={
            "green_bean_id": bean_b["id"],
            "quantity_kg": 50.0,
            "price_per_kg": 12000,
        }, headers=HEADERS)

        roaster = client.post("/api/roasters/", json={
            "name": "Test Roaster", "batch_weight_kg": 10.0, "output_weight_kg": 8.5,
        }, headers=HEADERS).json()
        client.post("/api/recipes/", json={
            "name": "Test Blend", "roaster_id": roaster["id"],
            "items": [{"green_bean_id": bean_a["id"], "ratio_pct": 100}],
        }, headers=HEADERS)

        resp = client.put(
            f"/api/green-beans/{bean_a['id']}/replace-and-deactivate"
            f"?replacement_id={bean_b['id']}",
            headers=HEADERS,
        )
        assert resp.status_code == 200
        data = resp.json()
        assert data.get("ok") is True


