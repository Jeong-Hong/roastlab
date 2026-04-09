"""인증 및 사용자 관리 테스트"""
from tests.conftest import HEADERS


def test_login_success(client):
    """올바른 자격증명으로 로그인"""
    resp = client.post("/api/auth/login", json={
        "username": "admin",
        "password": "admin",
    })
    assert resp.status_code == 200
    data = resp.json()
    assert "access_token" in data
    assert data["token_type"] == "bearer"


def test_login_wrong_password(client):
    """잘못된 비밀번호"""
    resp = client.post("/api/auth/login", json={
        "username": "admin",
        "password": "wrong",
    })
    assert resp.status_code == 401


def test_login_nonexistent_user(client):
    """존재하지 않는 사용자"""
    resp = client.post("/api/auth/login", json={
        "username": "nobody",
        "password": "test",
    })
    assert resp.status_code == 401


def test_me_endpoint(client):
    """현재 사용자 정보 조회"""
    resp = client.get("/api/auth/me", headers=HEADERS)
    assert resp.status_code == 200
    data = resp.json()
    assert data["username"] == "admin"
    assert data["role"] == "admin"


def test_me_without_token(client):
    """토큰 없이 /me 접근 차단"""
    resp = client.get("/api/auth/me")
    assert resp.status_code == 401


def test_create_user(client):
    """관리자가 사용자 생성"""
    resp = client.post("/api/auth/users", json={
        "username": "worker1",
        "password": "test1234",
        "display_name": "직원1",
        "role": "user",
    }, headers=HEADERS)
    assert resp.status_code == 201
    data = resp.json()
    assert data["username"] == "worker1"
    assert data["role"] == "user"


def test_create_duplicate_user(client):
    """중복 아이디 생성 차단"""
    client.post("/api/auth/users", json={
        "username": "dup_user",
        "password": "test1234",
        "role": "user",
    }, headers=HEADERS)
    resp = client.post("/api/auth/users", json={
        "username": "dup_user",
        "password": "test1234",
        "role": "user",
    }, headers=HEADERS)
    assert resp.status_code == 400


def test_list_users(client):
    """사용자 목록 조회"""
    resp = client.get("/api/auth/users", headers=HEADERS)
    assert resp.status_code == 200
    users = resp.json()
    assert len(users) >= 1  # 최소 admin


def test_update_user(client):
    """사용자 정보 수정"""
    # 사용자 생성
    create = client.post("/api/auth/users", json={
        "username": "edit_user",
        "password": "test1234",
        "role": "user",
    }, headers=HEADERS)
    user_id = create.json()["id"]

    # 수정
    resp = client.put(f"/api/auth/users/{user_id}", json={
        "display_name": "수정된 이름",
        "role": "admin",
    }, headers=HEADERS)
    assert resp.status_code == 200
    assert resp.json()["display_name"] == "수정된 이름"
    assert resp.json()["role"] == "admin"


def test_role_restriction(client):
    """일반 사용자의 관리자 API 접근 차단"""
    # 일반 사용자 생성
    client.post("/api/auth/users", json={
        "username": "restricted",
        "password": "test1234",
        "role": "user",
    }, headers=HEADERS)

    # 일반 사용자로 로그인
    login = client.post("/api/auth/login", json={
        "username": "restricted",
        "password": "test1234",
    })
    token = login.json()["access_token"]
    user_headers = {"Authorization": f"Bearer {token}"}

    # 허용된 경로: /api/roasting
    resp = client.get("/api/roasting/operators", headers=user_headers)
    assert resp.status_code == 200

    # 차단된 경로: /api/suppliers
    resp = client.get("/api/suppliers/", headers=user_headers)
    assert resp.status_code == 403


def test_password_change(client):
    """비밀번호 변경"""
    # 사용자 생성
    client.post("/api/auth/users", json={
        "username": "pwchg",
        "password": "old1234",
        "role": "user",
    }, headers=HEADERS)

    # 로그인
    login = client.post("/api/auth/login", json={
        "username": "pwchg", "password": "old1234"
    })
    token = login.json()["access_token"]
    user_headers = {"Authorization": f"Bearer {token}"}

    # 비밀번호 변경
    resp = client.put("/api/auth/me/password", json={
        "current_password": "old1234",
        "new_password": "new5678",
    }, headers=user_headers)
    assert resp.status_code == 200

    # 새 비밀번호로 로그인
    login2 = client.post("/api/auth/login", json={
        "username": "pwchg", "password": "new5678"
    })
    assert login2.status_code == 200
