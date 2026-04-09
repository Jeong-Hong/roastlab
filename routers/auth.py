"""인증 및 사용자 관리 라우터"""
import logging

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from auth import (
    create_access_token,
    get_current_user,
    get_db,
    hash_password,
    require_admin,
    verify_password,
)
from cache import cache_delete
from models import User
from schemas.auth import (
    AdminPasswordReset,
    LoginRequest,
    MeResponse,
    PasswordChange,
    TokenResponse,
    UserCreate,
    UserResponse,
    UserUpdate,
)
from utils import audit_log

logger = logging.getLogger(__name__)

router = APIRouter()


@router.post("/login", response_model=TokenResponse)
def login(req: LoginRequest, db: Session = Depends(get_db)):
    """로그인 → JWT 토큰 발급"""
    user = db.query(User).filter(User.username == req.username).first()
    if not user or not verify_password(req.password, user.hashed_password):
        raise HTTPException(status_code=401, detail="아이디 또는 비밀번호가 올바르지 않습니다.")
    if not user.is_active:
        raise HTTPException(status_code=403, detail="비활성화된 계정입니다. 관리자에게 문의하세요.")

    token = create_access_token({"sub": user.username, "role": user.role})
    logger.info(f"[인증] 로그인 성공: {user.username} ({user.role})")
    return TokenResponse(
        access_token=token,
        must_change_password=bool(user.must_change_password),
    )


@router.get("/me", response_model=MeResponse)
def get_me(current_user: User = Depends(get_current_user)):
    """현재 로그인한 사용자 정보"""
    return current_user


@router.put("/me/password")
def change_my_password(
    req: PasswordChange,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """내 비밀번호 변경"""
    # 초기 비밀번호 강제 변경 시에는 현재 비밀번호 검증 건너뛰기
    if not current_user.must_change_password:
        if not verify_password(req.current_password, current_user.hashed_password):
            raise HTTPException(status_code=400, detail="현재 비밀번호가 올바르지 않습니다.")

    current_user.hashed_password = hash_password(req.new_password)
    current_user.must_change_password = False
    db.commit()
    cache_delete(f"user_active:{current_user.username}")
    logger.info(f"[인증] 비밀번호 변경: {current_user.username}")
    return {"message": "비밀번호가 변경되었습니다."}


# ── 관리자 전용: 사용자 관리 ──

@router.get("/users", response_model=list[UserResponse])
def list_users(
    current_user: User = Depends(require_admin),
    db: Session = Depends(get_db),
):
    """전체 사용자 목록 (관리자 전용)"""
    return db.query(User).order_by(User.id).all()


@router.post("/users", response_model=UserResponse, status_code=201)
def create_user(
    req: UserCreate,
    current_user: User = Depends(require_admin),
    db: Session = Depends(get_db),
):
    """사용자 생성 (관리자 전용)"""
    if db.query(User).filter(User.username == req.username).first():
        raise HTTPException(status_code=400, detail="이미 존재하는 아이디입니다.")

    user = User(
        username=req.username,
        hashed_password=hash_password(req.password),
        display_name=req.display_name,
        role=req.role,
    )
    db.add(user)
    db.flush()
    audit_log(db, "user", user.id, user.username, "create",
              f"사용자 생성 (역할: {user.role})", username=current_user.username)
    db.commit()
    db.refresh(user)
    logger.info(f"[인증] 사용자 생성: {user.username} by {current_user.username}")
    return user


@router.put("/users/{user_id}", response_model=UserResponse)
def update_user(
    user_id: int,
    req: UserUpdate,
    current_user: User = Depends(require_admin),
    db: Session = Depends(get_db),
):
    """사용자 정보 수정 (관리자 전용)"""
    user = db.get(User, user_id)
    if not user:
        raise HTTPException(status_code=404, detail="사용자를 찾을 수 없습니다.")

    changes = []
    if req.display_name is not None:
        user.display_name = req.display_name
        changes.append(f"이름: {req.display_name}")
    if req.role is not None:
        user.role = req.role
        changes.append(f"역할: {req.role}")
    if req.is_active is not None:
        user.is_active = req.is_active
        changes.append(f"활성: {req.is_active}")

    if changes:
        audit_log(db, "user", user.id, user.username, "update",
                  ", ".join(changes), username=current_user.username)
    db.commit()
    db.refresh(user)

    # 역할/활성 변경 시 캐시 즉시 무효화
    if req.role is not None or req.is_active is not None:
        cache_delete(f"user_active:{user.username}")

    return user


@router.put("/users/{user_id}/reset-password")
def reset_user_password(
    user_id: int,
    req: AdminPasswordReset,
    current_user: User = Depends(require_admin),
    db: Session = Depends(get_db),
):
    """사용자 비밀번호 초기화 (관리자 전용)"""
    user = db.get(User, user_id)
    if not user:
        raise HTTPException(status_code=404, detail="사용자를 찾을 수 없습니다.")

    user.hashed_password = hash_password(req.new_password)
    audit_log(db, "user", user.id, user.username, "password_reset",
              "비밀번호 초기화", username=current_user.username)
    db.commit()
    logger.info(f"[인증] 비밀번호 초기화: {user.username} by {current_user.username}")
    return {"message": f"{user.username}의 비밀번호가 초기화되었습니다."}
