# 로스팅 이벤트 기록 카드 개편 — 화력변경 이벤트 → 화력/온도 슬롯

**날짜**: 2026-04-13
**상태**: 설계 승인 대기 중
**영역**: 로스팅 탭, 로스팅 기록 탭 상세

## 1. 배경 / 문제

현재 로스팅 탭의 **이벤트 기록 카드**는 우측 패널 하단에 위치하며, 2단 그리드로 "현재 배치 이벤트"와 "직전 배치 이벤트"를 나란히 보여준다. 직전 배치 이벤트는 흐림 처리(opacity 0.5)되어 참고용으로만 표시된다.

화력 변경을 기록하려면 상단 이벤트 단축키 카드의 **"화력변경"** 버튼을 눌러 모달을 띄우고, 매번 온도와 화력값을 입력한 뒤 저장해야 한다. 이 플로우는 로스팅 중에 여러 번 반복되면서 번거롭다는 판단.

또한 "직전 배치 이벤트"는 실제 사용 빈도가 낮고, 차지하는 공간만큼의 가치를 못 주고 있다.

## 2. 목표

1. **이벤트 기록 카드의 좌우 컬럼을 재편성**: 좌측은 화력/온도 **입력 슬롯**, 우측은 **현재 배치 이벤트 로그**.
2. **HEAT_CHANGE 이벤트 개념 폐기**: 프론트엔드의 UI/JS/모달과 백엔드 스키마 검증 모두에서 제거.
3. **과거 세션의 HEAT_CHANGE 데이터는 DB에 그대로 보존**하고 기록 상세 화면에서 기존처럼 표시.
4. **자동 저장 + 부분 입력 허용** UX로 로스팅 중 빠른 기록을 지원.

## 3. 범위 / 제외

### 범위
- `static/index.html`: 이벤트 기록 카드 레이아웃 변경, 화력변경 버튼/모달 제거
- `static/roasting.js`: 슬롯 렌더/저장 로직 추가, 화력변경 관련 함수 제거
- `static/roasting-records.js`: 기록 상세 카드에 화력/온도 입력 블록 추가
- `models.py`: `SessionHeatSlot` 테이블 추가, `RoastingSession`에 `heat_slots` 릴레이션
- `schemas/roasting.py`: `HeatSlotUpsert`, `HeatSlotResponse` 추가, `SessionDetailResponse.heat_slots` 추가, `SessionEventCreate.event_type` 정규식에서 `HEAT_CHANGE` 제외
- `routers/roasting.py`: `PUT /sessions/{id}/heat-slots/{slot_index}`, `DELETE /sessions/{id}/heat-slots/{slot_index}` 추가, `_session_to_detail`에 `heat_slots` 포함
- `main.py`: `_ensure_columns()`에 `session_heat_slots` 테이블 생성 블록 추가

### 제외 (하지 않는 것)
- **좌측 17분 온도 로그 테이블** (건드리지 않음, "직전 배치" 온도 컬럼 포함 그대로 유지)
- **메모 카드** (그대로)
- **과거 HEAT_CHANGE 데이터 마이그레이션/삭제** (그대로 둠)
- **기록 탭 상세의 이벤트 타임라인**은 기존 로직 유지 (HEAT_CHANGE 렌더링 코드 그대로 — 과거 세션 호환)
- **밸리데이션** (온도/화력 범위 체크, 음수 차단 등 하지 않음)

## 4. 설계

### 4.1 화면 레이아웃

**이벤트 기록 카드 (로스팅 탭 우측 하단)**
```
┌─ 이벤트 기록 ───────────────────────────────┐
│  [화력/온도 입력]       │  [현재 배치 이벤트] │
│                         │                     │
│  #  온도    화력        │  · TP 5:30 175℃    │
│  1  [   ]  [    ]       │  · 1차크랙 12:45   │
│  2  [   ]  [    ]       │  · 종료 13:40 204℃ │
│  3  [   ]  [    ]       │                     │
│  4  [   ]  [    ]       │                     │
│  5  [   ]  [    ]       │                     │
│  6  [   ]  [    ]       │                     │
│  [+ 추가]               │                     │
└─────────────────────────────────────────────┘
```
- 좌측 컬럼: 슬롯 테이블 + "추가" 버튼. 7번째부터 행 끝에 `-` 삭제 버튼 표시(최소 6개 유지).
- 우측 컬럼: 기존 `#rstEventLog` (현재 배치) — DOM 이동 + 폭 조정.
- 기존 `#rstPrevEventLog`와 관련 DOM/CSS/JS 모두 제거.

**이벤트 단축키 카드 (로스팅 탭 우측 상단)**
- `[ TP ] [ 화력변경 ] [ 1차크랙 ] [ 종료 ]` → `[ TP ] [ 1차크랙 ] [ 종료 ]`
- "화력변경" 버튼과 화력변경 모달 DOM 제거.

### 4.2 데이터 모델

**새 테이블: `session_heat_slots`**
```python
class SessionHeatSlot(Base):
    __tablename__ = "session_heat_slots"
    id = Column(Integer, primary_key=True, autoincrement=True)
    session_id = Column(Integer, ForeignKey("roasting_sessions.id", ondelete="CASCADE"), nullable=False)
    slot_index = Column(Integer, nullable=False)  # 1-based
    temp = Column(Float, nullable=True)
    heat = Column(Float, nullable=True)

    __table_args__ = (
        UniqueConstraint("session_id", "slot_index", name="uq_session_slot"),
    )
```

**마이그레이션**: `main.py`의 `_ensure_columns()`에 새 테이블 생성 블록 추가 (기존 패턴 따름):
```python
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
    conn.commit()
```

### 4.3 API

**업서트 + 삭제 통합 엔드포인트**
```
PUT /api/roasting/sessions/{session_id}/heat-slots/{slot_index}
Body: { "temp": float|null, "heat": float|null }
동작:
  - temp와 heat 둘 다 null → 해당 (session_id, slot_index) 행 DELETE
  - 하나라도 값이 있음 → UPSERT (없으면 INSERT, 있으면 UPDATE)
응답: 200 OK { "deleted": bool, "slot_index": int, "temp": ..., "heat": ... }
```

**명시적 삭제 (슬롯 추가/삭제 버튼에서 사용)**
```
DELETE /api/roasting/sessions/{session_id}/heat-slots/{slot_index}
응답: 200 OK
```

**조회 (세션 상세에 포함)**
```
GET /api/roasting/sessions/{id}
응답에 추가:
{
  ...,
  "heat_slots": [
    {"slot_index": 1, "temp": 180, "heat": 70},
    {"slot_index": 2, "temp": 185, "heat": 65}
  ]
}
```
`slot_index` 오름차순 정렬.

### 4.4 프론트엔드 동작

#### 초기 상태 — 세션 시작 / 재개
- **새 세션**: slot_index 1~6 빈 슬롯 UI 렌더 (DB에 아무것도 없음).
- **재개**: `GET /sessions/{id}` 로 불러온 `heat_slots` 로 복원. 렌더 규칙:
  - **상시 슬롯** slot_index 1~6은 항상 렌더 — 저장된 값이 있으면 채우고, 없으면 빈 행.
  - **추가 슬롯** slot_index ≥ 7은 저장된 것만 렌더 (오름차순, gap 허용).
  - 예: 저장된 slot_index=[1,2] → 1~6 렌더 (#3~6 빈 행)
  - 예: 저장된 slot_index=[1,2,3,8] → 1~6 렌더 (#4~6 빈 행) + #8 렌더 = 총 7행
  - 예: 저장된 없음 → 1~6 빈 행
- **행 "#" 컬럼에는 slot_index 그대로 표시** (재정렬 없음).

#### 입력 & 자동 저장
- 각 슬롯에 `<input type="number" step="0.1">` 2개 (온도, 화력).
- 사용자가 입력 후 **blur 또는 Enter** 시 해당 slot_index에 `PUT` 호출.
- **부분 입력 허용**: 온도만 또는 화력만 있어도 저장 (상대는 null).
- **완전 비움 = 삭제**: 두 셀을 다 지우면 PUT body가 `{temp: null, heat: null}`이 되고, 서버가 해당 row를 DELETE. 프론트에서는 해당 슬롯을 빈 상태로 표시(삭제된 것처럼 보이지 않고 "비어있음"으로 보임).
- **실패 시**: 토스트로 에러 메시지 표시. 재시도는 사용자가 다시 입력하면 됨.

#### 슬롯 추가 / 삭제 버튼
규칙을 단순하게:
- **slot_index 1~6은 "상시 슬롯"** — UI에 항상 존재. 삭제 버튼 없음. 빈 값이어도 빈 행으로 렌더.
- **slot_index 7 이상은 "추가 슬롯"** — `+ 추가` 버튼으로 만들어지고, 행 끝에 `-` 삭제 버튼 있음.

**`+ 추가`** 동작:
- 새 slot_index = `현재 렌더된 행들의 최대 slot_index + 1` (렌더된 행이 1~6뿐이면 다음은 7)
- UI에만 추가됨 — DB에는 값이 채워져야 실제 INSERT 발생.

**`-` 삭제** 동작:
- 해당 슬롯 행을 UI에서 제거
- DB에 값이 있었다면 `DELETE /heat-slots/{slot_index}` 호출
- 삭제 후 다른 slot_index 재정렬하지 않음 — gap 허용
- 예: 렌더된 행 1~8에서 #7 삭제 → 1~6, 8 렌더. "+ 추가" 누르면 새 행은 #9.

#### HEAT_CHANGE 관련 코드 정리 (프론트)
다음 제거:
- `rstOpenHeatChangeModal()`, `rstConfirmHeatChange()` — JS 함수
- 화력변경 단축키 버튼 — HTML
- 화력변경 모달 DOM — HTML
- 이벤트 편집 모달(`rstOpenEventEditModal`)의 HEAT_CHANGE 분기 제거 (`valueGroup` 관련 코드)
- `rstEditEventValue`, `rstEditEventValueGroup` DOM

**엣지 케이스 방어**: 배포 이전에 생성되어 HEAT_CHANGE 이벤트를 가진 세션을 사용자가 **재개**할 경우, 라이브 화면의 이벤트 로그에 HEAT_CHANGE 이벤트가 나타나서는 안 됨 (클릭 시 편집 모달이 HEAT_CHANGE 분기를 모르므로 저장 시 값 손상 위험). 해결:
- `_refreshEventLog()` 가 이벤트 리스트를 렌더할 때 `event_type === 'HEAT_CHANGE'` 는 필터링하여 렌더하지 않음.
- 단, 기록 탭 상세 화면에서는 그대로 렌더 (읽기 전용이므로 안전).

#### HEAT_CHANGE 관련 코드 정리 (백엔드)
- `SessionEventCreate.event_type` 정규식: `^(TP|HEAT_CHANGE|FIRST_CRACK|END)$` → `^(TP|FIRST_CRACK|END)$`
- `routers/roasting.py`의 POST `/sessions/{id}/events` 는 이 검증을 따라가므로 별도 수정 불필요.
- `_session_to_detail`의 이벤트 직렬화 코드는 event_type에 관계없이 모두 반환하므로 **수정하지 않음** (과거 HEAT_CHANGE 데이터는 그대로 조회됨).

### 4.5 기록 탭 상세 화면

`static/roasting-records.js`의 `loadRstRecordDetail` 에 "이벤트 타임라인" 블록 **바로 다음**에 새 블록 삽입:

```
┌─ 화력/온도 입력 ─────────────┐
│ #   온도      화력           │
│ 1   180.0℃   70              │
│ 2   185.0℃   65              │
│ 3   195.0℃   60              │
└──────────────────────────────┘
```
- `s.heat_slots`가 빈 배열이면 블록 전체를 숨김.
- `slot_index` 오름차순 정렬.
- 온도만 있거나 화력만 있는 슬롯은 반대쪽 셀에 `-` 표시.
- 기존 카드 스타일(`--bg-elevated`, `--border` 등)과 일관되게.

배치 순서:
1. 히어로 헤더
2. 핵심 지표 카드 그리드
3. 머신 설정
4. 메모
5. 이벤트 타임라인 (HEAT_CHANGE 포함, 기존 그대로)
6. **화력/온도 입력 (신규)**
7. 온도 로그 테이블

## 5. 검증 방안

### 백엔드
- `python -c "from routers.roasting import list_sessions; ..."` 스타일 스모크 테스트로 PUT/DELETE/GET 엔드포인트 직접 호출 검증.
- 새 세션 생성 → PUT으로 슬롯 저장 → GET /sessions/{id} 응답에 `heat_slots` 들어오는지 확인.
- PUT에 `{temp: null, heat: null}` 보내서 DELETE 동작 검증.
- `SessionEventCreate` 에 `event_type="HEAT_CHANGE"`로 POST 시도하면 422 (pydantic validation error) 응답 확인.

### 프론트엔드
- 로스팅 탭 진입 → 세션 시작 → 이벤트 기록 카드 좌측에 빈 슬롯 6개 보이는지.
- 슬롯에 값 입력 → blur → 네트워크 탭에서 PUT 호출 확인 → 새로고침 후 값 복원 확인.
- `+` 추가 버튼으로 7~8번째 슬롯 추가 → `-` 로 삭제.
- 처음 6개에는 `-` 버튼 없음 확인.
- "화력변경" 버튼과 모달이 더 이상 없는지 확인.
- 기록 탭 상세 열기 → 새 세션은 "화력/온도 입력" 블록 표시 / 과거 세션은 기존 HEAT_CHANGE 타임라인만 보이고 새 블록 없음 확인.

### 회귀 체크
- 기존 이벤트(TP, 1차크랙, 종료) 버튼 작동 확인.
- 이벤트 편집 모달에서 TP/1차크랙/종료 편집 시 화력값 관련 UI가 완전히 사라졌는지.
- 세션 삭제 시 해당 세션의 heat_slots 행이 CASCADE로 함께 삭제되는지.

## 6. 영향 파일 요약

| 파일 | 변경 |
|---|---|
| `models.py` | `SessionHeatSlot` 클래스 추가, `RoastingSession.heat_slots` relationship |
| `schemas/roasting.py` | `HeatSlotUpsert`, `HeatSlotResponse` 추가, `SessionDetailResponse.heat_slots` 추가, `SessionEventCreate.event_type` 정규식 수정 |
| `routers/roasting.py` | PUT/DELETE heat-slots 엔드포인트, `_session_to_detail`에 `heat_slots` 머지 |
| `main.py` | `_ensure_columns()`에 `session_heat_slots` 생성 블록 |
| `static/index.html` | 이벤트 기록 카드 레이아웃 수정, 화력변경 버튼/모달 제거, 새 슬롯 테이블 DOM |
| `static/roasting.js` | 슬롯 렌더/저장/추가/삭제 로직, `rstOpenHeatChangeModal`/`rstConfirmHeatChange` 제거, 이벤트 편집 모달 HEAT_CHANGE 분기 제거 |
| `static/roasting-records.js` | 상세 카드에 화력/온도 입력 블록 렌더 |
