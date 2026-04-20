"""
로스팅 프로파일 API
세션 CRUD, 온도 로그, 이벤트, 가입력→확정 처리
"""
import logging
from datetime import date as date_type
from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, Body, Depends, HTTPException, Query
from sqlalchemy import func
from sqlalchemy.orm import Session, joinedload

from auth import get_current_user
from database import get_db
from models import (
    BlendRecipe,
    DailyConsumption,
    GreenBean,
    Operator,
    ProductionLog,
    RecipeItem,
    Roaster,
    RoastingPlan,
    RoastingSession,
    SessionEvent,
    SessionHeatSlot,
    SessionLog,
    User,
)
from routers.weather import fetch_weather_sync
from schemas.roasting import (
    HeatSlotUpsert,
    OperatorResponse,
    SessionCreate,
    SessionEventCreate,
    SessionEventUpdate,
    SessionLogCreate,
    SessionUpdate,
)
from stock_calc import calc_cumulative_stock
from utils import check_closing_lock

logger = logging.getLogger("roastlab")
router = APIRouter()

KST = timezone(timedelta(hours=9))


# ── 담당자 자동완성 ──

@router.get("/operators", response_model=list[OperatorResponse], summary="담당자 목록")
def list_operators(db: Session = Depends(get_db)):
    return db.query(Operator).order_by(Operator.name).all()


@router.delete("/operators/{operator_id}", summary="담당자 삭제")
def delete_operator(operator_id: int, db: Session = Depends(get_db)):
    op = db.query(Operator).filter(Operator.id == operator_id).first()
    if not op:
        raise HTTPException(404, "담당자를 찾을 수 없습니다")
    # 사용 중인 세션이 있으면 삭제 불가
    used = db.query(RoastingSession).filter(RoastingSession.operator_id == op.id).first()
    if used:
        raise HTTPException(400, "로스팅 기록이 있는 담당자는 삭제할 수 없습니다")
    db.delete(op)
    db.commit()
    return {"ok": True}


def _get_or_create_operator(name: str, db: Session) -> Operator:
    """이름으로 담당자 조회, 없으면 생성"""
    op = db.query(Operator).filter(Operator.name == name.strip()).first()
    if not op:
        op = Operator(name=name.strip())
        db.add(op)
        db.flush()
    return op


def _is_admin(user: User) -> bool:
    return user.role == "admin"


def _session_scope(user: User):
    """세션 쿼리용 사용자 스코프 필터 리스트.
    admin은 전체 조회 가능(감독자 역할), 일반 사용자는 본인 소유만."""
    if _is_admin(user):
        return []
    return [RoastingSession.user_id == user.id]


def _plan_scope(user: User):
    """계획 쿼리용 사용자 스코프 필터 리스트."""
    if _is_admin(user):
        return []
    return [RoastingPlan.user_id == user.id]


def _get_owned_session(session_id: int, user: User, db: Session) -> RoastingSession:
    """세션 접근 권한 체크. admin은 전체, 일반 사용자는 본인 소유만.
    없거나 권한 없으면 404."""
    filters = [RoastingSession.id == session_id, *_session_scope(user)]
    session = db.query(RoastingSession).filter(*filters).first()
    if not session:
        raise HTTPException(404, "세션을 찾을 수 없습니다")
    return session


# ── 세션 CRUD ──

@router.get("/sessions", summary="세션 목록")
def list_sessions(
    date_from: date_type = Query(None),
    date_to: date_type = Query(None),
    roaster_id: int = Query(None),
    confirmed: bool = Query(None),
    limit: int = Query(20, ge=1, le=100),
    offset: int = Query(0, ge=0),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    filters = list(_session_scope(current_user))
    if date_from:
        filters.append(RoastingSession.date >= date_from)
    if date_to:
        filters.append(RoastingSession.date <= date_to)
    if roaster_id:
        filters.append(RoastingSession.roaster_id == roaster_id)
    if confirmed is not None:
        filters.append(RoastingSession.is_confirmed == confirmed)

    total = db.query(func.count(RoastingSession.id)).filter(*filters).scalar() or 0

    page_sessions = (
        db.query(RoastingSession)
        .options(
            joinedload(RoastingSession.operator),
            joinedload(RoastingSession.roaster),
            joinedload(RoastingSession.recipe),
            joinedload(RoastingSession.events),
        )
        .filter(*filters)
        .order_by(
            RoastingSession.date.desc(),
            RoastingSession.started_at.asc(),
        )
        .offset(offset)
        .limit(limit)
        .all()
    )

    batch_map: dict[int, int] = {}
    page_ids = [s.id for s in page_sessions]
    if page_ids:
        # 배치 번호 랭킹: admin은 전체, 일반 사용자는 본인 소유 범위 내에서만 번호 매김
        ranked_q = db.query(
            RoastingSession.id.label("sid"),
            func.row_number()
            .over(
                partition_by=[RoastingSession.date, RoastingSession.roaster_id],
                order_by=RoastingSession.started_at.asc(),
            )
            .label("batch_number"),
        )
        if not _is_admin(current_user):
            ranked_q = ranked_q.filter(RoastingSession.user_id == current_user.id)
        ranked = ranked_q.cte("ranked_sessions")
        batch_rows = (
            db.query(ranked.c.sid, ranked.c.batch_number)
            .filter(ranked.c.sid.in_(page_ids))
            .all()
        )
        batch_map = {row.sid: row.batch_number for row in batch_rows}

    items = [
        _session_to_list(s, batch_number=batch_map.get(s.id)) for s in page_sessions
    ]
    return {"items": items, "total": total}


@router.post("/sessions", summary="세션 생성")
def create_session(
    data: SessionCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    roaster = db.query(Roaster).filter(Roaster.id == data.roaster_id).first()
    if not roaster:
        raise HTTPException(404, "로스터기를 찾을 수 없습니다")
    recipe = db.query(BlendRecipe).filter(BlendRecipe.id == data.recipe_id).first()
    if not recipe:
        raise HTTPException(404, "블렌딩을 찾을 수 없습니다")
    if recipe.roaster_id and recipe.roaster_id != data.roaster_id:
        raise HTTPException(400, f"'{recipe.name}'은(는) 선택한 로스터기에 배정된 블렌딩이 아닙니다")

    operator = _get_or_create_operator(data.operator_name, db)
    now = datetime.now(KST)

    # 외부 온습도 (캐시 우선, 없으면 API 직접 호출)
    weather = fetch_weather_sync()
    w_temp = weather.get("temp")
    w_humidity = weather.get("humidity")

    session = RoastingSession(
        date=now.date(),
        operator_id=operator.id,
        roaster_id=data.roaster_id,
        recipe_id=data.recipe_id,
        user_id=current_user.id,
        damper=data.damper,
        drum=data.drum,
        blower=data.blower,
        input_temp=data.input_temp,
        start_heat=data.start_heat,
        bbp=data.bbp,
        dc=data.dc,
        weather_temp=w_temp,
        weather_humidity=w_humidity,
        in_weight=data.in_weight,
        timer_offset_seconds=data.timer_offset_seconds,
        memo=data.memo,
        started_at=now,
    )
    db.add(session)
    db.commit()
    db.refresh(session)
    logger.info(f"[로스팅] 세션 생성 #{session.id} - {recipe.name} by {operator.name}")
    return {"id": session.id, "message": "세션 생성 완료"}


@router.get("/sessions/{session_id}", summary="세션 상세")
def get_session(
    session_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    session = db.query(RoastingSession).options(
        joinedload(RoastingSession.operator),
        joinedload(RoastingSession.roaster),
        joinedload(RoastingSession.recipe),
        joinedload(RoastingSession.logs),
        joinedload(RoastingSession.events),
        joinedload(RoastingSession.heat_slots),
    ).filter(
        RoastingSession.id == session_id,
        *_session_scope(current_user),
    ).first()
    if not session:
        raise HTTPException(404, "세션을 찾을 수 없습니다")
    return _session_to_detail(session)


@router.patch("/sessions/{session_id}", summary="세션 수정")
def update_session(
    session_id: int,
    data: SessionUpdate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    session = _get_owned_session(session_id, current_user, db)
    if data.memo is not None:
        session.memo = data.memo
    if data.timer_offset_seconds is not None:
        session.timer_offset_seconds = data.timer_offset_seconds
    db.commit()
    return {"message": "수정 완료"}


@router.delete("/sessions/{session_id}", summary="세션 삭제")
def delete_session(
    session_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    session = _get_owned_session(session_id, current_user, db)
    if session.is_confirmed:
        raise HTTPException(400, "확정된 세션은 삭제할 수 없습니다. 생산입력에서 관리하세요.")

    # END 이벤트가 기록된 세션이면 계획 완료 카운트 감소
    has_end = db.query(SessionEvent).filter(
        SessionEvent.session_id == session_id,
        SessionEvent.event_type == "END",
    ).first()
    if has_end:
        # 플랜 매칭은 세션 소유자 기준 (admin이 남의 세션 삭제해도 원 소유자의 플랜을 감소시켜야 함)
        plan = db.query(RoastingPlan).filter(
            RoastingPlan.date == session.date,
            RoastingPlan.roaster_id == session.roaster_id,
            RoastingPlan.recipe_id == session.recipe_id,
            RoastingPlan.user_id == session.user_id,
        ).first()
        if plan and plan.completed_count > 0:
            plan.completed_count -= 1

    db.delete(session)
    db.commit()
    logger.info(f"[로스팅] 세션 삭제 #{session_id}")
    return {"message": "삭제 완료"}


# ── 온도 로그 ──

@router.post("/sessions/{session_id}/logs", summary="온도 로그 기록")
def record_log(
    session_id: int,
    data: SessionLogCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    _get_owned_session(session_id, current_user, db)

    # RoR 계산: 이전 로그와의 온도 차이
    ror = None
    if data.temp is not None:
        prev_log = db.query(SessionLog).filter(
            SessionLog.session_id == session_id,
            SessionLog.elapsed_seconds < data.elapsed_seconds,
            SessionLog.temp.isnot(None),
        ).order_by(SessionLog.elapsed_seconds.desc()).first()
        if prev_log and prev_log.temp is not None:
            time_diff = (data.elapsed_seconds - prev_log.elapsed_seconds) / 60
            if time_diff > 0:
                ror = round((data.temp - prev_log.temp) / time_diff, 1)

    # Upsert (with retry for race condition)
    existing = db.query(SessionLog).filter(
        SessionLog.session_id == session_id,
        SessionLog.elapsed_seconds == data.elapsed_seconds,
    ).first()
    if existing:
        existing.temp = data.temp
        existing.ror = ror
        existing.heat_input = data.heat_input
    else:
        try:
            log = SessionLog(
                session_id=session_id,
                elapsed_seconds=data.elapsed_seconds,
                temp=data.temp,
                ror=ror,
                heat_input=data.heat_input,
            )
            db.add(log)
            db.flush()
        except Exception:
            db.rollback()
            existing = db.query(SessionLog).filter(
                SessionLog.session_id == session_id,
                SessionLog.elapsed_seconds == data.elapsed_seconds,
            ).first()
            if existing:
                existing.temp = data.temp
                existing.ror = ror
                existing.heat_input = data.heat_input
    db.commit()
    return {"elapsed_seconds": data.elapsed_seconds, "temp": data.temp, "ror": ror}


# ── 이벤트 ──

@router.post("/sessions/{session_id}/events", summary="이벤트 기록")
def record_event(
    session_id: int,
    data: SessionEventCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    session = _get_owned_session(session_id, current_user, db)

    event = SessionEvent(
        session_id=session_id,
        event_type=data.event_type,
        elapsed_seconds=data.elapsed_seconds,
        temp=data.temp,
        value=data.value,
        memo=data.memo,
    )
    db.add(event)

    # END 이벤트 시: 세션 종료 처리
    if data.event_type == "END":
        already_ended = session.ended_at is not None
        now = datetime.now(KST)
        session.ended_at = now

        # develop_time 계산
        first_crack = db.query(SessionEvent).filter(
            SessionEvent.session_id == session_id,
            SessionEvent.event_type == "FIRST_CRACK",
        ).first()
        if first_crack:
            session.develop_time = data.elapsed_seconds - first_crack.elapsed_seconds

        # 생산 계획 완료 카운트 증가 (최초 종료 시에만, 중복 방지)
        # 플랜 매칭은 세션 소유자 기준
        if not already_ended:
            plan = db.query(RoastingPlan).filter(
                RoastingPlan.date == session.date,
                RoastingPlan.roaster_id == session.roaster_id,
                RoastingPlan.recipe_id == session.recipe_id,
                RoastingPlan.user_id == session.user_id,
            ).first()
            if plan and plan.completed_count < plan.batch_count:
                plan.completed_count += 1

    db.commit()
    logger.info(f"[로스팅] 이벤트 #{session_id} {data.event_type} at {data.elapsed_seconds}s")
    return {"id": event.id, "message": f"{data.event_type} 이벤트 기록 완료"}


@router.patch("/events/{event_id}", summary="이벤트 수정")
def update_event(
    event_id: int,
    data: SessionEventUpdate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    event = db.query(SessionEvent).filter(SessionEvent.id == event_id).first()
    if not event:
        raise HTTPException(404, "이벤트를 찾을 수 없습니다")
    session = _get_owned_session(event.session_id, current_user, db)
    if session.is_confirmed:
        raise HTTPException(400, "확정된 세션의 이벤트는 수정할 수 없습니다")

    if data.elapsed_seconds is not None:
        event.elapsed_seconds = data.elapsed_seconds
    if data.temp is not None:
        event.temp = data.temp
    if data.value is not None:
        event.value = data.value

    # FIRST_CRACK 또는 END 수정 시 develop_time 재계산
    if event.event_type in ("FIRST_CRACK", "END"):
        crack_evt = db.query(SessionEvent).filter(
            SessionEvent.session_id == session.id,
            SessionEvent.event_type == "FIRST_CRACK",
        ).first()
        end_evt = db.query(SessionEvent).filter(
            SessionEvent.session_id == session.id,
            SessionEvent.event_type == "END",
        ).first()
        if crack_evt and end_evt:
            session.develop_time = end_evt.elapsed_seconds - crack_evt.elapsed_seconds
        else:
            session.develop_time = None

    db.commit()
    logger.info(f"[로스팅] 이벤트 수정 #{event_id}")
    return {"message": "이벤트 수정 완료"}


@router.delete("/events/{event_id}", summary="이벤트 삭제")
def delete_event(
    event_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    event = db.query(SessionEvent).filter(SessionEvent.id == event_id).first()
    if not event:
        raise HTTPException(404, "이벤트를 찾을 수 없습니다")
    session = _get_owned_session(event.session_id, current_user, db)
    if session.is_confirmed:
        raise HTTPException(400, "확정된 세션의 이벤트는 삭제할 수 없습니다")
    if event.event_type == "END":
        raise HTTPException(400, "종료 이벤트는 삭제할 수 없습니다")

    # FIRST_CRACK 삭제 시 develop_time 초기화
    if event.event_type == "FIRST_CRACK":
        session.develop_time = None

    db.delete(event)
    db.commit()
    logger.info(f"[로스팅] 이벤트 삭제 #{event_id}")
    return {"message": "이벤트 삭제 완료"}


# ── 가입력 확정 → ProductionLog 생성 ──

@router.post("/sessions/{session_id}/confirm", summary="가입력 확정")
def confirm_session(
    session_id: int,
    force: bool = Query(False, description="재고 부족 시 강제 확정"),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    session = db.query(RoastingSession).options(
        joinedload(RoastingSession.recipe),
    ).filter(
        RoastingSession.id == session_id,
        *_session_scope(current_user),
    ).first()
    if not session:
        raise HTTPException(404, "세션을 찾을 수 없습니다")
    if session.is_confirmed:
        raise HTTPException(400, "이미 확정된 세션입니다")
    if not session.ended_at:
        raise HTTPException(400, "종료되지 않은 세션은 확정할 수 없습니다")

    # 월 마감 체크
    check_closing_lock(db, session.date)

    recipe = session.recipe
    if not recipe:
        raise HTTPException(400, "블렌딩 정보를 찾을 수 없습니다")

    # 재고 부족 체크
    items = db.query(RecipeItem).filter(RecipeItem.recipe_id == session.recipe_id).all()
    roaster = db.query(Roaster).filter(Roaster.id == session.roaster_id).first()
    batch_weight = roaster.batch_weight_kg if roaster else 0

    if not force:
        shortages = []
        for item in items:
            need_kg = round(batch_weight * item.ratio_pct / 100, 2)
            bean = db.query(GreenBean).filter(GreenBean.id == item.green_bean_id).first()
            current_stock = round(calc_cumulative_stock(db, item.green_bean_id), 2)
            if need_kg > current_stock:
                shortages.append({
                    "bean_name": bean.name if bean else f"ID:{item.green_bean_id}",
                    "current_stock": current_stock,
                    "need_kg": need_kg,
                    "shortage": round(need_kg - current_stock, 2),
                })
        if shortages:
            raise HTTPException(
                status_code=422,
                detail={
                    "message": "재고가 부족한 생두가 있습니다. 강제 진행하려면 확인을 눌러주세요.",
                    "shortages": shortages,
                }
            )

    # ProductionLog 생성 (1배치)
    prod_log = ProductionLog(
        production_date=session.date,
        recipe_id=session.recipe_id,
        batch_count=1,
    )
    db.add(prod_log)
    db.flush()

    # DailyConsumption 생성 (레시피 아이템 기반)
    for item in items:
        qty = round(batch_weight * item.ratio_pct / 100, 4)
        consumption = DailyConsumption(
            production_log_id=prod_log.id,
            green_bean_id=item.green_bean_id,
            quantity_kg=qty,
            ratio_pct=item.ratio_pct,
        )
        db.add(consumption)

    session.is_confirmed = True

    db.commit()
    logger.info(f"[로스팅] 세션 확정 #{session_id} → ProductionLog #{prod_log.id}")
    return {"message": "확정 완료", "production_log_id": prod_log.id}


# ── 직전 배치 조회 (같은 로스터기) ──

@router.get("/sessions/{session_id}/previous-logs", summary="직전 배치 온도 로그")
def get_previous_session_logs(
    session_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    session = _get_owned_session(session_id, current_user, db)

    # 직전 배치는 세션 소유자 본인 것만 (admin이 남의 세션을 볼 때도 그 사용자의 직전 배치를 보여줌)
    prev_session = db.query(RoastingSession).filter(
        RoastingSession.roaster_id == session.roaster_id,
        RoastingSession.date == session.date,
        RoastingSession.id < session.id,
        RoastingSession.ended_at.isnot(None),
        RoastingSession.user_id == session.user_id,
    ).order_by(RoastingSession.id.desc()).first()

    if not prev_session:
        return {"previous_session_id": None, "logs": [], "events": []}

    logs = db.query(SessionLog).filter(
        SessionLog.session_id == prev_session.id,
    ).order_by(SessionLog.elapsed_seconds).all()

    events = db.query(SessionEvent).filter(
        SessionEvent.session_id == prev_session.id,
    ).order_by(SessionEvent.elapsed_seconds).all()

    return {
        "previous_session_id": prev_session.id,
        "recipe_name": prev_session.recipe.name if prev_session.recipe else "",
        "logs": [{"elapsed_seconds": l.elapsed_seconds, "temp": l.temp, "ror": l.ror} for l in logs],
        "events": [{"event_type": e.event_type, "elapsed_seconds": e.elapsed_seconds, "temp": e.temp, "value": e.value} for e in events],
    }


# ── 생산 계획 (당일) ──

@router.get("/plans", summary="당일 생산 계획 조회")
def get_plans(
    plan_date: date_type = Query(None),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    d = plan_date or datetime.now(KST).date()
    # 지난 날짜 계획 자동 삭제 (admin은 전체, 일반 사용자는 본인 소유만, 오늘 기준)
    today = datetime.now(KST).date()
    db.query(RoastingPlan).filter(
        RoastingPlan.date < today,
        *_plan_scope(current_user),
    ).delete(synchronize_session=False)
    db.commit()
    plans = db.query(RoastingPlan).options(
        joinedload(RoastingPlan.roaster),
        joinedload(RoastingPlan.recipe),
    ).filter(
        RoastingPlan.date == d,
        *_plan_scope(current_user),
    ).order_by(RoastingPlan.sort_order, RoastingPlan.id).all()
    return [{
        "id": p.id,
        "date": str(p.date),
        "roaster_id": p.roaster_id,
        "roaster_name": p.roaster.name if p.roaster else "",
        "recipe_id": p.recipe_id,
        "recipe_name": p.recipe.name if p.recipe else "",
        "batch_count": p.batch_count,
        "completed_count": p.completed_count,
    } for p in plans]


@router.post("/plans", summary="생산 계획 추가")
def add_plan(
    roaster_id: int = Query(...),
    recipe_id: int = Query(...),
    batch_count: int = Query(..., ge=1),
    plan_date: date_type = Query(None),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    d = plan_date or datetime.now(KST).date()
    existing = db.query(RoastingPlan).filter(
        RoastingPlan.date == d,
        RoastingPlan.roaster_id == roaster_id,
        RoastingPlan.recipe_id == recipe_id,
        RoastingPlan.user_id == current_user.id,
    ).first()
    if existing:
        existing.batch_count = batch_count
        db.commit()
        return {"id": existing.id, "message": "계획 업데이트"}
    # 새 계획은 내 당일 계획 맨 끝에 배치
    max_order = db.query(func.max(RoastingPlan.sort_order)).filter(
        RoastingPlan.date == d,
        RoastingPlan.user_id == current_user.id,
    ).scalar()
    next_order = (max_order or 0) + 1
    plan = RoastingPlan(
        date=d,
        roaster_id=roaster_id,
        recipe_id=recipe_id,
        user_id=current_user.id,
        batch_count=batch_count,
        sort_order=next_order,
    )
    db.add(plan)
    db.commit()
    db.refresh(plan)
    return {"id": plan.id, "message": "계획 추가"}


@router.put("/plans/reorder", summary="생산 계획 순서 변경")
def reorder_plans(
    ids: list[int] = Body(..., embed=False),
    plan_date: date_type = Query(None),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """전달받은 ID 목록 순서대로 sort_order 재할당 (본인 소유만)."""
    d = plan_date or datetime.now(KST).date()
    plans = db.query(RoastingPlan).filter(
        RoastingPlan.date == d,
        RoastingPlan.id.in_(ids),
        *_plan_scope(current_user),
    ).all()
    plan_map = {p.id: p for p in plans}
    if len(plan_map) != len(ids):
        raise HTTPException(400, "존재하지 않는 계획이 포함되어 있습니다")
    for idx, pid in enumerate(ids, start=1):
        plan_map[pid].sort_order = idx
    db.commit()
    return {"message": "순서 변경 완료"}


@router.delete("/plans/{plan_id}", summary="생산 계획 삭제")
def delete_plan(
    plan_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    plan = db.query(RoastingPlan).filter(
        RoastingPlan.id == plan_id,
        *_plan_scope(current_user),
    ).first()
    if not plan:
        raise HTTPException(404, "계획을 찾을 수 없습니다")
    db.delete(plan)
    db.commit()
    return {"message": "삭제 완료"}


# ── 화력/온도 슬롯 CRUD ──

@router.put("/sessions/{session_id}/heat-slots/{slot_index}", summary="화력/온도 슬롯 업서트 또는 삭제")
def upsert_heat_slot(
    session_id: int,
    slot_index: int,
    data: HeatSlotUpsert,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    # 세션 소유자 확인
    _get_owned_session(session_id, current_user, db)
    if slot_index < 1:
        raise HTTPException(400, "slot_index는 1 이상이어야 합니다")

    existing = db.query(SessionHeatSlot).filter(
        SessionHeatSlot.session_id == session_id,
        SessionHeatSlot.slot_index == slot_index,
    ).first()

    # 둘 다 null이면 삭제
    if data.temp is None and data.heat is None:
        if existing:
            db.delete(existing)
            db.commit()
            return {"deleted": True, "slot_index": slot_index, "temp": None, "heat": None}
        return {"deleted": False, "slot_index": slot_index, "temp": None, "heat": None}

    # 업서트
    if existing:
        existing.temp = data.temp
        existing.heat = data.heat
    else:
        existing = SessionHeatSlot(
            session_id=session_id,
            slot_index=slot_index,
            temp=data.temp,
            heat=data.heat,
        )
        db.add(existing)
    db.commit()
    return {"deleted": False, "slot_index": slot_index, "temp": existing.temp, "heat": existing.heat}


@router.delete("/sessions/{session_id}/heat-slots/{slot_index}", summary="화력/온도 슬롯 삭제")
def delete_heat_slot(
    session_id: int,
    slot_index: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    _get_owned_session(session_id, current_user, db)
    existing = db.query(SessionHeatSlot).filter(
        SessionHeatSlot.session_id == session_id,
        SessionHeatSlot.slot_index == slot_index,
    ).first()
    if existing:
        db.delete(existing)
        db.commit()
        return {"deleted": True}
    return {"deleted": False}


# ── 로스팅 DB 초기화 ──

@router.delete("/reset", summary="로스팅 데이터 초기화")
def reset_roasting_data(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """본인 소유 로스팅 세션/계획과 하위 로그·이벤트·슬롯만 초기화.
    다른 사용자 데이터 및 공용 담당자(Operator) 목록은 유지."""
    my_session_ids = [
        row.id for row in db.query(RoastingSession.id)
        .filter(RoastingSession.user_id == current_user.id)
        .all()
    ]
    if my_session_ids:
        db.query(SessionHeatSlot).filter(SessionHeatSlot.session_id.in_(my_session_ids)).delete(synchronize_session=False)
        db.query(SessionEvent).filter(SessionEvent.session_id.in_(my_session_ids)).delete(synchronize_session=False)
        db.query(SessionLog).filter(SessionLog.session_id.in_(my_session_ids)).delete(synchronize_session=False)
        db.query(RoastingSession).filter(RoastingSession.id.in_(my_session_ids)).delete(synchronize_session=False)
    db.query(RoastingPlan).filter(RoastingPlan.user_id == current_user.id).delete(synchronize_session=False)
    db.commit()
    logger.info(f"[로스팅] 데이터 초기화 완료 (user={current_user.username})")
    return {"message": "로스팅 데이터가 초기화되었습니다"}


# ── 헬퍼 ──

def _session_to_list(s: RoastingSession, batch_number: int | None = None) -> dict:
    # 배출온도 / 가열시간: END 이벤트에서 추출
    end_temp = None
    end_elapsed_seconds = None
    if s.events:
        end_evt = next((e for e in s.events if e.event_type == "END"), None)
        if end_evt:
            end_temp = end_evt.temp
            end_elapsed_seconds = end_evt.elapsed_seconds
    return {
        "id": s.id,
        "date": str(s.date),
        "operator_name": s.operator.name if s.operator else "",
        "roaster_name": s.roaster.name if s.roaster else "",
        "recipe_name": s.recipe.name if s.recipe else "",
        "in_weight": s.in_weight,
        "input_temp": s.input_temp,
        "end_temp": end_temp,
        "started_at": s.started_at.isoformat() if s.started_at else None,
        "ended_at": s.ended_at.isoformat() if s.ended_at else None,
        "end_elapsed_seconds": end_elapsed_seconds,
        "develop_time": s.develop_time,
        "timer_offset_seconds": s.timer_offset_seconds or 0,
        "is_confirmed": s.is_confirmed,
        "memo": s.memo or "",
        "batch_number": batch_number,
    }


def _session_to_detail(s: RoastingSession) -> dict:
    d = _session_to_list(s)
    d.update({
        "damper": s.damper,
        "drum": s.drum,
        "blower": s.blower,
        "start_heat": s.start_heat,
        "bbp": s.bbp,
        "dc": s.dc,
        "weather_temp": s.weather_temp,
        "weather_humidity": s.weather_humidity,
        "timer_offset_seconds": s.timer_offset_seconds,
        "logs": sorted(
            [{"id": l.id, "elapsed_seconds": l.elapsed_seconds, "temp": l.temp, "ror": l.ror, "heat_input": l.heat_input} for l in s.logs],
            key=lambda x: x["elapsed_seconds"],
        ),
        "events": sorted(
            [{"id": e.id, "event_type": e.event_type, "elapsed_seconds": e.elapsed_seconds, "temp": e.temp, "value": e.value, "memo": e.memo or ""} for e in s.events],
            key=lambda x: x["elapsed_seconds"],
        ),
        "heat_slots": sorted(
            [{"slot_index": hs.slot_index, "temp": hs.temp, "heat": hs.heat} for hs in s.heat_slots],
            key=lambda x: x["slot_index"],
        ),
    })
    return d
