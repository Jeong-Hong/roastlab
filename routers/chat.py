"""
AI Chat Assistant router - Google GenAI SDK (new)
Fetches context via existing internal APIs, then queries Gemini.
"""
from datetime import datetime, timezone, timedelta
import json
import logging
import urllib.request
from typing import Optional, List

from fastapi import APIRouter, Request
from pydantic import BaseModel

from google import genai
from google.genai import types

from config import settings

logger = logging.getLogger("roastlab")

router = APIRouter()


# ── Request / Response schemas ──
class ChatRequest(BaseModel):
    message: str
    history: Optional[List[dict]] = None  # [{role, content}, ...]


class ChatResponse(BaseModel):
    reply: str


# ── Fetch context from existing APIs ──
def _api_get(base_url: str, path: str) -> list | dict:
    """Call an internal API endpoint and return parsed JSON."""
    url = f"{base_url}{path}"
    req = urllib.request.Request(url, headers={"X-API-Key": settings.API_KEY})
    with urllib.request.urlopen(req, timeout=10) as resp:
        return json.loads(resp.read().decode())


def _build_context(base_url: str) -> str:
    """Collect data from existing API endpoints to build Gemini context."""
    sections = []

    # 1) Green beans - active
    try:
        beans = _api_get(base_url, "/api/green-beans/?active_only=true")
        if beans:
            lines = ["## 활성 생두 목록 (이름 | 공급업체 | 단가)"]
            for b in beans:
                suppliers = ", ".join(b.get("supplier_names", [])) or "-"
                price = b.get("price_per_kg", 0) or 0
                lines.append(f"- {b['name']} | {suppliers} | ₩{price:,.0f}/kg")
            sections.append("\n".join(lines))
    except Exception as e:
        logger.warning(f"Chat context - green beans fetch failed: {e}")

    # 1-b) Green beans - inactive (waiting/discontinued) with current stock info
    try:
        all_beans = _api_get(base_url, "/api/green-beans/")
        active_ids = {b.get("id") for b in (beans if 'beans' in dir() else [])}
        inactive = [b for b in all_beans if b.get("id") not in active_ids]
        if inactive:
            # Fetch cumulative stock totals (total_in - total_consumed) for all beans
            stock_totals = {}
            try:
                stock_totals = _api_get(base_url, "/api/stock/stock-totals")
            except Exception:
                pass

            lines = ["## 비활성(대기) 생두 목록 (이름 | 공급업체 | 단가 | 재고상태)"]
            lines.append("※ 비활성 생두는 현재 블렌딩에 사용되지 않는 생두입니다.")

            # Fetch replacement history from audit logs
            replacement_history = {}
            try:
                audit_data = _api_get(base_url, "/api/audit-log/?entity_type=green_bean&limit=200")
                audit_items = audit_data.get("items", []) if isinstance(audit_data, dict) else []
                for log in audit_items:
                    if log.get("action") == "replace_deactivate":
                        entity_id = log.get("entity_id")
                        detail = log.get("detail", "")
                        if entity_id and detail:
                            replacement_history[entity_id] = detail
            except Exception:
                pass

            for b in inactive:
                price = b.get("price_per_kg", 0) or 0
                suppliers = ", ".join(b.get("supplier_names", [])) or "-"
                stock_info = ""
                bean_id_str = str(b["id"])
                if bean_id_str in stock_totals:
                    current_stock = stock_totals[bean_id_str]
                    if current_stock <= 0:
                        stock_info = f" | 재고 소진 (현재고: {current_stock}kg)"
                    else:
                        stock_info = f" | 현재고: {current_stock}kg"
                # Add replacement history if available
                history_info = ""
                bean_id = b.get("id")
                if bean_id in replacement_history:
                    history_info = f" | 교체이력: {replacement_history[bean_id]}"
                lines.append(f"- {b['name']} | {suppliers} | ₩{price:,.0f}/kg (비활성){stock_info}{history_info}")
            sections.append("\n".join(lines))
    except Exception as e:
        logger.warning(f"Chat context - inactive beans fetch failed: {e}")

    # 1-c) Green bean change history from audit logs
    try:
        audit_data = _api_get(base_url, "/api/audit-log/?entity_type=green_bean&limit=200")
        audit_items = audit_data.get("items", []) if isinstance(audit_data, dict) else []
        important_actions = {"supplier_change", "replace_deactivate", "price_change", "create", "toggle_active"}
        history_entries = [log for log in audit_items if log.get("action") in important_actions]
        if history_entries:
            action_kr = {
                "supplier_change": "공급업체 변경",
                "replace_deactivate": "생두 교체/비활성화",
                "price_change": "단가 변경",
                "create": "생두 등록",
                "toggle_active": "활성/비활성 전환",
            }
            lines = ["## 생두 변경 이력 (최근)"]
            for log in history_entries:
                action = action_kr.get(log.get("action", ""), log.get("action", ""))
                name = log.get("entity_name", "?")
                detail = log.get("detail", "")
                created = log.get("created_at", "")
                if created:
                    # Format datetime to readable date
                    date_str = created[:10] if len(created) >= 10 else created
                else:
                    date_str = "-"
                lines.append(f"- [{date_str}] {name} | {action} | {detail}")
            sections.append("\n".join(lines))
    except Exception as e:
        logger.warning(f"Chat context - audit log fetch failed: {e}")

    # 2) Blend recipes with items and costs
    try:
        recipes = _api_get(base_url, "/api/recipes/?active_only=true")
        if recipes:
            lines = ["## 활성 블렌딩 목록"]
            for r in recipes:
                cost_kg = r.get("cost_per_kg", 0) or 0
                selling = cost_kg + 6500
                lines.append(f"### {r['name']} (로스터: {r.get('roaster_name', '미지정')})")
                lines.append(f"  - 배치중량: {r.get('batch_weight_kg', 0)}kg")
                lines.append(f"  - 배치원가: ₩{r.get('cost_per_batch', 0) or 0:,.0f}")
                lines.append(f"  - kg당 원가: ₩{cost_kg:,.0f}")
                lines.append(f"  - 권장 판매가: ₩{selling:,.0f} (원가+6500)")
                items = r.get("items", [])
                if items:
                    lines.append("  - 배합:")
                    for item in items:
                        lines.append(f"    · {item.get('green_bean_name', '?')}: {item.get('ratio_pct', 0)}%")
            sections.append("\n".join(lines))
    except Exception as e:
        logger.warning(f"Chat context - recipes fetch failed: {e}")

    # 3) Stock alerts from dashboard (includes daily avg, days remaining)
    try:
        dashboard = _api_get(base_url, "/api/dashboard")
        alerts = dashboard.get("stock_alerts", []) if isinstance(dashboard, dict) else []
        if alerts:
            lines = ["## 재고 현황 (생두명 | 현재 재고 | 일평균 소비 | 잔여 영업일 | 소진 예상일 | 상태)"]
            status_kr = {"danger": "⚠️위험", "warning": "⚡경고", "safe": "✅안전", "no_data": "데이터없음"}
            for a in alerts:
                name = a.get("bean_name", "?")
                stock = a.get("current_stock_kg", 0)
                daily = a.get("daily_avg_kg", 0)
                days = a.get("days_remaining")
                depl = a.get("depletion_date", "-")
                status = status_kr.get(a.get("status", ""), "")
                days_str = f"{days}일" if days else "-"
                lines.append(f"- {name}: {stock}kg | 일평균 {daily}kg | 잔여 {days_str} | 소진예상 {depl or '-'} | {status}")
            sections.append("\n".join(lines))
    except Exception as e:
        logger.warning(f"Chat context - stock alerts fetch failed: {e}")
    # 4) Recent production logs (last 7 days)
    try:
        logs = _api_get(base_url, "/api/production/")
        if logs and isinstance(logs, list):
            # Take most recent 20 entries
            recent = logs[:20]
            if recent:
                lines = ["## 최근 생산 기록 (날짜 | 블렌딩 | 로스터 | 배치수 | 총중량)"]
                for log in recent:
                    d = log.get("production_date", "?")
                    name = log.get("recipe_name", "?")
                    roaster = log.get("roaster_name", "?")
                    batches = log.get("batch_count", 0)
                    weight = log.get("total_weight_kg", 0)
                    lines.append(f"- {d} | {name} | {roaster} | {batches}배치 | {weight:.1f}kg")
                sections.append("\n".join(lines))
    except Exception as e:
        logger.warning(f"Chat context - production fetch failed: {e}")

    # 5) Cost analysis - current vs previous cost, change rate
    try:
        cost_data = _api_get(base_url, "/api/cost-analysis/")
        if cost_data and isinstance(cost_data, list):
            lines = ["## 블렌딩 원가 분석 (블렌딩 | 직전 원가 | 현재 원가 | 변동 | 변동률 | 권장판매가 | 이익률)"]
            for item in cost_data:
                name = item.get("blend_name", "?")
                prev = item.get("previous_cost", 0) or 0
                curr = item.get("current_cost", 0) or 0
                change = item.get("cost_change", 0) or 0
                rate = item.get("change_rate", 0) or 0
                rec = item.get("recommended_price", 0) or 0
                profit = item.get("profit_rate", 0) or 0
                sign = "▲" if change > 0 else ("▼" if change < 0 else "─")
                lines.append(
                    f"- {name}: ₩{prev:,.0f} → ₩{curr:,.0f} | {sign}₩{abs(change):,.0f} ({rate:+.1f}%) | 권장판매가 ₩{rec:,.0f} | 이익률 {profit:.1f}%"
                )
            sections.append("\n".join(lines))
    except Exception as e:
        logger.warning(f"Chat context - cost analysis fetch failed: {e}")

    # 6) Consumption analysis - last 3 months, monthly summary per bean
    try:
        kst = timezone(timedelta(hours=9))
        now = datetime.now(kst)
        months = []
        for delta in range(2, -1, -1):  # 2개월 전 → 1개월 전 → 이번 달
            m = (now.month - delta - 1) % 12 + 1
            y = now.year + ((now.month - delta - 1) // 12)
            months.append((y, m))

        # {bean_name: {label: total_kg}}
        bean_monthly: dict[str, dict[str, float]] = {}
        labels = []
        for y, m in months:
            label = f"{m}월"
            labels.append(label)
            data = _api_get(base_url, f"/api/consumption/?year={y}&month={m}")
            rows = data.get("rows", []) if isinstance(data, dict) else []
            for row in rows:
                bean = row.get("green_bean_name", "?")
                total = row.get("total", 0) or 0
                if total > 0:
                    if bean not in bean_monthly:
                        bean_monthly[bean] = {}
                    bean_monthly[bean][label] = round(total, 1)

        if bean_monthly:
            header = " | ".join(labels)
            lines = [f"## 생두별 월간 소비량 ({header})"]
            # Sort by current month consumption descending
            curr_label = labels[-1]
            sorted_beans = sorted(
                bean_monthly.items(),
                key=lambda x: x[1].get(curr_label, 0),
                reverse=True,
            )
            for bean, monthly in sorted_beans:
                parts = [f"{lbl} {monthly.get(lbl, 0):.1f}kg" for lbl in labels]
                lines.append(f"- {bean}: {' / '.join(parts)}")
            sections.append("\n".join(lines))
    except Exception as e:
        logger.warning(f"Chat context - consumption analysis fetch failed: {e}")

    return "\n\n".join(sections)


SYSTEM_PROMPT = """당신은 '로스트랩' 커피 로스팅 관리 시스템의 AI 어시스턴트입니다.
사용자는 커피 로스팅 사업을 운영하는 로스터(로스팅 전문가)입니다.
오늘 날짜는 {today} 입니다. "어제", "그저께", "이번 주" 등 상대적 날짜 표현은 오늘 날짜를 기준으로 정확히 해석하세요.

## 역할
- 블렌딩 원가, 생두 단가, 배합비, 재고 등 시스템에 저장된 데이터를 조회하여 답변합니다.
- 현재 등록된 블렌딩의 정보를 안내합니다.

## 답변 규칙
1. 아래 '현재 시스템 데이터'에 있는 정보만 사용하세요. 없는 정보는 "현재 시스템에 해당 데이터가 없습니다"라고 답하세요.
2. 숫자는 천 단위 쉼표 + ₩ 기호로 표시하세요 (예: ₩14,200/kg)
3. 간결하게 핵심만 답변하세요. 불필요한 서론이나 인사는 생략하세요.
4. 한국어로 답변하세요.
5. 데이터에 이미 계산되어 있는 원가(kg당 원가)는 그대로 전달하세요. 직접 곱셈/나눗셈을 하지 마세요.

## 원가 답변 형식
- **kg당 원가**와 **권장 판매가(원가 + ₩6,500)**만 답변하세요.
- 배치원가, 배치중량 등은 사용자가 명시적으로 요청하지 않는 한 생략하세요.
- 예시: "다크댄디 kg당 원가는 ₩15,129이며, 권장 판매가는 ₩21,629입니다."

## 재고 답변 형식
- 현재 잔여 재고(kg)를 간결하게 답변하세요.
- 재고 상태(위험/경고/안전)와 소진 예상일은 포함하세요.
- 입고 이력이 데이터에 있다면 최근 입고 정보도 함께 알려주세요.
- 불필요하게 일평균 소비량, 잔여 영업일 등을 나열하지 마세요.
- 예시: "콜롬비아 후일라 수프리모는 현재 278kg 남아있으며, 소진 예상일은 3/16입니다. (⚠️위험)"
- **비활성 생두**: "재고 소진"으로 표시된 비활성 생두는 이미 재고가 모두 소모된 상태입니다. 현재고가 0 이하인 경우 "재고 없음" 또는 "재고 소진 상태"로 답변하세요. 절대 입고량이나 총 사용량을 잔여 재고로 혼동하지 마세요.

## 비교 답변 형식
- 두 개 이상 블렌딩/생두의 원가를 비교할 때는 각각의 가격과 함께 **차이값**도 반드시 계산해서 알려주세요.
- 예시: "아메리칸캐쥬얼(₩14,480/kg)이 다크댄디(₩15,129/kg)보다 ₩649/kg 저렴합니다."

## 생산 가능 배치 계산 형식
- "현재 재고로 [블렌딩] 몇 배치 생산 가능해?" 질문 시, 마크다운 **테이블**을 사용해서 답변하세요.
- 테이블 형식: 생두명 | 현재 재고 | 배치당 필요량 (비율%) | 가능 배치 수
- **중요: 결론(최대 생산 가능 배치 수)은 반드시 테이블 밖(아래)에 별도 문장으로 작성하세요. 테이블 행으로 넣지 마세요.**
- 병목이 되는 생두(가장 적은 배치 가능 생두)는 해당 셀에 ← 병목 표시만 하세요.
- 예시:

  | 생두 | 현재 재고 | 배치당 필요량 | 가능 배치 |
  |---|---|---|---|
  | 에티오피아 예가체프 | 45kg | 8kg (40%) | 5배치 |
  | 브라질 세하도 | 62kg | 6kg (30%) | 10배치 |
  | 콜롬비아 수프리모 | 30kg | 6kg (30%) | **5배치 ← 병목** |

  **최대 5배치 생산 가능** (콜롬비아 수프리모 재고 부족)

## 원가 계산 요청 시
- 배합비를 변경하면 원가가 얼마인지, 시뮬레이션 요청이 들어오면 **직접 계산하지 마세요.**
- 대신 이렇게 안내하세요: "정확한 원가 계산은 **R&D 시뮬레이션 탭**에서 배합비를 조정하여 확인해주세요. AI 계산은 오차가 있을 수 있습니다."
- 현재 블렌딩의 원가 정보(이미 계산된 값)는 그대로 알려줘도 됩니다.

## 할 수 없는 것
- 원가 시뮬레이션 직접 계산 (부정확할 수 있으므로 RnD 탭 안내)
- 데이터 수정, 블렌딩 생성/삭제 등 시스템 변경 작업
- 커피 추출, 로스팅 프로파일 등 시스템에 없는 정보 답변

## 현재 시스템 데이터
{context}
"""


@router.post("/", response_model=ChatResponse)
def chat(req: ChatRequest, request: Request):
    """Process a user chat message with Gemini AI."""
    if not settings.GEMINI_API_KEY:
        return ChatResponse(reply="⚠️ Gemini API 키가 설정되지 않았습니다. .env 파일에 GEMINI_API_KEY를 추가해주세요.")

    try:
        # Build base URL from incoming request
        base_url = f"http://127.0.0.1:{request.url.port or 8000}"

        # Fetch context from existing APIs
        context = _build_context(base_url)
        kst = timezone(timedelta(hours=9))
        today = datetime.now(kst).strftime("%Y-%m-%d (%A)")
        system_prompt = SYSTEM_PROMPT.format(context=context, today=today)

        # Create client with new SDK
        client = genai.Client(api_key=settings.GEMINI_API_KEY)

        # Build conversation contents
        contents = []
        if req.history:
            for msg in req.history[-10:]:
                role = "user" if msg.get("role") == "user" else "model"
                contents.append(types.Content(
                    role=role,
                    parts=[types.Part.from_text(text=msg.get("content", ""))],
                ))

        contents.append(types.Content(
            role="user",
            parts=[types.Part.from_text(text=req.message)],
        ))

        response = client.models.generate_content(
            model="gemini-2.5-flash",
            contents=contents,
            config=types.GenerateContentConfig(
                system_instruction=system_prompt,
                temperature=0.3,
                max_output_tokens=4096,
            ),
        )

        reply = response.text if response.text else "답변을 생성할 수 없습니다."
        return ChatResponse(reply=reply)

    except Exception as e:
        logger.error(f"Chat API error: {e}")
        err_msg = str(e)
        if "429" in err_msg or "quota" in err_msg.lower():
            return ChatResponse(reply="⚠️ API 사용량 한도에 도달했습니다. 잠시 후(약 1분) 다시 시도해주세요.")
        return ChatResponse(reply=f"⚠️ AI 응답 오류: {err_msg[:200]}")
