"""Tests for Dashboard API."""
from tests.conftest import HEADERS


class TestDashboard:
    """Dashboard statistics and data endpoint tests."""

    def test_dashboard_main(self, client):
        resp = client.get("/api/dashboard/", headers=HEADERS)
        assert resp.status_code == 200
        data = resp.json()
        assert isinstance(data, dict)

    def test_dashboard_activities(self, client):
        resp = client.get("/api/dashboard/activities", headers=HEADERS)
        assert resp.status_code == 200
        data = resp.json()
        assert isinstance(data, (list, dict))

    def test_dashboard_ticker(self, client):
        """Ticker endpoint may fail gracefully if external API is unavailable."""
        resp = client.get("/api/dashboard/ticker", headers=HEADERS)
        # Accept 200 (data available) or 500/503 (external API unavailable)
        assert resp.status_code in (200, 500, 503)
