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
    'production': '생산', 'journal': '생산', 'forecast': '생산',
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

let _mpCurrentView = 'list'; // 기본 뷰: 일자별 목록

async function loadMarketPrice() {
    // 커스텀 날짜 피커 초기화
    if (!document.getElementById('mpDate').value) {
        mpInitDatePicker();
    }
    // 일자 변경 이벤트 연결
    document.getElementById('mpDay').onchange = mpSyncDate;
    // 현재 뷰에 맞는 데이터 로드
    if (_mpCurrentView === 'list') {
        await Promise.all([loadPriceList(), loadMpRecentList()]);
    } else {
        await Promise.all([loadPriceCompare(), loadMpRecentList()]);
    }
}

// ── 뷰 전환 ──
function switchMpView(view) {
    _mpCurrentView = view;
    // 버튼 토글
    document.getElementById('mpViewList').classList.toggle('active', view === 'list');
    document.getElementById('mpViewCompare').classList.toggle('active', view === 'compare');
    // 뷰 컨테이너 토글
    document.getElementById('mpListView').style.display = view === 'list' ? '' : 'none';
    document.getElementById('mpCompareView').style.display = view === 'compare' ? '' : 'none';
    // 날짜 피커 토글
    document.getElementById('mpListDatePicker').style.display = view === 'list' ? 'flex' : 'none';
    document.getElementById('mpCompareDatePicker').style.display = view === 'compare' ? 'flex' : 'none';
    // 데이터 로드
    if (view === 'list') loadPriceList();
    else loadPriceCompare();
}

// ── 일자별 목록 뷰 ──
async function loadPriceList() {
    const dateSel = document.getElementById('mpListDate');
    const selectedDate = dateSel.value;

    try {
        // 날짜 드롭다운 갱신
        const dates = await api('/api/market-price/dates');
        const curVal = selectedDate;
        dateSel.innerHTML = '<option value="">전체 일자</option>' +
            (dates || []).map(d => `<option value="${d}" ${d === curVal ? 'selected' : ''}>${d}</option>`).join('');

        // 데이터 로드
        let url = '/api/market-price/';
        if (selectedDate) url += `?survey_date=${selectedDate}`;
        const logs = await api(url);

        // Populate supplier dropdown
        const supplierSel = document.getElementById('mpListSupplier');
        const curSupplier = supplierSel.value;
        const suppliers = [...new Set((logs || []).map(l => l.supplier_name))].sort((a, b) => a.localeCompare(b, 'ko'));
        supplierSel.innerHTML = '<option value="">전체 생두사</option>' +
            suppliers.map(s => `<option value="${s}" ${s === curSupplier ? 'selected' : ''}>${s}</option>`).join('');

        // Apply supplier filter
        const selectedSupplier = supplierSel.value;
        const filteredLogs = selectedSupplier ? (logs || []).filter(l => l.supplier_name === selectedSupplier) : (logs || []);

        const container = document.getElementById('mpListCards');
        const empty = document.getElementById('mpListEmpty');

        if (!filteredLogs || filteredLogs.length === 0) {
            container.innerHTML = '';
            empty.style.display = 'block';
            return;
        }
        empty.style.display = 'none';

        // 일자별 그룹핑
        const grouped = {};
        filteredLogs.forEach(l => {
            const d = l.survey_date;
            if (!grouped[d]) grouped[d] = [];
            grouped[d].push(l);
        });
        const sortedDates = Object.keys(grouped).sort().reverse();

        container.innerHTML = sortedDates.map(dt => {
            const items = grouped[dt];
            // 생두별 그룹핑
            const beanGroups = {};
            items.forEach(it => {
                if (!beanGroups[it.green_bean_name]) beanGroups[it.green_bean_name] = [];
                beanGroups[it.green_bean_name].push(it);
            });
            const beanNames = Object.keys(beanGroups).sort((a, b) => a.localeCompare(b, 'ko'));

            const rowsHtml = beanNames.map(beanName => {
                const beanItems = beanGroups[beanName].sort((a, b) => a.price_per_kg - b.price_per_kg);
                const minPrice = Math.min(...beanItems.map(i => i.price_per_kg));
                const hasMultiple = beanItems.length > 1;

                return beanItems.map(it => {
                    const isMin = hasMultiple && it.price_per_kg === minPrice;
                    return `
                        <tr${isMin ? ' style="background:rgba(78,205,196,0.08)"' : ''}>
                            <td style="font-weight:500">${it.green_bean_name}</td>
                            <td>${it.supplier_name}${isMin ? ' <span style="color:#4ecdc4;font-size:11px">★최저</span>' : ''}</td>
                            <td style="text-align:right;font-weight:600;color:var(--gold)">${formatNumber(it.price_per_kg)}</td>
                            <td class="mp-note-cell" style="max-width:200px" onmouseenter="showMpTooltip(event, this)" onmouseleave="hideMpTooltip()" data-note="${(it.note || '').replace(/"/g, '&quot;')}">${it.note || ''}</td>
                            <td style="text-align:center;white-space:nowrap">
                                <button class="btn-icon" onclick="editPriceLog(${it.id}, '${it.green_bean_name.replace(/'/g, "\\'")}','${it.supplier_name.replace(/'/g, "\\'")}','${it.survey_date}',${it.price_per_kg},'${(it.note || '').replace(/'/g, "\\'")}')" title="수정" style="color:var(--info);font-size:12px;margin-right:4px">✏</button>
                                <button class="btn-icon" onclick="deletePriceLog(${it.id})" title="삭제" style="color:var(--error);font-size:12px">✕</button>
                            </td>
                        </tr>`;
                }).join('');
            }).join('');

            return `
                <div class="card" style="padding:0;overflow:visible;margin-bottom:16px">
                    <div style="padding:14px 20px 10px;border-bottom:1px solid var(--border);display:flex;justify-content:space-between;align-items:center">
                        <h4 style="margin:0;font-size:15px;color:var(--text-primary)">${dt}</h4>
                        <span style="font-size:12px;color:var(--text-muted)">${items.length}건</span>
                    </div>
                    <table class="data-table" style="margin:0;border-radius:0;table-layout:fixed;width:100%">
                        <colgroup>
                            <col style="width:22%">
                            <col style="width:20%">
                            <col style="width:18%">
                            <col>
                            <col style="width:80px">
                        </colgroup>
                        <thead>
                            <tr>
                                <th>생두명</th>
                                <th>생두사</th>
                                <th style="text-align:right">단가(원/kg)</th>
                                <th>메모</th>
                                <th style="width:80px"></th>
                            </tr>
                        </thead>
                        <tbody>${rowsHtml}</tbody>
                    </table>
                </div>`;
        }).join('');

    } catch (e) { /* api()에서 토스트 */ }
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
        // 단가+메모만 초기화 (생두/생두사/날짜는 유지 — 연속 입력 편의)
        document.getElementById('mpPrice').value = '';
        document.getElementById('mpNote').value = '';
        // 비교표 + 최근 내역 새로고침
        await Promise.all([(_mpCurrentView === 'list' ? loadPriceList() : loadPriceCompare()), loadMpRecentList()]);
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

// 비교표 로드
async function loadPriceCompare() {
    const d1 = document.getElementById('mpDate1').value || '';
    const d2 = document.getElementById('mpDate2').value || '';
    try {
        const params = new URLSearchParams();
        if (d1) params.set('date1', d1);
        if (d2) params.set('date2', d2);
        const data = await api(`/api/market-price/compare?${params}`);

        // 날짜 드롭다운 구성
        const dates = data.dates || [];
        const sel1 = document.getElementById('mpDate1');
        const sel2 = document.getElementById('mpDate2');
        const cur1 = data.date1 || '';
        const cur2 = data.date2 || '';

        sel1.innerHTML = dates.map(d => `<option value="${d}" ${d === cur1 ? 'selected' : ''}>${d}</option>`).join('') || '<option value="">날짜 없음</option>';
        sel2.innerHTML = '<option value="">비교 없음</option>' + dates.map(d => `<option value="${d}" ${d === cur2 ? 'selected' : ''}>${d}</option>`).join('');


        // 카드 렌더링
        const container = document.getElementById('mpCompareCards');
        const empty = document.getElementById('mpCompareEmpty');
        const items = data.items || [];

        // Populate supplier dropdown
        const supplierSel = document.getElementById('mpCompareSupplier');
        const curSupplier = supplierSel.value;
        const suppliers = [...new Set(items.map(it => it.supplier_name))].sort((a, b) => a.localeCompare(b, 'ko'));
        supplierSel.innerHTML = '<option value="">전체 생두사</option>' +
            suppliers.map(s => `<option value="${s}" ${s === curSupplier ? 'selected' : ''}>${s}</option>`).join('');

        // Apply supplier filter
        const selectedSupplier = supplierSel.value;
        const filteredItems = selectedSupplier ? items.filter(it => it.supplier_name === selectedSupplier) : items;

        if (filteredItems.length === 0) {
            container.innerHTML = '';
            empty.style.display = 'block';
            return;
        }
        empty.style.display = 'none';

        // 생두별 그룹핑
        const groups = {};
        filteredItems.forEach(it => {
            if (!groups[it.green_bean_name]) groups[it.green_bean_name] = [];
            groups[it.green_bean_name].push(it);
        });

        // 렌더링: 업체 2개 이상인 생두 먼저 (주요 생두), 1개는 나중에
        const beanNames = Object.keys(groups).sort((a, b) => {
            const countA = groups[a].length, countB = groups[b].length;
            if (countA !== countB) return countB - countA; // 많은 순
            return a.localeCompare(b, 'ko');
        });

        const hasDate2 = !!cur2;

        container.innerHTML = beanNames.map(beanName => {
            const rows = groups[beanName].sort((a, b) => a.price1 - b.price1); // 가격 낮은 순
            const minPrice = Math.min(...rows.map(r => r.price1));
            const supplierCount = rows.length;

            // 행 렌더링
            const rowsHtml = rows.map(it => {
                const isMin = supplierCount > 1 && it.price1 === minPrice;
                let changeHtml = '-';
                if (it.change_pct !== null && it.change_pct !== undefined) {
                    const color = it.change_pct > 0 ? '#ff6b6b' : it.change_pct < 0 ? '#4ecdc4' : 'var(--text-muted)';
                    const arrow = it.change_pct > 0 ? '▲' : it.change_pct < 0 ? '▼' : '―';
                    changeHtml = `<span style="color:${color};font-weight:600">${arrow} ${Math.abs(it.change_pct)}%</span>`;
                }
                return `
                    <tr${isMin ? ' style="background:rgba(78,205,196,0.08)"' : ''}>
                        <td style="font-weight:500">${it.supplier_name}${isMin ? ' <span style="color:#4ecdc4;font-size:11px">★최저</span>' : ''}</td>
                        <td style="text-align:right;font-weight:600;color:var(--gold)">${formatNumber(it.price1)}</td>
                        ${hasDate2 ? `<td style="text-align:right;color:var(--text-secondary)">${it.price2 != null ? formatNumber(it.price2) : '-'}</td>` : ''}
                        ${hasDate2 ? `<td style="text-align:center">${changeHtml}</td>` : ''}
                        <td class="mp-note-cell" style="max-width:160px" onmouseenter="showMpTooltip(event, this)" onmouseleave="hideMpTooltip()" data-note="${(it.note || '').replace(/"/g, '&quot;')}">${it.note || ''}</td>
                        <td style="text-align:center;white-space:nowrap"><button class="btn-icon" onclick="editPriceLog(${it.id}, '${it.green_bean_name.replace(/'/g, "\\'")}',' ${it.supplier_name.replace(/'/g, "\\'")}',' ${it.survey_date}', ${it.price1}, '${(it.note || '').replace(/'/g, "\\'")}')" title="수정" style="color:var(--info);font-size:12px;margin-right:4px">✏</button><button class="btn-icon" onclick="deletePriceLog(${it.id})" title="삭제" style="color:var(--error);font-size:12px">✕</button></td>
                    </tr>`;
            }).join('');

            return `
                <div class="card" style="padding:0;overflow:visible">
                    <div style="padding:14px 20px 10px;border-bottom:1px solid var(--border);display:flex;justify-content:space-between;align-items:center">
                        <h4 style="margin:0;font-size:15px;color:var(--text-primary)">${beanName}</h4>
                        <span style="font-size:12px;color:var(--text-muted)">${supplierCount}개 업체</span>
                    </div>
                    <table class="data-table" style="margin:0;border-radius:0;table-layout:fixed;width:100%">
                        <colgroup>
                            <col style="width:18%">
                            <col style="width:18%">
                            ${hasDate2 ? '<col style="width:18%">' : ''}
                            ${hasDate2 ? '<col style="width:12%">' : ''}
                            <col>
                            <col style="width:80px">
                        </colgroup>
                        <thead>
                            <tr>
                                <th>생두사</th>
                                <th style="text-align:right">${cur1 || '최신'}</th>
                                ${hasDate2 ? `<th style="text-align:right">${cur2}</th>` : ''}
                                ${hasDate2 ? '<th style="text-align:center">변동</th>' : ''}
                                <th>메모</th>
                                <th style="width:80px"></th>
                            </tr>
                        </thead>
                        <tbody>${rowsHtml}</tbody>
                    </table>
                </div>`;
        }).join('');

    } catch (e) { /* api()에서 토스트 */ }
}

// 시세 삭제
async function deletePriceLog(id) {
    if (!confirm('이 시세 기록을 삭제하시겠습니까?')) return;
    try {
        await api(`/api/market-price/${id}`, { method: 'DELETE' });
        showToast('시세 삭제 완료');
        await Promise.all([(_mpCurrentView === 'list' ? loadPriceList() : loadPriceCompare()), loadMpRecentList()]);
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
        await Promise.all([(_mpCurrentView === 'list' ? loadPriceList() : loadPriceCompare()), loadMpRecentList()]);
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
