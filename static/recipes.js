// ============================================
// 레시피 CRUD
// ============================================
let greenBeansList = []; // 캐시

// Distribute batch weight: round smaller items, largest absorbs remainder
function distributeWeights(ratios, batchWeight) {
  if (!batchWeight || ratios.length === 0) return ratios.map(() => 0);
  const target = Math.round(batchWeight * 10) / 10;
  const raw = ratios.map(r => batchWeight * r / 100);
  // Find the largest item index
  let maxIdx = 0;
  for (let i = 1; i < raw.length; i++) {
    if (raw[i] > raw[maxIdx]) maxIdx = i;
  }
  // Round all items except the largest
  const result = raw.map((v, i) => i === maxIdx ? 0 : Math.round(v * 10) / 10);
  // Largest item absorbs the rest
  const othersSum = result.reduce((s, v) => s + v, 0);
  result[maxIdx] = Math.round((target - othersSum) * 10) / 10;
  return result;
}

async function loadGreenBeansList() {
    if (greenBeansList.length === 0) {
        try {
            greenBeansList = await api('/api/green-beans/?active_only=true');
        } catch (e) {
            greenBeansList = [];
        }
    }
    return greenBeansList;
}

let _allRecipes = [];

let _currentTagFilter = 'all';

async function loadRecipes() {
    try {
        _allRecipes = await api('/api/recipes/');
        const searchInput = document.getElementById('recipeSearch');
        if (searchInput) searchInput.value = '';
        _updateRoasterCounts(_allRecipes);
        applyRecipeFilters();
    } catch (e) { }
}

let _recipeFilterMode = 'name';

function setRecipeFilter(mode, btn) {
    _recipeFilterMode = mode;
    document.querySelectorAll('.recipe-filter-tab').forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    const input = document.getElementById('recipeSearch');
    input.placeholder = mode === 'name' ? '블렌드명으로 검색...' : '원재료(생두)명으로 검색...';
    input.value = '';
    renderRecipes(_allRecipes);
}

let _roasterFilter = 'all';

function filterByRoaster(roaster, btn) {
    _roasterFilter = roaster;
    document.querySelectorAll('#roasterFilterBtns .roaster-filter-btn').forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    applyRecipeFilters();
}

function filterByTag(tag, btn) {
    _currentTagFilter = tag;
    document.querySelectorAll('#tagFilterBtns .roaster-filter-btn').forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    applyRecipeFilters();
}

function filterRecipes() {
    applyRecipeFilters();
}

function applyRecipeFilters() {
    const q = (document.getElementById('recipeSearch')?.value || '').toLowerCase().trim();
    let filtered = _allRecipes;

    // 로스터 필터
    if (_roasterFilter !== 'all') {
        filtered = filtered.filter(r =>
            (r.roaster_name || '').toUpperCase().includes(_roasterFilter.toUpperCase())
        );
    }

    // 태그 필터
    if (_currentTagFilter !== 'all') {
        filtered = filtered.filter(r => (r.tag || '') === _currentTagFilter);
    }

    // 텍스트 검색 (다중 키워드: 공백 또는 쉼표 구분, 모두 포함)
    if (q) {
        const keywords = q.split(/[\s,]+/).filter(Boolean);
        filtered = filtered.filter(r => {
            if (_recipeFilterMode === 'name') {
                const name = r.name.toLowerCase();
                return keywords.every(kw => name.includes(kw));
            } else {
                const beanNames = (r.items || []).map(item => (item.green_bean_name || '').toLowerCase()).join(' ');
                return keywords.every(kw => beanNames.includes(kw));
            }
        });
    }

    renderRecipes(filtered);
}

function _updateRoasterCounts(data) {
    const counts = { all: data.length };
    const roasterNames = ['G60', 'P25', 'L12', 'Stronghold'];
    roasterNames.forEach(name => {
        counts[name] = data.filter(r => (r.roaster_name || '').toUpperCase().includes(name.toUpperCase())).length;
    });
    document.querySelectorAll('#roasterFilterBtns .roaster-filter-btn').forEach(btn => {
        const text = btn.textContent.replace(/\s*\(\d+\)/, '').trim();
        const key = text === '전체' ? 'all' : text;
        if (counts[key] !== undefined) {
            btn.textContent = `${text} (${counts[key]})`;
        }
    });

    // 태그 필터 버튼 개수
    const tagCounts = {
        '전체': data.length,
        '블렌드': data.filter(r => r.tag === 'blend').length,
        '단종': data.filter(r => r.tag === 'discontinued').length,
    };
    document.querySelectorAll('#tagFilterBtns .roaster-filter-btn').forEach(btn => {
        const text = btn.textContent.replace(/\s*\(\d+\)/, '').trim();
        if (tagCounts[text] !== undefined) {
            btn.textContent = `${text} (${tagCounts[text]})`;
        }
    });
}

function renderRecipes(data) {
    const grid = document.getElementById('recipeGrid');
    const empty = document.getElementById('recipesEmpty');
    if (!data || data.length === 0) {
        grid.innerHTML = '';
        empty.style.display = 'block';
        return;
    }
    empty.style.display = 'none';

    // 로스터별 그룹핑
    const grouped = {};
    data.forEach(r => {
        const roaster = r.roaster_name || '로스터 미지정';
        if (!grouped[roaster]) grouped[roaster] = [];
        grouped[roaster].push(r);
    });

    let html = '';
    const roasterOrder = ['G60', 'P25', 'L12', 'Stronghold'];
    const sortedEntries = Object.entries(grouped).sort(([a], [b]) => {
        const ai = roasterOrder.findIndex(r => a.toUpperCase().includes(r.toUpperCase()));
        const bi = roasterOrder.findIndex(r => b.toUpperCase().includes(r.toUpperCase()));
        return (ai === -1 ? 999 : ai) - (bi === -1 ? 999 : bi);
    });
    sortedEntries.forEach(([roasterName, recipes], idx) => {
        // DB sort_order 기반 정렬
        const hasSortOrder = recipes.some(r => r.sort_order && r.sort_order > 0);
        if (hasSortOrder) {
            recipes.sort((a, b) => (a.sort_order || 0) - (b.sort_order || 0));
        }
        if (idx > 0) {
            html += `<div style="grid-column:1/-1;margin:8px 0;border-top:1px solid rgba(255,255,255,0.08);"></div>`;
        }
        html += `<div style="grid-column:1/-1;display:flex;align-items:center;gap:10px;margin:4px 0 2px;">
                <span style="font-size:16px;font-weight:600;color:var(--gold);white-space:nowrap;">${roasterName}</span>
                <span style="flex:1;height:1px;background:linear-gradient(to right,rgba(212,175,55,0.3),transparent);"></span>
                <span style="font-size:11px;color:var(--text-muted);">${recipes.length}개 블렌드</span>
            </div>`;
        html += recipes.map(r => `
            <div class="recipe-card" style="${r.is_active ? '' : 'opacity:0.5;'}">
                <div class="recipe-card-header" style="${r.is_active ? '' : 'border-left-color:var(--text-muted);'}">
                    <span class="recipe-card-name">${r.name}</span>
                    <div style="display:flex;gap:4px;align-items:center;">
                        ${r.tag === 'blend' ? '<span style="font-size:10px;padding:2px 8px;border-radius:10px;background:rgba(96,165,250,0.15);color:var(--info);">블렌드</span>' : ''}
                        ${r.tag === 'discontinued' ? '<span style="font-size:10px;padding:2px 8px;border-radius:10px;background:rgba(248,113,113,0.15);color:var(--error);">단종</span>' : ''}
                        <span class="badge ${r.is_active ? 'badge-active' : 'badge-inactive'}" style="font-size:11px">${r.is_active ? '활성' : '비활성'}</span>
                    </div>
                </div>
                ${r.description ? `<div class="recipe-desc">${r.description}</div>` : ''}
                <div class="recipe-items-area">
                    ${(() => {
          const items = r.items || [];
          const ratios = items.map(it => it.ratio_pct);
          const kgs = r.batch_weight_kg ? distributeWeights(ratios, r.batch_weight_kg) : [];
          return items.map((item, idx) => {
            const kg = kgs.length > 0 ? kgs[idx] : null;
            return `
                        <div class="recipe-item-row">
                            <span>${item.green_bean_name || '생두 #' + item.green_bean_id}</span>
                            <span class="recipe-item-ratio">${item.ratio_pct}%${kg !== null ? ` <span style="color:var(--text-muted);font-size:11px">(${kg.toFixed(1)}kg)</span>` : ''}</span>
                        </div>`;
          }).join('');
        })()}
                </div>
                <div class="recipe-cost-area">
                    <div class="recipe-cost-grid">
                        <div class="recipe-cost-item">
                            <span class="recipe-cost-label">배치 원가</span>
                            <span class="recipe-cost-value">₩${formatNumber(r.cost_per_batch || 0)}</span>
                        </div>
                        <div class="recipe-cost-item">
                            <span class="recipe-cost-label">kg당 원가</span>
                            <span class="recipe-cost-value highlight">₩${formatNumber(r.cost_per_kg || 0)}</span>
                        </div>
                        <div class="recipe-cost-item">
                            <span class="recipe-cost-label">권장 판매가</span>
                            <span class="recipe-cost-value" style="color:var(--success)">₩${formatNumber((r.cost_per_kg || 0) + 6500)}</span>
                        </div>
                    </div>
                </div>
                <div class="recipe-actions">
                    <button class="btn btn-sm" onclick="toggleRecipeConversion(${r.id})" style="font-size:11px;padding:4px 10px;background:rgba(251,191,36,0.12);color:#fbbf24;border:1px solid rgba(251,191,36,0.25)">변환</button>
                    <button class="btn btn-sm" onclick="openRecipeHistory(${r.id}, '${r.name.replace(/'/g, "\\'")}')"
                        style="font-size:11px;padding:4px 10px;background:rgba(99,102,241,0.12);color:var(--primary);border:1px solid rgba(99,102,241,0.25)">이력</button>
                    <button class="btn btn-sm" onclick="toggleRecipeActive(${r.id}, ${r.is_active})" style="font-size:11px;padding:4px 10px;background:${r.is_active ? 'rgba(255,167,38,0.12)' : 'rgba(102,187,106,0.12)'};color:${r.is_active ? 'var(--warning)' : 'var(--success)'};border:1px solid ${r.is_active ? 'rgba(255,167,38,0.25)' : 'rgba(102,187,106,0.25)'}">${r.is_active ? '비활성화' : '활성화'}</button>
                    <button class="btn btn-sm btn-outline" onclick="editRecipe(${r.id})">✏ 수정</button>
                    <button class="btn btn-sm btn-danger" onclick="deleteRecipe(${r.id})">✕ 삭제</button>
                </div>
                <div id="recipeConvPanel-${r.id}" style="display:none;padding:0 12px 12px"></div>
            </div>
        `).join('');
    });
    grid.innerHTML = html;
}

async function downloadRecipeExcel() {
    try {
        showToast('엑셀 생성 중...');
        const res = await fetch('/api/recipes/export/print-excel', { headers: { 'Authorization': 'Bearer ' + getToken() } });
        if (!res.ok) throw new Error('다운로드 실패');
        const blob = await res.blob();
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        const today = new Date().toISOString().slice(0, 10);
        a.href = url;
        a.download = `블렌딩_${today}.xlsx`;
        a.click();
        URL.revokeObjectURL(url);
        showToast('엑셀 다운로드 완료');
    } catch (e) {
        showToast('다운로드 실패', 'error');
    }
}

function addRecipeItem(containerId = 'recipeItems', totalId = 'ratioTotal') {
    const container = document.getElementById(containerId);
    const row = document.createElement('div');
    row.className = 'recipe-input-row';
    row.style.flexWrap = 'wrap';
    const isSimForm = containerId === 'simItems';
    const isRecipeForm = containerId === 'recipeItems';

    // Custom bean input fields (simulation only) — displayed as separate row matching select+ratio layout
    const customFieldsHtml = isSimForm ? `
        <div class="custom-bean-fields" style="display:none;gap:8px;align-items:center;width:100%;margin-top:4px">
            <input type="text" class="custom-bean-name" placeholder="생두명 입력"
                   style="flex:2;padding:8px;background:var(--bg-input);border:1px solid var(--border);border-radius:var(--radius-sm);color:var(--text-primary);font-size:13px;font-family:inherit">
            <input type="number" class="custom-bean-price" placeholder="단가(원/kg)" step="100" min="0"
                   style="flex:1;padding:8px;background:var(--bg-input);border:1px solid var(--border);border-radius:var(--radius-sm);color:var(--text-primary);font-size:13px;font-family:inherit;text-align:center"
                   oninput="calcSimCostPreview()">
            <span style="min-width:50px"></span>
            <span style="width:32px;flex-shrink:0"></span>
        </div>
    ` : '';

    const selectOnChange = isSimForm
      ? `onchange="handleSimBeanSelect(this);calcSimCostPreview()"`
      : '';

    const customOption = isSimForm
      ? '<option value="__custom__">✚ 직접 입력</option>'
      : '';

    row.innerHTML = `
        <select class="recipe-bean-select" required ${selectOnChange}>
            <option value="">생두 선택</option>
            ${customOption}
            ${greenBeansList.map(b => `<option value="${b.id}">${b.name}</option>`).join('')}
        </select>
        <input type="number" class="recipe-ratio-input" placeholder="%" step="0.1" min="0.1" max="100" required
               oninput="updateRatioTotal('${containerId}','${totalId}');${isSimForm ? 'calcSimCostPreview()' : ''}">
        ${(isRecipeForm || isSimForm) ? '<span class="recipe-kg-display" style="font-size:11px;color:var(--text-muted);min-width:50px;text-align:center;white-space:nowrap;border:1px solid var(--border);border-radius:6px;padding:4px 8px;background:var(--bg-card)"></span>' : ''}
        <button type="button" class="btn-remove" onclick="this.closest(\'.recipe-input-row\').remove();updateRatioTotal('${containerId}','${totalId}');${isSimForm ? 'calcSimCostPreview()' : ''}">✕</button>
        ${customFieldsHtml}
    `;
    container.appendChild(row);
}

// Toggle custom bean fields visibility in simulation form
function handleSimBeanSelect(selectEl) {
    const row = selectEl.closest('.recipe-input-row');
    const customFields = row.querySelector('.custom-bean-fields');
    if (!customFields) return;
    if (selectEl.value === '__custom__') {
        customFields.style.display = 'flex';
    } else {
        customFields.style.display = 'none';
        customFields.querySelector('.custom-bean-name').value = '';
        customFields.querySelector('.custom-bean-price').value = '';
    }
}

function updateRatioTotal(containerId, totalId) {
    const inputs = document.querySelectorAll(`#${containerId} .recipe-ratio-input`);
    let total = 0;
    inputs.forEach(inp => { total += parseFloat(inp.value) || 0; });
    const el = document.getElementById(totalId);
    el.textContent = `(합계: ${total.toFixed(1)}%)`;
    el.style.color = Math.abs(total - 100) < 0.01 ? 'var(--success)' : 'var(--error)';

    // 블렌딩 관리 폼 & 시뮬레이션 폼: 배합비 옆에 투입량(kg) 실시간 표시
    if (containerId === 'recipeItems' || containerId === 'simItems') {
        let batchWeight = 0;
        if (containerId === 'recipeItems') {
            const roasterSel = document.getElementById('recipeRoaster');
            batchWeight = roasterSel ? parseFloat(roasterSel.selectedOptions[0]?.textContent?.match(/\(([\d.]+)kg\)/)?.[1] || 0) : 0;
        } else {
            const roasterId = document.getElementById('simRoaster').value;
            const roaster = simRoastersList.find(r => r.id == roasterId);
            batchWeight = roaster ? roaster.batch_weight_kg : 0;
        }
        const rows = document.querySelectorAll(`#${containerId} .recipe-input-row`);
        const ratios = [];
        const kgEls = [];
        rows.forEach(row => {
            ratios.push(parseFloat(row.querySelector('.recipe-ratio-input').value) || 0);
            kgEls.push(row.querySelector('.recipe-kg-display'));
        });
        const kgs = batchWeight > 0 ? distributeWeights(ratios, batchWeight) : [];
        kgEls.forEach((kgEl, idx) => {
            if (kgEl) {
                if (kgs.length > 0 && ratios[idx] > 0) {
                    kgEl.textContent = `${kgs[idx].toFixed(1)}kg`;
                    kgEl.style.color = 'var(--primary)';
                } else {
                    kgEl.textContent = '';
                }
            }
        });
    }
}

async function submitRecipe(e) {
    e.preventDefault();
    const id = document.getElementById('recipeId').value;
    const rows = document.querySelectorAll('#recipeItems .recipe-input-row');
    const items = [];
    rows.forEach(row => {
        const beanId = row.querySelector('.recipe-bean-select').value;
        const ratio = row.querySelector('.recipe-ratio-input').value;
        if (beanId && ratio) {
            items.push({ green_bean_id: parseInt(beanId), ratio_pct: parseFloat(ratio) });
        }
    });

    // 합계 검증
    const total = items.reduce((s, i) => s + i.ratio_pct, 0);
    if (Math.abs(total - 100) > 0.1) {
        showToast('배합비 합계가 100%여야 합니다 (현재: ' + total.toFixed(1) + '%)', 'error');
        return;
    }

    const body = {
        name: document.getElementById('recipeName').value,
        description: document.getElementById('recipeDesc').value || '',
        roaster_id: parseInt(document.getElementById('recipeRoaster').value),
        items: items,
        output_weight_kg: document.getElementById('recipeOutputWeight').value ? parseFloat(document.getElementById('recipeOutputWeight').value) : null,
        tag: document.getElementById('recipeTag').value || null,
    };

    try {
        if (id) {
            await api(`/api/recipes/${id}`, { method: 'PUT', body: JSON.stringify(body) });
            showToast('블렌딩 수정 완료');
        } else {
            await api('/api/recipes/', { method: 'POST', body: JSON.stringify(body) });
            showToast('블렌딩 등록 완료');
        }
        closeModal();
        loadRecipes();
        document.getElementById('recipeId').value = '';
        e.target.reset();
        document.getElementById('recipeItems').innerHTML = '';
    } catch (e) { }
}

async function openRecipeModal() {
    // 폼 리셋
    document.getElementById('recipeId').value = '';
    document.getElementById('recipeName').value = '';
    document.getElementById('recipeDesc').value = '';
    document.getElementById('recipeOutputWeight').value = '';
    document.getElementById('recipeTag').value = '';
    document.getElementById('recipeItems').innerHTML = '';
    document.getElementById('ratioTotal').textContent = '(합계: 0%)';
    document.getElementById('recipeModalTitle').textContent = '블렌딩 추가';

    // 드롭다운 데이터 로드
    await loadGreenBeansList();
    await populateRecipeRoasterDropdown();
    openModal('recipeModal');
}

async function populateRecipeRoasterDropdown() {
    try {
        const roasters = sortRoasters(await api('/api/roasters/'));
        const select = document.getElementById('recipeRoaster');
        select.innerHTML = '<option value="">선택하세요</option>' +
            roasters.map(r => `<option value="${r.id}">${r.name} (${r.batch_weight_kg}kg)</option>`).join('');
        select.onchange = () => updateRatioTotal('recipeItems', 'ratioTotal');
    } catch (e) { }
}

// 로스터 정렬: G60 → P25 → L12 → Stronghold → 기타
function sortRoasters(roasters) {
    const order = ['g60', 'p25', 'l12', 'stronghold'];
    return [...roasters].sort((a, b) => {
        const ai = order.findIndex(k => a.name.toLowerCase().includes(k));
        const bi = order.findIndex(k => b.name.toLowerCase().includes(k));
        return (ai === -1 ? 999 : ai) - (bi === -1 ? 999 : bi);
    });
}

async function editRecipe(id) {
    try {
        const r = await api(`/api/recipes/${id}`);
        await loadGreenBeansList();
        await populateRecipeRoasterDropdown();
        document.getElementById('recipeId').value = r.id;
        document.getElementById('recipeName').value = r.name;
        document.getElementById('recipeRoaster').value = r.roaster_id;
        document.getElementById('recipeDesc').value = r.description || '';
        document.getElementById('recipeOutputWeight').value = r.output_weight_kg || '';
        document.getElementById('recipeTag').value = r.tag || '';
        const container = document.getElementById('recipeItems');
        container.innerHTML = '';
        (r.items || []).forEach(item => {
            addRecipeItem();
            const rows = container.querySelectorAll('.recipe-input-row');
            const lastRow = rows[rows.length - 1];
            lastRow.querySelector('.recipe-bean-select').value = item.green_bean_id;
            lastRow.querySelector('.recipe-ratio-input').value = item.ratio_pct;
        });
        updateRatioTotal('recipeItems', 'ratioTotal');
        document.getElementById('recipeModalTitle').textContent = '블렌딩 수정';
        openModal('recipeModal');
    } catch (e) { }
}

async function toggleRecipeActive(id, currentActive) {
    try {
        await api(`/api/recipes/${id}`, {
            method: 'PUT',
            body: JSON.stringify({ is_active: !currentActive }),
        });
        showToast(currentActive ? '블렌딩 비활성 처리 완료' : '블렌딩 활성 처리 완료');
        loadRecipes();
    } catch (e) { }
}

async function deleteRecipe(id) {
    if (!confirm('이 블렌딩을 삭제하시겠습니까?')) return;
    try {
        await api(`/api/recipes/${id}`, { method: 'DELETE' });
        showToast('블렌딩 삭제 완료');
        loadRecipes();
    } catch (e) { }
}

async function openRecipeHistory(recipeId, recipeName) {
    document.getElementById('recipeHistoryTitle').textContent = `${recipeName} 변경 이력`;
    const content = document.getElementById('recipeHistoryContent');
    content.innerHTML = '<div style="text-align:center;padding:20px;color:var(--text-muted)">로딩 중...</div>';
    document.getElementById('modalOverlay').classList.add('active');
    document.getElementById('recipeHistoryModal').classList.add('active');

    try {
        const resp = await api(`/api/audit-log/?entity_type=recipe&entity_id=${recipeId}&limit=50`);
        const items = resp.items || [];
        if (items.length === 0) {
            content.innerHTML = '<div style="text-align:center;padding:30px;color:var(--text-muted)">변경 이력이 없습니다</div>';
            return;
        }
        content.innerHTML = items.map(log => {
            const d = new Date(log.created_at);
            const dateStr = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
            const actionLabels = { create: '생성', update: '수정', delete: '삭제', activate: '활성화', deactivate: '비활성화', complete: '완료', reopen: '미완료 변경', toggle_active: '상태 변경' };
            const actionLabel = actionLabels[log.action] || log.action;
            const actionColors = { create: 'var(--success)', update: 'var(--info)', delete: 'var(--error)', activate: 'var(--success)', deactivate: 'var(--warning)', complete: 'var(--success)', reopen: 'var(--warning)', toggle_active: 'var(--warning)' };
            const actionColor = actionColors[log.action] || 'var(--text-muted)';

            const detailStr = log.detail || '';
            const parts = detailStr.split(/,\s*(?=(?:배합|이름|설명|로스터|상태|태그|배출량):)/);
            let detailHtml = '';

            for (const part of parts) {
                const trimmed = part.trim();
                if (!trimmed) continue;

                // "배합: A, B → C, D" pattern
                const blendMatch = trimmed.match(/^배합:\s*(.+?)\s*→\s*(.+)$/);
                if (blendMatch) {
                    const beforeItems = blendMatch[1].split(/,\s*(?=[^\)]*(?:\(|$))/).map(s => s.trim()).filter(Boolean);
                    const afterItems = blendMatch[2].split(/,\s*(?=[^\)]*(?:\(|$))/).map(s => s.trim()).filter(Boolean);

                    // Diff: find changed / added / removed
                    const beforeSet = new Set(beforeItems);
                    const afterSet = new Set(afterItems);

                    detailHtml += `<div style="margin-top:8px">
                        <div style="font-size:11px;font-weight:600;color:var(--text-muted);margin-bottom:6px">배합 변경</div>
                        <div style="display:grid;grid-template-columns:1fr 1fr;gap:0;border-radius:8px;overflow:hidden;border:1px solid var(--border)">
                            <div style="padding:6px 10px;font-size:10px;font-weight:600;color:var(--error);background:rgba(248,113,113,0.08);border-bottom:1px solid var(--border);border-right:1px solid var(--border)">BEFORE</div>
                            <div style="padding:6px 10px;font-size:10px;font-weight:600;color:var(--success);background:rgba(102,187,106,0.08);border-bottom:1px solid var(--border)">AFTER</div>
                            ${(() => {
                                const maxLen = Math.max(beforeItems.length, afterItems.length);
                                let rows = '';
                                for (let i = 0; i < maxLen; i++) {
                                    const b = beforeItems[i] || '';
                                    const a = afterItems[i] || '';
                                    const bChanged = b && !afterSet.has(b);
                                    const aChanged = a && !beforeSet.has(a);
                                    const borderBottom = i < maxLen - 1 ? 'border-bottom:1px solid var(--border);' : '';
                                    rows += `<div style="padding:6px 10px;font-size:12px;border-right:1px solid var(--border);${borderBottom}${bChanged ? 'color:var(--error);background:rgba(248,113,113,0.05)' : 'color:var(--text-secondary)'}">${b ? (bChanged ? '− ' + b : b) : ''}</div>`;
                                    rows += `<div style="padding:6px 10px;font-size:12px;${borderBottom}${aChanged ? 'color:var(--success);background:rgba(102,187,106,0.05)' : 'color:var(--text-secondary)'}">${a ? (aChanged ? '+ ' + a : a) : ''}</div>`;
                                }
                                return rows;
                            })()}
                        </div>
                    </div>`;
                    continue;
                }

                // Other "key: old → new" pattern
                const kvMatch = trimmed.match(/^(.+?):\s*(.+?)\s*→\s*(.+)$/);
                if (kvMatch) {
                    detailHtml += `<div style="font-size:13px;color:var(--text-secondary);padding:4px 0 4px 12px;border-left:2px solid var(--border);margin-top:4px">
                        <span style="color:var(--text-muted)">${kvMatch[1]}:</span>
                        <span style="text-decoration:line-through;opacity:0.6">${kvMatch[2]}</span>
                        <span style="margin:0 4px">→</span>
                        <span style="font-weight:500">${kvMatch[3]}</span>
                    </div>`;
                    continue;
                }

                // Plain detail (create, delete, etc.)
                detailHtml += `<div style="font-size:13px;color:var(--text-secondary);padding:4px 0 4px 12px;border-left:2px solid var(--border);margin-top:4px">${trimmed}</div>`;
            }

            if (!detailHtml) {
                detailHtml = '<div style="font-size:13px;color:var(--text-muted);padding-left:12px">상세 내용 없음</div>';
            }

            return `<div style="padding:12px 0;border-bottom:1px solid var(--border-light);">
                <div style="display:flex;align-items:center;gap:8px;margin-bottom:6px">
                    <span style="font-size:11px;padding:2px 8px;border-radius:10px;background:${actionColor}22;color:${actionColor};border:1px solid ${actionColor}33;font-weight:500">${actionLabel}</span>
                    <span style="font-size:11px;color:var(--text-muted);margin-left:auto">${dateStr}</span>
                </div>
                ${detailHtml}
            </div>`;
        }).join('');
    } catch (e) {
        content.innerHTML = '<div style="text-align:center;padding:20px;color:var(--error)">이력 조회 실패</div>';
    }
}

function closeRecipeHistory() {
    document.getElementById('modalOverlay').classList.remove('active');
    document.getElementById('recipeHistoryModal').classList.remove('active');
}

// ============================================
// 생산 입력
// ============================================
let _prodSortMode = false;

function saveProdOrder(roasterName, recipeIds) {
    // 서버 DB에 순서 저장
    api(`/api/settings/recipe-order/${encodeURIComponent(roasterName)}`, {
        method: 'PUT',
        body: JSON.stringify({ recipe_ids: recipeIds })
    }).catch(() => { });
}

function applyProdOrder(recipes, roasterName) {
    // sort_order는 API에서 이미 정렬되어 오므로, 프론트에서는 그대로 사용
    // sort_order가 모두 0이면(미설정) 기존 순서 유지
    const hasSortOrder = recipes.some(r => r.sort_order && r.sort_order > 0);
    if (hasSortOrder) {
        return [...recipes].sort((a, b) => (a.sort_order || 0) - (b.sort_order || 0));
    }
    return recipes;
}

function toggleProdSortMode() {
    _prodSortMode = !_prodSortMode;
    const btn = document.getElementById('prodSortToggle');
    if (_prodSortMode) {
        btn.textContent = '✓ 순서 저장';
        btn.style.background = 'rgba(102,187,106,0.15)';
        btn.style.color = 'var(--success)';
        btn.style.borderColor = 'rgba(102,187,106,0.3)';
    } else {
        btn.textContent = '⇅ 순서 변경';
        btn.style.background = '';
        btn.style.color = '';
        btn.style.borderColor = '';
    }
    document.querySelectorAll('.prod-sort-arrows').forEach(el => {
        el.style.display = _prodSortMode ? 'flex' : 'none';
    });
}

function moveProdRecipe(btn, direction) {
    const row = btn.closest('.recipe-prod-row');
    const body = row.closest('.prod-roaster-body');
    const roasterName = row.closest('.prod-roaster-group').dataset.roaster;
    const rows = [...body.querySelectorAll('.recipe-prod-row')];
    const idx = rows.indexOf(row);

    if (direction === 'up' && idx > 0) {
        body.insertBefore(row, rows[idx - 1]);
    } else if (direction === 'down' && idx < rows.length - 1) {
        body.insertBefore(rows[idx + 1], row);
    }

    // 새 순서 저장
    const newOrder = [...body.querySelectorAll('.recipe-prod-row')].map(
        r => parseInt(r.dataset.recipeId)
    );
    saveProdOrder(roasterName, newOrder);
}

async function loadProductionPage() {
    // 날짜 기본값
    document.getElementById('prodDate').value = todayStr();

    // 가입력 대기 목록 로드
    loadProductionDrafts();

    try {
        const [recipes, roasters] = await Promise.all([
            api('/api/recipes/?active_only=true'),
            api('/api/roasters/'),
        ]);
        window._cachedRoasters = roasters;
        const container = document.getElementById('recipeListContainer');

        if (!recipes || recipes.length === 0) {
            container.innerHTML = '<div class="empty-state">등록된 블렌딩이 없습니다. 블렌딩 관리에서 먼저 등록하세요.</div>';
            return;
        }

        // 로스터별 그룹핑
        const grouped = {};
        recipes.forEach(r => {
            const roaster = roasters.find(ro => ro.id === r.roaster_id);
            const roasterName = roaster ? roaster.name : '미지정';
            const batchWeight = roaster ? roaster.batch_weight_kg : 0;
            if (!grouped[roasterName]) grouped[roasterName] = { batchWeight, recipes: [] };
            grouped[roasterName].recipes.push({ ...r, batchWeight });
        });

        // 정렬: G60 > P25 > L12 > Stronghold
        const roasterOrder = ['G60', 'P25', 'L12', 'Stronghold'];
        const sortedEntries = Object.entries(grouped).sort(([a], [b]) => {
            const ai = roasterOrder.findIndex(r => a.toUpperCase().includes(r.toUpperCase()));
            const bi = roasterOrder.findIndex(r => b.toUpperCase().includes(r.toUpperCase()));
            return (ai === -1 ? 999 : ai) - (bi === -1 ? 999 : bi);
        });

        container.innerHTML = sortedEntries.map(([roasterName, group], idx) => {
            // 커스텀 순서 적용
            const orderedRecipes = applyProdOrder(group.recipes, roasterName);
            return `
            <div class="prod-roaster-group" data-roaster="${roasterName}">
                <div class="prod-roaster-header" onclick="toggleProdGroup(this)">
                    <span class="prod-roaster-name">${roasterName}</span>
                    <span class="prod-roaster-batch-total" style="font-size:12px;font-weight:600;color:var(--gold);margin-left:auto;margin-right:8px;display:none">0 배치</span>
                    <span class="prod-roaster-count">${orderedRecipes.length}개 블렌드</span>
                    <span class="prod-roaster-toggle">${idx === 0 ? '▼' : '▶'}</span>
                </div>
                <div class="prod-roaster-body${idx === 0 ? '' : ' collapsed'}">
                    ${orderedRecipes.map(r => `
                    <div class="recipe-prod-row" data-recipe-id="${r.id}" data-batch-weight="${r.batchWeight}">
                        <div class="prod-sort-arrows" style="display:none">
                            <button class="prod-arrow-btn" onclick="moveProdRecipe(this,'up')" title="위로">▲</button>
                            <button class="prod-arrow-btn" onclick="moveProdRecipe(this,'down')" title="아래로">▼</button>
                        </div>
                        <div class="recipe-prod-info">
                            <div class="recipe-prod-name">${r.name}</div>
                        </div>
                        <div class="recipe-prod-input">
                            <input type="number" step="1" min="0" value="" placeholder="0"
                                class="batch-input" data-recipe-id="${r.id}"
                                oninput="updateBatchPreview(this)"
                                onkeydown="handleBatchEnter(event, this)">
                            <span class="batch-label">배치</span>
                        </div>
                    </div>`).join('')}
                </div>
            </div>
        `}).join('');

        // 정렬 모드 상태 복원
        if (_prodSortMode) {
            document.querySelectorAll('.prod-sort-arrows').forEach(el => {
                el.style.display = 'flex';
            });
        }
    } catch (e) { }

    loadTodayProduction();
    loadShipment();
}

async function loadShipment() {
    const d = document.getElementById('prodDate').value || todayStr();
    try {
        const res = await api(`/api/production/shipment/?shipment_date=${d}`);
        document.getElementById('shipmentQty').value = res.quantity_kg > 0 ? res.quantity_kg : '';
        document.getElementById('shipmentStatus').textContent = res.quantity_kg > 0 ? `✓ ${res.quantity_kg} kg 저장됨` : '';
    } catch (e) { }
}

async function saveShipment() {
    const d = document.getElementById('prodDate').value || todayStr();
    const qty = parseFloat(document.getElementById('shipmentQty').value) || 0;
    try {
        await api(`/api/production/shipment/?shipment_date=${d}&quantity_kg=${qty}`, { method: 'POST' });
        document.getElementById('shipmentStatus').textContent = `✓ ${qty} kg 저장됨`;
        showToast('출고량 저장 완료');
    } catch (e) { showToast('저장 실패', 'error'); }
}

function toggleProdGroup(header) {
    const body = header.nextElementSibling;
    const toggle = header.querySelector('.prod-roaster-toggle');
    body.classList.toggle('collapsed');
    toggle.textContent = body.classList.contains('collapsed') ? '▶' : '▼';
}

function handleBatchEnter(e, input) {
    if (e.key === 'Enter') {
        e.preventDefault();
        const allInputs = Array.from(document.querySelectorAll('.batch-input'));
        const idx = allInputs.indexOf(input);
        if (idx < allInputs.length - 1) {
            const nextInput = allInputs[idx + 1];
            // 다음 input이 접힌 그룹 안에 있으면 펼치기
            const body = nextInput.closest('.prod-roaster-body');
            if (body && body.classList.contains('collapsed')) {
                const header = body.previousElementSibling;
                body.classList.remove('collapsed');
                header.querySelector('.prod-roaster-toggle').textContent = '▼';
            }
            nextInput.focus();
            nextInput.select();
        } else {
            // 마지막 입력이면 출고량으로 이동
            document.getElementById('shipmentQty').focus();
        }
    }
}

function updateBatchPreview(input) {
    const row = input.closest('.recipe-prod-row');
    const count = parseInt(input.value) || 0;
    const existingPreview = row.querySelector('.recipe-prod-preview');

    if (count <= 0) {
        if (existingPreview) existingPreview.remove();
    } else {
        const batchWeight = parseFloat(row.dataset.batchWeight) || 0;
        const totalKg = (count * batchWeight).toFixed(1);

        if (existingPreview) {
            existingPreview.textContent = `→ 투입 ${totalKg} kg`;
        } else {
            const preview = document.createElement('div');
            preview.className = 'recipe-prod-preview';
            preview.textContent = `→ 투입 ${totalKg} kg`;
            row.querySelector('.recipe-prod-input').appendChild(preview);
        }
    }

    // 로스터별 배치 합계 갱신
    const group = input.closest('.prod-roaster-group');
    if (group) {
        const inputs = group.querySelectorAll('.batch-input');
        let total = 0;
        inputs.forEach(inp => total += (parseInt(inp.value) || 0));
        const totalSpan = group.querySelector('.prod-roaster-batch-total');
        if (totalSpan) {
            if (total > 0) {
                totalSpan.textContent = `${total} 배치`;
                totalSpan.style.display = '';
            } else {
                totalSpan.style.display = 'none';
            }
        }
    }
}

async function submitBatchProduction() {
    const prodDate = document.getElementById('prodDate').value;
    if (!prodDate) { showToast('생산일을 선택하세요', 'error'); return; }

    const inputs = document.querySelectorAll('.batch-input');
    const entries = [];
    inputs.forEach(input => {
        const count = parseInt(input.value) || 0;
        if (count > 0) {
            entries.push({
                production_date: prodDate,
                recipe_id: parseInt(input.dataset.recipeId),
                batch_count: count,
            });
        }
    });

    const shipmentQty = parseFloat(document.getElementById('shipmentQty').value) || 0;

    if (entries.length === 0 && shipmentQty <= 0) {
        showToast('배치 횟수 또는 출고량을 입력하세요', 'error');
        return;
    }

    try {
        // 1단계: 재고 체크 — force 없이 전체 시도, 실제 저장은 안 함
        let allShortages = [];
        for (const entry of entries) {
            try {
                // check_only 파라미터로 저장 없이 재고만 체크
                await api(`/api/production/check-stock`, { method: 'POST', body: JSON.stringify(entry) });
            } catch (e) {
                if (e.stockShortage) {
                    allShortages.push({ entry, shortages: e.shortages });
                } else if (e.message && e.message.includes('결산이 확정되어')) {
                    showToast(e.message, 'error');
                    return;
                } else {
                    throw e;
                }
            }
        }

        // 2단계: 재고 부족 항목이 있으면 확인
        let forceAll = false;
        if (allShortages.length > 0) {
            const shortageList = allShortages.flatMap(s =>
                s.shortages.map(sh =>
                    `• ${sh.bean_name}: 현재 ${sh.current_stock}kg / 필요 ${sh.need_kg}kg (부족 ${sh.shortage}kg)`
                )
            ).join('\n');
            const proceed = window.confirm(
                `⚠️ 재고 부족 경고\n\n${shortageList}\n\n그래도 진행하시겠습니까?`
            );
            if (!proceed) {
                showToast('생산 입력이 취소되었습니다', 'error');
                return;
            }
            forceAll = true;
        }

        // 3단계: 확인 완료 — 실제 저장
        for (const entry of entries) {
            if (forceAll) entry.force = true;
            await api('/api/production/', { method: 'POST', body: JSON.stringify(entry) });
        }
        // 출고량 저장
        if (shipmentQty > 0) {
            await api(`/api/production/shipment/?shipment_date=${prodDate}&quantity_kg=${shipmentQty}`, { method: 'POST' });
        }
        const msgs = [];
        if (entries.length > 0) msgs.push(`생산 ${entries.length}건`);
        if (shipmentQty > 0) msgs.push(`출고 ${shipmentQty.toFixed(1)}kg`);
        showToast(`${msgs.join(' + ')} 저장 완료`);
        // 입력 초기화
        inputs.forEach(input => {
            input.value = '';
            const preview = input.closest('.recipe-prod-row')?.querySelector('.recipe-prod-preview');
            if (preview) preview.remove();
        });
        loadTodayProduction();
    } catch (e) { showToast('저장 중 오류가 발생했습니다', 'error'); }
}

async function loadTodayProduction() {
    try {
        const data = await api(`/api/production/?production_date=${todayStr()}`);
        const el = document.getElementById('todayProduction');
        if (!data || data.length === 0) {
            el.innerHTML = '<div class="empty-state">오늘 생산 기록이 없습니다</div>';
            return;
        }

        // 같은 블랜딩은 합산 (로스터별 그룹핑용)
        const recipeMap = {};
        data.forEach(p => {
            const key = `${p.roaster_name || '미지정'}::${p.recipe_name || '레시피'}`;
            if (!recipeMap[key]) {
                recipeMap[key] = {
                    roaster_name: p.roaster_name || '미지정',
                    recipe_name: p.recipe_name || '레시피',
                    batch_count: 0,
                    total_weight_kg: 0,
                };
            }
            recipeMap[key].batch_count += p.batch_count || 0;
            recipeMap[key].total_weight_kg += p.total_weight_kg || 0;
        });

        // 로스터별 그룹핑
        const grouped = {};
        Object.values(recipeMap).forEach(item => {
            if (!grouped[item.roaster_name]) grouped[item.roaster_name] = [];
            grouped[item.roaster_name].push(item);
        });

        // 로스터 정렬: G60 → P25 → L12 → Stronghold → 기타
        const roasterOrder = ['G60', 'P25', 'L12', 'Stronghold'];
        const sortedRoasters = Object.keys(grouped).sort((a, b) => {
            const ai = roasterOrder.findIndex(r => a.toUpperCase().includes(r.toUpperCase()));
            const bi = roasterOrder.findIndex(r => b.toUpperCase().includes(r.toUpperCase()));
            return (ai === -1 ? 999 : ai) - (bi === -1 ? 999 : bi);
        });

        // 각 로스터 내 블랜딩명 정렬
        sortedRoasters.forEach(roaster => {
            grouped[roaster].sort((a, b) => a.recipe_name.localeCompare(b.recipe_name, 'ko'));
        });

        let totalKg = 0;
        let html = '';
        sortedRoasters.forEach((roasterName, rIdx) => {
            if (rIdx > 0) {
                html += `<div style="margin:4px 0;"></div>`;
            }
            // 로스터 헤더
            const roasterTotal = grouped[roasterName].reduce((s, r) => s + r.total_weight_kg, 0);
            html += `<div style="display:flex;align-items:center;gap:8px;padding:8px 0 4px;">
                <span style="font-size:13px;font-weight:600;color:var(--gold);white-space:nowrap;">${roasterName}</span>
                <span style="flex:1;height:1px;background:linear-gradient(to right,rgba(212,175,55,0.3),transparent);"></span>
                <span style="font-size:11px;color:var(--text-muted);">${roasterTotal.toFixed(1)} kg</span>
            </div>`;

            grouped[roasterName].forEach(item => {
                totalKg += item.total_weight_kg;
                html += `<div class="production-item">
                    <div>
                        <div class="production-item-name">${item.recipe_name}</div>
                        <div class="production-item-detail">${item.batch_count}배치</div>
                    </div>
                    <span class="production-item-kg">${item.total_weight_kg.toFixed(1)} kg</span>
                </div>`;
            });
        });

        html += `<div class="production-item" style="border-top:1px solid var(--gold-border);padding-top:12px;">
            <div class="production-item-name">총 생산량</div>
            <span class="production-item-kg">${totalKg.toFixed(1)} kg</span>
        </div>`;
        el.innerHTML = html;
    } catch (e) { }
}

// ============================================
// 입고 관리
// ============================================
let stockInPage = 1;
const PAGE_SIZE = 20;

// 당월 매입 요약 로드
async function loadStockMonthlySummary() {
    try {
        const data = await api('/api/stock/in/monthly-summary');
        document.getElementById('stockMonthLabel').textContent = `${data.year}년 ${data.month}월`;
        document.getElementById('stockMonthAmount').textContent = `₩${formatNumber(data.total_amount)}`;
        document.getElementById('stockMonthQty').textContent = `${formatNumber(data.total_qty_kg)} kg`;
        document.getElementById('stockMonthCount').textContent = `${data.total_count}건`;
    } catch (e) { }
}

async function loadStockIn(page) {
    if (page !== undefined) stockInPage = page;
    loadStockMonthlySummary();

    // 공급업체 필터 드롭다운 초기화 (최초 1회)
    const supplierSel = document.getElementById('stockInSupplierFilter');
    if (supplierSel && supplierSel.options.length <= 1) {
        try {
            const suppliers = await api('/api/suppliers/');
            suppliers.forEach(s => {
                const opt = document.createElement('option');
                opt.value = s.id;
                opt.textContent = s.name;
                supplierSel.appendChild(opt);
            });
        } catch (e) { }
    }

    try {
        const offset = (stockInPage - 1) * PAGE_SIZE;
        const searchEl = document.getElementById('stockInSearch');
        const search = searchEl ? searchEl.value.trim() : '';
        const supplierFilter = document.getElementById('stockInSupplierFilter');
        const supplierId = supplierFilter ? supplierFilter.value : '';
        let url = `/api/stock/in/?limit=${PAGE_SIZE}&offset=${offset}`;
        if (search) url += `&search=${encodeURIComponent(search)}`;
        if (supplierId) url += `&supplier_id=${supplierId}`;
        const resp = await api(url);
        const data = resp.items || [];
        const total = resp.total || 0;
        const tbody = document.querySelector('#stockInTable tbody');
        const empty = document.getElementById('stockInEmpty');
        if (!data || data.length === 0) {
            tbody.innerHTML = '';
            empty.style.display = 'block';
            renderPagination('stockInPagination', 0, stockInPage, loadStockIn);
            return;
        }
        empty.style.display = 'none';
        tbody.innerHTML = data.map(s => `
            <tr>
                <td>${formatDate(s.stock_date || s.date)}</td>
                <td>${s.supplier_name || '-'}</td>
                <td style="color:var(--text-primary);font-weight:500">${s.green_bean_name || '-'}</td>
                <td style="text-align:right">${formatNumber(s.quantity_kg)} kg</td>
                <td style="text-align:right">₩${formatNumber(s.price_per_kg)}</td>
                <td style="text-align:right;color:var(--gold)">₩${formatNumber(s.total_price)}</td>
                <td>${s.note || '-'}</td>
            </tr>
        `).join('');
        renderPagination('stockInPagination', total, stockInPage, loadStockIn);
    } catch (e) { }
}

let _stockSearchTimer = null;
function debounceStockSearch() {
    clearTimeout(_stockSearchTimer);
    _stockSearchTimer = setTimeout(() => {
        stockInPage = 1;
        loadStockIn();
    }, 300);
}

async function submitStockIn(e) {
    e.preventDefault();
    const body = {
        stock_date: document.getElementById('stockDate').value,
        green_bean_id: parseInt(document.getElementById('stockBean').value),
        quantity_kg: parseFloat(document.getElementById('stockQty').value),
        price_per_kg: parseFloat(document.getElementById('stockPrice').value),
        note: document.getElementById('stockNote').value,
    };
    try {
        await api('/api/stock/in/', { method: 'POST', body: JSON.stringify(body) });
        showToast('입고 등록 완료');
        closeModal();
        loadStockIn();
        e.target.reset();
    } catch (e) { }
}



// ============================================

// Roaster conversion for recipe cards
let _recipeConvRoasters = null;

async function toggleRecipeConversion(recipeId) {
    const panel = document.getElementById(`recipeConvPanel-${recipeId}`);
    if (!panel) return;

    if (panel.style.display !== 'none') {
        panel.style.display = 'none';
        return;
    }

    try {
        // Find recipe data from cached list
        const recipe = _allRecipes.find(r => r.id === recipeId);
        if (!recipe || !recipe.items || !recipe.items.length) {
            showToast('배합 데이터가 없습니다', 'error');
            return;
        }

        // Fetch roasters once and cache
        if (!_recipeConvRoasters) {
            _recipeConvRoasters = await api('/api/roasters/');
        }

        // Build conversion roaster list: G60, P25, L12 from DB + Probatino (display only)
        const convRoasters = [];
        const targetNames = ['g60', 'p25', 'l12'];
        for (const r of _recipeConvRoasters) {
            if (targetNames.some(t => r.name.toLowerCase().includes(t))) {
                convRoasters.push({ id: r.id, name: r.name, batch_kg: r.batch_weight_kg });
            }
        }
        convRoasters.push({ id: null, name: 'Probatino', batch_kg: 1.2 });

        let html = `
            <div style="background:var(--bg-elevated);border:1px solid var(--border);border-radius:10px;padding:14px;margin-top:8px">
                <div style="font-weight:600;font-size:13px;margin-bottom:10px;color:var(--text-primary)">로스터별 투입량 변환</div>
                <div style="overflow-x:auto">
                    <table style="width:100%;border-collapse:collapse;font-size:12px">
                        <thead>
                            <tr style="border-bottom:2px solid var(--border)">
                                <th style="text-align:left;padding:8px 6px;color:var(--text-muted);font-weight:500">생두</th>
                                <th style="text-align:center;padding:8px 6px;color:var(--text-muted);font-weight:500">비율</th>
                                ${convRoasters.map(r => {
                                    const isSame = r.id === recipe.roaster_id;
                                    const isClickable = r.id && !isSame;
                                    const cursor = isClickable ? 'cursor:pointer;' : '';
                                    const opacity = isSame ? 'opacity:0.5;' : '';
                                    const hoverHint = isClickable ? `title="이 로스터로 '${recipe.name}' 복제"` : isSame ? 'title="현재 로스터"' : '';
                                    const onClick = isClickable ? `onclick="cloneRecipeToRoaster(${recipeId}, ${r.id}, '${r.name.replace(/'/g, "\\'")}')"` : '';
                                    return `<th style="text-align:center;padding:8px 6px;color:var(--primary);font-weight:600;${cursor}${opacity}" ${hoverHint} ${onClick}>${r.name}${isClickable ? ' <span style="font-size:9px;vertical-align:super">📋</span>' : ''}<br><span style="font-size:10px;color:var(--text-muted);font-weight:400">${r.batch_kg >= 1 ? r.batch_kg + 'kg' : (r.batch_kg * 1000) + 'g'}</span></th>`;
                                }).join('')}
                            </tr>
                        </thead>
                        <tbody>`;

        recipe.items.forEach(item => {
            const ratio = item.ratio_pct / 100;
            html += `
                            <tr style="border-bottom:1px solid rgba(255,255,255,0.04)">
                                <td style="padding:8px 6px;color:var(--text-primary);white-space:nowrap">${item.green_bean_name || '생두'}</td>
                                <td style="text-align:center;padding:8px 6px;color:var(--text-secondary)">${item.ratio_pct}%</td>
                                ${convRoasters.map(r => {
                                    const weight = r.batch_kg * ratio;
                                    const display = weight >= 1
                                        ? weight.toFixed(2) + 'kg'
                                        : Math.round(weight * 1000) + 'g';
                                    return `<td style="text-align:center;padding:8px 6px;color:var(--text-primary);font-weight:600">${display}</td>`;
                                }).join('')}
                            </tr>`;
        });

        html += `
                            <tr style="border-top:2px solid var(--border);background:rgba(99,102,241,0.05)">
                                <td style="padding:8px 6px;font-weight:700;color:var(--text-primary)">합계</td>
                                <td style="text-align:center;padding:8px 6px;font-weight:700;color:var(--primary)">100%</td>
                                ${convRoasters.map(r => {
                                    const display = r.batch_kg >= 1
                                        ? r.batch_kg.toFixed(2) + 'kg'
                                        : Math.round(r.batch_kg * 1000) + 'g';
                                    return `<td style="text-align:center;padding:8px 6px;font-weight:700;color:var(--primary)">${display}</td>`;
                                }).join('')}
                            </tr>
                        </tbody>
                    </table>
                </div>
            </div>`;

        panel.innerHTML = html;
        panel.style.display = 'block';
    } catch (e) {
        showToast('변환 데이터 로드 실패', 'error');
    }
}

async function cloneRecipeToRoaster(sourceRecipeId, targetRoasterId, targetRoasterName) {
    const recipe = _allRecipes.find(r => r.id === sourceRecipeId);
    if (!recipe) { showToast('레시피를 찾을 수 없습니다', 'error'); return; }

    // Check for duplicate name+roaster
    const existing = _allRecipes.find(r =>
        r.name === recipe.name && r.roaster_id === targetRoasterId
    );
    if (existing) {
        showToast(`'${targetRoasterName}'에 이미 '${recipe.name}'이(가) 존재합니다`, 'error');
        return;
    }

    if (!confirm(`'${recipe.name}'을(를) ${targetRoasterName}으로 복제하시겠습니까?`)) return;

    try {
        const body = {
            name: recipe.name,
            description: recipe.description || '',
            roaster_id: targetRoasterId,
            items: recipe.items.map(item => ({
                green_bean_id: item.green_bean_id,
                ratio_pct: item.ratio_pct,
            })),
        };
        await api('/api/recipes/', { method: 'POST', body: JSON.stringify(body) });
        showToast(`'${recipe.name}' → ${targetRoasterName} 복제 완료`);
        loadRecipes();
    } catch (e) { }
}

