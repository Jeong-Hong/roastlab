"""Tests for Green Bean Monthly Closing API."""
from tests.conftest import HEADERS


class TestGreenBeanClosing:
    """Monthly closing preview, actual stock, confirm, unconfirm tests."""

    def test_closing_preview(self, client, sample_green_bean):
        resp = client.get("/api/closing/", params={
            "year": 2026, "month": 3,
        }, headers=HEADERS)
        assert resp.status_code == 200
        data = resp.json()
        assert isinstance(data, list)

    def test_update_actual_stock(self, client, sample_green_bean, sample_stock_in):
        resp = client.put("/api/closing/actual-stock", json={
            "green_bean_id": sample_green_bean["id"],
            "actual_stock": 95.0,
            "year": 2026,
            "month": 3,
        }, headers=HEADERS)
        assert resp.status_code == 200
        data = resp.json()
        assert isinstance(data, list)
        # Find our bean in the response
        bean_closing = next(
            (item for item in data if item["green_bean_id"] == sample_green_bean["id"]),
            None
        )
        if bean_closing:
            assert bean_closing["actual_stock"] == 95.0

    def test_confirm_closing(self, client, sample_green_bean, sample_stock_in):
        resp = client.post("/api/closing/confirm", json={
            "year": 2026,
            "month": 3,
            "items": [
                {
                    "green_bean_id": sample_green_bean["id"],
                    "actual_stock": 90.0,
                }
            ],
        }, headers=HEADERS)
        assert resp.status_code == 200
        data = resp.json()
        assert isinstance(data, list)
        confirmed = next(
            (item for item in data if item["green_bean_id"] == sample_green_bean["id"]),
            None
        )
        if confirmed:
            assert confirmed["is_confirmed"] is True
            assert confirmed["carryover"] == 90.0

    def test_unconfirm_closing(self, client, sample_green_bean, sample_stock_in):
        # Confirm first
        client.post("/api/closing/confirm", json={
            "year": 2026,
            "month": 2,
            "items": [
                {"green_bean_id": sample_green_bean["id"], "actual_stock": 80.0}
            ],
        }, headers=HEADERS)
        # Then unconfirm
        resp = client.post("/api/closing/unconfirm", params={
            "year": 2026, "month": 2,
        }, headers=HEADERS)
        assert resp.status_code == 200
        assert "취소" in resp.json().get("message", "")

    def test_unconfirm_not_found(self, client):
        resp = client.post("/api/closing/unconfirm", params={
            "year": 2020, "month": 1,
        }, headers=HEADERS)
        assert resp.status_code == 404
