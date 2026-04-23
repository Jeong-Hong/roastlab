# 대시보드 To-Do 달력 구현 계획

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 대시보드의 기존 To-Do 리스트 카드를 월간 달력 + 미지정 사이드바 구조로 교체. 날짜 칸 클릭으로 추가, 드래그&드롭으로 일정 이동.

**Architecture:** `todo_items` 테이블에 `scheduled_date DATE NULL` 컬럼 추가. 기존 CRUD 엔드포인트를 확장(신규 엔드포인트 없음). 프론트는 바닐라 JS + HTML5 native drag&drop으로 달력 그리드 렌더링, 전체 리스트를 한 번 받아서 클라에서 월별 필터링.

**Tech Stack:** FastAPI 0.115 + SQLAlchemy 2.0 + Pydantic 2.10 + SQLite + Vanilla JS (no build) + pytest/httpx.

**Spec:** `docs/superpowers/specs/2026-04-23-dashboard-todo-calendar-design.md`

**File map:**
- Modify: `main.py` (마이그레이션 블록 추가)
- Modify: `models.py:347-354` (TodoItem에 컬럼 추가)
- Modify: `schemas/common.py:42-56` (세 스키마 확장)
- Modify: `routers/todos.py` (POST/PUT 확장 + 감사로그)
- Modify: `tests/test_todos.py` (케이스 9개 추가)
- Modify: `static/index.html:277-293` (To-Do 카드 블록 교체)
- Modify: `static/pages.css:393~` (달력 전용 스타일 블록 추가)
- Modify: `static/settings.js:492-598` (To-Do 섹션 전체 교체)

---

## Phase 1 — 백엔드

### Task 1: DB 마이그레이션 (scheduled_date 컬럼 + 인덱스)

**Files:**
- Modify: `main.py` `_ensure_columns()` 함수 끝쪽(약 150줄) 블록 추가

- [ ] **Step 1: `_ensure_columns()`에 마이그레이션 블록 추가**

`main.py`에서 `_ensure_columns()` 함수 마지막 `conn.close()` 바로 앞에 아래 블록 삽입 (기존 `roasting_plans.user_id` 처리 블록 다음, `conn.close()` 앞):

```python
    # todo_items.scheduled_date (달력 기능)
    cursor.execute("SELECT name FROM sqlite_master WHERE type='table' AND name='todo_items'")
    if cursor.fetchone():
        cursor.execute("PRAGMA table_info(todo_items)")
        todo_cols = [col[1] for col in cursor.fetchall()]
        if 'scheduled_date' not in todo_cols:
            cursor.execute("ALTER TABLE todo_items ADD COLUMN scheduled_date DATE")
            cursor.execute(
                "CREATE INDEX IF NOT EXISTS idx_todos_scheduled_date "
                "ON todo_items(scheduled_date)"
            )
            conn.commit()
```

- [ ] **Step 2: 서버 시작으로 마이그레이션 트리거**

Run: `python -c "import main"`
Expected: 에러 없이 완료. 기존 `roastlab.db`가 있으면 컬럼이 즉시 추가됨.

- [ ] **Step 3: 컬럼 존재 검증**

Run: `python -c "import sqlite3; c=sqlite3.connect('roastlab.db'); print([r[1] for r in c.execute('PRAGMA table_info(todo_items)')])"`
Expected 출력에 `scheduled_date` 포함.

- [ ] **Step 4: 커밋**

```bash
git add main.py
git commit -m "feat(todo): scheduled_date 컬럼 추가 마이그레이션"
```

---

### Task 2: SQLAlchemy 모델 업데이트

**Files:**
- Modify: `models.py:347-354`

- [ ] **Step 1: `TodoItem`에 컬럼 추가**

`models.py` 347~354줄의 `TodoItem` 클래스를 아래로 교체:

```python
class TodoItem(Base):
    """대시보드 To-Do 항목"""
    __tablename__ = "todo_items"

    id = Column(Integer, primary_key=True, index=True)
    content = Column(Text, nullable=False)
    is_done = Column(Boolean, default=False)
    scheduled_date = Column(Date, nullable=True, index=True)
    created_at = Column(DateTime, default=datetime.now, server_default=func.now())
```

`Date`가 상단 import에 포함되어 있는지 확인. 포함 안 되어 있으면 `from sqlalchemy import Column, Integer, String, Text, Boolean, DateTime, Date, ...` 형태로 추가.

- [ ] **Step 2: 임포트 검증**

Run: `python -c "from models import TodoItem; print(TodoItem.__table__.columns.keys())"`
Expected 출력: `['id', 'content', 'is_done', 'scheduled_date', 'created_at']`

- [ ] **Step 3: 커밋**

```bash
git add models.py
git commit -m "feat(todo): TodoItem 모델에 scheduled_date 컬럼 추가"
```

---

### Task 3: Pydantic 스키마 업데이트

**Files:**
- Modify: `schemas/common.py:42-56`

- [ ] **Step 1: 세 스키마 확장**

`schemas/common.py`의 41~55줄(기존 `# To-Do` 블록)을 아래로 교체. 파일 상단에는 이미 `from datetime import date, datetime`이 있으므로 추가 import 불필요:

```python
# To-Do
class TodoCreate(BaseModel):
    content: str = Field(..., min_length=1, max_length=500, description="할 일 내용")
    scheduled_date: Optional[date] = Field(None, description="예정일 (YYYY-MM-DD), 생략 시 미지정")

class TodoUpdate(BaseModel):
    content: Optional[str] = Field(None, min_length=1, max_length=500)
    is_done: Optional[bool] = None
    scheduled_date: Optional[date] = Field(None, description="예정일. null 명시 시 미지정으로 이동")

class TodoResponse(BaseModel):
    id: int
    content: str
    is_done: bool
    scheduled_date: Optional[date] = None
    created_at: datetime

    model_config = {"from_attributes": True}
```

- [ ] **Step 2: 임포트/검증**

Run: `python -c "from schemas import TodoCreate, TodoUpdate, TodoResponse; print(TodoCreate.model_fields.keys(), TodoUpdate.model_fields.keys())"`
Expected: 둘 다 `scheduled_date` 포함.

- [ ] **Step 3: 커밋**

```bash
git add schemas/common.py
git commit -m "feat(todo): 스키마에 scheduled_date 필드 추가"
```

---

### Task 4: POST `/api/todos/` — scheduled_date 저장 (TDD)

**Files:**
- Test: `tests/test_todos.py` (추가)
- Modify: `routers/todos.py:27-40`

- [ ] **Step 1: 실패 테스트 작성**

`tests/test_todos.py`의 `TestTodoCRUD` 클래스 안에 아래 메서드 추가 (파일 끝 근처):

```python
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
```

- [ ] **Step 2: 테스트 실행하여 실패 확인**

Run: `pytest tests/test_todos.py::TestTodoCRUD::test_create_todo_with_scheduled_date tests/test_todos.py::TestTodoCRUD::test_create_todo_without_scheduled_date -v`
Expected: 첫 번째는 `KeyError: 'scheduled_date'` 또는 응답에 필드 없음으로 실패. 두 번째는 응답에 필드가 없어 실패.

- [ ] **Step 3: `POST` 핸들러 수정**

`routers/todos.py:27-40` `create_todo`를 아래로 교체:

```python
@router.post("/", response_model=TodoResponse, status_code=201, summary="할 일 추가")
def create_todo(payload: TodoCreate, db: Session = Depends(get_db)):
    """할 일 추가 (선택: 예정일)"""
    item = TodoItem(content=payload.content, scheduled_date=payload.scheduled_date)
    db.add(item)
    db.flush()
    detail = f'할 일 추가: "{payload.content}"'
    if payload.scheduled_date is not None:
        detail += f" (예정일 {payload.scheduled_date.strftime('%-m/%-d')})"
    db.add(AuditLog(
        entity_type="todo", entity_id=item.id,
        entity_name=payload.content[:80],
        action="create", detail=detail,
    ))
    db.commit()
    db.refresh(item)
    return item
```

**Windows 주의**: `strftime('%-m/%-d')` 는 Linux/Mac 전용. Windows에서는 `%#m/%#d` 사용. 크로스플랫폼 안전한 버전은 수동 포맷:

```python
        _d = payload.scheduled_date
        detail += f" (예정일 {_d.month}/{_d.day})"
```

위 수동 포맷 방식을 채택.

최종 create_todo:

```python
@router.post("/", response_model=TodoResponse, status_code=201, summary="할 일 추가")
def create_todo(payload: TodoCreate, db: Session = Depends(get_db)):
    """할 일 추가 (선택: 예정일)"""
    item = TodoItem(content=payload.content, scheduled_date=payload.scheduled_date)
    db.add(item)
    db.flush()
    detail = f'할 일 추가: "{payload.content}"'
    if payload.scheduled_date is not None:
        _d = payload.scheduled_date
        detail += f" (예정일 {_d.month}/{_d.day})"
    db.add(AuditLog(
        entity_type="todo", entity_id=item.id,
        entity_name=payload.content[:80],
        action="create", detail=detail,
    ))
    db.commit()
    db.refresh(item)
    return item
```

- [ ] **Step 4: 테스트 실행하여 통과 확인**

Run: `pytest tests/test_todos.py::TestTodoCRUD::test_create_todo_with_scheduled_date tests/test_todos.py::TestTodoCRUD::test_create_todo_without_scheduled_date -v`
Expected: 둘 다 PASS.

- [ ] **Step 5: 커밋**

```bash
git add routers/todos.py tests/test_todos.py
git commit -m "feat(todo): POST에 scheduled_date 저장 지원"
```

---

### Task 5: PUT `/api/todos/{id}` — scheduled_date 변경 + null 명시 구분 (TDD)

**Files:**
- Test: `tests/test_todos.py` (추가)
- Modify: `routers/todos.py:43-70`

- [ ] **Step 1: 실패 테스트 3개 작성**

`TestTodoCRUD` 클래스에 추가:

```python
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
```

- [ ] **Step 2: 테스트 실행하여 실패 확인**

Run: `pytest tests/test_todos.py -k "scheduled_date" -v`
Expected: 새 테스트들 실패 (기능 미구현).

- [ ] **Step 3: `PUT` 핸들러 수정 — `model_fields_set` 기반 구현**

`routers/todos.py:43-70` `update_todo`를 아래로 교체:

```python
@router.put("/{todo_id}", response_model=TodoResponse, summary="할 일 수정")
def update_todo(todo_id: int, payload: TodoUpdate, db: Session = Depends(get_db)):
    """할 일 수정 (내용, 완료 상태, 예정일)"""
    item = db.get(TodoItem, todo_id)
    if not item:
        raise HTTPException(status_code=404, detail="항목을 찾을 수 없습니다")

    fields_set = payload.model_fields_set

    if "content" in fields_set and payload.content is not None and payload.content != item.content:
        old_content = item.content
        item.content = payload.content
        db.add(AuditLog(
            entity_type="todo", entity_id=item.id,
            entity_name=payload.content[:80],
            action="update", detail=f'할 일 수정: "{old_content}" → "{payload.content}"',
        ))

    if "is_done" in fields_set and payload.is_done is not None:
        old_done = item.is_done
        item.is_done = payload.is_done
        if old_done != payload.is_done:
            action = "complete" if payload.is_done else "reopen"
            label = "완료" if payload.is_done else "미완료로 변경"
            db.add(AuditLog(
                entity_type="todo", entity_id=item.id,
                entity_name=item.content[:80],
                action=action, detail=f'할 일 {label}: "{item.content}"',
            ))

    if "scheduled_date" in fields_set:
        old_date = item.scheduled_date
        new_date = payload.scheduled_date
        if old_date != new_date:
            item.scheduled_date = new_date
            if new_date is None:
                detail = f'할 일 미지정으로 이동: "{item.content}"'
            elif old_date is None:
                detail = f'할 일 예정일 설정: "{item.content}" → {new_date.month}/{new_date.day}'
            else:
                detail = (
                    f'할 일 예정일 변경: "{item.content}" '
                    f"{old_date.month}/{old_date.day} → {new_date.month}/{new_date.day}"
                )
            db.add(AuditLog(
                entity_type="todo", entity_id=item.id,
                entity_name=item.content[:80],
                action="schedule", detail=detail,
            ))

    db.commit()
    db.refresh(item)
    return item
```

- [ ] **Step 4: 테스트 실행하여 통과 확인**

Run: `pytest tests/test_todos.py -v`
Expected: 기존 테스트 + 신규 6개 모두 PASS.

- [ ] **Step 5: 커밋**

```bash
git add routers/todos.py tests/test_todos.py
git commit -m "feat(todo): PUT에서 scheduled_date 변경/해제 지원"
```

---

### Task 6: 잘못된 날짜 + GET 응답 검증 테스트 (TDD)

**Files:**
- Test: `tests/test_todos.py` (추가)

- [ ] **Step 1: 테스트 3개 추가**

`TestTodoCRUD`에 추가:

```python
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
        # 모든 항목에 키가 존재해야 함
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
            # 어떤 미완료 항목도 done_index보다 앞에 있어야 함
            assert any(
                (not t["is_done"]) and i < done_index
                for i, t in enumerate(items)
            )
```

- [ ] **Step 2: 테스트 실행**

Run: `pytest tests/test_todos.py -v`
Expected: 신규 테스트 포함 전체 PASS. `test_put_invalid_date_format`은 Pydantic 기본 동작으로 통과, GET 두 개는 Task 2/3에서 모델/스키마 필드가 이미 추가되어 통과.

- [ ] **Step 3: 커밋**

```bash
git add tests/test_todos.py
git commit -m "test(todo): 잘못된 날짜/목록 응답/정렬 검증"
```

---

### Task 7: 감사로그 기록 검증 테스트 (TDD)

**Files:**
- Test: `tests/test_todos.py` (추가)

- [ ] **Step 1: 감사로그 검증 테스트 추가**

```python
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
        assert "예정일 5/1" in details  # 생성 시
        assert "5/1 → 5/3" in details  # 변경
        assert "미지정으로 이동" in details
```

- [ ] **Step 2: 실행**

Run: `pytest tests/test_todos.py::TestTodoCRUD::test_audit_log_records_schedule_events -v`
Expected: PASS (Task 4/5의 감사로그 구현이 이미 이 포맷을 만듦).

- [ ] **Step 3: 커밋**

```bash
git add tests/test_todos.py
git commit -m "test(todo): 예정일 관련 감사로그 기록 검증"
```

---

### Task 8: 전체 테스트 + 린트 통과

- [ ] **Step 1: 전체 백엔드 테스트**

Run: `pytest tests/ -q`
Expected: 기존 64개 + 신규 테스트 모두 PASS.

- [ ] **Step 2: Ruff 린트**

Run: `ruff check routers/todos.py models.py schemas/common.py main.py tests/test_todos.py`
Expected: `All checks passed!` 또는 이슈 발견 시 수정.

- [ ] **Step 3: (이슈가 있었다면) 수정 후 커밋**

```bash
git add -u
git commit -m "chore: ruff 린트 정리"
```

없으면 이 스텝은 스킵.

---

## Phase 2 — 프론트엔드 기반 (HTML/CSS)

### Task 9: HTML 교체 — 기존 To-Do 카드를 달력 구조로

**Files:**
- Modify: `static/index.html:277-293`

- [ ] **Step 1: 기존 블록 교체**

`static/index.html`의 `<!-- To-Do 리스트 -->` 주석부터 다음 `<div style="display:grid;grid-template-columns:repeat(3,1fr)..."` 카드 바로 전까지 (현재 277~293줄)를 아래로 교체:

```html
            <!-- To-Do 달력 -->
            <div class="card" id="todoCalendarCard" style="margin-top:4px">
                <div class="card-header">
                    <div style="display:flex;align-items:center;gap:12px">
                        <h3 style="margin:0">할 일 달력</h3>
                        <span style="font-size:12px;color:var(--text-muted)" id="todoCount">0건</span>
                    </div>
                    <div style="display:flex;align-items:center;gap:6px">
                        <button class="btn-icon" onclick="shiftTodoMonth(-1)" title="이전 달" style="padding:4px 10px;font-size:14px">◀</button>
                        <span id="todoMonthLabel" style="font-size:14px;font-weight:600;color:var(--text-primary);min-width:110px;text-align:center"></span>
                        <button class="btn-icon" onclick="shiftTodoMonth(1)" title="다음 달" style="padding:4px 10px;font-size:14px">▶</button>
                        <button class="btn-icon" onclick="goTodoToday()" title="이번 달로" style="padding:4px 10px;font-size:12px;margin-left:4px">오늘</button>
                    </div>
                </div>
                <div class="todo-layout">
                    <div class="todo-calendar" id="todoCalendar"></div>
                    <div class="unscheduled-panel">
                        <div class="unscheduled-header">미지정</div>
                        <div style="display:flex;gap:6px;margin-bottom:8px">
                            <input type="text" id="todoInput" placeholder="할 일을 입력..."
                                onkeydown="if(event.key==='Enter')addUnscheduledTodo()"
                                style="flex:1;padding:8px 10px;background:var(--bg-input);border:1px solid var(--border);border-radius:6px;color:var(--text-primary);font-size:12px">
                            <button class="btn btn-primary" onclick="addUnscheduledTodo()" style="padding:6px 10px;font-size:12px">+</button>
                        </div>
                        <div id="unscheduledList" class="unscheduled-list"></div>
                        <div class="empty-state" id="unscheduledEmpty" style="display:none;font-size:12px;padding:12px 0">미지정 항목 없음</div>
                    </div>
                </div>
            </div>
```

- [ ] **Step 2: 브라우저에서 구조 로드 확인**

서버 재시작 후 대시보드 탭을 열어 카드 뼈대(제목, 월 이동 버튼, 빈 컨테이너)가 보이는지 확인. 내부는 아직 비어있음(JS 미구현).

- [ ] **Step 3: 커밋**

```bash
git add static/index.html
git commit -m "feat(todo-ui): 달력 구조로 HTML 마크업 교체"
```

---

### Task 10: CSS 추가

**Files:**
- Modify: `static/pages.css` (기존 `/* === To-Do 리스트 === */` 블록 직전 또는 직후에 추가)

- [ ] **Step 1: 달력 CSS 블록 추가**

`static/pages.css`의 기존 `/* === To-Do 리스트 === */` 블록 아래에 붙여서 추가:

```css
/* === To-Do 달력 === */
.todo-layout {
    display: grid;
    grid-template-columns: 3fr 1fr;
    gap: 16px;
    min-height: 440px;
}

.todo-calendar {
    display: flex;
    flex-direction: column;
    gap: 4px;
}

.cal-weekday-header {
    display: grid;
    grid-template-columns: repeat(7, 1fr);
    gap: 4px;
    font-size: 11px;
    font-weight: 600;
    color: var(--text-muted);
    padding-bottom: 4px;
}

.cal-weekday-header > div {
    text-align: center;
}

.cal-weekday-header > div.sun { color: #f87171; }
.cal-weekday-header > div.sat { color: #60a5fa; }

.cal-grid {
    display: grid;
    grid-template-columns: repeat(7, 1fr);
    grid-auto-rows: 80px;
    gap: 4px;
}

.cal-cell {
    position: relative;
    background: var(--bg-input);
    border: 1px solid var(--border);
    border-radius: 6px;
    padding: 4px 4px 4px 6px;
    display: flex;
    flex-direction: column;
    gap: 2px;
    cursor: pointer;
    overflow: hidden;
    transition: background 0.12s;
}

.cal-cell:hover {
    background: var(--bg-hover);
}

.cal-cell.today {
    border-color: var(--gold);
    box-shadow: 0 0 0 1px var(--gold) inset;
}

.cal-cell.other-month {
    opacity: 0.4;
    cursor: default;
}

.cal-cell.drop-target {
    background: rgba(200, 169, 110, 0.15);
    border-color: var(--gold);
}

.cal-cell .cal-day-num {
    font-size: 11px;
    font-weight: 600;
    color: var(--text-primary);
}

.cal-cell .cal-day-num.sun { color: #f87171; }
.cal-cell .cal-day-num.sat { color: #60a5fa; }

.cal-chip {
    display: flex;
    align-items: center;
    gap: 4px;
    font-size: 11px;
    padding: 2px 4px;
    border-radius: 4px;
    background: rgba(200, 169, 110, 0.12);
    color: var(--text-primary);
    cursor: grab;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
}

.cal-chip:active { cursor: grabbing; }
.cal-chip.dragging { opacity: 0.4; }
.cal-chip.done { opacity: 0.5; text-decoration: line-through; color: var(--text-muted); }
.cal-chip.overdue { background: rgba(248, 113, 113, 0.15); color: #f87171; }
.cal-chip input[type="checkbox"] {
    width: 11px; height: 11px; accent-color: var(--gold); cursor: pointer; flex-shrink: 0;
}

.cal-more {
    font-size: 10px;
    color: var(--text-muted);
    cursor: pointer;
    padding: 1px 4px;
}
.cal-more:hover { color: var(--gold); }

.cal-inline-input {
    width: 100%;
    padding: 2px 4px;
    background: var(--bg-card);
    border: 1px solid var(--gold);
    border-radius: 4px;
    color: var(--text-primary);
    font-size: 11px;
}

.cal-popover {
    position: absolute;
    z-index: 10;
    background: var(--bg-card);
    border: 1px solid var(--border);
    border-radius: 8px;
    padding: 10px;
    box-shadow: 0 6px 24px rgba(0,0,0,0.35);
    min-width: 220px;
    max-width: 280px;
}

.unscheduled-panel {
    background: var(--bg-input);
    border: 1px solid var(--border);
    border-radius: 8px;
    padding: 10px;
    display: flex;
    flex-direction: column;
    min-height: 0;
}

.unscheduled-panel.drop-target {
    background: rgba(200, 169, 110, 0.15);
    border-color: var(--gold);
}

.unscheduled-header {
    font-size: 12px;
    font-weight: 600;
    color: var(--text-muted);
    margin-bottom: 8px;
    text-transform: uppercase;
    letter-spacing: 0.5px;
}

.unscheduled-list {
    flex: 1;
    overflow-y: auto;
    max-height: 380px;
}
```

- [ ] **Step 2: 브라우저 새로고침으로 스타일 적용 확인**

대시보드 카드가 `3fr 1fr` 그리드로 분할되어 보이는지 확인. 아직 내용은 비어있음.

- [ ] **Step 3: 커밋**

```bash
git add static/pages.css
git commit -m "feat(todo-ui): 달력/미지정 패널 스타일 추가"
```

---

## Phase 3 — 프론트엔드 로직

### Task 11: 기존 JS 삭제 + 달력 렌더링 뼈대

**Files:**
- Modify: `static/settings.js:492-598` (To-Do 섹션 전체 교체)

- [ ] **Step 1: 기존 블록 전체 교체**

`static/settings.js`의 492줄부터 598줄까지(파일 맨 뒤의 To-Do 섹션)를 아래 코드로 교체:

```javascript


// ============================================
// To-Do 달력 (대시보드)
// ============================================
let _todoData = [];
let _todoViewMonth = (() => { const n = new Date(); return new Date(n.getFullYear(), n.getMonth(), 1); })();
let _draggedTodoId = null;

function escapeHtml(text) {
    const div = document.createElement('div');
    div.textContent = text == null ? '' : String(text);
    return div.innerHTML;
}

function fmtYmd(d) {
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const dd = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${dd}`;
}

function parseYmd(s) {
    const [y, m, d] = s.split('-').map(Number);
    return new Date(y, m - 1, d);
}

function startOfToday() {
    const n = new Date();
    return new Date(n.getFullYear(), n.getMonth(), n.getDate());
}

async function loadTodos() {
    try {
        _todoData = await api('/api/todos/');
        renderCalendar();
        renderUnscheduled();
        updateTodoCount();
    } catch (e) { /* api에서 토스트 */ }
}

function updateTodoCount() {
    const countEl = document.getElementById('todoCount');
    if (!countEl) return;
    const pending = _todoData.filter(t => !t.is_done).length;
    countEl.textContent = _todoData.length === 0 ? '0건' : pending > 0 ? `${pending}건 남음` : '모두 완료';
}

function renderCalendar() {
    const el = document.getElementById('todoCalendar');
    if (!el) return;

    const y = _todoViewMonth.getFullYear();
    const m = _todoViewMonth.getMonth();
    const monthLabel = document.getElementById('todoMonthLabel');
    if (monthLabel) monthLabel.textContent = `${y}년 ${m + 1}월`;

    // 6주 그리드: 월 1일이 시작되는 요일부터 42칸
    const firstDow = new Date(y, m, 1).getDay();
    const gridStart = new Date(y, m, 1 - firstDow);
    const today0 = startOfToday();

    // 날짜별 할 일 맵
    const byDate = new Map();
    _todoData.forEach(t => {
        if (t.scheduled_date) {
            const list = byDate.get(t.scheduled_date) || [];
            list.push(t);
            byDate.set(t.scheduled_date, list);
        }
    });

    // 요일 헤더 + 그리드
    const weekdays = ['일', '월', '화', '수', '목', '금', '토'];
    let html = '<div class="cal-weekday-header">';
    weekdays.forEach((w, i) => {
        const cls = i === 0 ? 'sun' : i === 6 ? 'sat' : '';
        html += `<div class="${cls}">${w}</div>`;
    });
    html += '</div><div class="cal-grid">';

    for (let i = 0; i < 42; i++) {
        const d = new Date(gridStart.getFullYear(), gridStart.getMonth(), gridStart.getDate() + i);
        const ymd = fmtYmd(d);
        const isOtherMonth = d.getMonth() !== m;
        const isToday = d.getTime() === today0.getTime();
        const dow = d.getDay();
        const dayCls = dow === 0 ? 'sun' : dow === 6 ? 'sat' : '';
        const classes = ['cal-cell'];
        if (isOtherMonth) classes.push('other-month');
        if (isToday) classes.push('today');

        const items = byDate.get(ymd) || [];
        const visible = items.slice(0, 3);
        const extra = items.length - visible.length;

        let chips = visible.map(t => renderChip(t, d < today0)).join('');
        if (extra > 0) {
            chips += `<span class="cal-more" data-date="${ymd}">+${extra} 더보기</span>`;
        }

        html += `<div class="${classes.join(' ')}" data-date="${ymd}">
            <div class="cal-day-num ${dayCls}">${d.getDate()}</div>
            ${chips}
        </div>`;
    }
    html += '</div>';
    el.innerHTML = html;

    wireCalendarEvents();
}

function renderChip(t, isPastDate) {
    const overdue = isPastDate && !t.is_done ? ' overdue' : '';
    const done = t.is_done ? ' done' : '';
    return `<div class="cal-chip${done}${overdue}" draggable="true" data-id="${t.id}">
        <input type="checkbox" ${t.is_done ? 'checked' : ''} data-id="${t.id}" class="chip-check">
        <span class="chip-text" data-id="${t.id}">${escapeHtml(t.content)}</span>
    </div>`;
}

function renderUnscheduled() {
    const listEl = document.getElementById('unscheduledList');
    const emptyEl = document.getElementById('unscheduledEmpty');
    if (!listEl) return;
    const items = _todoData.filter(t => !t.scheduled_date);
    if (items.length === 0) {
        listEl.innerHTML = '';
        emptyEl.style.display = 'block';
        return;
    }
    emptyEl.style.display = 'none';
    listEl.innerHTML = items.map(t => `
        <div class="cal-chip${t.is_done ? ' done' : ''}" draggable="true" data-id="${t.id}" style="margin-bottom:4px;padding:6px 8px;font-size:12px">
            <input type="checkbox" ${t.is_done ? 'checked' : ''} data-id="${t.id}" class="chip-check">
            <span class="chip-text" data-id="${t.id}" style="flex:1">${escapeHtml(t.content)}</span>
            <button class="btn-icon" data-action="delete" data-id="${t.id}" title="삭제" style="font-size:11px;padding:0 4px;color:var(--error)">✕</button>
        </div>
    `).join('');
    wireUnscheduledEvents();
}

function wireCalendarEvents() {
    // Task 12~14에서 채움
}

function wireUnscheduledEvents() {
    // Task 12~14에서 채움
}

function shiftTodoMonth(delta) {
    const y = _todoViewMonth.getFullYear();
    const m = _todoViewMonth.getMonth() + delta;
    _todoViewMonth = new Date(y, m, 1);
    renderCalendar();
}

function goTodoToday() {
    const n = new Date();
    _todoViewMonth = new Date(n.getFullYear(), n.getMonth(), 1);
    renderCalendar();
}

async function addUnscheduledTodo() {
    const input = document.getElementById('todoInput');
    const content = input.value.trim();
    if (!content) return;
    try {
        await api('/api/todos/', { method: 'POST', body: JSON.stringify({ content }) });
        input.value = '';
        loadTodos();
    } catch (e) { }
}
```

- [ ] **Step 2: 브라우저에서 달력 렌더 확인**

서버 재시작 후 대시보드 열기. 확인 항목:
- 현재 달의 7×6 그리드 보임
- 오늘 셀이 금색 테두리
- 기존 To-Do들이 미지정 패널(오른쪽)에 표시됨
- 월 이동(◀/▶)/오늘 버튼 동작

드래그/셀 클릭/체크박스는 아직 동작 안 함 (Task 12 이후).

- [ ] **Step 3: 커밋**

```bash
git add static/settings.js
git commit -m "feat(todo-ui): 달력 렌더/월 이동/미지정 목록 뼈대"
```

---

### Task 12: 이벤트 바인딩 — 체크박스 / 삭제 / 인라인 편집

**Files:**
- Modify: `static/settings.js` (`wireCalendarEvents` + `wireUnscheduledEvents` + 헬퍼 추가)

- [ ] **Step 1: 이벤트 바인딩 구현**

`wireCalendarEvents`와 `wireUnscheduledEvents`를 아래처럼 채우고, 파일 내 같은 위치 근처에 헬퍼 함수 추가:

```javascript
function wireCalendarEvents() {
    const root = document.getElementById('todoCalendar');
    if (!root) return;

    // 체크박스
    root.querySelectorAll('.chip-check').forEach(cb => {
        cb.addEventListener('click', e => e.stopPropagation());
        cb.addEventListener('change', e => {
            const id = Number(e.target.dataset.id);
            toggleTodoDone(id, e.target.checked);
        });
    });

    // 인라인 편집 (chip 텍스트 클릭)
    root.querySelectorAll('.chip-text').forEach(sp => {
        sp.addEventListener('click', e => {
            e.stopPropagation();
            editChipInline(Number(e.target.dataset.id), e.target);
        });
    });

    // 셀 빈 영역 클릭 → 그 날짜에 인라인 추가
    root.querySelectorAll('.cal-cell').forEach(cell => {
        cell.addEventListener('click', e => {
            if (e.target !== cell && !e.target.classList.contains('cal-day-num')) return;
            if (cell.classList.contains('other-month')) return;
            const date = cell.dataset.date;
            openCellInlineInput(cell, date);
        });
    });

    // +N 더보기 → 팝오버 (Task 15에서 구현, 지금은 자리만)
    root.querySelectorAll('.cal-more').forEach(el => {
        el.addEventListener('click', e => {
            e.stopPropagation();
            openDayPopover(el.dataset.date, el.closest('.cal-cell'));
        });
    });

    // 드래그 이벤트 (Task 13에서 구현)
    attachDragEvents(root);
}

function wireUnscheduledEvents() {
    const root = document.getElementById('unscheduledList');
    if (!root) return;

    root.querySelectorAll('.chip-check').forEach(cb => {
        cb.addEventListener('click', e => e.stopPropagation());
        cb.addEventListener('change', e => {
            const id = Number(e.target.dataset.id);
            toggleTodoDone(id, e.target.checked);
        });
    });
    root.querySelectorAll('.chip-text').forEach(sp => {
        sp.addEventListener('click', e => {
            e.stopPropagation();
            editChipInline(Number(e.target.dataset.id), e.target);
        });
    });
    root.querySelectorAll('[data-action="delete"]').forEach(btn => {
        btn.addEventListener('click', e => {
            e.stopPropagation();
            deleteTodo(Number(btn.dataset.id));
        });
    });

    // 패널 드롭 타겟 (Task 13)
    attachDragEvents(document.querySelector('.unscheduled-panel'));
}

async function toggleTodoDone(id, isDone) {
    try {
        await api(`/api/todos/${id}`, { method: 'PUT', body: JSON.stringify({ is_done: isDone }) });
        loadTodos();
    } catch (e) { }
}

async function deleteTodo(id) {
    try {
        await api(`/api/todos/${id}`, { method: 'DELETE' });
        loadTodos();
    } catch (e) { }
}

function editChipInline(id, spanEl) {
    if (spanEl.querySelector('input')) return;
    const current = spanEl.textContent;
    spanEl.innerHTML = `<input type="text" value="${current.replace(/"/g, '&quot;')}" class="cal-inline-input"
        onblur="saveChipEdit(${id}, this)"
        onkeydown="if(event.key==='Enter')this.blur();if(event.key==='Escape'){this.dataset.cancel='1';this.blur();}">`;
    const inp = spanEl.querySelector('input');
    inp.focus();
    inp.select();
}

async function saveChipEdit(id, inputEl) {
    if (inputEl.dataset.cancel === '1') { loadTodos(); return; }
    const content = inputEl.value.trim();
    if (!content) { loadTodos(); return; }
    try {
        await api(`/api/todos/${id}`, { method: 'PUT', body: JSON.stringify({ content }) });
        loadTodos();
    } catch (e) { }
}

function openCellInlineInput(cell, date) {
    // 이미 입력 중이면 스킵
    if (cell.querySelector('.cal-inline-input')) return;
    const input = document.createElement('input');
    input.type = 'text';
    input.className = 'cal-inline-input';
    input.placeholder = '할 일...';
    input.addEventListener('keydown', e => {
        if (e.key === 'Enter') {
            const content = input.value.trim();
            input.disabled = true;
            if (content) {
                api('/api/todos/', {
                    method: 'POST',
                    body: JSON.stringify({ content, scheduled_date: date })
                }).then(() => loadTodos()).catch(() => loadTodos());
            } else {
                input.remove();
            }
        } else if (e.key === 'Escape') {
            input.remove();
        }
    });
    input.addEventListener('blur', () => {
        // 엔터가 아니면 취소
        setTimeout(() => { if (input.parentNode) input.remove(); }, 100);
    });
    cell.appendChild(input);
    input.focus();
}
```

상단 `wireCalendarEvents`/`wireUnscheduledEvents` 안에서 호출하는 `attachDragEvents`와 `openDayPopover`는 Task 13/14에서 구현. **함수가 아직 없으면 자바스크립트 런타임 에러가 뜨므로**, 지금은 아래 스텁(빈 함수)을 파일 어딘가에 임시로 추가:

```javascript
function attachDragEvents(_el) { /* Task 13에서 구현 */ }
function openDayPopover(_date, _cell) { /* Task 15에서 구현 */ }
```

- [ ] **Step 2: 브라우저에서 수동 검증**

- 체크박스 토글 → 취소선 적용, 서버 반영
- chip 텍스트 클릭 → 인라인 편집 입력창 열리고 엔터로 저장
- ✕ 버튼 (미지정 패널) → 삭제
- 달력 빈 셀 클릭 → 인라인 입력창 열림, 엔터로 그 날짜에 chip 추가
- Esc/blur로 취소

- [ ] **Step 3: 커밋**

```bash
git add static/settings.js
git commit -m "feat(todo-ui): 체크/편집/삭제/셀클릭 이벤트 바인딩"
```

---

### Task 13: 드래그 & 드롭

**Files:**
- Modify: `static/settings.js` (`attachDragEvents` 실구현)

- [ ] **Step 1: `attachDragEvents` 스텁 제거 후 실구현으로 교체**

Task 12에서 넣은 스텁 `function attachDragEvents(_el) { /* ... */ }`를 아래로 교체:

```javascript
function attachDragEvents(container) {
    if (!container) return;

    // chip 드래그 소스 (달력/미지정 공용)
    container.querySelectorAll('.cal-chip').forEach(chip => {
        chip.addEventListener('dragstart', e => {
            _draggedTodoId = Number(chip.dataset.id);
            e.dataTransfer.setData('text/plain', String(_draggedTodoId));
            e.dataTransfer.effectAllowed = 'move';
            chip.classList.add('dragging');
        });
        chip.addEventListener('dragend', () => {
            chip.classList.remove('dragging');
            _draggedTodoId = null;
            document.querySelectorAll('.drop-target').forEach(el => el.classList.remove('drop-target'));
        });
    });

    // 드롭 타겟 (달력 셀)
    container.querySelectorAll('.cal-cell').forEach(cell => {
        cell.addEventListener('dragover', e => {
            e.preventDefault();
            e.dataTransfer.dropEffect = 'move';
            cell.classList.add('drop-target');
        });
        cell.addEventListener('dragleave', e => {
            if (!cell.contains(e.relatedTarget)) cell.classList.remove('drop-target');
        });
        cell.addEventListener('drop', e => {
            e.preventDefault();
            cell.classList.remove('drop-target');
            const id = Number(e.dataTransfer.getData('text/plain') || _draggedTodoId);
            if (!id) return;
            const newDate = cell.dataset.date;
            applyTodoReschedule(id, newDate);
        });
    });

    // 드롭 타겟 (미지정 패널) — container 자체가 패널인 경우
    if (container.classList && container.classList.contains('unscheduled-panel')) {
        container.addEventListener('dragover', e => {
            e.preventDefault();
            e.dataTransfer.dropEffect = 'move';
            container.classList.add('drop-target');
        });
        container.addEventListener('dragleave', e => {
            if (!container.contains(e.relatedTarget)) container.classList.remove('drop-target');
        });
        container.addEventListener('drop', e => {
            e.preventDefault();
            container.classList.remove('drop-target');
            const id = Number(e.dataTransfer.getData('text/plain') || _draggedTodoId);
            if (!id) return;
            applyTodoReschedule(id, null);
        });
    }
}

function applyTodoReschedule(id, newDate) {
    const item = _todoData.find(t => t.id === id);
    if (!item) return;
    const current = item.scheduled_date || null;
    if (current === newDate) return;  // 같은 날짜 드롭 → 무시
    api(`/api/todos/${id}`, {
        method: 'PUT',
        body: JSON.stringify({ scheduled_date: newDate })
    }).then(() => loadTodos()).catch(() => loadTodos());
}

// 드래그 중 페이지 이탈/탭 전환 대비 글로벌 클린업
document.addEventListener('dragend', () => {
    document.querySelectorAll('.drop-target').forEach(el => el.classList.remove('drop-target'));
    document.querySelectorAll('.dragging').forEach(el => el.classList.remove('dragging'));
});
```

- [ ] **Step 2: 브라우저 수동 검증**

- 달력 chip → 다른 셀 드래그 → 날짜 변경 반영
- 달력 chip → 미지정 패널 드래그 → 미지정으로 이동
- 미지정 항목 → 달력 셀 드래그 → scheduled_date 설정
- 같은 셀에 드롭 → 아무 일 없음 (콘솔 네트워크 탭에서 PUT 호출 없음 확인)
- 영역 밖 드롭 → 아무 일 없음
- 드래그 중 Esc 누르고 다른 탭 이동 → 복귀 시 drop-target/dragging 클래스가 남아있지 않음

- [ ] **Step 3: 커밋**

```bash
git add static/settings.js
git commit -m "feat(todo-ui): 드래그&드롭으로 일정 변경"
```

---

### Task 14: 과거 미완료 `overdue` 스타일 + 완료 chip 회색 확인

**Files:**
- 이미 Task 11의 `renderChip`에서 `isPastDate && !t.is_done` 로직으로 `overdue` 클래스를 붙이고 있음. 별도 구현 불필요.

- [ ] **Step 1: 브라우저 검증**

- 어제 또는 이전 날짜에 미완료 chip을 만들어 빨강 배경/글자인지 확인
- 같은 chip 완료 체크 → `overdue` 제거되고 `done`(회색 + 취소선)만 남는지 확인

필요 시 `renderChip`을 조정 (예: overdue와 done이 겹칠 때 done 우선으로 하려면 `const overdue = isPastDate && !t.is_done ? ' overdue' : '';` 로직이 이미 `!t.is_done` 조건이라 자연스럽게 그 조건을 만족).

- [ ] **Step 2: (조정한 경우) 커밋**

없으면 스킵.

```bash
git add static/settings.js
git commit -m "fix(todo-ui): overdue/done 표시 조정"
```

---

### Task 15: `+N 더보기` 팝오버

**Files:**
- Modify: `static/settings.js` (`openDayPopover` 실구현)

- [ ] **Step 1: 스텁 제거 후 실구현**

Task 12의 스텁 `function openDayPopover(_date, _cell)` 을 아래로 교체:

```javascript
function openDayPopover(date, cell) {
    // 이미 열려있으면 닫기
    const existing = document.querySelector('.cal-popover');
    if (existing) existing.remove();

    const items = _todoData.filter(t => t.scheduled_date === date);
    const today0 = startOfToday();
    const d = parseYmd(date);
    const isPast = d < today0;

    const pop = document.createElement('div');
    pop.className = 'cal-popover';
    const label = `${d.getMonth() + 1}/${d.getDate()}`;
    pop.innerHTML = `
        <div style="font-size:12px;font-weight:600;color:var(--gold);margin-bottom:8px">${label} 할 일 (${items.length})</div>
        <div style="display:flex;gap:6px;margin-bottom:8px">
            <input type="text" class="cal-popover-input" placeholder="추가..." style="flex:1;padding:4px 8px;background:var(--bg-input);border:1px solid var(--border);border-radius:4px;color:var(--text-primary);font-size:12px">
        </div>
        <div class="cal-popover-list">
            ${items.map(t => {
                const overdue = isPast && !t.is_done ? ' overdue' : '';
                return `
                    <div class="cal-chip${t.is_done ? ' done' : ''}${overdue}" data-id="${t.id}" style="margin-bottom:4px;padding:4px 6px">
                        <input type="checkbox" ${t.is_done ? 'checked' : ''} data-id="${t.id}" class="chip-check">
                        <span class="chip-text" data-id="${t.id}" style="flex:1">${escapeHtml(t.content)}</span>
                        <button class="btn-icon" data-action="delete" data-id="${t.id}" style="font-size:11px;padding:0 4px;color:var(--error)">✕</button>
                    </div>`;
            }).join('')}
        </div>
    `;
    document.body.appendChild(pop);

    // 셀 기준 위치 고정
    const rect = cell.getBoundingClientRect();
    pop.style.left = `${rect.left + window.scrollX}px`;
    pop.style.top = `${rect.bottom + window.scrollY + 4}px`;

    // 이벤트: 입력 추가
    const input = pop.querySelector('.cal-popover-input');
    input.focus();
    input.addEventListener('keydown', e => {
        if (e.key === 'Enter') {
            const content = input.value.trim();
            if (!content) return;
            api('/api/todos/', {
                method: 'POST',
                body: JSON.stringify({ content, scheduled_date: date })
            }).then(() => { pop.remove(); loadTodos(); });
        } else if (e.key === 'Escape') {
            pop.remove();
        }
    });

    // 체크/삭제/편집 이벤트
    pop.querySelectorAll('.chip-check').forEach(cb => {
        cb.addEventListener('change', e => {
            toggleTodoDone(Number(e.target.dataset.id), e.target.checked);
            pop.remove();
        });
    });
    pop.querySelectorAll('[data-action="delete"]').forEach(btn => {
        btn.addEventListener('click', e => {
            e.stopPropagation();
            deleteTodo(Number(btn.dataset.id));
            pop.remove();
        });
    });
    pop.querySelectorAll('.chip-text').forEach(sp => {
        sp.addEventListener('click', e => {
            e.stopPropagation();
            editChipInline(Number(e.target.dataset.id), e.target);
        });
    });

    // 바깥 클릭 시 닫힘
    setTimeout(() => {
        document.addEventListener('click', function closePop(ev) {
            if (!pop.contains(ev.target)) {
                pop.remove();
                document.removeEventListener('click', closePop);
            }
        });
    }, 0);
}
```

- [ ] **Step 2: 브라우저 수동 검증**

- 한 날짜에 할 일 5개 생성 → `+2 더보기` 배지 표시
- 배지 클릭 → 팝오버 열림, 5개 모두 표시, 상단 입력으로 추가 가능
- 팝오버 내부에서 체크/편집/삭제 동작
- 바깥 클릭 시 닫힘
- Esc로 닫힘

- [ ] **Step 3: 커밋**

```bash
git add static/settings.js
git commit -m "feat(todo-ui): +N 더보기 팝오버로 일자 상세 조작"
```

---

## Phase 4 — 최종 검증

### Task 16: 전체 스모크 테스트 + 린트

- [ ] **Step 1: 전체 백엔드 테스트**

Run: `pytest tests/ -q`
Expected: 전체 PASS.

- [ ] **Step 2: Ruff**

Run: `ruff check .`
Expected: `All checks passed!` 또는 이슈 수정.

- [ ] **Step 3: 프론트엔드 수동 스모크 체크리스트**

아래 전부 통과 확인. 하나라도 실패하면 원인 파악 + 수정 + 해당 단계 커밋. spec 6.2절 동일 내용:

기본 동작:
- [ ] 대시보드 진입 시 달력 표시, 오늘 셀 금색 강조
- [ ] 기존 할 일(scheduled_date=null)이 미지정 패널에 표시
- [ ] 빈 셀 클릭 → 입력 → 엔터 → 해당 날짜 셀에 chip 반영
- [ ] 미지정 입력 → 엔터 → 미지정 패널에 반영
- [ ] chip 체크박스 → 취소선 + 회색
- [ ] chip 텍스트 클릭 → 인라인 편집 저장
- [ ] 미지정 패널 ✕ → 삭제

드래그 & 드롭:
- [ ] 셀 chip → 다른 셀 → 날짜 변경
- [ ] 셀 chip → 미지정 패널 → scheduled_date=null
- [ ] 미지정 항목 → 셀 → scheduled_date 설정
- [ ] 같은 셀에 드롭 → 네트워크 탭에 PUT 없음
- [ ] 영역 밖 드롭 → 아무 일 없음
- [ ] 드래그 중 Esc/탭 전환 → 잔여 클래스 없음

월 이동 & 오버플로:
- [ ] ◀/▶ 전환 (API 호출 없이 필터만)
- [ ] [오늘] 버튼 → 현재 월 복귀
- [ ] 한 날짜 4개 이상 → 3개 + `+N 더보기`
- [ ] `+N` 클릭 → 팝오버, 내부 CRUD 동작
- [ ] 팝오버 바깥 클릭 → 닫힘

엣지:
- [ ] 어제 이전 날짜 미완료 chip → 빨강
- [ ] 과거 날짜 셀 클릭 → 추가 가능
- [ ] 다음달 여분 셀 → 드롭 OK, 클릭 입력 불가
- [ ] 빈 content Enter → 추가 안 됨
- [ ] Esc로 입력 취소

- [ ] **Step 4: 최종 커밋 (필요 시) & 작업 요약**

검증 중 수정이 있었으면 해당 변경을 커밋. 모두 통과했으면 스킵.

```bash
git log --oneline -20   # 이번 기능의 커밋 확인
```

---

## 범위 외 확인

아래는 이번 계획에 **포함되지 않음** (설계서 7장 참조):

- 주간/일간 뷰, 마감일, 반복, 카테고리/태그/우선순위, 사용자 격리, 자동 연계, 완료 아카이브, 주간 통계, 터치/모바일 드래그, 알림, 삭제 확인창

필요 시 별도 설계로 추가한다.
