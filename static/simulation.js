// R&D 시뮬레이션
// ============================================
async function loadSimulations() {
    // 인라인 폼 초기화
    await initSimForm();

    try {
        const data = await api('/api/simulation/');
        const listEl = document.getElementById('simulationList');
        const empty = document.getElementById('simulationEmpty');

        if (!data || data.length === 0) {
            listEl.innerHTML = '';
            empty.style.display = 'block';
            document.getElementById('simulationDetail').style.display = 'none';
            return;
        }
        empty.style.display = 'none';

        listEl.innerHTML = data.map(s => `
            <div class="sim-item" style="display:flex;align-items:center;gap:8px">
                <input type="checkbox" class="sim-check" value="${s.id}" data-cost="${s.cost_per_kg || 0}" data-name="${s.name}" onclick="event.stopPropagation();updateCompareBtn()" style="appearance:none;-webkit-appearance:none;width:16px;height:16px;border:2px solid var(--border);border-radius:4px;background:transparent;cursor:pointer;flex-shrink:0;position:relative">
                <div style="flex:1;cursor:pointer" onclick="loadSimDetail(${s.id})">
                    <div class="sim-item-name">${s.name}</div>
                    <div class="sim-item-date">${formatDateTime(s.created_at)} | ${s.roaster_name || ''} | ₩${formatNumber(s.cost_per_kg || 0)}/kg</div>
                </div>
            </div>
        `).join('');
    } catch (e) { }
}

// 폼 초기화 (탭 진입 시 호출)
async function initSimForm() {
    editingSimId = null;
    document.getElementById('simFormTitle').textContent = '새 시뮬레이션';
    document.getElementById('simSubmitBtn').textContent = '시뮬레이션 생성';

    greenBeansList = [];
    await loadGreenBeansList();
    renderSimPriceTable();

    // 로스터 드롭다운 채우기
    try {
        const roasters = sortRoasters(await api('/api/roasters/'));
        simRoastersList = roasters;
        const sel = document.getElementById('simRoaster');
        sel.innerHTML = '<option value="">선택하세요</option>' +
            roasters.map(r => `<option value="${r.id}">${r.name} (${r.batch_weight_kg}kg)</option>`).join('');
        sel.onchange = () => { updateRatioTotal('simItems', 'simRatioTotal'); calcSimCostPreview(); };
    } catch (e) { }

    // 레시피 목록 채우기 (로스터별 그룹)
    try {
        const recipes = await api('/api/recipes/');
        const recipeSel = document.getElementById('simBaseRecipe');
        const grouped = {};
        recipes.forEach(r => {
            const roasterKey = r.roaster_name || '미지정';
            if (!grouped[roasterKey]) grouped[roasterKey] = [];
            grouped[roasterKey].push(r);
        });
        const roasterOrder = ['g60', 'p25', 'l12', 'stronghold'];
        const sortedKeys = Object.keys(grouped).sort((a, b) => {
            const aIdx = roasterOrder.findIndex(k => a.toLowerCase().includes(k));
            const bIdx = roasterOrder.findIndex(k => b.toLowerCase().includes(k));
            const aPri = aIdx >= 0 ? aIdx : 999;
            const bPri = bIdx >= 0 ? bIdx : 999;
            return aPri !== bPri ? aPri - bPri : a.localeCompare(b, 'ko');
        });
        let optionsHtml = '<option value="">새로 만들기 (불러오지 않음)</option>';
        sortedKeys.forEach(roasterName => {
            optionsHtml += `<optgroup label="${roasterName}">`;
            grouped[roasterName].forEach(r => {
                optionsHtml += `<option value="${r.id}">${r.name}</option>`;
            });
            optionsHtml += '</optgroup>';
        });
        recipeSel.innerHTML = optionsHtml;
        recipeSel.value = '';
    } catch (e) { }

    document.getElementById('simName').value = '';
    document.getElementById('simNote').value = '';
    document.getElementById('simItems').innerHTML = '';
    updateRatioTotal('simItems', 'simRatioTotal');
}

// 폼 리셋
function resetSimForm() {
    editingSimId = null;
    document.getElementById('simFormTitle').textContent = '새 시뮬레이션';
    document.getElementById('simSubmitBtn').textContent = '시뮬레이션 생성';
    document.getElementById('simName').value = '';
    document.getElementById('simNote').value = '';
    document.getElementById('simBaseRecipe').value = '';
    document.getElementById('simRoaster').value = '';
    document.getElementById('simItems').innerHTML = '';
    updateRatioTotal('simItems', 'simRatioTotal');
    const cp = document.getElementById('simCostPreview');
    if (cp) cp.style.display = 'none';
}

// 시뮬레이션 모달 열기 (새로 만들기)
function openSimModal() {
    resetSimForm();
    openModal('simModal');
}

// 시뮬레이션 모달 닫기
function closeSimModal() {
    closeModal();
    resetSimForm();
}

function updateCompareBtn() {
    const checked = document.querySelectorAll('.sim-check:checked');
    const btn = document.getElementById('btnCompare');
    const delBtn = document.getElementById('btnBatchDelete');
    const hint = document.getElementById('compareHint');

    // 선택 삭제 버튼
    if (checked.length >= 1) {
        delBtn.style.display = '';
        delBtn.disabled = false;
        delBtn.style.opacity = '1';
        delBtn.style.cursor = 'pointer';
        delBtn.style.background = 'rgba(239,68,68,0.12)';
        delBtn.style.color = '#ef4444';
        delBtn.style.borderColor = 'rgba(239,68,68,0.25)';
        delBtn.textContent = `${checked.length}개 삭제`;
    } else {
        delBtn.style.display = 'none';
        delBtn.disabled = true;
    }

    // 비교 버튼
    if (checked.length >= 2) {
        btn.disabled = false;
        btn.style.opacity = '1';
        btn.style.cursor = 'pointer';
        btn.style.background = 'rgba(99,102,241,0.12)';
        btn.style.color = 'var(--primary)';
        btn.style.borderColor = 'rgba(99,102,241,0.25)';
        btn.textContent = `${checked.length}개 비교`;
        if (hint) hint.textContent = `${checked.length}개 선택됨`;
    } else {
        btn.disabled = true;
        btn.style.opacity = '0.6';
        btn.style.cursor = 'not-allowed';
        btn.style.background = 'rgba(99,102,241,0.08)';
        btn.style.color = 'var(--text-muted)';
        btn.style.borderColor = 'var(--border)';
        btn.textContent = '비교';
        if (hint) hint.textContent = checked.length === 1 ? '1개 더 선택하면 비교할 수 있습니다' : '목록에서 2개 이상 선택하여 비교할 수 있습니다';
    }
}

async function compareSimulations() {
    const checked = [...document.querySelectorAll('.sim-check:checked')];
    if (checked.length < 2) { showToast('2개 이상 선택하세요', 'error'); return; }

    try {
        const sims = await Promise.all(checked.map(cb => api(`/api/simulation/${cb.value}`)));
        sims.sort((a, b) => (a.cost_per_kg || 0) - (b.cost_per_kg || 0));

        const maxCost = Math.max(...sims.map(s => s.cost_per_kg || 0));
        const minCost = Math.min(...sims.map(s => s.cost_per_kg || 0));
        const diffCost = maxCost - minCost;
        const diffPct = minCost > 0 ? ((diffCost / minCost) * 100).toFixed(1) : 0;
        const beanColors = ['#6366f1', '#8b5cf6', '#a78bfa', '#c084fc', '#e879f9', '#f472b6', '#fb923c', '#34d399', '#60a5fa', '#fbbf24'];

        // 요약 헤더
        let html = `
            <div style="display:flex;gap:16px;margin-bottom:20px;flex-wrap:wrap">
                <div style="flex:1;min-width:140px;background:rgba(52,211,153,0.1);border:1px solid rgba(52,211,153,0.25);border-radius:10px;padding:14px 18px">
                    <div style="font-size:11px;color:var(--text-muted);margin-bottom:4px">최저 원가</div>
                    <div style="font-size:22px;font-weight:700;color:#34d399">₩${formatNumber(minCost)}<span style="font-size:12px;font-weight:400">/kg</span></div>
                    <div style="font-size:11px;color:var(--text-secondary);margin-top:2px">${sims[0].name}</div>
                </div>
                <div style="flex:1;min-width:140px;background:rgba(251,146,60,0.1);border:1px solid rgba(251,146,60,0.25);border-radius:10px;padding:14px 18px">
                    <div style="font-size:11px;color:var(--text-muted);margin-bottom:4px">최고 원가</div>
                    <div style="font-size:22px;font-weight:700;color:#fb923c">₩${formatNumber(maxCost)}<span style="font-size:12px;font-weight:400">/kg</span></div>
                    <div style="font-size:11px;color:var(--text-secondary);margin-top:2px">${sims[sims.length - 1].name}</div>
                </div>
                <div style="flex:1;min-width:140px;background:rgba(99,102,241,0.1);border:1px solid rgba(99,102,241,0.25);border-radius:10px;padding:14px 18px">
                    <div style="font-size:11px;color:var(--text-muted);margin-bottom:4px">원가 차이</div>
                    <div style="font-size:22px;font-weight:700;color:var(--primary)">₩${formatNumber(diffCost)}<span style="font-size:12px;font-weight:400"> (${diffPct}%)</span></div>
                    <div style="font-size:11px;color:var(--text-secondary);margin-top:2px">${sims.length}개 시뮬레이션 비교</div>
                </div>
            </div>`;

        // 카드형 비교
        html += `<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(260px,1fr));gap:16px">`;
        sims.forEach((s, idx) => {
            const cost = s.cost_per_kg || 0;
            const isMin = cost === minCost;
            const diff = cost - minCost;
            const diffP = minCost > 0 ? ((diff / minCost) * 100).toFixed(1) : 0;
            const barPct = maxCost > 0 ? (cost / maxCost * 100) : 0;

            html += `
            <div style="background:${isMin ? 'rgba(52,211,153,0.06)' : 'rgba(255,255,255,0.02)'};border:1px solid ${isMin ? 'rgba(52,211,153,0.3)' : 'var(--border)'};border-radius:12px;padding:18px;position:relative;overflow:hidden">
                ${isMin ? '<div style="position:absolute;top:10px;right:10px;background:#34d399;color:#000;font-size:10px;font-weight:700;padding:2px 8px;border-radius:20px">최저</div>' : ''}
                <div style="font-size:14px;font-weight:600;color:var(--text-primary);margin-bottom:2px">${s.name}</div>
                <div style="font-size:11px;color:var(--text-muted);margin-bottom:14px">${s.roaster_name || '-'}</div>

                <div style="text-align:center;margin-bottom:14px">
                    <div style="font-size:28px;font-weight:700;color:${isMin ? '#34d399' : 'var(--text-primary)'}">₩${formatNumber(cost)}</div>
                    <div style="font-size:11px;color:var(--text-muted)">원/kg</div>
                    <div style="font-size:14px;font-weight:600;color:var(--gold);margin-top:4px">\uD310\uB9E4\uAC00 \u20A9${formatNumber(cost + 6500)}/kg</div>
                    ${diff > 0 ? `<div style="font-size:12px;color:#fb923c;margin-top:4px">+₩${formatNumber(diff)} (+${diffP}%)</div>` : ''}
                </div>

                <!-- 원가 바 -->
                <div style="background:rgba(255,255,255,0.06);border-radius:4px;height:8px;margin-bottom:16px;overflow:hidden">
                    <div style="width:${barPct}%;height:100%;background:${isMin ? '#34d399' : beanColors[idx % beanColors.length]};border-radius:4px;transition:width 0.5s ease"></div>
                </div>

                <!-- 배합 구성 -->
                <div style="font-size:11px;color:var(--text-muted);margin-bottom:8px;font-weight:600">배합 구성</div>
                ${(s.items || []).map((item, j) => {
                const bColor = beanColors[j % beanColors.length];
                const name = item.is_custom ? (item.custom_bean_name || '직접입력 생두') : item.green_bean_name;
                const customTag = item.is_custom ? ' <span style="background:rgba(251,191,36,0.15);color:#fbbf24;font-size:9px;padding:1px 4px;border-radius:3px">직접입력</span>' : '';
                return `
                    <div style="display:flex;align-items:center;gap:8px;margin-bottom:6px">
                        <div style="flex:1;font-size:12px;color:var(--text-secondary);white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${name}${customTag}</div>
                        <div style="width:60px;background:rgba(255,255,255,0.06);border-radius:3px;height:6px;overflow:hidden;flex-shrink:0">
                            <div style="width:${item.ratio_pct}%;height:100%;background:${bColor};border-radius:3px"></div>
                        </div>
                        <div style="font-size:11px;color:var(--text-muted);width:30px;text-align:right;flex-shrink:0">${item.ratio_pct}%</div>
                    </div>`;
            }).join('')}
            </div>`;
        });
        html += `</div>`;

        const panel = document.getElementById('simComparePanel');
        panel.style.display = 'block';
        document.getElementById('simCompareContent').innerHTML = html;
        panel.scrollIntoView({ behavior: 'smooth' });
    } catch (e) { showToast('비교 실패', 'error'); }
}

async function loadSimDetail(id) {
    try {
        const s = await api(`/api/simulation/${id}`);

        // 우측 상세 패널
        const detail = document.getElementById('simulationDetail');
        detail.style.display = 'block';
        const costDetail = document.getElementById('simulationCostDetail');
        const salePrice = (s.cost_per_kg || 0) + 6500;
        costDetail.innerHTML = `
            <div class="cost-display">
                <div class="cost-big">₩${formatNumber(s.cost_per_kg || 0)}</div>
                <div class="cost-label">예상 원가 (원/kg)</div>
            </div>
            <div class="cost-display" style="margin-top:8px">
                <div class="cost-big" style="color:#34d399">₩${formatNumber(salePrice)}</div>
                <div class="cost-label" style="color:#34d399">예상 판매가 (원/kg)</div>
            </div>
            <div style="font-size:13px;color:var(--text-secondary);padding:4px 0 8px">
                <strong>로스터:</strong> ${s.roaster_name || '-'}
                ${s.note ? ` | <strong>메모:</strong> ${s.note}` : ''}
            </div>
            <div class="cost-breakdown">
                ${(s.items || []).map(item => {
                    const customTag = item.is_custom ? '<span style="background:rgba(251,191,36,0.15);color:#fbbf24;font-size:10px;padding:1px 5px;border-radius:4px;margin-left:4px">직접입력</span>' : '';
                    const name = item.is_custom ? (item.custom_bean_name || '직접입력 생두') : (item.green_bean_name || '생두');
                    return `<div class="cost-row">
                        <span>${name}${customTag} (${item.ratio_pct}%)</span>
                        <span>₩${formatNumber(item.cost_contribution || 0)}/kg</span>
                    </div>`;
                }).join('')}
            </div>
            <div style="margin-top:16px;display:flex;gap:8px;">
                <button class="btn btn-primary btn-sm" onclick="editSimulation(${s.id})" style="flex:1">수정</button>
                <button class="btn btn-sm" onclick="toggleConversion(${s.id})" style="flex:1;background:rgba(251,191,36,0.12);color:#fbbf24;border:1px solid rgba(251,191,36,0.25)">변환</button>
                <button class="btn btn-success btn-sm" onclick="adoptSimulation(${s.id})" style="flex:1">블렌딩으로 채택</button>
                <button class="btn btn-danger btn-sm" onclick="deleteSimulation(${s.id})">삭제</button>
            </div>
            <div id="conversionPanel-${s.id}" style="display:none;margin-top:12px"></div>
        `;
    } catch (e) { }
}

// Roaster conversion: show blend ratio as kg/g for each roaster
async function toggleConversion(simId) {
    const panel = document.getElementById(`conversionPanel-${simId}`);
    if (!panel) return;

    // Toggle visibility
    if (panel.style.display !== 'none') {
        panel.style.display = 'none';
        return;
    }

    try {
        const s = await api(`/api/simulation/${simId}`);
        const items = s.items || [];
        if (!items.length) { showToast('배합 데이터가 없습니다', 'error'); return; }

        // Build roaster list: from DB + Probatino (1.2kg)
        const conversionRoasters = [];
        const targetNames = ['g60', 'p25', 'l12'];
        for (const r of simRoastersList) {
            if (targetNames.some(t => r.name.toLowerCase().includes(t))) {
                conversionRoasters.push({ name: r.name, batch_kg: r.batch_weight_kg });
            }
        }
        conversionRoasters.push({ name: 'Probatino', batch_kg: 1.2 });

        // Build table
        let html = `
            <div style="background:var(--bg-elevated);border:1px solid var(--border);border-radius:10px;padding:14px;margin-top:4px">
                <div style="font-weight:600;font-size:13px;margin-bottom:10px;color:var(--text-primary)">로스터별 투입량 변환</div>
                <div style="overflow-x:auto">
                    <table style="width:100%;border-collapse:collapse;font-size:12px">
                        <thead>
                            <tr style="border-bottom:2px solid var(--border)">
                                <th style="text-align:left;padding:8px 6px;color:var(--text-muted);font-weight:500">생두</th>
                                <th style="text-align:center;padding:8px 6px;color:var(--text-muted);font-weight:500">비율</th>
                                ${conversionRoasters.map(r =>
                                    `<th style="text-align:center;padding:8px 6px;color:var(--primary);font-weight:600">${r.name}<br><span style="font-size:10px;color:var(--text-muted);font-weight:400">${r.batch_kg >= 1 ? r.batch_kg + 'kg' : (r.batch_kg * 1000) + 'g'}</span></th>`
                                ).join('')}
                            </tr>
                        </thead>
                        <tbody>`;

        items.forEach(item => {
            const ratio = item.ratio_pct / 100;
            const beanName = item.is_custom ? (item.custom_bean_name || '직접입력 생두') : item.green_bean_name;
            const customTag = item.is_custom ? ' <span style="color:#fbbf24;font-size:9px">직접입력</span>' : '';
            html += `
                            <tr style="border-bottom:1px solid rgba(255,255,255,0.04)">
                                <td style="padding:8px 6px;color:var(--text-primary);white-space:nowrap">${beanName}${customTag}</td>
                                <td style="text-align:center;padding:8px 6px;color:var(--text-secondary)">${item.ratio_pct}%</td>
                                ${conversionRoasters.map(r => {
                                    const weight = r.batch_kg * ratio;
                                    const display = weight >= 1
                                        ? weight.toFixed(2) + 'kg'
                                        : Math.round(weight * 1000) + 'g';
                                    return `<td style="text-align:center;padding:8px 6px;color:var(--text-primary);font-weight:600">${display}</td>`;
                                }).join('')}
                            </tr>`;
        });

        // Total row
        html += `
                            <tr style="border-top:2px solid var(--border);background:rgba(99,102,241,0.05)">
                                <td style="padding:8px 6px;font-weight:700;color:var(--text-primary)">합계</td>
                                <td style="text-align:center;padding:8px 6px;font-weight:700;color:var(--primary)">100%</td>
                                ${conversionRoasters.map(r => {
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

// 수정 모달 열기
async function editSimulation(id) {
    try {
        const s = await api(`/api/simulation/${id}`);
        editingSimId = id;
        document.getElementById('simFormTitle').textContent = '시뮬레이션 수정';
        document.getElementById('simSubmitBtn').textContent = '수정 저장';

        document.getElementById('simName').value = s.name;
        document.getElementById('simNote').value = s.note || '';
        if (s.roaster_id) document.getElementById('simRoaster').value = s.roaster_id;

        const container = document.getElementById('simItems');
        container.innerHTML = '';
        (s.items || []).forEach(item => {
            addRecipeItem('simItems', 'simRatioTotal');
            const rows = container.querySelectorAll('.recipe-input-row');
            const lastRow = rows[rows.length - 1];
            const select = lastRow.querySelector('.recipe-bean-select');
            if (item.is_custom) {
                select.value = '__custom__';
                handleSimBeanSelect(select);
                const nameInput = lastRow.querySelector('.custom-bean-name');
                const priceInput = lastRow.querySelector('.custom-bean-price');
                if (nameInput) nameInput.value = item.custom_bean_name || '';
                if (priceInput) priceInput.value = item.custom_price_per_kg || '';
            } else {
                select.value = item.green_bean_id;
            }
            lastRow.querySelector('.recipe-ratio-input').value = item.ratio_pct;
        });
        updateRatioTotal('simItems', 'simRatioTotal');
        calcSimCostPreview();

        openModal('simModal');
    } catch (e) { showToast('시뮬레이션 데이터 로드 실패', 'error'); }
}

function addSimItem() {
    addRecipeItem('simItems', 'simRatioTotal');
}

// 실시간 원가 계산 미리보기
const SELLING_PRICE_MARKUP = 6500;
let simRoastersList = [];
function calcSimCostPreview() {
    const preview = document.getElementById('simCostPreview');
    const totalEl = document.getElementById('simCostPreviewTotal');
    const salePriceEl = document.getElementById('simSalePricePreviewTotal');
    const breakdownEl = document.getElementById('simCostPreviewBreakdown');
    if (!preview) return;

    const rows = document.querySelectorAll('#simItems .recipe-input-row');
    if (rows.length === 0) {
        preview.style.display = 'none';
        return;
    }

    // 로스터 배치 중량 및 배출량 가져오기
    const roasterId = document.getElementById('simRoaster').value;
    const roaster = simRoastersList.find(r => r.id == roasterId);
    const batchWeight = roaster ? roaster.batch_weight_kg : 0;
    const outputWeight = roaster ? (roaster.output_weight_kg || 0) : 0;

    let totalBatchCost = 0;
    let hasData = false;
    let breakdownHtml = '';

    rows.forEach(row => {
        const beanId = row.querySelector('.recipe-bean-select').value;
        const ratio = parseFloat(row.querySelector('.recipe-ratio-input').value) || 0;
        if (!beanId || ratio <= 0) return;

        let beanName = '';
        let pricePerKg = 0;
        let isCustom = false;

        if (beanId === '__custom__') {
            const nameInput = row.querySelector('.custom-bean-name');
            const priceInput = row.querySelector('.custom-bean-price');
            beanName = nameInput ? nameInput.value : '직접입력';
            pricePerKg = priceInput ? (parseFloat(priceInput.value) || 0) : 0;
            isCustom = true;
            if (!beanName && !pricePerKg) return;
        } else {
            const bean = greenBeansList.find(b => b.id == beanId);
            if (!bean) return;
            beanName = bean.name;
            pricePerKg = bean.price_per_kg || 0;
        }

        hasData = true;
        const costContribution = batchWeight * (ratio / 100) * pricePerKg;
        totalBatchCost += costContribution;

        const perKg = outputWeight > 0 ? costContribution / outputWeight : 0;
        const customTag = isCustom ? '<span style="background:rgba(251,191,36,0.15);color:#fbbf24;font-size:10px;padding:1px 5px;border-radius:4px;margin-left:4px">직접입력</span>' : '';
        breakdownHtml += `
            <div style="display:flex;justify-content:space-between;align-items:center;padding:4px 0;border-bottom:1px solid rgba(255,255,255,0.04)">
                <span style="color:var(--text-secondary);font-size:12px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;max-width:55%">${beanName}${customTag} <span style="color:var(--text-muted)">(${ratio}%)</span></span>
                <span style="color:var(--text-primary);font-weight:600;font-size:12px;flex-shrink:0">₩${formatNumber(Math.round(perKg))}/kg</span>
            </div>`;
    });

    if (hasData) {
        preview.style.display = 'block';
        // kg당 원가 = 배치 총원가 / 배출량
        const totalCostPerKg = outputWeight > 0 ? totalBatchCost / outputWeight : 0;
        const totalSalePrice = totalCostPerKg + SELLING_PRICE_MARKUP;
        totalEl.innerHTML = `₩${formatNumber(Math.round(totalCostPerKg))}<span style="font-size:12px;font-weight:400">/kg</span>`;
        if (salePriceEl) salePriceEl.innerHTML = `₩${formatNumber(Math.round(totalSalePrice))}<span style="font-size:12px;font-weight:400">/kg</span>`;
        if (batchWeight > 0) {
            breakdownHtml += `
                <div style="display:flex;justify-content:space-between;align-items:center;padding:8px 0 2px;margin-top:4px;border-top:1px solid rgba(99,102,241,0.2)">
                    <span style="font-weight:600;font-size:12px;color:var(--text-primary)">1배치 (${batchWeight}kg)</span>
                    <span style="font-weight:700;color:var(--primary);font-size:14px">₩${formatNumber(Math.round(totalBatchCost))}</span>
                </div>`;
        } else {
            breakdownHtml += `<div style="padding:4px 0 0;font-size:11px;color:var(--text-muted)">⚠️ 로스터 선택 시 배치 원가 표시</div>`;
        }
        breakdownEl.innerHTML = breakdownHtml;
    } else {
        preview.style.display = 'none';
    }
}

let editingSimId = null;

async function loadRecipeIntoSim(recipeId) {
    if (!recipeId) return;
    try {
        const r = await api(`/api/recipes/${recipeId}`);
        // 이름 채우기 (시뮬레이션용 접미어)
        document.getElementById('simName').value = `${r.name} (시뮬레이션)`;
        // 로스터 채우기
        if (r.roaster_id) {
            document.getElementById('simRoaster').value = r.roaster_id;
        }
        // 배합 구성 채우기
        const container = document.getElementById('simItems');
        container.innerHTML = '';
        (r.items || []).forEach(item => {
            addRecipeItem('simItems', 'simRatioTotal');
            const rows = container.querySelectorAll('.recipe-input-row');
            const lastRow = rows[rows.length - 1];
            lastRow.querySelector('.recipe-bean-select').value = item.green_bean_id;
            lastRow.querySelector('.recipe-ratio-input').value = item.ratio_pct;
        });
        updateRatioTotal('simItems', 'simRatioTotal');
        calcSimCostPreview();
        showToast(`'${r.name}' 블렌딩을 불러왔습니다`);
    } catch (e) {
        showToast('블렌딩 불러오기 실패', 'error');
    }
}

async function submitSimulation(e) {
    e.preventDefault();
    const rows = document.querySelectorAll('#simItems .recipe-input-row');
    const items = [];
    rows.forEach(row => {
        const beanId = row.querySelector('.recipe-bean-select').value;
        const ratio = row.querySelector('.recipe-ratio-input').value;
        if (!beanId || !ratio) return;

        if (beanId === '__custom__') {
            const nameInput = row.querySelector('.custom-bean-name');
            const priceInput = row.querySelector('.custom-bean-price');
            const customName = nameInput ? nameInput.value.trim() : '';
            const customPrice = priceInput ? parseFloat(priceInput.value) : 0;
            if (!customName) {
                showToast('직접입력 생두의 이름을 입력해주세요', 'error');
                return;
            }
            items.push({
                ratio_pct: parseFloat(ratio),
                custom_bean_name: customName,
                custom_price_per_kg: customPrice || 0,
            });
        } else {
            items.push({ green_bean_id: parseInt(beanId), ratio_pct: parseFloat(ratio) });
        }
    });

    const total = items.reduce((s, i) => s + i.ratio_pct, 0);
    if (Math.abs(total - 100) > 0.1) {
        showToast('배합비 합계가 100%여야 합니다', 'error');
        return;
    }

    const baseRecipeVal = document.getElementById('simBaseRecipe').value;
    const body = {
        name: document.getElementById('simName').value,
        roaster_id: parseInt(document.getElementById('simRoaster').value),
        note: document.getElementById('simNote').value || '',
        items: items,
    };
    if (baseRecipeVal) body.base_recipe_id = parseInt(baseRecipeVal);

    try {
        if (editingSimId) {
            await api(`/api/simulation/${editingSimId}`, { method: 'PUT', body: JSON.stringify(body) });
            showToast('시뮬레이션 수정 완료');
        } else {
            await api('/api/simulation/', { method: 'POST', body: JSON.stringify(body) });
            showToast('시뮬레이션 생성 완료');
        }
        resetSimForm();
        closeSimModal();
        // 목록만 새로고침 (폼 초기화는 이미 resetSimForm에서 완료)
        try {
            const data = await api('/api/simulation/');
            const listEl = document.getElementById('simulationList');
            const empty = document.getElementById('simulationEmpty');
            if (!data || data.length === 0) {
                listEl.innerHTML = '';
                empty.style.display = 'block';
                document.getElementById('simulationDetail').style.display = 'none';
                document.getElementById('btnCompare').style.display = 'none';
            } else {
                empty.style.display = 'none';
                listEl.innerHTML = data.map(s => `
                    <div class="sim-item" style="display:flex;align-items:center;gap:8px">
                        <input type="checkbox" class="sim-check" value="${s.id}" data-cost="${s.cost_per_kg || 0}" data-name="${s.name}" onclick="event.stopPropagation();updateCompareBtn()" style="appearance:none;-webkit-appearance:none;width:16px;height:16px;border:2px solid var(--border);border-radius:4px;background:transparent;cursor:pointer;flex-shrink:0;position:relative">
                        <div style="flex:1;cursor:pointer" onclick="loadSimDetail(${s.id})">
                            <div class="sim-item-name">${s.name}</div>
                            <div class="sim-item-date">${formatDateTime(s.created_at)} | ${s.roaster_name || ''} | ₩${formatNumber(s.cost_per_kg || 0)}/kg</div>
                        </div>
                    </div>
                `).join('');
            }
        } catch (e2) { }
    } catch (e) { }
}

async function adoptSimulation(id) {
    if (!confirm('이 시뮬레이션을 정식 블렌딩으로 채택하시겠습니까?')) return;
    try {
        await api(`/api/simulation/${id}/adopt`, { method: 'POST' });
        showToast('블렌딩으로 채택되었습니다');
        loadSimulations();
    } catch (e) { }
}

async function deleteSimulation(id) {
    if (!confirm('이 시뮬레이션을 삭제하시겠습니까?')) return;
    try {
        await api(`/api/simulation/${id}`, { method: 'DELETE' });
        showToast('시뮬레이션 삭제 완료');
        loadSimulations();
    } catch (e) { }
}

async function batchDeleteSimulations() {
    const checked = [...document.querySelectorAll('.sim-check:checked')];
    if (checked.length === 0) return;
    const names = checked.map(c => c.dataset.name).join(', ');
    if (!confirm(`${checked.length}개 시뮬레이션을 삭제하시겠습니까?\n\n${names}`)) return;
    try {
        const ids = checked.map(c => parseInt(c.value));
        await api('/api/simulation/batch-delete', {
            method: 'POST',
            body: JSON.stringify(ids),
        });
        showToast(`${checked.length}개 시뮬레이션 삭제 완료`);
        document.getElementById('simulationDetail').style.display = 'none';
        loadSimulations();
    } catch (e) { }
}

// ============================================
// Bean price reference panel
// ============================================
let simPriceSortAsc = true;

function renderSimPriceTable() {
    const tbody = document.getElementById('simPriceTableBody');
    if (!tbody) return;

    let beans = [...greenBeansList];

    // Apply search filter
    const search = (document.getElementById('simPriceSearch')?.value || '').toLowerCase();
    if (search) {
        beans = beans.filter(b => {
            const suppliers = (b.supplier_names || []).join(' ').toLowerCase();
            return b.name.toLowerCase().includes(search) || suppliers.includes(search);
        });
    }

    // Apply sort
    beans.sort((a, b) => {
        const pa = a.price_per_kg || 0;
        const pb = b.price_per_kg || 0;
        return simPriceSortAsc ? pa - pb : pb - pa;
    });

    if (beans.length === 0) {
        tbody.innerHTML = '<tr><td colspan="3" style="text-align:center;color:var(--text-muted);padding:20px">데이터 없음</td></tr>';
        return;
    }

    tbody.innerHTML = beans.map(b => {
        const suppliers = (b.supplier_names || []).join(', ') || '-';
        const price = b.price_per_kg || 0;
        return `
            <tr>
                <td title="${b.name}">${b.name}</td>
                <td title="${suppliers}">${suppliers}</td>
                <td class="price-cell">₩${formatNumber(price)}</td>
            </tr>`;
    }).join('');
}

function filterSimPriceTable() {
    renderSimPriceTable();
}

function toggleSimPriceSort() {
    simPriceSortAsc = !simPriceSortAsc;
    renderSimPriceTable();
}

function toggleSimPricePanel() {
    const content = document.getElementById('simPriceContent');
    const icon = document.getElementById('simPriceToggleIcon');
    if (!content) return;
    const expanded = content.classList.toggle('expanded');
    if (icon) icon.style.transform = expanded ? 'rotate(180deg)' : '';
}
