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
