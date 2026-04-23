// 드롭다운 헬퍼
// ============================================
async function populateSupplierDropdown(selectId) {
    try {
        const suppliers = await api('/api/suppliers/');
        const select = document.getElementById(selectId);
        const currentVal = select.value;
        select.innerHTML = '<option value="">선택하세요</option>' +
            suppliers.map(s => `<option value="${s.id}">${s.name}</option>`).join('');
        if (currentVal) select.value = currentVal;
    } catch (e) { }
}

async function populateSupplierCheckboxes(selectedIds = []) {
    try {
        const suppliers = await api('/api/suppliers/');
        const container = document.getElementById('beanSupplierList');
        container.innerHTML = suppliers.map(s => `
            <label class="checkbox-item">
                <input type="checkbox" value="${s.id}" ${selectedIds.includes(s.id) ? 'checked' : ''}>
                <span>${s.name}</span>
            </label>
        `).join('');
        if (suppliers.length === 0) {
            container.innerHTML = '<span style="color:var(--text-muted);font-size:13px;padding:8px">등록된 생두사가 없습니다</span>';
        }
    } catch (e) { }
}

async function populateGreenBeanDropdown(selectId) {
    try {
        const beans = await api('/api/green-beans/');
        const select = document.getElementById(selectId);
        select.innerHTML = '<option value="">선택하세요</option>' +
            beans.map(b => {
                const suppliers = (b.supplier_names || []).join(', ');
                return `<option value="${b.id}">${b.name} (${suppliers})</option>`;
            }).join('');
    } catch (e) { }
}

// 모달 열기 전 드롭다운 채우기
const origOpenModal = openModal;
openModal = async function (modalId) {
    // 생두 모달 → 공급업체 체크박스
    if (modalId === 'greenBeanModal') {
        // 수정 모드(beanId 있음)에서는 editGreenBean이 이미 체크박스 세팅함
        if (!document.getElementById('beanId').value) {
            await populateSupplierCheckboxes();
            document.getElementById('greenBeanModalTitle').textContent = '생두 추가';
        }
    }
    // 레시피 모달 → 생두 목록 캐시
    if (modalId === 'recipeModal') {
        greenBeansList = [];
        await loadGreenBeansList();
        if (!document.getElementById('recipeId').value) {
            document.getElementById('recipeModalTitle').textContent = '블렌딩 추가';
            document.getElementById('recipeItems').innerHTML = '';
            updateRatioTotal('recipeItems', 'ratioTotal');
        }
    }
    // 입고 모달 → 생두 드롭다운
    if (modalId === 'stockInModal') {
        await populateGreenBeanDropdown('stockBean');
        document.getElementById('stockDate').value = todayStr();
    }
    origOpenModal(modalId);
};

// ============================================
// 초기화
// ============================================
document.addEventListener('DOMContentLoaded', () => {
    // flatpickr 한국어 기본 설정
    flatpickr.localize(flatpickr.l10ns.ko);

    // 모든 date input에 flatpickr 적용
    flatpickr('#prodDate', {
        dateFormat: 'Y-m-d', defaultDate: 'today',
        onChange: () => { loadShipment(); }
    });
    flatpickr('#journalDate', {
        dateFormat: 'Y-m-d', defaultDate: 'today',
        onChange: () => loadJournal()
    });
    flatpickr('#journalStartDate', {
        dateFormat: 'Y-m-d',
        onChange: () => loadJournal()
    });
    flatpickr('#journalEndDate', {
        dateFormat: 'Y-m-d',
        onChange: () => loadJournal()
    });
    flatpickr('#qsiDate', { dateFormat: 'Y-m-d', defaultDate: 'today' });
    flatpickr('#stockDate', { dateFormat: 'Y-m-d', defaultDate: 'today' });

    loadDashboard();
    // 결산 월 기본값 설정
    document.getElementById('closingMonth').value = currentMonthStr();
});


// ============================================
// 재고 현황
// ============================================
async function loadInventory() {
    try {
        // 월 선택 input 기본값 설정
        const monthInput = document.getElementById('inventoryMonth');
        if (!monthInput.value) {
            const now = new Date();
            monthInput.value = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
        }
        const [y, m] = monthInput.value.split('-').map(Number);

        const data = await api(`/api/stock/inventory?year=${y}&month=${m}`);

        document.getElementById('stat-total-stock').textContent = `${data.total_stock_kg.toLocaleString()} kg`;
        document.getElementById('stat-month-in').textContent = `${data.month_stock_in_kg.toLocaleString()} kg`;
        document.getElementById('stat-month-consumption').textContent = `${data.month_consumption_kg.toLocaleString()} kg`;

        // 해당 월 결산 확정 여부 확인
        const badge = document.getElementById('inventoryClosingBadge');
        try {
            const closingData = await api(`/api/closing/?year=${y}&month=${m}`);
            if (closingData) {
                const hasConfirmed = closingData.some(c => c.is_confirmed);
                if (hasConfirmed) {
                    badge.innerHTML = `<span style="background:rgba(74,222,128,0.12);color:var(--success);padding:3px 10px;border-radius:20px;border:1px solid rgba(74,222,128,0.25)">✅ ${y}년 ${m}월 결산 확정</span>`;
                } else {
                    badge.innerHTML = `<span style="background:rgba(251,191,36,0.12);color:var(--warning);padding:3px 10px;border-radius:20px;border:1px solid rgba(251,191,36,0.25)">⚠ ${y}년 ${m}월 미확정</span>`;
                }
            } else {
                badge.innerHTML = `<span style="background:rgba(251,191,36,0.12);color:var(--warning);padding:3px 10px;border-radius:20px;border:1px solid rgba(251,191,36,0.25)">⚠ ${y}년 ${m}월 미확정</span>`;
            }
        } catch { badge.innerHTML = ''; }

        const tbody = document.querySelector('#inventoryTable tbody');
        const empty = document.getElementById('inventoryEmpty');

        if (!data.items || data.items.length === 0) {
            tbody.innerHTML = '';
            empty.style.display = 'block';
            return;
        }
        empty.style.display = 'none';

        tbody.innerHTML = data.items.map(item => {
            const stockClass = item.current_stock <= 0 ? 'color:var(--error);font-weight:600;' : '';
            const supplierName = item.supplier_name || '';
            return `<tr data-supplier="${supplierName.replace(/"/g, '&quot;')}">
                <td>${supplierName || '-'}</td>
                <td>${item.green_bean_name}</td>
                <td style="text-align:right">${formatNumber(item.price_per_kg || 0)}</td>
                <td style="text-align:right">${item.previous_carryover.toLocaleString()} kg</td>
                <td style="text-align:right">${item.month_stock_in.toLocaleString()} kg</td>
                <td style="text-align:right">${item.month_consumption.toLocaleString()} kg</td>
                <td style="text-align:right;${stockClass}">${item.current_stock.toLocaleString()} kg</td>
            </tr>`;
        }).join('');

        const supplierSel = document.getElementById('inventorySupplierFilter');
        if (supplierSel) {
            const prev = supplierSel.value;
            const uniqueSuppliers = [...new Set(data.items.map(i => i.supplier_name).filter(Boolean))].sort();
            supplierSel.innerHTML = '<option value="">전체 공급업체</option>' +
                uniqueSuppliers.map(n => `<option value="${n.replace(/"/g, '&quot;')}">${n}</option>`).join('');
            if (prev && uniqueSuppliers.includes(prev)) supplierSel.value = prev;
            filterInventory();
        }
    } catch (e) {
        console.error('재고 현황 로드 에러:', e);
        showToast('재고 현황 로드 실패', 'error');
    }
}

function filterInventory() {
    const query = (document.getElementById('inventorySearch').value || '').toLowerCase();
    const supplierSel = document.getElementById('inventorySupplierFilter');
    const supplierFilter = supplierSel ? supplierSel.value : '';
    const rows = document.querySelectorAll('#inventoryTable tbody tr');
    rows.forEach(row => {
        const text = row.textContent.toLowerCase();
        const rowSupplier = row.getAttribute('data-supplier') || '';
        const matchSearch = !query || text.includes(query);
        const matchSupplier = !supplierFilter || rowSupplier === supplierFilter;
        row.style.display = (matchSearch && matchSupplier) ? '' : 'none';
    });
}


// ============================================
// 변경 이력 (Audit Log)
// ============================================
let auditPage = 1;

async function loadAuditLog(page) {
    if (page !== undefined) auditPage = page;
    // 필터 변경 시 1페이지로 리셋
    if (page === undefined && arguments.length === 0) auditPage = 1;
    try {
        const filterEl = document.getElementById('auditTypeFilter');
        const entityType = filterEl ? filterEl.value : '';
        const offset = (auditPage - 1) * PAGE_SIZE;
        let url = `/api/audit-log/?limit=${PAGE_SIZE}&offset=${offset}`;
        if (entityType) url += `&entity_type=${entityType}`;

        const result = await api(url);
        const logs = result.items || [];
        const total = result.total || 0;

        const container = document.getElementById('auditLogList');
        const empty = document.getElementById('auditEmpty');

        if (!logs || logs.length === 0) {
            container.innerHTML = '';
            empty.style.display = 'block';
            renderPagination('auditPagination', 0, auditPage, loadAuditLog);
            return;
        }
        empty.style.display = 'none';

        // 엔티티 타입별 설정
        const entityConfig = {
            'green_bean': { icon: '🫘', label: '생두', color: '#4caf50', bg: '#e8f5e9' },
            'supplier': { icon: '🏢', label: '생두사', color: '#2196f3', bg: '#e3f2fd' },
            'recipe': { icon: '📋', label: '블렌딩', color: '#ff9800', bg: '#fff3e0' },
            'production': { icon: '⚙️', label: '생산', color: '#9c27b0', bg: '#f3e5f5' },
            'stock_in': { icon: '📦', label: '입고', color: '#00bcd4', bg: '#e0f7fa' },
        };

        // 액션별 라벨
        const actionLabels = {
            'create': '등록',
            'update': '수정',
            'delete': '삭제',
            'price_change': '가격 변경',
            'supplier_change': '공급업체 변경',
            'toggle_active': '상태 변경',
        };

        container.innerHTML = logs.map(log => {
            const dt = new Date(log.created_at);
            const dateStr = dt.toLocaleDateString('ko-KR', { year: 'numeric', month: '2-digit', day: '2-digit' });
            const timeStr = dt.toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit' });
            const actionLabel = actionLabels[log.action] || log.action;

            const config = entityConfig[log.entity_type] || { icon: '📝', label: log.entity_type, color: '#757575', bg: '#f5f5f5' };

            // 액션별 색상
            let actionColor = config.color;
            let actionBg = config.bg;
            if (log.action === 'delete') {
                actionColor = '#f44336';
                actionBg = '#ffebee';
            } else if (log.action === 'toggle_active') {
                actionColor = '#ff9800';
                actionBg = '#fff8e1';
            }

            return `<div class="audit-log-item" style="border-left: 3px solid ${config.color};">
                <div class="audit-log-header">
                    <span class="audit-entity-badge" style="background:${config.bg}; color:${config.color};">${config.icon} ${config.label}</span>
                    <span class="audit-action-badge" style="background:${actionBg}; color:${actionColor};">${actionLabel}</span>
                    <span class="audit-entity-name">${log.entity_name || ''}</span>
                    <span class="audit-timestamp">${dateStr} ${timeStr}</span>
                </div>
                <div class="audit-log-detail">${log.detail || ''}</div>
            </div>`;
        }).join('');
        renderPagination('auditPagination', total, auditPage, loadAuditLog);
    } catch (e) {
        console.error('변경 이력 로드 에러:', e);
        showToast('변경 이력 로드 실패', 'error');
    }
}

// ============================================
