// ============================================
// 생두사 CRUD
// ============================================
let greenBeanPriceSort = null; // null=default, 'asc', 'desc'
let greenBeanActiveFilter = 'all'; // 'all' | 'active' | 'inactive'

function setGreenBeanActiveFilter(mode) {
    greenBeanActiveFilter = mode;
    const group = document.getElementById('greenBeanActiveFilterGroup');
    if (group) {
        group.querySelectorAll('button[data-active-filter]').forEach(btn => {
            const on = btn.dataset.activeFilter === mode;
            btn.style.background = on ? 'var(--primary)' : 'var(--card-bg)';
            btn.style.color = on ? '#fff' : 'var(--text-primary)';
        });
    }
    filterGreenBeans();
}

function toggleGreenBeanPriceSort() {
    if (greenBeanPriceSort === null) greenBeanPriceSort = 'asc';
    else if (greenBeanPriceSort === 'asc') greenBeanPriceSort = 'desc';
    else greenBeanPriceSort = null;

    // Update button label
    const btn = document.getElementById('gbPriceSortBtn');
    if (btn) {
        if (greenBeanPriceSort === 'asc') btn.textContent = '단가 ▲';
        else if (greenBeanPriceSort === 'desc') btn.textContent = '단가 ▼';
        else btn.textContent = '단가 ↕';
    }
    loadGreenBeans();
}
async function loadSuppliers() {
    try {
        const data = await api('/api/suppliers/');
        const tbody = document.querySelector('#suppliersTable tbody');
        const empty = document.getElementById('suppliersEmpty');
        if (data.length === 0) {
            tbody.innerHTML = '';
            empty.style.display = 'block';
            return;
        }
        empty.style.display = 'none';
        tbody.innerHTML = data.map(s => `
            <tr>
                <td>${s.id}</td>
                <td style="color:var(--text-primary);font-weight:500">${s.name}</td>
                <td>${s.contact || '-'}</td>
                <td>${s.note || '-'}</td>
                <td>${formatDateTime(s.created_at)}</td>
                <td>
                    <button class="btn-icon" onclick="editSupplier(${s.id})" title="수정">✏</button>
                    <button class="btn-icon" onclick="deleteSupplier(${s.id})" title="삭제" style="color:var(--error)">✕</button>
                </td>
            </tr>
        `).join('');
    } catch (e) { }
}

async function submitSupplier(e) {
    e.preventDefault();
    const id = document.getElementById('supplierId').value;
    const body = {
        name: document.getElementById('supplierName').value,
        contact: document.getElementById('supplierContact').value,
        note: document.getElementById('supplierNote').value,
    };
    try {
        if (id) {
            await api(`/api/suppliers/${id}`, { method: 'PUT', body: JSON.stringify(body) });
            showToast('생두사 수정 완료');
        } else {
            await api('/api/suppliers/', { method: 'POST', body: JSON.stringify(body) });
            showToast('생두사 등록 완료');
        }
        closeModal();
        loadSuppliers();
        // 폼 리셋
        document.getElementById('supplierId').value = '';
        document.getElementById('supplierName').value = '';
        document.getElementById('supplierContact').value = '';
        document.getElementById('supplierNote').value = '';
    } catch (e) { }
}

async function editSupplier(id) {
    try {
        const s = await api(`/api/suppliers/${id}`);
        document.getElementById('supplierId').value = s.id;
        document.getElementById('supplierName').value = s.name;
        document.getElementById('supplierContact').value = s.contact || '';
        document.getElementById('supplierNote').value = s.note || '';
        document.getElementById('supplierModalTitle').textContent = '생두사 수정';
        openModal('supplierModal');
    } catch (e) { }
}

async function deleteSupplier(id) {
    if (!confirm('이 생두사를 삭제하시겠습니까?')) return;
    try {
        await api(`/api/suppliers/${id}`, { method: 'DELETE' });
        showToast('생두사 삭제 완료');
        loadSuppliers();
    } catch (e) { }
}

// ============================================
// 생두 CRUD
// ============================================
async function loadGreenBeans() {
    try {
        const data = await api('/api/green-beans/');
        const tbody = document.querySelector('#greenBeansTable tbody');
        const empty = document.getElementById('greenBeansEmpty');
        if (data.length === 0) {
            tbody.innerHTML = '';
            empty.style.display = 'block';
            return;
        }
        empty.style.display = 'none';
        // Sort by current sort mode
        if (typeof greenBeanPriceSort !== 'undefined' && greenBeanPriceSort !== null) {
            data.sort((a, b) => {
                const pa = a.price_per_kg || 0;
                const pb = b.price_per_kg || 0;
                return greenBeanPriceSort === 'asc' ? pa - pb : pb - pa;
            });
        } else {
            // Default: supplier → name
            data.sort((a, b) => {
                const sA = (a.supplier_names || []).join(', ') || '';
                const sB = (b.supplier_names || []).join(', ') || '';
                if (sA !== sB) return sA.localeCompare(sB, 'ko');
                return (a.name || '').localeCompare(b.name || '', 'ko');
            });
        }
        // 공급업체 필터 드롭다운 초기화
        const gbSupplierSel = document.getElementById('greenBeanSupplierFilter');
        if (gbSupplierSel) {
            const currentVal = gbSupplierSel.value;
            const supplierSet = new Set();
            data.forEach(b => (b.supplier_names || []).forEach(s => supplierSet.add(s)));
            const sorted = [...supplierSet].sort((a, b) => a.localeCompare(b, 'ko'));
            gbSupplierSel.innerHTML = '<option value="">전체 공급업체</option>' +
                sorted.map(s => `<option value="${s}">${s}</option>`).join('');
            if (currentVal) gbSupplierSel.value = currentVal;
        }
        tbody.innerHTML = data.map(b => `
            <tr data-suppliers="${(b.supplier_names || []).join('||')}" data-active="${b.is_active ? '1' : '0'}">
                <td>${b.id}</td>
                <td style="color:var(--text-primary);font-weight:500">${(b.supplier_names || []).join(', ') || '-'}</td>
                <td>${b.name}</td>
                <td>${b.processing_method || '-'}</td>
                <td>${formatNumber(b.price_per_kg)}</td>
                <td>
                    <span class="badge ${b.is_active ? 'badge-active' : 'badge-inactive'}">${b.is_active ? '활성' : '비활성'}</span>
                </td>
                <td style="white-space:nowrap;text-align:center">
                    <button class="btn btn-sm" onclick="editGreenBean(${b.id})" style="font-size:11px;padding:3px 8px;margin-right:4px;background:rgba(255,255,255,0.08);color:var(--text-secondary);border:1px solid var(--border)">수정</button>
                    <button class="btn btn-sm" onclick="toggleBeanActive(${b.id}, ${b.is_active})" style="font-size:11px;padding:3px 8px;margin-right:4px;background:${b.is_active ? 'rgba(255,167,38,0.12)' : 'rgba(102,187,106,0.12)'};color:${b.is_active ? 'var(--warning)' : 'var(--success)'};border:1px solid ${b.is_active ? 'rgba(255,167,38,0.25)' : 'rgba(102,187,106,0.25)'}">${b.is_active ? '비활성화' : '활성화'}</button>
                    <button class="btn btn-sm" onclick="openQuickStockIn(${b.id}, '${b.name.replace(/'/g, "\\'")}', ${b.price_per_kg || 0})" style="font-size:11px;padding:3px 8px;background:rgba(99,102,241,0.12);color:var(--primary);border:1px solid rgba(99,102,241,0.25)">입고</button>
                </td>
            </tr>
        `).join('');
        // Re-apply active filters after re-rendering
        filterGreenBeans();
    } catch (e) { }
}

function filterGreenBeans() {
    const query = (document.getElementById('greenBeanSearch').value || '').toLowerCase();
    const supplierFilter = (document.getElementById('greenBeanSupplierFilter')?.value || '').toLowerCase();
    const rows = document.querySelectorAll('#greenBeansTable tbody tr');
    rows.forEach(row => {
        const text = row.textContent.toLowerCase();
        const matchText = !query || text.includes(query);
        const suppliers = (row.dataset.suppliers || '').toLowerCase();
        const matchSupplier = !supplierFilter || suppliers.split('||').some(s => s.trim() === supplierFilter);
        const isActive = row.dataset.active === '1';
        const matchActive = greenBeanActiveFilter === 'all'
            || (greenBeanActiveFilter === 'active' && isActive)
            || (greenBeanActiveFilter === 'inactive' && !isActive);
        row.style.display = (matchText && matchSupplier && matchActive) ? '' : 'none';
    });
}

async function submitGreenBean(e) {
    e.preventDefault();
    const id = document.getElementById('beanId').value;
    // 체크박스에서 선택된 생두사 ID 수집
    const supplierIds = [...document.querySelectorAll('#beanSupplierList input[type=checkbox]:checked')]
        .map(cb => parseInt(cb.value));
    if (supplierIds.length === 0) {
        showToast('공급업체를 1개 이상 선택하세요', 'error');
        return;
    }
    const body = {
        name: document.getElementById('beanName').value,
        supplier_ids: supplierIds,
        processing_method: document.getElementById('beanProcessing').value || null,
        price_per_kg: parseFloat(document.getElementById('beanPrice').value) || 0,
        note: document.getElementById('beanNote').value,
    };
    try {
        if (id) {
            // 수정 시 생두사 목록도 별도 업데이트
            await api(`/api/green-beans/${id}`, { method: 'PUT', body: JSON.stringify(body) });
            await api(`/api/green-beans/${id}/suppliers`, { method: 'PUT', body: JSON.stringify(supplierIds) });
            showToast('생두 수정 완료');
        } else {
            await api('/api/green-beans/', { method: 'POST', body: JSON.stringify(body) });
            showToast('생두 등록 완료');
        }
        closeModal();
        loadGreenBeans();
        document.getElementById('beanId').value = '';
        e.target.reset();
    } catch (e) { }
}

async function editGreenBean(id) {
    try {
        const b = await api(`/api/green-beans/${id}`);
        document.getElementById('beanId').value = b.id;
        document.getElementById('beanName').value = b.name;
        await populateSupplierCheckboxes(b.supplier_ids || []);
        document.getElementById('beanProcessing').value = b.processing_method || '';
        document.getElementById('beanPrice').value = b.price_per_kg || '';
        document.getElementById('beanNote').value = b.note || '';
        document.getElementById('greenBeanModalTitle').textContent = '생두 수정';
        openModal('greenBeanModal');
    } catch (e) { }
}

let _pendingDeactivateBeanId = null;

async function toggleBeanActive(id, currentActive) {
    try {
        const result = await api(`/api/green-beans/${id}/toggle-active`, { method: 'PUT' });

        // 활성화 시 동일 이름 생두가 이미 활성 상태면 경고 후 차단
        if (result.duplicate_warning) {
            const existingList = result.existing_beans.map(b => {
                const suppliers = (b.supplier_names || []).join(', ');
                return `  • [${suppliers}] ${b.name}`;
            }).join('\n');

            alert(
                `동일한 이름의 생두가 이미 활성 상태입니다.\n\n` +
                `활성화하려는 생두: ${result.bean_name}\n\n` +
                `현재 활성 중인 동일 생두:\n${existingList}\n\n` +
                `기존 생두를 먼저 비활성화한 후 다시 시도해주세요.`
            );
            return;
        }

        // 비활성화 시 사용 중인 블렌딩이 있으면 대체 모달 표시
        if (result.needs_replacement) {
            _pendingDeactivateBeanId = result.bean_id;

            // 메시지
            document.getElementById('beanReplaceMsg').innerHTML =
                `<strong>${result.bean_name}</strong>이(가) 아래 블렌딩에 사용 중입니다. 대체할 생두를 선택하세요.`;

            // 영향받는 블렌딩 목록
            document.getElementById('beanReplaceRecipes').innerHTML = result.affected_recipes.map(r =>
                `<div style="padding:6px 10px;background:var(--bg-elevated);border-radius:6px;margin-bottom:4px;font-size:13px;color:var(--text-primary)">• ${r.name}</div>`
            ).join('');

            // 대체 생두 드롭다운 (같은 이름의 활성 생두 + 전체 활성 생두)
            const beans = await api('/api/green-beans/');

            // Fetch cumulative stock totals for accurate badge display
            let stockMap = {};
            try {
                const totals = await api('/api/stock/stock-totals');
                Object.entries(totals).forEach(([id, qty]) => {
                    stockMap[parseInt(id)] = qty;
                });
            } catch (_) {}

            window._replaceableBeans = beans
                .filter(b => b.id !== id)
                .map(b => ({ ...b, _stock: stockMap[b.id] ?? 0 }))
                .sort((a, b) => {
                    if (a.is_active !== b.is_active) return a.is_active ? -1 : 1;
                    // Stock beans first
                    const aHas = a._stock > 0 ? 0 : 1;
                    const bHas = b._stock > 0 ? 0 : 1;
                    if (aHas !== bHas) return aHas - bHas;
                    const sA = (a.supplier_names || [])[0] || '';
                    const sB = (b.supplier_names || [])[0] || '';
                    if (sA !== sB) return sA.localeCompare(sB);
                    return a.name.localeCompare(b.name);
                });

            document.getElementById('beanReplaceSearch').value = '';
            document.getElementById('beanReplaceSelect').value = '';
            filterBeanReplaceList();

            // 모달 열기
            document.getElementById('beanReplaceOverlay').classList.add('active');
            document.getElementById('beanReplaceModal').classList.add('active');
            return;
        }

        showToast(currentActive ? '비활성 처리 완료' : '활성 처리 완료');
        greenBeansList = []; // 캐시 초기화
        loadGreenBeans();
    } catch (e) { }
}

function filterBeanReplaceList() {
    const query = (document.getElementById('beanReplaceSearch').value || '').toLowerCase();
    const list = document.getElementById('beanReplaceList');
    const beans = window._replaceableBeans || [];
    const matched = beans.filter(b => {
        const suppliers = (b.supplier_names || []).join(' ').toLowerCase();
        return b.name.toLowerCase().includes(query) || suppliers.includes(query);
    });
    list.style.display = 'block';
    list.innerHTML = matched.length > 0
        ? matched.map(b => {
            const suppliers = b.supplier_names ? b.supplier_names.join(', ') : '';
            const inactive = b.is_active ? '' : '<span style="color:var(--warning);font-size:11px;margin-left:4px">[비활성]</span>';
            const stock = b._stock || 0;
            const stockBadge = stock > 0
                ? `<span style="font-size:10px;padding:1px 6px;border-radius:8px;background:rgba(102,187,106,0.15);color:var(--success);margin-left:6px">${stock.toFixed(1)}kg</span>`
                : '<span style="font-size:10px;padding:1px 6px;border-radius:8px;background:rgba(239,83,80,0.15);color:var(--error);margin-left:6px">⚠ 재고없음</span>';
            const selected = document.getElementById('beanReplaceSelect').value == b.id ? 'background:var(--gold-bg);' : '';
            return `<div onclick="selectReplaceBean(${b.id}, '${b.name.replace(/'/g, "\\'")} (${suppliers.replace(/'/g, "\\'")})')"
                style="padding:10px 12px;cursor:pointer;border-bottom:1px solid var(--border-light);${selected}"
                onmouseenter="this.style.background='var(--bg-hover)'" onmouseleave="this.style.background='${selected ? 'var(--gold-bg)' : ''}'">
                <div style="font-size:13px;font-weight:500;color:var(--text-primary)">${b.name}${inactive}${stockBadge}</div>
                <div style="font-size:11px;color:var(--text-muted)">${suppliers}</div>
            </div>`;
        }).join('')
        : '<div style="padding:10px 12px;font-size:13px;color:var(--text-muted)">일치하는 생두가 없습니다</div>';
}

function selectReplaceBean(id, label) {
    document.getElementById('beanReplaceSelect').value = id;
    document.getElementById('beanReplaceSearch').value = label;
    document.getElementById('beanReplaceList').style.display = 'none';
}

function closeBeanReplaceModal() {
    document.getElementById('beanReplaceOverlay').classList.remove('active');
    document.getElementById('beanReplaceModal').classList.remove('active');
    _pendingDeactivateBeanId = null;
}

async function confirmBeanReplace() {
    const replacementId = document.getElementById('beanReplaceSelect').value;
    if (!replacementId) {
        showToast('대체할 생두를 선택하세요', 'error');
        return;
    }
    try {
        const result = await api(
            `/api/green-beans/${_pendingDeactivateBeanId}/replace-and-deactivate?replacement_id=${replacementId}`,
            { method: 'PUT' }
        );
        closeBeanReplaceModal();
        showToast(`블렌딩 ${result.replaced_count}건 교체 후 비활성화 완료`);
        greenBeansList = []; // 캐시 초기화
        loadGreenBeans();
    } catch (e) {
        // api() already shows toast with error detail
    }
}

// 빠른 입고 등록 (생두 관리 탭에서)
function openQuickStockIn(beanId, beanName, currentPrice) {
    document.getElementById('qsiBeanId').value = beanId;
    document.getElementById('qsiBeanName').value = beanName;
    document.getElementById('qsiDate').value = new Date().toISOString().split('T')[0];
    document.getElementById('qsiQuantity').value = '';
    document.getElementById('qsiPrice').value = currentPrice || '';
    document.getElementById('qsiNote').value = '';
    openModal('quickStockInModal');
}

async function submitQuickStockIn(e) {
    e.preventDefault();
    const body = {
        green_bean_id: parseInt(document.getElementById('qsiBeanId').value),
        stock_date: document.getElementById('qsiDate').value,
        quantity_kg: parseFloat(document.getElementById('qsiQuantity').value),
        price_per_kg: parseFloat(document.getElementById('qsiPrice').value),
        note: document.getElementById('qsiNote').value || '',
    };
    try {
        await api('/api/stock/in/', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(body),
        });
        showToast('입고 등록 완료');
        closeModal();
        loadGreenBeans(); // 생두 목록 갱신 (가격 반영)
    } catch (e) { }
}
