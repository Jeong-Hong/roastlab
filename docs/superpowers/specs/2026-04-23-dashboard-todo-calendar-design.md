# 대시보드 To-Do 달력 업그레이드 설계서

**작성일**: 2026-04-23
**대상**: 대시보드 탭의 To-Do List 카드를 달력형 인터페이스로 교체
**비유**: 사무실 화이트보드에 붙은 월간 달력과 옆쪽의 미지정 포스트잇 영역

---

## 1. 배경 및 목적

현재 대시보드의 To-Do 카드는 단순 입력창 + 리스트 구조로, 할 일을 "언제 할 것인지" 계획할 수 없다. 사용자는 화이트보드 달력처럼 날짜 칸에 할 일을 배치하고, 드래그로 일정을 옮기고, 날짜가 아직 정해지지 않은 할 일은 옆 영역에 따로 모아두는 UX를 원한다.

### 결정된 사항
- **날짜 의미**: 예정일 (Schedule). "이 날에 할 일". 마감/연체 개념 없음.
- **날짜 없음 허용**: 날짜 미지정 할 일도 공존 (별도 "미지정" 패널에 표시)
- **기존 To-Do 카드 교체**: 달력 중심 카드 하나로 대체
- **월간 뷰만**: 주간/일간 뷰 없음 (YAGNI)
- **상호작용**: 날짜 칸 클릭으로 추가, 드래그 & 드롭으로 날짜 이동
- **셀 오버플로**: 최대 3개 + `+N 더보기` 배지 → 클릭 시 팝오버
- **과거 미완료**: 원래 날짜에 그대로 두고 빨강 강조 (자동 이동 없음)
- **사용자 격리**: 없음 (공용 유지)
- **미지정 패널 위치**: 달력 오른쪽 사이드바 (75 : 25 비율)
- **완료 표시**: 회색 + 취소선으로 셀에 유지 (숨김 아님)
- **드래그 구현**: HTML5 native `draggable` + `dragover`/`drop` (라이브러리 無)

---

## 2. 아키텍처

### 2.1 DB 변경
`todo_items` 테이블에 컬럼 **하나** 추가:

```
scheduled_date  DATE  NULL
```

- 기존 레코드는 `NULL` → 자동으로 "미지정" 목록에 편입 (데이터 손실 없음)
- 인덱스 `idx_todos_scheduled_date` 추가 (월간 필터 최적화)
- SQLite `ALTER TABLE todo_items ADD COLUMN scheduled_date DATE` 한 줄 마이그레이션

### 2.2 API 변경

| 엔드포인트 | 변경 내용 |
|---|---|
| `GET /api/todos/` | 응답에 `scheduled_date` 필드 추가. 전체 리스트 그대로 반환 (클라 측 월별 필터로 충분) |
| `POST /api/todos/` | body에 `scheduled_date?: "YYYY-MM-DD"` (선택) |
| `PUT /api/todos/{id}` | body에 `scheduled_date?: "YYYY-MM-DD" \| null` 허용. 명시적 `null`은 미지정 이동. Pydantic `model_fields_set`으로 "키 없음"과 "null" 구분 |
| `DELETE /api/todos/{id}` | 변경 없음 |

**새 엔드포인트는 추가하지 않음** — `/calendar` 전용 뷰는 YAGNI.

### 2.3 스키마 (`schemas/common.py`)

```python
class TodoCreate(BaseModel):
    content: str = Field(..., min_length=1, max_length=500)
    scheduled_date: Optional[date] = None

class TodoUpdate(BaseModel):
    content: Optional[str] = Field(None, min_length=1, max_length=500)
    is_done: Optional[bool] = None
    scheduled_date: Optional[date] = None

class TodoResponse(BaseModel):
    id: int
    content: str
    is_done: bool
    scheduled_date: Optional[date]
    created_at: datetime
```

### 2.4 감사로그 규칙
- 날짜 신규 지정: `할 일 추가: "..." (예정일 4/25)`
- 날짜 변경: `할 일 예정일 변경: "..." 4/23 → 4/25`
- 날짜 제거: `할 일 미지정으로 이동: "..."`

---

## 3. 컴포넌트 / 레이아웃

### 3.1 전체 구조

```
+-------------------------------------------------------------------+
|  할 일 달력                     <  2026년 4월  >   [오늘]         |
+----------------------------------------+--------------------------+
|  일  월  화  수  목  금  토            |  미지정                  |
|  +--+--+--+--+--+--+--+                |  +--------------------+  |
|  |  |  | 1| 2| 3| 4| 5|                |  | [입력창       + ]  |  |
|  +--+--+--+--+--+--+--+                |  +--------------------+  |
|  | 6| 7| 8| 9|10|11|12|   월간 7xN     |  | [ ] 생두 주문       |  |
|  +--+--+--+--+--+--+--+                |  | [ ] 장비 점검       |  |
|  | ...                                 |  | [ ] ...             |  |
|  +--+--+--+--+--+--+--+                |  +--------------------+  |
|             75%                        |          25%             |
+----------------------------------------+--------------------------+
```

### 3.2 컴포넌트 구성 (모두 `static/settings.js` 내부 함수)

| 컴포넌트 | 역할 |
|---|---|
| **Calendar Header** | 월 이동 (`<` / `년·월` / `>` / `[오늘]`), 상태 `_todoViewMonth` |
| **Calendar Grid** | 월간 7×N 그리드. 요일 헤더 + 날짜 셀. 이전달/다음달 여분 셀은 흐리게 |
| **Day Cell** | 날짜 숫자 + 본문(chip 최대 3개 + `+N 더보기`). 오늘은 금색 배경. 빈 영역 클릭 → 입력 모드 |
| **Day Popover** | `+N 더보기` 또는 꽉 찬 셀 클릭 시 셀 위에 절대 위치로 열림. 그 날 전체 리스트 + 입력 + CRUD |
| **Unscheduled Panel** | 사이드바. 상단 입력창 + 스크롤 목록. 드래그 소스/목적지 양쪽 |
| **Todo Chip** | 달력 셀 내 단일 항목 표기 (`[ ] 제목`). 드래그 소스. 클릭으로 인라인 편집 |

### 3.3 상태 관리 (모듈 스코프 변수)

```js
let _todoData = [];              // 전체 리스트 (API 응답 원본)
let _todoViewMonth = new Date(); // 현재 보는 년·월 (1일로 정규화)
let _draggedTodoId = null;       // 드래그 중 항목 ID
```

### 3.4 파일 배치
- `static/settings.js` 기존 To-Do 섹션(495~598줄)을 달력 로직으로 교체
- `static/index.html` To-Do 카드 블록(277~293줄) 새 마크업으로 교체
- `static/pages.css`에 달력 전용 클래스 추가:
  `.todo-calendar`, `.cal-header`, `.cal-grid`, `.cal-cell`, `.cal-cell.today`, `.cal-cell.other-month`, `.cal-chip`, `.cal-chip.done`, `.cal-chip.overdue`, `.cal-popover`, `.unscheduled-panel`, `.drop-target`, `.dragging`
- 기존 CSS 변수(`--gold`, `--bg-input`, `--border`, `--error`) 재사용

---

## 4. 데이터 플로우

### 4.1 초기 로드
```
loadTodos()
  -> GET /api/todos/
  -> _todoData = 응답 배열
  -> renderCalendar(_todoViewMonth)
       · 해당 월의 7xN 그리드 생성
       · _todoData를 (scheduled_date === null) / (같은 년·월) 필터로 분류
       · 각 셀에 최대 3개 chip 렌더, 초과 시 "+N 더보기"
       · 과거 날짜 + is_done=false 항목은 overdue 클래스
  -> renderUnscheduled()
       · scheduled_date === null 항목만 사이드바에 렌더
```

### 4.2 날짜 칸 빈 자리 클릭 → 해당 날짜로 추가
```
셀 빈 영역 클릭
  -> 해당 셀에 <input> 인라인 주입, autofocus
  -> Enter 입력
  -> POST /api/todos/  body: { content, scheduled_date: "YYYY-MM-DD" }
  -> loadTodos() (전체 재호출)
Esc 또는 빈 입력으로 blur -> 입력 취소
```

### 4.3 미지정 패널 입력 → 날짜 없이 추가
```
미지정 입력창 + Enter
  -> POST /api/todos/  body: { content }  (scheduled_date 생략)
  -> loadTodos()
```

### 4.4 드래그 & 드롭 (HTML5 native)
```
dragstart (chip 또는 미지정 항목)
  -> _draggedTodoId = id
  -> event.dataTransfer.setData('text/plain', String(id))
  -> 소스에 .dragging 클래스 추가

dragover (cal-cell 또는 unscheduled-panel)
  -> event.preventDefault()  // 드롭 허용
  -> 대상에 .drop-target 추가

dragleave
  -> .drop-target 제거

drop
  -> event.preventDefault()
  -> 목적지가 cal-cell이면 date = 셀의 YYYY-MM-DD
     목적지가 unscheduled-panel이면 date = null
  -> 출발지의 scheduled_date가 목적지와 같으면 종료
  -> PUT /api/todos/{id}  body: { scheduled_date: date 또는 null }
  -> loadTodos()
  -> .dragging / .drop-target 정리

dragend (성공/실패 공통)
  -> _draggedTodoId = null
  -> 모든 .dragging / .drop-target 제거
```

### 4.5 기타 CRUD
- **체크박스 토글**: `PUT /api/todos/{id} { is_done }` → `loadTodos()`
- **인라인 편집**: 기존 `editTodoInline` 로직 재사용, `PUT { content }` → `loadTodos()`
- **삭제**: `DELETE /api/todos/{id}` → `loadTodos()`

### 4.6 월 이동
```
<  -> _todoViewMonth = 이전달 1일; renderCalendar() (API 호출 없음)
>  -> _todoViewMonth = 다음달 1일; renderCalendar()
[오늘] -> _todoViewMonth = 이번달 1일; renderCalendar()
```

### 4.7 팝오버 (+N 더보기)
- 셀 위 절대 위치로 열림
- 내부에서 그 날 전체 리스트 + 입력 + CRUD 가능
- 바깥 클릭 시 닫힘 (기존 `toggleStockAlertHelp` 패턴 참고)

### 4.8 공통 규칙
- 모든 변경 후 `loadTodos()` 단일 재호출 (낙관적 업데이트 없음 — 서버가 진실)
- 에러는 기존 `api()` 함수의 토스트로 처리
- 드래그 실패 시 다음 `loadTodos()`가 상태 정정

---

## 5. 에러 처리 / 엣지 케이스

### 5.1 서버
| 케이스 | 처리 |
|---|---|
| `scheduled_date` 잘못된 형식 | Pydantic `date` 검증 → 422 → 토스트 |
| 존재하지 않는 id PUT/DELETE | 기존대로 404 |
| content 빈 문자열 / 500자 초과 | 기존 검증 유지 |
| "키 없음" vs "null" | `payload.model_fields_set`에 `scheduled_date` 포함 시에만 변경 반영 |

### 5.2 클라이언트
| 케이스 | 처리 |
|---|---|
| chip 클릭 ↔ 셀 빈 영역 클릭 충돌 | chip 핸들러에서 `event.stopPropagation()` |
| 달력/사이드바 밖에 드롭 | drop 핸들러가 지정 영역에만 부착, 외부는 자동 무시, `dragend`로 정리 |
| 같은 날짜에 드롭 | API 호출 생략, 드래그 클래스만 제거 |
| 빈 content로 Enter | `trim() === ''`이면 호출 없이 입력 모드 닫기 |
| Esc로 입력 취소 | 기존 `dataset.cancel = '1'` 패턴 유지 |
| 다른 셀 클릭 중 입력 중이던 셀 | `onblur` → 저장/취소 후 제거, 새 셀 입력 모드 열림 |
| 이전/다음달 여분 셀 | 드롭 OK, 클릭 입력은 불허 (`cal-cell.other-month`는 pointer-events 부분 허용) |
| 과거 날짜에 추가/이동 | 허용 (회고용) |
| 완료된 항목 드래그 | 허용 (상태 유지한 채 날짜만 변경) |
| content에 HTML/스크립트 문자 | 기존 `escapeHtml()` 재사용 |
| 공용 사용 중 동시 편집 | 최종 요청이 반영, 다음 `loadTodos()`로 동기화 |
| 드래그 중 탭 전환/페이지 이탈 | `document.addEventListener('dragend', cleanup)` |

### 5.3 "오늘" 판정
- 클라이언트 로컬 시간(`new Date()`) 기준 — 기존 대시보드 다른 부분과 일관

### 5.4 삭제 확인
- 기존 `deleteTodo()` 확인창 없음 유지 (최소 변경 원칙)

---

## 6. 테스트 계획

### 6.1 백엔드 자동 테스트 (`tests/test_todos.py` 확장)

| # | 케이스 | 검증 |
|---|---|---|
| 1 | POST + `scheduled_date` 포함 | 응답 `scheduled_date == "YYYY-MM-DD"` |
| 2 | POST `scheduled_date` 생략 | 응답 `scheduled_date is None` |
| 3 | PUT + `scheduled_date` 변경 | DB 값 변경, 감사로그 "예정일 변경" 기록 |
| 4 | PUT + `scheduled_date: null` 명시 | DB 값 null, 감사로그 "미지정으로 이동" |
| 5 | PUT `scheduled_date` 키 없음 | 기존 값 유지 (`model_fields_set` 동작) |
| 6 | PUT 잘못된 날짜 `"2026-13-40"` | 422 응답 |
| 7 | PUT + `content`만 수정 | scheduled_date 건드리지 않음 |
| 8 | 기존 레코드(마이그레이션 전) 조회 | `scheduled_date is None` 반환 |
| 9 | GET `/api/todos/` 응답 | `scheduled_date` 필드 포함, 정렬 유지 |

### 6.2 프론트엔드 수동 스모크 테스트

**기본 동작**
- 대시보드 진입 시 달력 표시, 오늘 셀 금색 강조
- 마이그레이션 전 기존 할 일은 미지정 패널에 표시
- 셀 클릭 → 입력 → 엔터 → 해당 날짜 셀에 반영
- 미지정 입력 → 엔터 → 미지정 패널에 반영
- 체크박스 → 취소선 + 회색
- chip 텍스트 클릭/수정 버튼 → 인라인 편집 저장
- 삭제 버튼 → 삭제

**드래그 & 드롭**
- 셀 chip → 다른 셀 → 날짜 변경
- 셀 chip → 미지정 패널 → scheduled_date=null
- 미지정 항목 → 셀 → scheduled_date 설정
- 같은 셀에 드롭 → API 호출 없음
- 영역 밖 드롭 → 아무 일 없음
- 드래그 중 Esc/탭 전환 → 상태 정리

**월 이동 & 오버플로**
- `<` / `>` → 전/다음달 (API 호출 없이 필터만)
- `[오늘]` → 현재 월로 복귀
- 한 날짜 4개 이상 → 3개 + `+N 더보기`
- `+N 더보기` 클릭 → 팝오버, 내부 CRUD 동작
- 팝오버 바깥 클릭 → 닫힘

**엣지**
- 어제 이전 날짜 미완료 chip → 빨강
- 과거 날짜 셀 클릭 → 추가 가능
- 다음달 여분 셀 → 드롭 OK, 클릭 입력 불가
- 빈 content Enter → 추가 안 됨
- Esc로 입력 취소

### 6.3 린트
- 백엔드: `ruff check` 통과
- 프론트엔드: 기존 스타일(세미콜론, 들여쓰기 4, onclick 인라인 허용) 준수

---

## 7. 범위 외 (Out of Scope, YAGNI)

다음 항목은 이번 작업에 **포함하지 않음**:

- 주간/일간 뷰, 뷰 토글
- 마감일(due date), 연체 알림, 자동 이월
- 반복 할 일 (매일/매주)
- 카테고리, 태그, 우선순위
- 사용자 격리 (공용 유지)
- 다른 탭(로스팅/재고/블렌딩)과의 자동 연계
- 완료 아카이브, 주간 통계
- 드래그에 대한 터치/모바일 대응 (필요 시 별건으로)
- 알림/리마인더
- 삭제 확인창

필요해지면 별도 설계로 추가한다.
