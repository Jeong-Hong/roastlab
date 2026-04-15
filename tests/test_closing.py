"""Tests for Green Bean Monthly Closing API."""
from datetime import date, datetime

from models import GreenBean, StockIn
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

    def test_preview_locks_after_confirmation_excludes_new_beans(
        self, client, db, sample_supplier
    ):
        """확정된 월에 이후 추가된 생두가 끼어들지 않는지 확인."""
        bean_a = GreenBean(
            supplier_id=sample_supplier["id"],
            name="확정된 생두",
            is_active=True,
            price_per_kg=10000,
            created_at=datetime(2026, 2, 10, 10, 0, 0),
        )
        db.add(bean_a)
        db.commit()
        db.refresh(bean_a)

        resp = client.post("/api/closing/confirm", json={
            "year": 2026,
            "month": 2,
            "items": [{"green_bean_id": bean_a.id, "actual_stock": 50.0}],
        }, headers=HEADERS)
        assert resp.status_code == 200

        # 확정 이후에 또 다른 생두 추가 (created_at도 2월이지만 확정 이후 시점)
        bean_b = GreenBean(
            supplier_id=sample_supplier["id"],
            name="확정 이후 추가된 생두",
            is_active=True,
            price_per_kg=10000,
            created_at=datetime(2026, 2, 20, 10, 0, 0),
        )
        db.add(bean_b)
        db.commit()
        db.refresh(bean_b)

        resp = client.get(
            "/api/closing/", params={"year": 2026, "month": 2}, headers=HEADERS
        )
        assert resp.status_code == 200
        ids = {item["green_bean_id"] for item in resp.json()}
        assert bean_a.id in ids
        assert bean_b.id not in ids, "확정된 월에 나중에 추가된 생두가 섞이면 안 됨"

    def test_locked_preview_ignores_unconfirmed_records_added_afterwards(
        self, client, db, sample_supplier
    ):
        """lock된 월에 API 직접 호출로 미확정 레코드가 새로 들어와도 preview는 오염되지 않아야 함."""
        bean_a = GreenBean(
            supplier_id=sample_supplier["id"],
            name="확정된 생두",
            is_active=True,
            price_per_kg=10000,
            created_at=datetime(2026, 2, 10, 10, 0, 0),
        )
        db.add(bean_a)
        db.commit()
        db.refresh(bean_a)

        client.post("/api/closing/confirm", json={
            "year": 2026,
            "month": 2,
            "items": [{"green_bean_id": bean_a.id, "actual_stock": 50.0}],
        }, headers=HEADERS)

        # 확정 이후에 새 생두를 추가하고 update_actual_stock을 API 직접 호출
        # (UI 경로로는 접근 불가하지만 API 수준에서 들어오는 경우를 방어)
        bean_b = GreenBean(
            supplier_id=sample_supplier["id"],
            name="API로 끼어든 생두",
            is_active=True,
            price_per_kg=10000,
            created_at=datetime(2026, 2, 20, 10, 0, 0),
        )
        db.add(bean_b)
        db.commit()
        db.refresh(bean_b)

        client.put("/api/closing/actual-stock", json={
            "green_bean_id": bean_b.id,
            "actual_stock": 15.0,
            "year": 2026,
            "month": 2,
        }, headers=HEADERS)

        resp = client.get(
            "/api/closing/", params={"year": 2026, "month": 2}, headers=HEADERS
        )
        assert resp.status_code == 200
        ids = {item["green_bean_id"] for item in resp.json()}
        assert bean_a.id in ids
        assert bean_b.id not in ids, \
            "lock된 월에 API 직접 호출로 생긴 미확정 레코드가 preview에 들어오면 안 됨"

    def test_preview_not_locked_with_only_unconfirmed_records(
        self, client, db, sample_supplier
    ):
        """부분 입력(미확정 레코드만) 상태에서는 새 생두도 preview에 포함되어야 함."""
        bean_a = GreenBean(
            supplier_id=sample_supplier["id"],
            name="미확정 입력 생두",
            is_active=True,
            price_per_kg=10000,
            created_at=datetime(2026, 2, 10, 10, 0, 0),
        )
        db.add(bean_a)
        db.commit()
        db.refresh(bean_a)

        # 실재고만 입력(미확정 레코드 생성) — 확정은 아니다
        resp = client.put("/api/closing/actual-stock", json={
            "green_bean_id": bean_a.id,
            "actual_stock": 30.0,
            "year": 2026,
            "month": 2,
        }, headers=HEADERS)
        assert resp.status_code == 200

        bean_b = GreenBean(
            supplier_id=sample_supplier["id"],
            name="이후 추가 생두",
            is_active=True,
            price_per_kg=10000,
            created_at=datetime(2026, 2, 20, 10, 0, 0),
        )
        db.add(bean_b)
        db.commit()
        db.refresh(bean_b)

        resp = client.get(
            "/api/closing/", params={"year": 2026, "month": 2}, headers=HEADERS
        )
        assert resp.status_code == 200
        ids = {item["green_bean_id"] for item in resp.json()}
        assert bean_a.id in ids
        assert bean_b.id in ids, "확정 전에는 새 생두도 계속 표시되어야 함"

    def test_preview_unlocks_after_unconfirm(
        self, client, db, sample_supplier
    ):
        """확정 취소 후에는 다시 풀 preview로 돌아와야 함."""
        bean_a = GreenBean(
            supplier_id=sample_supplier["id"],
            name="원래 생두",
            is_active=True,
            price_per_kg=10000,
            created_at=datetime(2026, 2, 10, 10, 0, 0),
        )
        db.add(bean_a)
        db.commit()
        db.refresh(bean_a)

        client.post("/api/closing/confirm", json={
            "year": 2026,
            "month": 2,
            "items": [{"green_bean_id": bean_a.id, "actual_stock": 50.0}],
        }, headers=HEADERS)

        bean_b = GreenBean(
            supplier_id=sample_supplier["id"],
            name="나중 추가 생두",
            is_active=True,
            price_per_kg=10000,
            created_at=datetime(2026, 2, 20, 10, 0, 0),
        )
        db.add(bean_b)
        db.commit()
        db.refresh(bean_b)

        # lock 상태: bean_b 안 보임
        ids = {i["green_bean_id"] for i in client.get(
            "/api/closing/", params={"year": 2026, "month": 2}, headers=HEADERS
        ).json()}
        assert bean_b.id not in ids

        # 확정 취소
        client.post("/api/closing/unconfirm", params={
            "year": 2026, "month": 2,
        }, headers=HEADERS)

        # unlock 상태: bean_b 다시 보임
        ids = {i["green_bean_id"] for i in client.get(
            "/api/closing/", params={"year": 2026, "month": 2}, headers=HEADERS
        ).json()}
        assert bean_a.id in ids
        assert bean_b.id in ids, "확정 취소 후에는 나중 추가 생두도 preview에 포함되어야 함"

    def test_preview_excludes_future_bean_with_backdated_stockin(
        self, client, db, sample_supplier
    ):
        """4월에 생성된 생두에 3월 날짜 StockIn이 있어도 3월 preview에 포함되면 안 됨."""
        bean_future = GreenBean(
            supplier_id=sample_supplier["id"],
            name="4월 생성 생두(inactive)",
            is_active=False,
            price_per_kg=10000,
            created_at=datetime(2026, 4, 10, 10, 0, 0),
        )
        db.add(bean_future)
        db.commit()
        db.refresh(bean_future)

        db.add(StockIn(
            date=date(2026, 3, 15),
            green_bean_id=bean_future.id,
            quantity_kg=50.0,
            price_per_kg=10000,
            total_price=500000,
            note="소급 입력",
        ))
        db.commit()

        resp = client.get(
            "/api/closing/", params={"year": 2026, "month": 3}, headers=HEADERS
        )
        assert resp.status_code == 200
        ids = {item["green_bean_id"] for item in resp.json()}
        assert bean_future.id not in ids, \
            "4월 생성 생두가 3월 소급 StockIn 때문에 3월 preview에 끼면 안 됨"

        # 대조군: 4월에는 정상적으로 포함되어야 함 (소급 입력이지만 해당 월에는 활동이 있으므로)
        # -- 단, 이 생두는 is_active=False이고 4월에는 StockIn이 없으므로 preview에서는 빠짐.
        # 여기선 "3월에 끼지 않는다"는 핵심만 검증.

    def test_preview_excludes_beans_created_after_target_month(
        self, client, db, sample_supplier
    ):
        bean_feb = GreenBean(
            supplier_id=sample_supplier["id"],
            name="2월 생두",
            is_active=True,
            price_per_kg=10000,
            created_at=datetime(2026, 2, 15, 10, 0, 0),
        )
        bean_apr = GreenBean(
            supplier_id=sample_supplier["id"],
            name="4월 생두",
            is_active=True,
            price_per_kg=10000,
            created_at=datetime(2026, 4, 10, 10, 0, 0),
        )
        db.add_all([bean_feb, bean_apr])
        db.commit()
        db.refresh(bean_feb)
        db.refresh(bean_apr)

        resp_feb = client.get(
            "/api/closing/", params={"year": 2026, "month": 2}, headers=HEADERS
        )
        assert resp_feb.status_code == 200
        feb_ids = {item["green_bean_id"] for item in resp_feb.json()}
        assert bean_feb.id in feb_ids
        assert bean_apr.id not in feb_ids

        resp_mar = client.get(
            "/api/closing/", params={"year": 2026, "month": 3}, headers=HEADERS
        )
        assert resp_mar.status_code == 200
        mar_ids = {item["green_bean_id"] for item in resp_mar.json()}
        assert bean_feb.id in mar_ids
        assert bean_apr.id not in mar_ids

        resp_apr = client.get(
            "/api/closing/", params={"year": 2026, "month": 4}, headers=HEADERS
        )
        assert resp_apr.status_code == 200
        apr_ids = {item["green_bean_id"] for item in resp_apr.json()}
        assert bean_feb.id in apr_ids
        assert bean_apr.id in apr_ids
