// ============================================
// 메뉴 순서 설정
// ============================================
const MENU_ORDER_KEY = 'menu_order';

async function getSavedMenuOrder() {
    try {
        const data = await api(`/api/settings/${MENU_ORDER_KEY}`);
        return data.value || null;
    } catch { return null; }
}

// Group mapping: each tab belongs to a group
const TAB_GROUP_MAP = {
    'dashboard': '메인',
    'production': '생산', 'roasting': '생산', 'roasting-records': '생산', 'journal': '생산', 'forecast': '생산',
    'green-beans': '관리', 'recipes': '관리', 'suppliers': '관리',
    'roasters': '관리', 'stock': '관리', 'inventory': '관리',
    'cost': '분석', 'market-price': '분석', 'consumption': '분석', 'closing': '분석',
    'simulation': '기타', 'audit': '기타',
};
const GROUP_ORDER = ['메인', '생산', '관리', '분석', '기타'];

function applyMenuOrder(order) {
    if (!order || !order.length) return;
    const nav = document.querySelector('.sidebar-nav');
    const items = {};
    nav.querySelectorAll('.nav-item').forEach(el => { items[el.dataset.tab] = el; });

    // Remove all children (labels + items)
    while (nav.firstChild) nav.removeChild(nav.firstChild);

    // Collect all tabs and sort: group order first, saved order within group
    const allTabs = [...order];
    Object.keys(items).forEach(tab => {
        if (!allTabs.includes(tab)) allTabs.push(tab);
    });

    // Group tabs by their group, keeping relative order within each group
    const grouped = {};
    GROUP_ORDER.forEach(g => { grouped[g] = []; });
    allTabs.forEach(tab => {
        if (!items[tab]) return;
        const group = TAB_GROUP_MAP[tab] || '기타';
        if (!grouped[group]) grouped[group] = [];
        grouped[group].push(tab);
    });

    // Rebuild nav with contiguous groups
    GROUP_ORDER.forEach(group => {
        if (!grouped[group] || grouped[group].length === 0) return;
        const label = document.createElement('div');
        label.className = 'nav-group-label';
        label.textContent = group;
        nav.appendChild(label);
        grouped[group].forEach(tab => nav.appendChild(items[tab]));
    });

    // 메뉴 재구성 후 역할 제한 다시 적용
    const user = getUserInfo();
    if (user) applyRoleRestrictions(user.role);
}

function openMenuOrderModal() {
    const nav = document.querySelector('.sidebar-nav');
    const items = Array.from(nav.querySelectorAll('.nav-item'));
    const list = document.getElementById('menuOrderList');

    list.innerHTML = items.map(el => {
        const label = el.textContent.trim();
        const tab = el.dataset.tab;
        return `<div class="menu-order-item" draggable="true" data-tab="${tab}">
            <span class="drag-handle">☰</span>
            <span>${label}</span>
        </div>`;
    }).join('');

    // 드래그 이벤트
    let dragItem = null;
    list.querySelectorAll('.menu-order-item').forEach(item => {
        item.addEventListener('dragstart', e => {
            dragItem = item;
            item.classList.add('dragging');
            e.dataTransfer.effectAllowed = 'move';
        });
        item.addEventListener('dragend', () => {
            item.classList.remove('dragging');
            dragItem = null;
            list.querySelectorAll('.menu-order-item').forEach(i => i.classList.remove('drag-over'));
        });
        item.addEventListener('dragover', e => {
            e.preventDefault();
            if (item !== dragItem) {
                list.querySelectorAll('.menu-order-item').forEach(i => i.classList.remove('drag-over'));
                item.classList.add('drag-over');
            }
        });
        item.addEventListener('dragleave', () => { item.classList.remove('drag-over'); });
        item.addEventListener('drop', e => {
            e.preventDefault();
            if (item !== dragItem && dragItem) {
                const allItems = Array.from(list.querySelectorAll('.menu-order-item'));
                const fromIdx = allItems.indexOf(dragItem);
                const toIdx = allItems.indexOf(item);
                if (fromIdx < toIdx) { item.after(dragItem); } else { item.before(dragItem); }
            }
            list.querySelectorAll('.menu-order-item').forEach(i => i.classList.remove('drag-over'));
        });
    });

    openModal('menuOrderModal');
}

function saveMenuOrder() {
    const list = document.getElementById('menuOrderList');
    const order = Array.from(list.querySelectorAll('.menu-order-item')).map(el => el.dataset.tab);
    // 서버에 저장
    api(`/api/settings/${MENU_ORDER_KEY}`, {
        method: 'PUT',
        body: JSON.stringify({ value: order })
    }).catch(() => { });
    applyMenuOrder(order);
    closeModal();
    showToast('메뉴 순서가 저장되었습니다');
}

function resetMenuOrder() {
    api(`/api/settings/${MENU_ORDER_KEY}`, {
        method: 'PUT',
        body: JSON.stringify({ value: null })
    }).then(() => location.reload()).catch(() => location.reload());
}

// 페이지 로드 시 저장된 순서 적용
document.addEventListener('DOMContentLoaded', async () => {
    const savedOrder = await getSavedMenuOrder();
    if (savedOrder) applyMenuOrder(savedOrder);
});

// ============================================
// 시장단가 (생두 시세 조사) — 텍스트 입력 방식
// ============================================

// 커스텀 날짜 피커 상태
let _mpYear = new Date().getFullYear();
let _mpMonth = new Date().getMonth() + 1; // 1~12

function mpInitDatePicker() {
    const today = new Date();
    _mpYear = today.getFullYear();
    _mpMonth = today.getMonth() + 1;
    mpRenderDatePicker(today.getDate());
}

function mpRenderDatePicker(selectedDay) {
    // 월 레이블
    document.getElementById('mpMonthLabel').textContent = `${_mpYear}년 ${_mpMonth}월`;
    // 해당 월 일수
    const daysInMonth = new Date(_mpYear, _mpMonth, 0).getDate();
    const daySel = document.getElementById('mpDay');
    const prevDay = selectedDay || parseInt(daySel.value) || new Date().getDate();
    const day = Math.min(prevDay, daysInMonth);
    daySel.innerHTML = Array.from({ length: daysInMonth }, (_, i) => {
        const d = i + 1;
        return `<option value="${d}" ${d === day ? 'selected' : ''}>${d}</option>`;
    }).join('');
    // hidden input 동기화
    mpSyncDate();
}

function mpMonthNav(dir) {
    _mpMonth += dir;
    if (_mpMonth > 12) { _mpMonth = 1; _mpYear++; }
    if (_mpMonth < 1) { _mpMonth = 12; _mpYear--; }
    mpRenderDatePicker();
}

function mpSyncDate() {
    const day = parseInt(document.getElementById('mpDay').value) || 1;
    const mm = String(_mpMonth).padStart(2, '0');
    const dd = String(day).padStart(2, '0');
    document.getElementById('mpDate').value = `${_mpYear}-${mm}-${dd}`;
}

// 시장단가 전체 데이터 캐시 (뷰 간 공유)
let _mpAllLogs = [];

async function loadMarketPrice() {
    if (!document.getElementById('mpDate').value) {
        mpInitDatePicker();
    }
    document.getElementById('mpDay').onchange = mpSyncDate;
    await Promise.all([loadMpViews(), loadMpRecentList()]);
}

function _extractCountry(beanName) {
    return (beanName || '').split(/\s+/)[0] || '기타';
}

// ── 전체 데이터 로드 + 생두별 카드 렌더 ──
async function loadMpViews() {
    try {
        const dates = await api('/api/market-price/dates') || [];
        const dateCount = parseInt(document.getElementById('mpDateCount').value) || 0;
        const visibleDates = dateCount > 0 ? dates.slice(0, dateCount) : dates;

        // 전체 데이터 로드
        _mpAllLogs = await api('/api/market-price/') || [];

        loadMpBeanCards(visibleDates);
        loadMpDetailView('');
    } catch (e) {}
}

// ── 생두별 카드 (공급사별 가격 태그 리스트) ──
function loadMpBeanCards(visibleDates) {
    const container = document.getElementById('mpCompareContainer');
    const empty = document.getElementById('mpCompareEmpty');
    const logs = _mpAllLogs;

    if (!logs || logs.length === 0) {
        container.innerHTML = '';
        empty.style.display = 'block';
        return;
    }
    empty.style.display = 'none';

    // \uC0DD\uB450\uBCC4 \uADF8\uB8F9\uD551
    const beanMap = {};
    logs.forEach(l => {
        if (!beanMap[l.green_bean_name]) beanMap[l.green_bean_name] = [];
        beanMap[l.green_bean_name].push(l);
    });

    const beanNames = Object.keys(beanMap).sort((a, b) => a.localeCompare(b, 'ko'));

    container.innerHTML = beanNames.map(beanName => {
        const items = beanMap[beanName];
        const suppliers = [...new Set(items.map(i => i.supplier_name))].sort((a, b) => a.localeCompare(b, 'ko'));

        const beanDates = [...new Set(items.map(i => i.survey_date))].sort((a, b) => b.localeCompare(a));
        const dateCols = visibleDates.filter(d => beanDates.includes(d));
        if (dateCols.length === 0 && visibleDates.length > 0) return '';
        const finalDates = dateCols.length > 0 ? dateCols : beanDates;

        const priceMap = {};
        items.forEach(it => { priceMap[`${it.supplier_name}|${it.survey_date}`] = it; });

        // \uCD5C\uC2E0 \uB0A0\uC9DC \uAE30\uC900 \uCD5C\uC800\uAC00
        const latestDate = finalDates[0];
        const latestPrices = suppliers.map(s => priceMap[`${s}|${latestDate}`]?.price_per_kg).filter(p => p != null);
        const latestMin = latestPrices.length > 1 ? Math.min(...latestPrices) : null;

        const rowsHtml = suppliers.map((supplier, si) => {
            const tagsHtml = finalDates.map((d, di) => {
                const it = priceMap[`${supplier}|${d}`];
                if (!it) return '';

                const price = it.price_per_kg;
                const isLatest = di === 0;
                const isMin = isLatest && latestMin != null && price === latestMin;

                // \uBCC0\uB3D9\uB960: \uB2E4\uC74C \uB0A0\uC9DC \uB300\uBE44
                let changeHtml = '';
                if (di < finalDates.length - 1) {
                    const prevIt = priceMap[`${supplier}|${finalDates[di + 1]}`];
                    if (prevIt && prevIt.price_per_kg) {
                        const pct = ((price - prevIt.price_per_kg) / prevIt.price_per_kg * 100).toFixed(1);
                        if (pct != 0) {
                            const color = pct > 0 ? '#e74c3c' : '#2ba89a';
                            const arrow = pct > 0 ? '\u25B2' : '\u25BC';
                            changeHtml = `<span style="font-size:10px;font-weight:600;color:${color};margin-left:2px">${arrow}${Math.abs(pct)}%</span>`;
                        }
                    }
                }

                const minBadge = isMin ? '<span style="color:#2ba89a;font-size:10px;font-weight:700;margin-left:2px">\u2605</span>' : '';
                const noteHtml = it.note ? `<span class="mp-memo-icon" data-note="${it.note.replace(/"/g, '&quot;')}" onmouseenter="showMpTooltip(event,this)" onmouseleave="hideMpTooltip()" style="cursor:help;color:var(--info);font-size:11px;margin-left:2px">\uD83D\uDCDD</span>` : '';
                const dateShort = d.substring(5);

                if (isLatest) {
                    const minBg = isMin ? 'background:rgba(43,168,154,0.12);border-color:rgba(43,168,154,0.3);' : '';
                    return `<span style="display:inline-flex;align-items:baseline;gap:6px;padding:4px 12px;border-radius:6px;border:1px solid var(--border);${minBg}">
                        <span style="font-size:11px;font-weight:600;color:var(--text-secondary);background:var(--overlay-lighter);padding:1px 6px;border-radius:4px">${dateShort}</span>
                        <span style="font-size:15px;font-weight:700;color:var(--gold)">${formatNumber(price)}</span>${minBadge}${changeHtml}${noteHtml}
                    </span>`;
                } else {
                    return `<span style="display:inline-flex;align-items:baseline;gap:6px;padding:4px 10px;border-radius:6px;background:var(--overlay-light)">
                        <span style="font-size:10px;font-weight:600;color:var(--text-secondary);background:var(--overlay-lighter);padding:1px 5px;border-radius:3px">${dateShort}</span>
                        <span style="font-size:13px;font-weight:600;color:var(--text-secondary)">${formatNumber(price)}</span>${changeHtml}${noteHtml}
                    </span>`;
                }
            }).filter(h => h).join('');

            const rowBorder = si < suppliers.length - 1 ? 'border-bottom:1px solid var(--border-light);' : '';
            return `<div style="display:flex;align-items:center;gap:12px;padding:10px 18px;${rowBorder}">
                <span style="font-size:13px;font-weight:600;color:var(--text-primary);min-width:60px">${supplier}</span>
                <div style="display:flex;flex-wrap:wrap;gap:6px">${tagsHtml}</div>
            </div>`;
        }).join('');

        const escapedName = beanName.replace(/'/g, "\\'");
        return `
            <div class="card" style="padding:0;overflow:visible;margin-bottom:12px;cursor:pointer" onclick="onMpBeanClick('${escapedName}')">
                <div style="padding:12px 18px;border-bottom:1px solid var(--border);display:flex;align-items:baseline;gap:8px">
                    <span style="font-size:15px;font-weight:700;color:var(--text-primary)">${beanName}</span>
                    <span style="font-size:11px;color:var(--text-muted)">${suppliers.length}\uAC1C \uC5C5\uCCB4</span>
                </div>
                ${rowsHtml}
            </div>`;
    }).filter(h => h).join('');
}

// ── 상세 관리 테이블 (메모 + 수정/삭제) ──
function loadMpDetailView(filterBean) {
    const card = document.getElementById('mpDetailCard');
    const body = document.getElementById('mpDetailBody');
    const filterSel = document.getElementById('mpDetailFilter');
    const logs = _mpAllLogs;

    if (!logs || logs.length === 0) {
        card.style.display = 'none';
        return;
    }
    card.style.display = '';

    const beanNames = [...new Set(logs.map(l => l.green_bean_name))].sort((a, b) => a.localeCompare(b, 'ko'));
    const curFilter = filterBean !== undefined ? filterBean : filterSel.value;
    filterSel.innerHTML = '<option value="">전체 생두</option>' +
        beanNames.map(n => `<option value="${n}" ${n === curFilter ? 'selected' : ''}>${n}</option>`).join('');

    const filtered = curFilter ? logs.filter(l => l.green_bean_name === curFilter) : logs;

    if (filtered.length === 0) {
        body.innerHTML = '<div class="empty-state" style="padding:20px">해당 생두의 시세 데이터가 없습니다</div>';
        return;
    }

    const rowsHtml = filtered.map(it => {
        const price = it.price_per_kg;
        return `<tr>
            <td style="font-weight:500;padding:10px 14px">${it.green_bean_name}</td>
            <td style="padding:10px 14px;color:var(--text-muted);font-size:12px">${it.survey_date}</td>
            <td style="padding:10px 14px">${it.supplier_name}</td>
            <td style="text-align:right;padding:10px 14px;font-weight:600;color:var(--gold)">${formatNumber(price)}</td>
            <td style="padding:10px 14px;color:var(--text-secondary);font-size:13px">${it.note || '<span style="color:var(--text-muted)">-</span>'}</td>
            <td style="text-align:center;padding:10px 8px;white-space:nowrap">
                <button class="btn-icon" onclick="editPriceLog(${it.id},'${it.green_bean_name.replace(/'/g, "\\'")}','${it.supplier_name.replace(/'/g, "\\'")}','${it.survey_date}',${price},'${(it.note || '').replace(/'/g, "\\'")}')" title="수정" style="color:var(--info);font-size:13px;margin-right:6px">✏</button>
                <button class="btn-icon" onclick="deletePriceLog(${it.id})" title="삭제" style="color:var(--error);font-size:13px">✕</button>
            </td>
        </tr>`;
    }).join('');

    body.innerHTML = `
        <table class="data-table" style="margin:0;border-radius:0;width:100%">
            <thead><tr>
                <th style="padding:10px 14px">생두명</th>
                <th style="padding:10px 14px">등록일</th>
                <th style="padding:10px 14px">생두사</th>
                <th style="text-align:right;padding:10px 14px">단가(원/kg)</th>
                <th style="padding:10px 14px">메모</th>
                <th style="width:80px;text-align:center;padding:10px 8px"></th>
            </tr></thead>
            <tbody>${rowsHtml}</tbody>
        </table>`;
}

// ── 비교 테이블 행 클릭 → 상세 필터 ──
function onMpBeanClick(beanName) {
    document.getElementById('mpDetailFilter').value = beanName;
    loadMpDetailView(beanName);
    document.getElementById('mpDetailCard').scrollIntoView({ behavior: 'smooth', block: 'start' });
}

// 시세 등록
async function submitPriceLog(e) {
    e.preventDefault();
    const body = {
        green_bean_name: document.getElementById('mpBeanName').value.trim(),
        supplier_name: document.getElementById('mpSupplierName').value.trim(),
        survey_date: document.getElementById('mpDate').value,
        price_per_kg: parseFloat(document.getElementById('mpPrice').value),
        note: document.getElementById('mpNote').value || '',
    };
    try {
        await api('/api/market-price/', {
            method: 'POST',
            body: JSON.stringify(body),
        });
        showToast('시세 저장 완료');
        document.getElementById('mpPrice').value = '';
        document.getElementById('mpNote').value = '';
        await Promise.all([loadMpViews(), loadMpRecentList()]);
    } catch (e) { /* api()에서 토스트 */ }
}

// 최근 등록 내역 (입력 카드 하단)
async function loadMpRecentList() {
    const el = document.getElementById('mpRecentList');
    try {
        const logs = await api('/api/market-price/');
        const recent = (logs || []).slice(0, 10);
        if (recent.length === 0) {
            el.innerHTML = '<div class="empty-state" style="font-size:12px;padding:8px 0">등록된 시세가 없습니다</div>';
            return;
        }
        el.innerHTML = recent.map(l => `
            <div style="display:flex;justify-content:space-between;align-items:center;padding:6px 0;border-bottom:1px solid var(--border-light);font-size:12px">
                <div style="min-width:0;flex:1">
                    <span style="color:var(--text-primary);font-weight:500">${l.green_bean_name}</span>
                    <span style="color:var(--text-muted);margin-left:4px">${l.supplier_name}</span>
                    <span style="color:var(--gold);margin-left:6px;font-weight:600">${formatNumber(l.price_per_kg)}원</span>
                </div>
                <span style="color:var(--text-muted);flex-shrink:0;margin-left:8px">${l.survey_date}</span>
            </div>
        `).join('');
    } catch (e) { el.innerHTML = ''; }
}


// 시세 삭제
async function deletePriceLog(id) {
    if (!confirm('이 시세 기록을 삭제하시겠습니까?')) return;
    try {
        await api(`/api/market-price/${id}`, { method: 'DELETE' });
        showToast('시세 삭제 완료');
        await Promise.all([loadMpViews(), loadMpRecentList()]);
    } catch (e) { }
}

function editPriceLog(id, beanName, supplierName, surveyDate, currentPrice, currentNote) {
    document.getElementById('mpEditId').value = id;
    document.getElementById('mpEditBean').value = beanName.trim();
    document.getElementById('mpEditSupplier').value = supplierName.trim();
    document.getElementById('mpEditDate').value = surveyDate.trim();
    document.getElementById('mpEditPrice').value = currentPrice;
    document.getElementById('mpEditNote').value = currentNote || '';
    document.getElementById('mpEditTitle').textContent = `[${supplierName.trim()}] ${beanName.trim()} 시세 수정`;
    document.getElementById('modalOverlay').classList.add('active');
    document.getElementById('mpEditModal').classList.add('active');
}

function closeMpEdit() {
    document.getElementById('modalOverlay').classList.remove('active');
    document.getElementById('mpEditModal').classList.remove('active');
}

async function saveMpEdit() {
    const id = document.getElementById('mpEditId').value;
    const price = parseFloat(document.getElementById('mpEditPrice').value);
    if (isNaN(price) || price <= 0) { showToast('유효한 가격을 입력해주세요', 'error'); return; }
    try {
        await api(`/api/market-price/${id}`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                green_bean_name: document.getElementById('mpEditBean').value,
                supplier_name: document.getElementById('mpEditSupplier').value,
                survey_date: document.getElementById('mpEditDate').value,
                price_per_kg: price,
                note: document.getElementById('mpEditNote').value,
            })
        });
        closeMpEdit();
        showToast('시세 수정 완료');
        await Promise.all([loadMpViews(), loadMpRecentList()]);
    } catch (e) { }
}

// 메모 툴팁
function showMpTooltip(e, el) {
    const note = el.getAttribute('data-note');
    if (!note) return;
    let tip = document.getElementById('mpTooltip');
    if (!tip) {
        tip = document.createElement('div');
        tip.id = 'mpTooltip';
        document.body.appendChild(tip);
    }
    tip.textContent = note;
    tip.style.display = 'block';
    const rect = el.getBoundingClientRect();
    tip.style.left = rect.left + 'px';
    tip.style.top = (rect.top - tip.offsetHeight - 8) + 'px';
}
function hideMpTooltip() {
    const tip = document.getElementById('mpTooltip');
    if (tip) tip.style.display = 'none';
}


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
        <button class="cal-chip-del" data-action="delete" data-id="${t.id}" title="삭제" draggable="false">✕</button>
    </div>`;
}

function renderUnscheduled() {
    const listEl = document.getElementById('unscheduledList');
    const emptyEl = document.getElementById('unscheduledEmpty');
    if (!listEl) return;
    const items = _todoData.filter(t => !t.scheduled_date);
    if (items.length === 0) {
        listEl.innerHTML = '';
        listEl.style.display = 'none';
        emptyEl.classList.add('active');
        return;
    }
    listEl.style.display = '';
    emptyEl.classList.remove('active');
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

    // chip 삭제 버튼
    root.querySelectorAll('[data-action="delete"]').forEach(btn => {
        btn.addEventListener('click', e => {
            e.stopPropagation();
            deleteTodo(Number(btn.dataset.id));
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
    const item = _todoData.find(t => t.id === id);
    const label = item ? `"${item.content}"` : '이 할 일';
    if (!confirm(`${label}을(를) 삭제하시겠습니까?`)) return;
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
