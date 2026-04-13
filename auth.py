"""인증 유틸리티: 비밀번호 해싱, JWT 토큰, 의존성 함수"""
from datetime import datetime, timedelta, timezone

import bcrypt
from fastapi import Depends, HTTPException, Request
from fastapi.security import OAuth2PasswordBearer
from jose import JWTError, jwt
from sqlalchemy.orm import Session

from config import settings
from database import SessionLocal, get_db  # noqa: F401 — get_db re-exported for routers
from models import User

oauth2_scheme = OAuth2PasswordBearer(tokenUrl="/api/auth/login", auto_error=False)

# 일반 사용자(role=user)가 접근 가능한 API prefix
# 모든 HTTP 메서드 허용 (해당 탭의 핵심 기능)
USER_ALLOWED_PREFIXES = [
    "/api/auth/",               # 로그인, 프로필
    "/api/roasting",            # 로스팅 + 로스팅기록
    "/api/journal",             # 생산일지
    "/api/production",          # 생산 CRUD + 생산계획(forecast)
    "/api/todos",               # 대시보드 To-Do 리스트
]

# GET만 허용 (참조 데이터, 읽기 전용)
USER_READONLY_PREFIXES = [
    "/api/dashboard",           # 대시보드
    "/api/roasters",            # 로스터 목록 (로스팅 탭에서 참조)
    "/api/recipes",             # 레시피 목록 (로스팅/생산일지에서 참조)
    "/api/shipment",            # 출고 데이터 (생산계획에서 참조)
    "/api/settings",            # 메뉴 순서 등 앱 설정
    "/api/weather",             # 외부 온습도 (로스팅 탭에서 참조)
]


def verify_password(plain_password: str, hashed_password: str) -> bool:
    return bcrypt.checkpw(
        plain_password.encode("utf-8"),
        hashed_password.encode("utf-8"),
    )


def hash_password(password: str) -> str:
    return bcrypt.hashpw(
        password.encode("utf-8"),
        bcrypt.gensalt(),
    ).decode("utf-8")


def create_access_token(data: dict) -> str:
    to_encode = data.copy()
    expire = datetime.now(timezone.utc) + timedelta(minutes=settings.JWT_ACCESS_TOKEN_EXPIRE_MINUTES)
    to_encode.update({"exp": expire})
    return jwt.encode(to_encode, settings.JWT_SECRET_KEY, algorithm=settings.JWT_ALGORITHM)


def get_current_user(request: Request, db: Session = Depends(get_db)) -> User:
    """요청에서 JWT 토큰을 추출하고 현재 사용자를 반환"""
    token = None
    auth_header = request.headers.get("Authorization", "")
    if auth_header.startswith("Bearer "):
        token = auth_header[7:]

    if not token:
        raise HTTPException(status_code=401, detail="인증이 필요합니다.")

    try:
        payload = jwt.decode(token, settings.JWT_SECRET_KEY, algorithms=[settings.JWT_ALGORITHM])
        username: str = payload.get("sub")
        if username is None:
            raise HTTPException(status_code=401, detail="유효하지 않은 토큰입니다.")
    except JWTError:
        raise HTTPException(status_code=401, detail="유효하지 않은 토큰입니다.")

    user = db.query(User).filter(User.username == username).first()
    if user is None or not user.is_active:
        raise HTTPException(status_code=401, detail="비활성화된 계정입니다.")

    return user


def require_admin(current_user: User = Depends(get_current_user)) -> User:
    """관리자 권한 확인"""
    if current_user.role != "admin":
        raise HTTPException(status_code=403, detail="관리자 권한이 필요합니다.")
    return current_user


def is_path_allowed_for_user(path: str, method: str = "GET") -> bool:
    """일반 사용자(role=user)에게 허용된 경로인지 확인"""
    for prefix in USER_ALLOWED_PREFIXES:
        if path.startswith(prefix):
            return True
    # 읽기 전용 prefix는 GET만 허용
    if method.upper() == "GET":
        for prefix in USER_READONLY_PREFIXES:
            if path.startswith(prefix):
                return True
    return False
