// ============================================
// 메뉴 순서 설정
// ============================================
const MENU_ORDER_KEY = 'menu_order';

async function getSavedMenuOrder() {
    try {
        const res = await fetch(`/api/settings/${MENU_ORDER_KEY}`);
        const data = await res.json();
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
    fetch(`/api/settings/${MENU_ORDER_KEY}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ value: order })
    }).catch(() => { });
    applyMenuOrder(order);
    closeModal();
    showToast('메뉴 순서가 저장되었습니다');
}

function resetMenuOrder() {
    fetch(`/api/settings/${MENU_ORDER_KEY}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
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
// To-Do 리스트  (대시보드 카드)
// ============================================
async function loadTodos() {
    try {
        const data = await api('/api/todos/');
        const listEl = document.getElementById('todoList');
        const emptyEl = document.getElementById('todoEmpty');
        const countEl = document.getElementById('todoCount');

        const pending = data.filter(t => !t.is_done).length;
        countEl.textContent = data.length === 0 ? '0건' : pending > 0 ? `${pending}건 남음` : '모두 완료';

        if (data.length === 0) {
            listEl.innerHTML = '';
            emptyEl.style.display = 'block';
            return;
        }
        emptyEl.style.display = 'none';

        listEl.innerHTML = data.map(t => {
            const created = new Date(t.created_at);
            const now = new Date();
            const diffDays = Math.floor((new Date(now.getFullYear(), now.getMonth(), now.getDate()) - new Date(created.getFullYear(), created.getMonth(), created.getDate())) / 86400000);
            const dateStr = `${created.getMonth() + 1}/${created.getDate()}`;
            const elapsed = diffDays === 0 ? '오늘' : `D+${diffDays}`;
            const elapsedColor = diffDays >= 7 ? 'var(--error)' : diffDays >= 3 ? 'var(--warning)' : 'var(--text-muted)';
            return `
            <div class="todo-item ${t.is_done ? 'done' : ''}" data-id="${t.id}">
                <input type="checkbox" ${t.is_done ? 'checked' : ''}
                    onchange="toggleTodo(${t.id}, this.checked)"
                    style="cursor:pointer;width:16px;height:16px;accent-color:var(--gold);flex-shrink:0">
                <span class="todo-text" ondblclick="editTodoInline(${t.id}, this)"
                    style="flex:1;font-size:13px;color:${t.is_done ? 'var(--text-muted)' : 'var(--text-primary)'};${t.is_done ? 'text-decoration:line-through;' : ''}cursor:default;word-break:break-word">${escapeHtml(t.content)}</span>
                <span style="font-size:11px;color:${elapsedColor};flex-shrink:0;white-space:nowrap" title="${created.getFullYear()}년 ${created.getMonth() + 1}월 ${created.getDate()}일 등록">${dateStr} · ${elapsed}</span>
                <div class="todo-actions" style="display:flex;gap:2px;flex-shrink:0;opacity:0;transition:opacity 0.15s">
                    <button class="btn-icon" onclick="editTodoInline(${t.id}, this.parentElement.previousElementSibling.previousElementSibling)" title="수정"
                        style="font-size:12px;padding:2px 4px;color:var(--text-muted)">✏</button>
                    <button class="btn-icon" onclick="deleteTodo(${t.id})" title="삭제"
                        style="font-size:12px;padding:2px 4px;color:var(--error)">✕</button>
                </div>
            </div>`;
        }).join('');
    } catch (e) { /* api에서 toast */ }
}

function escapeHtml(text) {
    const div = document.createElement('div');
    div.textContent = text;
    return div.innerHTML;
}

async function addTodo() {
    const input = document.getElementById('todoInput');
    const content = input.value.trim();
    if (!content) return;
    try {
        await api('/api/todos/', {
            method: 'POST',
            body: JSON.stringify({ content })
        });
        input.value = '';
        loadTodos();
    } catch (e) { }
}

async function toggleTodo(id, isDone) {
    try {
        await api(`/api/todos/${id}`, {
            method: 'PUT',
            body: JSON.stringify({ is_done: isDone })
        });
        loadTodos();
    } catch (e) { }
}

function editTodoInline(id, spanEl) {
    if (spanEl.querySelector('input')) return; // 이미 편집 중
    const current = spanEl.textContent;
    spanEl.innerHTML = `<input type="text" value="${current.replace(/"/g, '&quot;')}"
        style="width:100%;padding:4px 8px;background:var(--bg-input);border:1px solid var(--gold);border-radius:4px;color:var(--text-primary);font-size:13px"
        onblur="saveTodoEdit(${id}, this)"
        onkeydown="if(event.key==='Enter')this.blur();if(event.key==='Escape'){this.dataset.cancel='1';this.blur();}">`;
    const inp = spanEl.querySelector('input');
    inp.focus();
    inp.select();
}

async function saveTodoEdit(id, inputEl) {
    if (inputEl.dataset.cancel === '1') { loadTodos(); return; }
    const content = inputEl.value.trim();
    if (!content) { loadTodos(); return; }
    try {
        await api(`/api/todos/${id}`, {
            method: 'PUT',
            body: JSON.stringify({ content })
        });
        loadTodos();
    } catch (e) { }
}

async function deleteTodo(id) {
    try {
        await api(`/api/todos/${id}`, { method: 'DELETE' });
        loadTodos();
    } catch (e) { }
}
