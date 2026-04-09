# ☕ ROAST LAB — 커피 로스팅 생산/재고 관리 시스템

커피 로스팅 공장의 **생두 입고 → 블렌딩 생산 → 재고 관리 → 월말 결산** 전체 프로세스를 관리하는 웹 애플리케이션입니다.

---

## 📁 프로젝트 구조

```
roast-lab/
│
├── main.py                 # FastAPI 앱 진입점 + JWT 인증 미들웨어
├── database.py             # SQLite + SQLAlchemy 연결 (config.py 연동)
├── models.py               # 28개 DB 테이블 ORM 모델 (인덱스 적용)
├── auth.py                 # JWT 인증 유틸 (토큰 생성/검증, 비밀번호 해싱)
├── stock_calc.py           # 재고 계산 (결산 기반)
├── config.py               # pydantic-settings 기반 환경 설정
├── utils.py                # 공통 유틸 (결산 잠금, 감사 로그)
├── backup.py               # DB 자동/수동 백업 + 일일 스케줄러
├── logging_config.py       # 중앙 로깅 설정 (파일 로테이션)
├── cache.py                # 인메모리 TTL 캐시
├── .env                    # 환경 변수 (JWT Secret, API Key, CORS 등)
├── requirements.txt        # Python 의존성
│
├── schemas/                # Pydantic 요청/응답 스키마 (패키지)
│   ├── __init__.py         # 생산/재고 등 공통 스키마
│   ├── auth.py             # 인증/사용자 관리 스키마
│   └── roasting.py         # 로스팅 세션 스키마
│
├── routers/                # API 라우터 (21개)
│   ├── auth.py             # 인증 + 사용자 관리 (CRUD, 역할 기반)
│   ├── suppliers.py        # 생두사 CRUD
│   ├── green_beans.py      # 생두 CRUD + 활성/비활성 토글
│   ├── roasters.py         # 로스터 CRUD
│   ├── recipes.py          # 블렌딩 레시피 + 배합비 + 원가
│   ├── production.py       # 생산 기록 + 소비량 자동 계산
│   ├── roasting.py         # 로스팅 세션 + 생산 계획 + 이벤트/온도 로그
│   ├── forecast.py         # 생산 예측 (가중이동평균) + 예측 정확도
│   ├── shipment_upload.py  # 출고일지 Excel 업로드 + 상품명 매핑
│   ├── stock.py            # 입고 등록 + 재고 현황
│   ├── closing.py          # 월말 결산 - 생두
│   ├── closing_coffee.py   # 월말 결산 - 원두
│   ├── closing_excel.py    # 월말 결산 엑셀 내보내기
│   ├── simulation.py       # R&D 블렌딩 시뮬레이션
│   ├── dashboard.py        # 대시보드 통계 + 실시간 시세
│   ├── audit_log.py        # 변경 이력 조회
│   ├── consumption_analysis.py  # 소비 분석
│   ├── cost_analysis.py    # 원가 관리 + 변동 이력
│   ├── journal.py          # 생산 일지
│   ├── market_price.py     # 시장단가 조사
│   ├── todos.py            # 대시보드 To-Do
│   └── settings.py         # 앱 설정
│
├── static/                 # 프론트엔드 (모듈형 SPA)
│   ├── index.html          # 메인 HTML
│   ├── variables.css       # 테마 변수 (4테마)
│   ├── base.css            # 리셋 + 기본 타이포
│   ├── components.css      # UI 컴포넌트 스타일
│   ├── pages.css           # 페이지별 레이아웃
│   ├── core.js             # API 유틸, 라우팅, JWT 인증, 공통 함수
│   ├── dashboard.js        # 대시보드
│   ├── green-beans.js      # 생두 관리
│   ├── recipes.js          # 레시피 + 원가
│   ├── inventory.js        # 입고/재고
│   ├── closing.js          # 월말 결산
│   ├── analysis.js         # 소비 분석
│   ├── journal.js          # 생산 일지
│   ├── forecast.js         # 생산 계획 (주간/월간/상세 뷰)
│   ├── roasting.js         # 로스팅 세션 (온도/이벤트 기록)
│   ├── roasting-records.js # 로스팅 기록 조회
│   ├── simulation.js       # R&D 시뮬레이션
│   ├── settings.js         # 설정 + 시장단가
│   ├── users.js            # 사용자 관리 (관리자 전용)
│   ├── chat.js             # AI 채팅
│   └── roasters.js         # 로스터 관리
│
├── tests/                  # 테스트 (75개)
│   ├── conftest.py         # 테스트 DB 픽스처 (인메모리 SQLite)
│   ├── test_auth.py        # 인증/사용자 관리 테스트
│   ├── test_suppliers.py
│   ├── test_green_beans.py
│   ├── test_roasters.py
│   ├── test_recipes.py
│   ├── test_production.py
│   ├── test_stock.py
│   ├── test_closing.py
│   ├── test_closing_coffee.py
│   ├── test_dashboard.py
│   ├── test_simulation.py
│   └── test_todos.py
│
├── logs/                   # 자동 생성 로그 파일
│   ├── app.log             # 전체 로그 (30일 보관)
│   └── error.log           # 에러 전용 (90일 보관)
│
├── backups/                # 자동 DB 백업 (매일 03:00)
└── roastlab.db             # SQLite 데이터베이스
```

---

## 🛠 기술 스택

| 구분 | 기술 |
|------|------|
| 백엔드 | **FastAPI** 0.135+ / **Uvicorn** |
| ORM | **SQLAlchemy** 2.0 |
| 스키마 검증 | **Pydantic** 2.x + **pydantic-settings** |
| DB | **SQLite** (파일 기반, 인덱스 최적화) |
| 캐싱 | 인메모리 TTL 캐시 (Redis 불필요) |
| 로깅 | Python logging + 파일 로테이션 |
| 프론트엔드 | Vanilla JS 모듈형 SPA |
| 테마 | 2종 (Dark / Light) |
| 인증 | **JWT** (python-jose) + bcrypt |
| 테스트 | pytest + httpx (75개 테스트) |
| Python | **3.10+** |

---

## 🚀 실행 방법

```bash
# 1. 의존성 설치
pip install -r requirements.txt

# 2. 환경 변수 설정 (.env 파일 편집)
# API_KEY, CORS_ORIGINS 등 필요에 따라 수정

# 3. 서버 실행
python main.py

# 4. 브라우저에서 접속
# http://localhost:8000
```

서버 실행 시 `roastlab.db`가 자동 생성되고, 매일 03:00에 자동 백업됩니다.

### 테스트 실행

```bash
pytest tests/ -q
# 62 passed in ~3s
```

---

## 📊 DB 모델 (28개 테이블)

```
┌──────────────┐     ┌──────────────┐     ┌──────────────┐
│  suppliers   │────→│  green_beans │←────│  stock_ins   │
│  (생두사)    │ 1:N │  (생두)      │ 1:N │  (입고기록)  │
└──────────────┘     └──────┬───────┘     └──────────────┘
                           │ 1:N
                    ┌──────┴───────┐
                    │ recipe_items │
                    │ (배합 항목)  │
                    └──────┬───────┘
                           │ N:1
                    ┌──────┴───────┐     ┌──────────────────┐
                    │blend_recipes │────→│ production_logs   │
                    │ (레시피)     │ 1:N │ (생산기록)        │
                    └──────┬───────┘     └────────┬─────────┘
                           │                      │ 1:N
                    ┌──────┴───────┐     ┌────────┴─────────┐
                    │   roasters   │     │daily_consumptions │
                    │  (로스터)    │     │ (일일 소비)       │
                    └──────────────┘     └──────────────────┘

┌──────────────────┐  ┌──────────────────┐  ┌──────────────┐
│ monthly_closings │  │monthly_closings  │  │ daily        │
│ (결산-생두)      │  │_coffee (결산-원두)│  │ _shipments   │
└──────────────────┘  └──────────────────┘  └──────────────┘

┌──────────────────┐  ┌──────────────────┐  ┌──────────────┐
│  audit_logs      │  │  cost_history    │  │green_bean    │
│ (변경 이력)      │  │ (원가 변동)      │  │_price_logs   │
└──────────────────┘  └──────────────────┘  └──────────────┘

┌──────────────────┐  ┌──────────────────┐  ┌──────────────┐
│  simulations     │  │  todo_items      │  │ app_settings │
│ (R&D)           │  │ (To-Do)          │  │ (설정)       │
└──────────────────┘  └──────────────────┘  └──────────────┘
```

주요 컬럼에 **인덱스** 적용 (날짜, 외래키, 감사로그 등 18개 컬럼)

---

## 🔗 API 엔드포인트 (21개 라우터)

| 라우터 | 경로 | 기능 |
|--------|------|------|
| 인증 | `/api/auth/` | JWT 로그인 + 사용자 CRUD + 역할 기반 접근 제어 |
| 생두사 | `/api/suppliers/` | CRUD |
| 생두 | `/api/green-beans/` | CRUD + 활성/비활성 토글 |
| 로스터 | `/api/roasters/` | CRUD |
| 레시피 | `/api/recipes/` | CRUD + 배합비 + 원가 계산 |
| 생산 | `/api/production/` | 생산기록 + 소비량 자동 계산 |
| 로스팅 | `/api/roasting/` | 세션 관리 + 온도/이벤트 로그 + 생산 계획 |
| 생산예측 | `/api/production/forecast` | 가중이동평균 예측 + 정확도 추적 |
| 출고업로드 | `/api/shipment/` | Excel 출고일지 업로드 + 상품명 매핑 |
| 입고/재고 | `/api/stock/` | 입고 등록 + 재고 현황 |
| 결산-생두 | `/api/closing/` | 기재고↔실재고 비교 + 결산 확정 |
| 결산-원두 | `/api/closing/coffee/` | 원두 결산 |
| 결산-엑셀 | `/api/closing/export-excel` | 엑셀 내보내기 |
| R&D | `/api/simulation/` | 시뮬레이션 + 레시피 채택 |
| 대시보드 | `/api/dashboard/` | 통계 + 시세 티커 (캐싱) |
| 변경이력 | `/api/audit-log/` | 감사 로그 조회 |
| 소비분석 | `/api/consumption-analysis/` | 생두별 소비 분석 |
| 원가관리 | `/api/cost-analysis/` | 원가 분석 + 변동 이력 |
| 생산일지 | `/api/journal/` | 일별 생산 일지 |
| 시장단가 | `/api/market-price/` | 시세 조사 + 비교 |
| To-Do | `/api/todos/` | 할 일 관리 |
| 설정 | `/api/settings/` | 앱 설정 (레시피 순서 등) |

> 📖 API 문서: http://localhost:8000/docs (Swagger UI) / http://localhost:8000/redoc (ReDoc)

---

## 🎨 프론트엔드

### 테마 시스템
CSS 변수 기반 2가지 테마 (LocalStorage 영속화):
- **Dark** — 어두운 배경 + 골드 액센트
- **Light** — 밝은 배경 + 부드러운 톤

### 주요 화면

| # | 탭 | 주요 기능 |
|---|-----|----------|
| 1 | 대시보드 | 커피 선물/환율 실시간 티커 + 통계 카드 + 주간 차트 + 재고 알림 |
| 2 | 생두 관리 | CRUD + 활성/비활성 토글 + 다중 생두사 관리 |
| 3 | 레시피 관리 | 카드형 + 배합비 구성 + 실시간 원가 계산 |
| 4 | 생산 입력 | 레시피 선택 → 예상 소비량 미리보기 → 저장 |
| 5 | 입고/재고 | 입고 등록 + 재고 현황 (결산 기반 정확도) |
| 6 | 월말 결산 | 생두/원두 결산 + 엑셀 내보내기 |
| 7 | 소비 분석 | 기간별 생두 소비 추이 |
| 8 | 생산 일지 | 날짜별 생산 상세 기록 |
| 9 | R&D 시뮬레이션 | 블렌딩 실험 + 원가 비교 + 레시피 채택 |
| 10 | 로스팅 | 세션 시작 → 온도/이벤트 기록 → 확정 + 연속 배치 |
| 11 | 로스팅 기록 | 과거 로스팅 세션 조회 + 상세 보기 |
| 12 | 생산 계획 | 출고 기반 수요 예측 (주간/월간/상세 뷰) + 생두 발주 판단 |
| 13 | 사용자 관리 | 사용자 CRUD + 역할/활성 관리 (관리자 전용) |
| 14 | 설정 | 시장단가 조사 + 레시피 순서 + To-Do |

---

## 🔒 보안

- **JWT 인증**: 로그인 시 토큰 발급, 모든 API 요청에 Bearer 토큰 필요
- **역할 기반 접근 제어**: admin / user 역할별 API 경로 제한
- **비밀번호 강제 변경**: 초기 비밀번호 변경 전까지 서버에서 API 차단
- **XSS 방지**: 사용자 입력 이스케이프 처리
- **CORS 설정**: `.env`에서 허용 출처 관리
- **환경 변수 분리**: `.env` 파일로 민감 정보 관리 (`.gitignore`에 포함)

---

## 📝 로깅 & 모니터링

| 기능 | 설명 |
|------|------|
| 요청 로깅 | 모든 API 호출 자동 기록 (메서드, 경로, 상태코드, 응답시간) |
| 에러 분류 | 4xx → WARNING, 5xx → ERROR 자동 분류 |
| 에러 트레이싱 | 미처리 예외 시 전체 traceback 기록 |
| 파일 로테이션 | `app.log` 30일, `error.log` 90일 보관 |
| 감사 로그 | 모든 데이터 변경 이력 DB 기록 (audit_logs 테이블) |

---

## ⚡ 성능 최적화

- **DB 인덱스**: 날짜, 외래키, 감사로그 등 주요 18개 컬럼에 인덱스 적용
- **인메모리 캐싱**: 대시보드 통계(60초), 시세 티커(10분) TTL 캐시
- **자동 무효화**: 생산/입고 등 데이터 변경 시 대시보드 캐시 자동 갱신
- **자동 백업**: 매일 03:00 DB 자동 백업 (최대 30개 보관)

---

## 🧪 테스트

```bash
pytest tests/ -q
# 75 passed, 0 warnings
```

13개 테스트 파일에서 전체 CRUD + 비즈니스 로직 검증:
- 인증/사용자 관리, 생두사, 생두, 로스터, 레시피, 생산, 입고/재고
- 월말 결산(생두/원두), 대시보드, 시뮬레이션, To-Do

---

## 📋 향후 개선 사항

- [x] 사용자 인증/로그인 (JWT + 역할 기반)
- [ ] 모바일 반응형 UI 개선
- [ ] 대시보드 차트 고도화 (Chart.js 등)
- [ ] PostgreSQL 마이그레이션 옵션
- [ ] Docker 컨테이너화
