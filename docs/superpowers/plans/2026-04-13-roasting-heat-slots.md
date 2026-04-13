# 로스팅 이벤트 카드 개편 (화력/온도 슬롯) 구현 계획

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** HEAT_CHANGE 이벤트 개념을 폐기하고, 로스팅 탭의 이벤트 기록 카드에 화력/온도 슬롯 입력 UI를 도입한다.

**Architecture:** 새 `session_heat_slots` 테이블(세션 1:N, 순번·온도·화력)을 추가하고, 자동 저장(PUT 업서트/삭제) API를 제공한다. 프론트는 이벤트 카드 좌측에 슬롯 테이블, 우측에 기존 이벤트 로그를 배치한다. HEAT_CHANGE 관련 UI/모달/함수/백엔드 검증을 모두 제거하되, 과거 DB 데이터는 손대지 않고 라이브 화면에서만 필터링한다.

**Tech Stack:** FastAPI + SQLAlchemy + SQLite / Vanilla JS + HTML / pydantic v2

**Spec:** `docs/superpowers/specs/2026-04-13-roasting-heat-slots-design.md`

---

## File Structure

**신규 파일**: 없음 (스키마 클래스만 기존 파일에 추가)

**수정 파일**:
- `models.py` — `SessionHeatSlot` 모델 + `RoastingSession.heat_slots` 릴레이션
- `main.py` — `_ensure_columns()`에 `session_heat_slots` 생성 블록
- `schemas/roasting.py` — `HeatSlotUpsert`, `HeatSlotResponse`, `SessionDetailResponse.heat_slots`, `SessionEventCreate.event_type` 정규식 수정
- `routers/roasting.py` — PUT/DELETE heat-slots 엔드포인트, `_session_to_detail`에 `heat_slots` 포함
- `static/index.html` — 이벤트 카드 레이아웃 변경, 화력변경 버튼/모달 제거, 슬롯 테이블 DOM 추가
- `static/roasting.js` — 슬롯 렌더/저장/추가/삭제 로직, HEAT_CHANGE 관련 함수 제거, `_refreshEventLog` 필터링
- `static/roasting-records.js` — 기록 상세 카드에 화력/온도 입력 블록 렌더

---

## Task 1: 새 DB 모델 추가 (SessionHeatSlot)

**Files:**
- Modify: `models.py` (라인 ~493 `SessionEvent` 클래스 뒤)
- Modify: `models.py` 라인 459 근처 (RoastingSession 릴레이션)

- [ ] **Step 1: `SessionHeatSlot` 클래스 추가**

`models.py` 의 `SessionEvent` 클래스 바로 뒤에 추가:

```python
class SessionHeatSlot(Base):
    """로스팅 화력/온도 슬롯 (시간 개념 없는 수동 기록)"""
    __tablename__ = "session_heat_slots"

    id = Column(Integer, primary_key=True, index=True)
    session_id = Column(Integer, ForeignKey("roasting_sessions.id", ondelete="CASCADE"), nullable=False, index=True)
    slot_index = Column(Integer, nullable=False)
    temp = Column(Float, nullable=True)
    heat = Column(Float, nullable=True)

    session = relationship("RoastingSession", back_populates="heat_slots")

    __table_args__ = (
        UniqueConstraint('session_id', 'slot_index', name='uq_session_heat_slot'),
    )
```

- [ ] **Step 2: `RoastingSession`에 릴레이션 추가**

`models.py` 라인 459의 `events = relationship(...)` 바로 아래에 추가:

```python
    heat_slots = relationship("SessionHeatSlot", back_populates="session", cascade="all, delete-orphan")
```

- [ ] **Step 3: import 추가 확인**

`models.py` 상단 import에 `UniqueConstraint` 가 이미 있는지 확인 (SessionLog에서 사용 중이므로 이미 있을 것). 없으면 `from sqlalchemy import ..., UniqueConstraint` 추가.

- [ ] **Step 4: syntax 검증**

Run: `python -c "import ast; ast.parse(open('models.py', encoding='utf-8').read()); print('OK')"`
Expected: `OK`

- [ ] **Step 5: 커밋**

```bash
git add models.py
git commit -m "feat: SessionHeatSlot 모델 추가"
```

---

## Task 2: 마이그레이션 블록 (_ensure_columns)

**Files:**
- Modify: `main.py` (라인 ~66, `users.must_change_password` 블록 뒤)

- [ ] **Step 1: `session_heat_slots` 테이블 생성 블록 추가**

`main.py`의 `_ensure_columns()` 함수 내 `roasting_sessions.weather_temp / weather_humidity` 블록 뒤(라인 86 근처)에 추가:

```python
    # session_heat_slots 테이블 생성 (신규)
    cursor.execute("SELECT name FROM sqlite_master WHERE type='table' AND name='session_heat_slots'")
    if not cursor.fetchone():
        cursor.execute("""
            CREATE TABLE session_heat_slots (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                session_id INTEGER NOT NULL,
                slot_index INTEGER NOT NULL,
                temp REAL,
                heat REAL,
                UNIQUE(session_id, slot_index),
                FOREIGN KEY(session_id) REFERENCES roasting_sessions(id) ON DELETE CASCADE
            )
        """)
        cursor.execute("CREATE INDEX idx_session_heat_slots_session_id ON session_heat_slots(session_id)")
        conn.commit()
```

- [ ] **Step 2: 앱 기동 테스트 (마이그레이션 실행 확인)**

Run:
```bash
python -c "import main; print('migration OK')"
```
Expected: `migration OK` (그리고 실제 DB에 `session_heat_slots` 테이블 생성됨)

- [ ] **Step 3: 테이블 존재 확인**

Run:
```bash
python -c "
import sqlite3
conn = sqlite3.connect('roastlab.db')
cursor = conn.cursor()
cursor.execute(\"SELECT name FROM sqlite_master WHERE type='table' AND name='session_heat_slots'\")
print(cursor.fetchone())
cursor.execute('PRAGMA table_info(session_heat_slots)')
for row in cursor.fetchall():
    print(row)
conn.close()
"
```
Expected: `('session_heat_slots',)` 다음에 컬럼 목록 4개 (id, session_id, slot_index, temp, heat)

- [ ] **Step 4: 커밋**

```bash
git add main.py roastlab.db
git commit -m "feat: session_heat_slots 마이그레이션 추가"
```

---

## Task 3: 스키마 업데이트 (pydantic)

**Files:**
- Modify: `schemas/roasting.py` (라인 45 `SessionEventCreate`, 라인 82 `SessionListResponse`, 라인 100 `SessionDetailResponse`)

- [ ] **Step 1: `HeatSlotUpsert`, `HeatSlotResponse` 클래스 추가**

`schemas/roasting.py` 의 `SessionLogResponse` 클래스(라인 71~79) 바로 뒤에 추가:

```python
class HeatSlotUpsert(BaseModel):
    temp: Optional[float] = None
    heat: Optional[float] = None


class HeatSlotResponse(BaseModel):
    slot_index: int
    temp: Optional[float]
    heat: Optional[float]

    class Config:
        from_attributes = True
```

- [ ] **Step 2: `SessionDetailResponse`에 `heat_slots` 필드 추가**

`schemas/roasting.py` 의 `SessionDetailResponse` 클래스 끝(라인 108 `events: List[SessionEventResponse] = []` 다음 줄)에 추가:

```python
    heat_slots: List[HeatSlotResponse] = []
```

- [ ] **Step 3: `SessionEventCreate.event_type` 정규식에서 HEAT_CHANGE 제거**

`schemas/roasting.py` 라인 46 변경:

Before:
```python
    event_type: str = Field(..., pattern="^(TP|HEAT_CHANGE|FIRST_CRACK|END)$")
```

After:
```python
    event_type: str = Field(..., pattern="^(TP|FIRST_CRACK|END)$")
```

- [ ] **Step 4: syntax 검증 및 import 체크**

Run:
```bash
python -c "from schemas.roasting import HeatSlotUpsert, HeatSlotResponse, SessionDetailResponse, SessionEventCreate; print('OK')"
```
Expected: `OK`

- [ ] **Step 5: HEAT_CHANGE 검증 거부 확인**

Run:
```bash
python -c "
from schemas.roasting import SessionEventCreate
try:
    SessionEventCreate(event_type='HEAT_CHANGE', elapsed_seconds=100, temp=180, value=70)
    print('FAIL: should have raised')
except Exception as e:
    print('OK: rejected HEAT_CHANGE')
try:
    SessionEventCreate(event_type='TP', elapsed_seconds=100, temp=180)
    print('OK: TP accepted')
except Exception as e:
    print(f'FAIL: {e}')
"
```
Expected:
```
OK: rejected HEAT_CHANGE
OK: TP accepted
```

- [ ] **Step 6: 커밋**

```bash
git add schemas/roasting.py
git commit -m "feat: HeatSlot 스키마 추가 및 HEAT_CHANGE 검증 제거"
```

---

## Task 4: 백엔드 `_session_to_detail`에 `heat_slots` 포함

**Files:**
- Modify: `routers/roasting.py` (라인 619~640 `_session_to_detail` 함수)

- [ ] **Step 1: `_session_to_detail`에 `heat_slots` 필드 추가**

`routers/roasting.py` 라인 635의 `"events": sorted(...)` 블록 뒤, 딕셔너리 `.update(...)` 안에 추가:

```python
        "heat_slots": sorted(
            [{"slot_index": hs.slot_index, "temp": hs.temp, "heat": hs.heat} for hs in s.heat_slots],
            key=lambda x: x["slot_index"],
        ),
```

최종 형태:
```python
def _session_to_detail(s: RoastingSession) -> dict:
    d = _session_to_list(s)
    d.update({
        "damper": s.damper,
        ...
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
```

- [ ] **Step 2: 기존 세션 상세 조회로 smoke test**

Run:
```bash
python -c "
from database import SessionLocal
from routers.roasting import _session_to_detail
from models import RoastingSession
db = SessionLocal()
try:
    s = db.query(RoastingSession).first()
    if s is None:
        print('no session in DB, skipping')
    else:
        d = _session_to_detail(s)
        print('heat_slots:', d.get('heat_slots'))
        print('OK')
finally:
    db.close()
"
```
Expected: `heat_slots: []` (기존 세션에 슬롯이 없으므로 빈 배열) 또는 `no session in DB, skipping`

- [ ] **Step 3: 커밋**

```bash
git add routers/roasting.py
git commit -m "feat: 세션 상세 응답에 heat_slots 포함"
```

---

## Task 5: PUT /heat-slots/{slot_index} 엔드포인트

**Files:**
- Modify: `routers/roasting.py` (라인 ~100, `list_sessions` 엔드포인트 근처 또는 `/reset` 엔드포인트 바로 앞)
- Modify: `routers/roasting.py` import 블록 (상단)

- [ ] **Step 1: import 업데이트**

`routers/roasting.py` 상단 import 블록에서 다음이 포함되는지 확인:
- `SessionHeatSlot` 이 `from models import (...)` 에 있는지
- `HeatSlotUpsert` 가 `from schemas.roasting import (...)` 에 있는지

없으면 추가:

```python
from models import (
    ...
    SessionHeatSlot,
)
from schemas.roasting import (
    ...
    HeatSlotUpsert,
)
```

- [ ] **Step 2: PUT 엔드포인트 추가**

`routers/roasting.py` 의 `@router.delete("/reset", ...)` (라인 579) 바로 앞에 새 섹션과 함께 추가:

```python
# ── 화력/온도 슬롯 CRUD ──

@router.put("/sessions/{session_id}/heat-slots/{slot_index}", summary="화력/온도 슬롯 업서트 또는 삭제")
def upsert_heat_slot(
    session_id: int,
    slot_index: int,
    data: HeatSlotUpsert,
    db: Session = Depends(get_db),
):
    # 세션 존재 확인
    session = db.query(RoastingSession).filter(RoastingSession.id == session_id).first()
    if not session:
        raise HTTPException(404, "세션을 찾을 수 없습니다")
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
```

- [ ] **Step 3: smoke test — 업서트 경로**

Run:
```bash
python -c "
from database import SessionLocal
from routers.roasting import upsert_heat_slot
from schemas.roasting import HeatSlotUpsert
from models import RoastingSession, SessionHeatSlot
db = SessionLocal()
try:
    s = db.query(RoastingSession).first()
    if s is None:
        print('no session, skipping')
    else:
        # 1. 업서트 (insert)
        r = upsert_heat_slot(session_id=s.id, slot_index=99, data=HeatSlotUpsert(temp=180.5, heat=70), db=db)
        print('insert:', r)
        # 2. 업서트 (update)
        r = upsert_heat_slot(session_id=s.id, slot_index=99, data=HeatSlotUpsert(temp=185, heat=65), db=db)
        print('update:', r)
        # 3. 삭제 (null/null)
        r = upsert_heat_slot(session_id=s.id, slot_index=99, data=HeatSlotUpsert(temp=None, heat=None), db=db)
        print('delete:', r)
        # 4. 정리 확인
        left = db.query(SessionHeatSlot).filter(SessionHeatSlot.session_id == s.id, SessionHeatSlot.slot_index == 99).first()
        print('after delete exists?', left is not None)
finally:
    db.close()
"
```
Expected:
```
insert: {'deleted': False, 'slot_index': 99, 'temp': 180.5, 'heat': 70.0}
update: {'deleted': False, 'slot_index': 99, 'temp': 185.0, 'heat': 65.0}
delete: {'deleted': True, 'slot_index': 99, 'temp': None, 'heat': None}
after delete exists? False
```

- [ ] **Step 4: 커밋**

```bash
git add routers/roasting.py
git commit -m "feat: PUT /heat-slots/{slot_index} 업서트/삭제 엔드포인트"
```

---

## Task 6: DELETE /heat-slots/{slot_index} 엔드포인트

**Files:**
- Modify: `routers/roasting.py` (Task 5의 PUT 바로 뒤)

- [ ] **Step 1: DELETE 엔드포인트 추가**

Task 5에서 추가한 `upsert_heat_slot` 함수 바로 뒤에 추가:

```python
@router.delete("/sessions/{session_id}/heat-slots/{slot_index}", summary="화력/온도 슬롯 삭제")
def delete_heat_slot(
    session_id: int,
    slot_index: int,
    db: Session = Depends(get_db),
):
    existing = db.query(SessionHeatSlot).filter(
        SessionHeatSlot.session_id == session_id,
        SessionHeatSlot.slot_index == slot_index,
    ).first()
    if existing:
        db.delete(existing)
        db.commit()
        return {"deleted": True}
    return {"deleted": False}
```

- [ ] **Step 2: smoke test**

Run:
```bash
python -c "
from database import SessionLocal
from routers.roasting import upsert_heat_slot, delete_heat_slot
from schemas.roasting import HeatSlotUpsert
from models import RoastingSession
db = SessionLocal()
try:
    s = db.query(RoastingSession).first()
    if s is None:
        print('no session, skipping')
    else:
        upsert_heat_slot(session_id=s.id, slot_index=99, data=HeatSlotUpsert(temp=200, heat=80), db=db)
        r1 = delete_heat_slot(session_id=s.id, slot_index=99, db=db)
        print('first delete:', r1)
        r2 = delete_heat_slot(session_id=s.id, slot_index=99, db=db)
        print('second delete:', r2)
finally:
    db.close()
"
```
Expected:
```
first delete: {'deleted': True}
second delete: {'deleted': False}
```

- [ ] **Step 3: 커밋**

```bash
git add routers/roasting.py
git commit -m "feat: DELETE /heat-slots/{slot_index} 엔드포인트"
```

---

## Task 7: 프론트 HTML — 이벤트 카드 레이아웃 + 화력변경 제거

**Files:**
- Modify: `static/index.html` (라인 727-729: 화력변경 버튼 / 747-758: 이벤트 기록 카드 / 2046-2050: 이벤트 편집 모달 화력 필드 / 2060-2080: 화력변경 모달)

참고: 탐색 시점 확인한 정확한 라인 번호. 실제 수정 시 코드가 바뀌어 있을 수 있으므로 grep으로 재확인 후 적용 권장.

- [ ] **Step 1: 이벤트 기록 카드 전체 교체 (라인 747-758)**

`static/index.html` 에서 아래 블록을 찾아 교체한다.

**Before** (라인 747-758, 정확히 이 내용):
```html
                        <div class="card" style="flex:1">
                            <div style="display:grid;grid-template-columns:1fr 1fr;gap:12px;">
                                <div>
                                    <h4 class="card-title" style="margin-bottom:8px">현재 배치</h4>
                                    <div id="rstEventLog" style="max-height:300px;overflow-y:auto"></div>
                                </div>
                                <div>
                                    <h4 class="card-title" style="margin-bottom:8px;opacity:0.6">직전 배치</h4>
                                    <div id="rstPrevEventLog" style="max-height:300px;overflow-y:auto;opacity:0.5"></div>
                                </div>
                            </div>
                        </div>
```

**After**:
```html
                        <div class="card" style="flex:1">
                            <div style="display:grid;grid-template-columns:1fr 1fr;gap:12px;">
                                <!-- 좌측: 화력/온도 슬롯 입력 -->
                                <div>
                                    <h4 class="card-title" style="margin-bottom:8px">화력/온도 입력</h4>
                                    <table id="rstHeatSlotTable" style="width:100%;border-collapse:collapse;font-size:12px">
                                        <thead>
                                            <tr>
                                                <th style="text-align:center;padding:4px;color:var(--text-muted);font-weight:500;width:28px">#</th>
                                                <th style="text-align:center;padding:4px;color:var(--text-muted);font-weight:500">온도</th>
                                                <th style="text-align:center;padding:4px;color:var(--text-muted);font-weight:500">화력</th>
                                                <th style="width:24px"></th>
                                            </tr>
                                        </thead>
                                        <tbody id="rstHeatSlotBody"></tbody>
                                    </table>
                                    <button class="btn btn-sm" onclick="rstAddHeatSlot()" style="margin-top:6px;width:100%;font-size:11px">+ 추가</button>
                                </div>
                                <!-- 우측: 현재 배치 이벤트 로그 -->
                                <div>
                                    <h4 class="card-title" style="margin-bottom:8px">현재 배치</h4>
                                    <div id="rstEventLog" style="max-height:300px;overflow-y:auto"></div>
                                </div>
                            </div>
                        </div>
```

`#rstPrevEventLog` DOM은 완전히 제거됨. `#rstEventLog`는 우측 컬럼으로 위치 이동.

- [ ] **Step 2: "화력 변경" 단축키 버튼 제거 (라인 727-729)**

`static/index.html` 에서 아래 블록을 찾아 **삭제**한다.

**Before** (라인 727-729):
```html
                                <button class="btn" onclick="rstOpenHeatChangeModal()" style="font-size:13px;padding:10px">
                                    <span style="font-weight:700;color:#fb923c">F</span> 화력 변경
                                </button>
```

**After**: 이 3줄을 완전히 삭제. 주변의 `<div style="display:grid;grid-template-columns:1fr 1fr;gap:8px">` 컨테이너는 남겨둠 (TP, 1차크랙, 종료 3개 버튼만 남아 2x2 → 2행 구조는 그대로 유지).

참고: 이벤트 단축키 그리드가 `grid-template-columns:1fr 1fr` 로 되어있어 3개 버튼은 한 줄에 2개 + 다음 줄에 1개로 배치됨. 사용자가 "TP 1차크랙 종료" 일렬 배치를 원하면 `grid-template-columns:1fr 1fr 1fr` 로 바꾸면 되지만, 본 계획에서는 **기본 2x2 컨테이너 그대로 둠**.

- [ ] **Step 3: 이벤트 편집 모달의 화력 필드 제거 (라인 2046-2050)**

`static/index.html` 에서 아래 블록을 찾아 **삭제**한다.

**Before** (라인 2046-2050):
```html
        <div class="form-group" id="rstEditEventValueGroup" style="display:none">
            <label>화력</label>
            <input type="number" id="rstEditEventValue" step="0.5"
                onkeydown="if(event.key==='Enter'){event.preventDefault();rstConfirmEventEdit()}">
        </div>
```

**After**: 이 5줄을 완전히 삭제.

- [ ] **Step 4: 화력 변경 모달 `#rstHeatModal` 제거 (라인 2060-2080)**

`static/index.html` 에서 아래 블록을 찾아 **전체 삭제**한다.

**Before** (라인 2060-2080):
```html
    <!-- 로스팅 화력 변경 모달 -->
    <div class="modal" id="rstHeatModal" style="max-width:320px">
        <div class="modal-header">
            <h3>화력 변경</h3>
            <button class="modal-close" onclick="closeModal()">&times;</button>
        </div>
        <div class="form-group">
            <label>현재 온도 (℃)</label>
            <input type="number" id="rstHeatTemp" step="1"
                onkeydown="if(event.key==='Enter'){event.preventDefault();document.getElementById('rstHeatValue').focus()}">
        </div>
        <div class="form-group">
            <label>화력값</label>
            <input type="number" id="rstHeatValue" step="0.1"
                onkeydown="if(event.key==='Enter'){event.preventDefault();rstConfirmHeatChange()}">
        </div>
        <div class="modal-footer" style="display:flex;gap:8px;justify-content:flex-end;padding-top:16px">
            <button class="btn" onclick="closeModal()">취소</button>
            <button class="btn btn-primary" onclick="rstConfirmHeatChange()">기록</button>
        </div>
    </div>
```

**After**: 이 21줄 전체(주석 포함)를 완전히 삭제.

- [ ] **Step 5: 제거 확인**

Run:
```bash
grep -n "rstHeatModal\|rstOpenHeatChangeModal\|rstHeatValue\|rstHeatTemp\|rstEditEventValue\|rstPrevEventLog\|화력 변경" static/index.html
```
Expected: 매칭 없음 (완전히 제거되었다면 아무것도 안 나옴)

- [ ] **Step 6: 브라우저 서버 기동하여 DOM 로드 확인 (선택)**

수동으로 브라우저에서 확인하고 싶으면 서버 기동 후 로스팅 탭 → 세션 시작 → 화면이 깨지지 않는지 확인. 자동 검증은 Task 13에서 수행.

- [ ] **Step 7: 커밋**

```bash
git add static/index.html
git commit -m "feat: 이벤트 카드 레이아웃 변경 + 화력변경 버튼/모달 제거"
```

---

## Task 8: 프론트 JS — HEAT_CHANGE 관련 코드 제거

**Files:**
- Modify: `static/roasting.js` (라인 500~523 `rstOpenHeatChangeModal`/`rstConfirmHeatChange`, 라인 633~659 `rstOpenEventEditModal`, 라인 662~684 `rstConfirmEventEdit`, 라인 700~723 `_refreshEventLog`)

- [ ] **Step 1: `rstOpenHeatChangeModal` / `rstConfirmHeatChange` 함수 삭제**

`static/roasting.js` 라인 500~523 근처에서 다음 함수 둘을 완전 삭제:

```js
function rstOpenHeatChangeModal() { ... }
async function rstConfirmHeatChange() { ... }
```

확인 Run:
```bash
grep -n "rstOpenHeatChangeModal\|rstConfirmHeatChange" static/roasting.js
```
Expected: 매칭 없음

- [ ] **Step 2: `rstOpenEventEditModal`의 HEAT_CHANGE 분기 제거**

라인 633~659 근처에서 이 블록을 찾아서:

Before:
```js
const valueGroup = document.getElementById('rstEditEventValueGroup');
const valueInput = document.getElementById('rstEditEventValue');
if (type === 'HEAT_CHANGE') {
    valueGroup.style.display = '';
    valueInput.value = value;
} else {
    valueGroup.style.display = 'none';
    valueInput.value = '';
}
```

완전히 **삭제**. (`rstEditEventValue`, `rstEditEventValueGroup` DOM 자체가 Task 7에서 제거됨)

그리고 `const value = el.dataset.value;` 라인도 삭제 (더 이상 쓰이지 않음).

- [ ] **Step 3: `rstConfirmEventEdit`의 value 처리 제거**

라인 662~684 근처에서:

Before:
```js
async function rstConfirmEventEdit() {
    const eventId = document.getElementById('rstEditEventId').value;
    if (!eventId) return;
    const elapsed = _parseTimeInput(document.getElementById('rstEditEventTime').value);
    const temp = parseFloat(document.getElementById('rstEditEventTemp').value) || null;
    const value = parseFloat(document.getElementById('rstEditEventValue').value) || null;

    const body = {};
    if (elapsed >= 0) body.elapsed_seconds = elapsed;
    if (temp != null) body.temp = temp;
    if (value != null) body.value = value;
    ...
}
```

After:
```js
async function rstConfirmEventEdit() {
    const eventId = document.getElementById('rstEditEventId').value;
    if (!eventId) return;
    const elapsed = _parseTimeInput(document.getElementById('rstEditEventTime').value);
    const temp = parseFloat(document.getElementById('rstEditEventTemp').value) || null;

    const body = {};
    if (elapsed >= 0) body.elapsed_seconds = elapsed;
    if (temp != null) body.temp = temp;
    ...
}
```

`value` 관련 라인 2개만 제거.

- [ ] **Step 4: `_refreshEventLog`에서 HEAT_CHANGE 이벤트 필터링**

라인 700~723 `_refreshEventLog` 함수에서 이벤트 리스트를 처리하는 루프 직전에 필터 추가:

Before (예시):
```js
async function _refreshEventLog() {
    if (!_rstSessionId) return;
    try {
        const s = await api(`/api/roasting/sessions/${_rstSessionId}`);
        document.getElementById('rstEventLog').innerHTML = '';
        if (s.events) {
            s.events.forEach(e => _addEventToLog(e.event_type, e.elapsed_seconds, e.temp, e.value, e.id));
        }
    } catch (e) {}
}
```

After:
```js
async function _refreshEventLog() {
    if (!_rstSessionId) return;
    try {
        const s = await api(`/api/roasting/sessions/${_rstSessionId}`);
        document.getElementById('rstEventLog').innerHTML = '';
        if (s.events) {
            // HEAT_CHANGE는 폐기된 이벤트 타입 — 과거 데이터가 있어도 라이브 화면에 표시하지 않음
            s.events
                .filter(e => e.event_type !== 'HEAT_CHANGE')
                .forEach(e => _addEventToLog(e.event_type, e.elapsed_seconds, e.temp, e.value, e.id));
        }
    } catch (e) {}
}
```

- [ ] **Step 5: `_addEventToLog`에서 HEAT_CHANGE 색상 매핑 정리 (선택)**

`_addEventToLog` 함수 내 컬러/라벨 맵에서 `HEAT_CHANGE` 키를 제거해도 되고, 남겨둬도 사용되지 않아 무해하다. **남겨둠**(불필요한 변경 최소화).

- [ ] **Step 6: syntax 검증**

Run: `node -c static/roasting.js && echo OK`
Expected: `OK`

- [ ] **Step 7: 커밋**

```bash
git add static/roasting.js
git commit -m "refactor: HEAT_CHANGE 관련 JS 함수 제거 및 라이브 이벤트 필터링"
```

---

## Task 9: 프론트 JS — 슬롯 상태 & 렌더 함수

**Files:**
- Modify: `static/roasting.js` (파일 하단 새 섹션)

- [ ] **Step 1: 슬롯 상태 변수 추가**

`static/roasting.js` 상단의 다른 `let _rst*` 전역 변수 근처(예: 라인 93 `let _rstRoasters = [];` 근처)에 추가:

```js
let _rstHeatSlots = {};  // { slot_index: {temp, heat} }
let _rstHeatSlotsRendered = [];  // 현재 렌더된 slot_index 목록 (정렬됨)
```

- [ ] **Step 2: 슬롯 렌더 함수 추가**

`static/roasting.js` 파일 하단(마지막 `}` 바로 앞)에 새 섹션 추가:

```js
// ============================================
// 화력/온도 슬롯
// ============================================

function _rstRenderHeatSlots() {
    const body = document.getElementById('rstHeatSlotBody');
    if (!body) return;

    // 렌더할 slot_index 목록 계산
    const stored = Object.keys(_rstHeatSlots).map(Number).sort((a, b) => a - b);
    const indices = new Set([1, 2, 3, 4, 5, 6]);  // 상시 슬롯
    stored.forEach(i => { if (i >= 7) indices.add(i); });  // 추가 슬롯만
    const sorted = Array.from(indices).sort((a, b) => a - b);
    _rstHeatSlotsRendered = sorted;

    body.innerHTML = sorted.map(idx => {
        const data = _rstHeatSlots[idx] || {};
        const tempVal = data.temp != null ? data.temp : '';
        const heatVal = data.heat != null ? data.heat : '';
        const delBtn = idx >= 7
            ? `<button class="btn-icon" onclick="rstDeleteHeatSlot(${idx})" title="삭제" style="color:var(--error);font-size:11px">✕</button>`
            : '';
        return `<tr>
            <td style="text-align:center;padding:3px;color:var(--text-muted);font-size:11px">${idx}</td>
            <td style="padding:3px"><input type="number" step="0.1" class="rst-heat-slot-temp" data-slot="${idx}" value="${tempVal}" onblur="rstSaveHeatSlot(${idx})" style="width:100%;padding:4px 6px;border-radius:4px;border:1px solid var(--border);background:var(--bg-input);color:var(--text-primary);font-size:12px;text-align:center;font-family:monospace"></td>
            <td style="padding:3px"><input type="number" step="0.1" class="rst-heat-slot-heat" data-slot="${idx}" value="${heatVal}" onblur="rstSaveHeatSlot(${idx})" style="width:100%;padding:4px 6px;border-radius:4px;border:1px solid var(--border);background:var(--bg-input);color:var(--text-primary);font-size:12px;text-align:center;font-family:monospace"></td>
            <td style="text-align:center;padding:3px">${delBtn}</td>
        </tr>`;
    }).join('');
}
```

- [ ] **Step 3: syntax 검증**

Run: `node -c static/roasting.js && echo OK`
Expected: `OK`

- [ ] **Step 4: 커밋**

```bash
git add static/roasting.js
git commit -m "feat: 화력/온도 슬롯 상태 및 렌더 함수"
```

---

## Task 10: 프론트 JS — 슬롯 저장 / 추가 / 삭제

**Files:**
- Modify: `static/roasting.js` (Task 9에서 추가한 섹션 내)

- [ ] **Step 1: `rstSaveHeatSlot` 함수 추가**

Task 9에서 추가한 `_rstRenderHeatSlots` 함수 뒤에 이어서 추가:

```js
async function rstSaveHeatSlot(slotIndex) {
    if (!_rstSessionId) return;
    const tempInput = document.querySelector(`.rst-heat-slot-temp[data-slot="${slotIndex}"]`);
    const heatInput = document.querySelector(`.rst-heat-slot-heat[data-slot="${slotIndex}"]`);
    if (!tempInput || !heatInput) return;

    const tempStr = tempInput.value.trim();
    const heatStr = heatInput.value.trim();
    const temp = tempStr === '' ? null : parseFloat(tempStr);
    const heat = heatStr === '' ? null : parseFloat(heatStr);

    // 이전 상태와 동일하면 저장 스킵
    const prev = _rstHeatSlots[slotIndex];
    if (prev && prev.temp === temp && prev.heat === heat) return;
    if (!prev && temp === null && heat === null) return;

    try {
        const res = await api(`/api/roasting/sessions/${_rstSessionId}/heat-slots/${slotIndex}`, {
            method: 'PUT',
            body: JSON.stringify({ temp, heat }),
        });
        if (res.deleted) {
            delete _rstHeatSlots[slotIndex];
        } else {
            _rstHeatSlots[slotIndex] = { temp: res.temp, heat: res.heat };
        }
    } catch (e) {}
}
```

- [ ] **Step 2: `rstAddHeatSlot` 함수 추가**

계속 이어서:

```js
function rstAddHeatSlot() {
    // 현재 렌더된 slot_index 중 최대값 + 1 (없으면 7부터 시작)
    const max = _rstHeatSlotsRendered.length > 0
        ? Math.max(..._rstHeatSlotsRendered)
        : 6;
    const next = max + 1;
    // placeholder 플래그로 등록 (DB에는 없지만 UI에 빈 행으로 보이도록)
    _rstHeatSlots[next] = { temp: null, heat: null, _placeholder: true };
    _rstRenderHeatSlots();
}
```

**설명**: `_rstHeatSlots`에 `_placeholder: true` 플래그를 가진 항목을 넣으면, `_rstRenderHeatSlots`가 `Object.keys(_rstHeatSlots)`를 기준으로 렌더하므로 자동으로 UI에 빈 행이 생긴다. 사용자가 이 빈 슬롯에 값을 입력하고 blur하면 `rstSaveHeatSlot`이 호출되어 DB에 저장되고, `_placeholder` 플래그 없는 정상 데이터로 교체된다.

- [ ] **Step 3: `rstDeleteHeatSlot` 함수 추가**

계속 이어서:

```js
async function rstDeleteHeatSlot(slotIndex) {
    if (slotIndex < 7) return;  // 상시 슬롯은 삭제 불가
    const existing = _rstHeatSlots[slotIndex];
    const wasPlaceholder = existing && existing._placeholder;

    // UI에서 제거
    delete _rstHeatSlots[slotIndex];
    _rstRenderHeatSlots();

    // DB에 실제 데이터가 있었다면 DELETE 호출
    if (existing && !wasPlaceholder && _rstSessionId) {
        try {
            await api(`/api/roasting/sessions/${_rstSessionId}/heat-slots/${slotIndex}`, { method: 'DELETE' });
        } catch (e) {}
    }
}
```

- [ ] **Step 4: syntax 검증**

Run: `node -c static/roasting.js && echo OK`
Expected: `OK`

- [ ] **Step 5: 커밋**

```bash
git add static/roasting.js
git commit -m "feat: 슬롯 저장/추가/삭제 핸들러"
```

---

## Task 11: 프론트 JS — 세션 시작 / 재개 시 슬롯 초기화

**Files:**
- Modify: `static/roasting.js` (라인 150 `startRoastingSession` 전후, 라인 225~230 재개 경로)

- [ ] **Step 1: 세션 시작 시 빈 슬롯 렌더**

`startRoastingSession` 함수 내에서, 온도 로그 테이블을 그리는 `_buildLogTable()` 호출 근처에 추가:

```js
// 화력/온도 슬롯 초기화 (새 세션)
_rstHeatSlots = {};
_rstRenderHeatSlots();
```

- [ ] **Step 2: 세션 재개 시 저장된 슬롯 복원**

`rstResumeSession` 함수 (라인 769 근처 `const s = await api(\`/api/roasting/sessions/${sessionId}\`);`)에서 세션 상세를 받아온 뒤, 온도 로그 복원 근처에 추가:

```js
// 화력/온도 슬롯 복원
_rstHeatSlots = {};
if (s.heat_slots && s.heat_slots.length > 0) {
    s.heat_slots.forEach(hs => {
        _rstHeatSlots[hs.slot_index] = { temp: hs.temp, heat: hs.heat };
    });
}
_rstRenderHeatSlots();
```

- [ ] **Step 3: 세션 종료 시 슬롯 상태 초기화 (선택)**

`rstEndSession` 또는 세션 초기화 함수에서 `_rstHeatSlots = {}` 초기화가 이미 `startRoastingSession`에서 일어나므로 별도 정리 불필요.

- [ ] **Step 4: syntax 검증**

Run: `node -c static/roasting.js && echo OK`
Expected: `OK`

- [ ] **Step 5: 커밋**

```bash
git add static/roasting.js
git commit -m "feat: 세션 시작/재개 시 슬롯 초기화 및 복원"
```

---

## Task 12: 기록 탭 상세에 화력/온도 입력 블록 렌더

**Files:**
- Modify: `static/roasting-records.js` (라인 ~207~239 이벤트 타임라인 블록 뒤)

- [ ] **Step 1: 이벤트 타임라인 블록 다음에 화력/온도 입력 블록 추가**

`loadRstRecordDetail` 함수에서 이벤트 타임라인 렌더(`if (s.events && s.events.length > 0) { ... }`) 직후에 추가:

```js
// ── 화력/온도 입력 (신규) ──
if (s.heat_slots && s.heat_slots.length > 0) {
    html += `<div style="padding:16px 18px;border-radius:var(--radius-md);background:var(--bg-elevated);border:1px solid var(--border);margin-bottom:16px">
        <div style="font-size:11px;font-weight:600;text-transform:uppercase;letter-spacing:0.8px;color:var(--text-muted);margin-bottom:12px">\uD654\uB825/\uC628\uB3C4 \uC785\uB825</div>
        <table style="width:100%;border-collapse:collapse;font-size:12px">
            <thead><tr>
                <th style="text-align:center;padding:8px 10px;font-size:10px;text-transform:uppercase;letter-spacing:0.5px;color:var(--text-muted);border-bottom:2px solid var(--border);width:50px">#</th>
                <th style="text-align:center;padding:8px 10px;font-size:10px;text-transform:uppercase;letter-spacing:0.5px;color:var(--text-muted);border-bottom:2px solid var(--border)">\uC628\uB3C4</th>
                <th style="text-align:center;padding:8px 10px;font-size:10px;text-transform:uppercase;letter-spacing:0.5px;color:var(--text-muted);border-bottom:2px solid var(--border)">\uD654\uB825</th>
            </tr></thead>
            <tbody>${s.heat_slots.map((hs, i) => {
                const bg = i % 2 === 0 ? 'transparent' : 'var(--bg-base)';
                const tempStr = hs.temp != null ? `${hs.temp}\u2103` : '-';
                const heatStr = hs.heat != null ? hs.heat : '-';
                return `<tr style="background:${bg}">
                    <td style="text-align:center;padding:7px 10px;font-family:monospace;color:var(--text-secondary)">${hs.slot_index}</td>
                    <td style="text-align:center;padding:7px 10px;font-weight:700;color:#fb923c;font-family:monospace">${tempStr}</td>
                    <td style="text-align:center;padding:7px 10px;font-weight:600;color:#fbbf24;font-family:monospace">${heatStr}</td>
                </tr>`;
            }).join('')}</tbody>
        </table>
    </div>`;
}
```

- [ ] **Step 2: syntax 검증**

Run: `node -c static/roasting-records.js && echo OK`
Expected: `OK`

- [ ] **Step 3: 커밋**

```bash
git add static/roasting-records.js
git commit -m "feat: 기록 상세에 화력/온도 입력 블록 렌더"
```

---

## Task 13: E2E 검증

**Files:** (변경 없음, 실행 검증만)

- [ ] **Step 1: 서버 기동**

Run (백그라운드):
```bash
python -m uvicorn main:app --host 127.0.0.1 --port 8765 --log-level warning
```

- [ ] **Step 2: admin 토큰 생성**

Run:
```bash
python -c "
from database import SessionLocal
from models import User
from auth import create_access_token
db = SessionLocal()
u = db.query(User).filter(User.username == 'admin').first()
print(create_access_token({'sub': u.username, 'role': u.role}))
db.close()
" > /tmp/token.txt
```

- [ ] **Step 3: 세션 상세 API에 `heat_slots` 필드 포함 확인**

Run:
```bash
TOKEN=$(cat /tmp/token.txt)
curl -s -H "Authorization: Bearer $TOKEN" "http://127.0.0.1:8765/api/roasting/sessions/1" | python -m json.tool | head -80
```
Expected: JSON 응답에 `"heat_slots": []` (또는 값이 있는 배열) 포함.

- [ ] **Step 4: PUT /heat-slots 업서트 HTTP 검증**

Run:
```bash
TOKEN=$(cat /tmp/token.txt)
curl -s -X PUT -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  -d '{"temp":180,"heat":70}' \
  "http://127.0.0.1:8765/api/roasting/sessions/1/heat-slots/1" | python -m json.tool
```
Expected: `{"deleted": false, "slot_index": 1, "temp": 180, "heat": 70}`

- [ ] **Step 5: null/null 로 삭제 검증**

Run:
```bash
TOKEN=$(cat /tmp/token.txt)
curl -s -X PUT -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  -d '{"temp":null,"heat":null}' \
  "http://127.0.0.1:8765/api/roasting/sessions/1/heat-slots/1" | python -m json.tool
```
Expected: `{"deleted": true, ...}`

- [ ] **Step 6: HEAT_CHANGE POST 거부 검증**

Run:
```bash
TOKEN=$(cat /tmp/token.txt)
curl -s -X POST -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  -d '{"event_type":"HEAT_CHANGE","elapsed_seconds":100,"temp":180,"value":70}' \
  "http://127.0.0.1:8765/api/roasting/sessions/1/events"
```
Expected: 422 상태 (pydantic validation error, "event_type" 관련)

- [ ] **Step 7: 브라우저 E2E 점검 (수동)**

브라우저에서 `http://127.0.0.1:8765/` 접속 → admin 로그인 → 로스팅 탭:
- [ ] 이벤트 단축키 카드에 "화력변경" 버튼 없음
- [ ] 이벤트 기록 카드 좌측에 6칸 빈 슬롯 (온도/화력) 표시
- [ ] 이벤트 기록 카드 우측에 현재 배치 이벤트 리스트
- [ ] 새 세션 시작 → 슬롯 #1에 온도 입력 → blur → 새로고침 → 값 유지
- [ ] "+ 추가" 버튼 클릭 → 7번째 슬롯 추가, 끝에 `-` 삭제 버튼 표시
- [ ] `-` 삭제 → 슬롯 사라짐
- [ ] TP/1차크랙/종료 단축키 버튼 정상 동작
- [ ] 세션 종료 → 로스팅 기록 탭 → 상세 보기 → "화력/온도 입력" 블록 표시
- [ ] 과거 세션(HEAT_CHANGE 데이터 있음)을 열었을 때 이벤트 타임라인에 HEAT_CHANGE가 그대로 표시 (기록 탭 상세는 필터링 안 함)

- [ ] **Step 8: 서버 종료**

Run:
```bash
powershell -Command "Get-NetTCPConnection -LocalPort 8765 -ErrorAction SilentlyContinue | ForEach-Object { Stop-Process -Id \$_.OwningProcess -Force }"
```

- [ ] **Step 9: 최종 커밋 (검증 중 수정 사항이 있었다면)**

수정이 없었다면 이 단계 스킵.
