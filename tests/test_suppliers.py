"""Tests for Supplier CRUD API."""
from tests.conftest import HEADERS


class TestSupplierCRUD:
    """Supplier create, read, update, delete tests."""

    def test_create_supplier(self, client):
        resp = client.post("/api/suppliers/", json={
            "name": "뉴빈 커피",
            "contact": "010-1111-2222",
            "note": "테스트 생두사",
        }, headers=HEADERS)
        assert resp.status_code == 201
        data = resp.json()
        assert data["name"] == "뉴빈 커피"
        assert data["contact"] == "010-1111-2222"
        assert "id" in data

    def test_create_duplicate_supplier(self, client, sample_supplier):
        resp = client.post("/api/suppliers/", json={
            "name": sample_supplier["name"],
            "contact": "",
        }, headers=HEADERS)
        assert resp.status_code == 400

    def test_list_suppliers(self, client, sample_supplier):
        resp = client.get("/api/suppliers/", headers=HEADERS)
        assert resp.status_code == 200
        data = resp.json()
        assert len(data) >= 1
        assert any(s["id"] == sample_supplier["id"] for s in data)

    def test_get_supplier(self, client, sample_supplier):
        resp = client.get(f"/api/suppliers/{sample_supplier['id']}", headers=HEADERS)
        assert resp.status_code == 200
        assert resp.json()["name"] == sample_supplier["name"]

    def test_get_supplier_not_found(self, client):
        resp = client.get("/api/suppliers/99999", headers=HEADERS)
        assert resp.status_code == 404

    def test_update_supplier(self, client, sample_supplier):
        resp = client.put(f"/api/suppliers/{sample_supplier['id']}", json={
            "name": "수정된 생두사",
            "contact": "010-9999-8888",
        }, headers=HEADERS)
        assert resp.status_code == 200
        assert resp.json()["name"] == "수정된 생두사"

    def test_delete_supplier(self, client, sample_supplier):
        resp = client.delete(f"/api/suppliers/{sample_supplier['id']}", headers=HEADERS)
        assert resp.status_code == 200
