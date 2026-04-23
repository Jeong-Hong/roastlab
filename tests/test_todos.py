"""Tests for To-Do API."""
from tests.conftest import HEADERS


class TestTodoCRUD:
    """To-Do create, read, update, delete tests."""

    def test_create_todo(self, client):
        resp = client.post("/api/todos/", json={
            "content": "테스트 할 일",
        }, headers=HEADERS)
        assert resp.status_code == 201
        data = resp.json()
        assert data["content"] == "테스트 할 일"
        assert data["is_done"] is False

    def test_list_todos(self, client):
        client.post("/api/todos/", json={"content": "리스트 테스트"}, headers=HEADERS)
        resp = client.get("/api/todos/", headers=HEADERS)
        assert resp.status_code == 200
        assert len(resp.json()) >= 1

    def test_toggle_todo_done(self, client):
        create = client.post("/api/todos/", json={"content": "토글 테스트"}, headers=HEADERS)
        todo_id = create.json()["id"]
        # Mark as done
        resp = client.put(f"/api/todos/{todo_id}", json={
            "is_done": True,
        }, headers=HEADERS)
        assert resp.status_code == 200
        assert resp.json()["is_done"] is True

    def test_update_todo_content(self, client):
        create = client.post("/api/todos/", json={"content": "수정 전"}, headers=HEADERS)
        todo_id = create.json()["id"]
        resp = client.put(f"/api/todos/{todo_id}", json={
            "content": "수정 후",
        }, headers=HEADERS)
        assert resp.status_code == 200
        assert resp.json()["content"] == "수정 후"

    def test_delete_todo(self, client):
        create = client.post("/api/todos/", json={"content": "삭제 테스트"}, headers=HEADERS)
        todo_id = create.json()["id"]
        resp = client.delete(f"/api/todos/{todo_id}", headers=HEADERS)
        assert resp.status_code == 200

    def test_delete_todo_not_found(self, client):
        resp = client.delete("/api/todos/99999", headers=HEADERS)
        assert resp.status_code == 404

    def test_create_todo_with_scheduled_date(self, client):
        resp = client.post("/api/todos/", json={
            "content": "예정된 할 일",
            "scheduled_date": "2026-05-01",
        }, headers=HEADERS)
        assert resp.status_code == 201
        data = resp.json()
        assert data["scheduled_date"] == "2026-05-01"

    def test_create_todo_without_scheduled_date(self, client):
        resp = client.post("/api/todos/", json={
            "content": "미지정 할 일",
        }, headers=HEADERS)
        assert resp.status_code == 201
        assert resp.json()["scheduled_date"] is None

    def test_put_change_scheduled_date(self, client):
        created = client.post("/api/todos/", json={
            "content": "날짜 변경",
            "scheduled_date": "2026-05-01",
        }, headers=HEADERS).json()
        resp = client.put(f"/api/todos/{created['id']}", json={
            "scheduled_date": "2026-05-03",
        }, headers=HEADERS)
        assert resp.status_code == 200
        assert resp.json()["scheduled_date"] == "2026-05-03"

    def test_put_clear_scheduled_date_with_explicit_null(self, client):
        created = client.post("/api/todos/", json={
            "content": "미지정으로",
            "scheduled_date": "2026-05-01",
        }, headers=HEADERS).json()
        resp = client.put(f"/api/todos/{created['id']}", json={
            "scheduled_date": None,
        }, headers=HEADERS)
        assert resp.status_code == 200
        assert resp.json()["scheduled_date"] is None

    def test_put_preserves_scheduled_date_when_key_absent(self, client):
        created = client.post("/api/todos/", json={
            "content": "날짜 유지",
            "scheduled_date": "2026-05-01",
        }, headers=HEADERS).json()
        # content만 수정, scheduled_date 키는 아예 보내지 않음
        resp = client.put(f"/api/todos/{created['id']}", json={
            "content": "제목만 바꿈",
        }, headers=HEADERS)
        assert resp.status_code == 200
        data = resp.json()
        assert data["content"] == "제목만 바꿈"
        assert data["scheduled_date"] == "2026-05-01"

    # ── Task 6 ──────────────────────────────────────────────────────────

    def test_put_invalid_date_format(self, client):
        created = client.post("/api/todos/", json={
            "content": "날짜 오류",
        }, headers=HEADERS).json()
        resp = client.put(f"/api/todos/{created['id']}", json={
            "scheduled_date": "2026-13-40",
        }, headers=HEADERS)
        assert resp.status_code == 422

    def test_list_returns_scheduled_date_field(self, client):
        client.post("/api/todos/", json={
            "content": "A",
            "scheduled_date": "2026-05-10",
        }, headers=HEADERS)
        client.post("/api/todos/", json={
            "content": "B",
        }, headers=HEADERS)
        resp = client.get("/api/todos/", headers=HEADERS)
        assert resp.status_code == 200
        data = resp.json()
        assert len(data) >= 2
        for item in data:
            assert "scheduled_date" in item

    def test_list_sort_order_preserved(self, client):
        # 완료된 항목은 미완료 뒤로 와야 함 (is_done asc)
        a = client.post("/api/todos/", json={"content": "완료예정"}, headers=HEADERS).json()
        client.post("/api/todos/", json={"content": "미완료"}, headers=HEADERS)
        client.put(f"/api/todos/{a['id']}", json={"is_done": True}, headers=HEADERS)
        resp = client.get("/api/todos/", headers=HEADERS)
        items = resp.json()
        done_index = next(i for i, t in enumerate(items) if t["is_done"])
        pending_exists = any(not t["is_done"] for t in items)
        if pending_exists:
            assert any(
                (not t["is_done"]) and i < done_index
                for i, t in enumerate(items)
            )

    # ── Task 7 ──────────────────────────────────────────────────────────

    def test_audit_log_records_schedule_events(self, client, db):
        from models import AuditLog

        created = client.post("/api/todos/", json={
            "content": "감사로그 테스트",
            "scheduled_date": "2026-05-01",
        }, headers=HEADERS).json()
        todo_id = created["id"]

        # 날짜 변경
        client.put(f"/api/todos/{todo_id}", json={
            "scheduled_date": "2026-05-03",
        }, headers=HEADERS)
        # 미지정으로 이동
        client.put(f"/api/todos/{todo_id}", json={
            "scheduled_date": None,
        }, headers=HEADERS)

        logs = db.query(AuditLog).filter(
            AuditLog.entity_type == "todo",
            AuditLog.entity_id == todo_id,
        ).order_by(AuditLog.id.asc()).all()
        actions = [log.action for log in logs]
        # create 1회 + schedule 2회 (변경, 미지정 이동)
        assert "create" in actions
        assert actions.count("schedule") == 2

        details = " | ".join(log.detail for log in logs)
        assert "예정일 2026-05-01" in details  # 생성 시 (ISO 포맷)
        assert "2026-05-01 → 2026-05-03" in details  # 변경 (ISO 포맷)
        assert "미지정으로 이동" in details
