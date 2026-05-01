// 월말 결산
// ============================================
async function loadClosing() {
    const monthInput = document.getElementById('closingMonth');
    if (!monthInput.value) monthInput.value = currentMonthStr();
    const [year, month] = monthInput.value.split('-').map(Number);

    try {
        const data = await api(`/api/closing/?year=${year}&month=${month}`);
        const tbody = document.querySelector('#closingTable tbody');
        const empty = document.getElementById('closingEmpty');

        if (!data || data.length === 0) {
            tbody.innerHTML = '';
            empty.style.display = 'block';
            return;
        }
        empty.style.display = 'none';
        // 생두사 → 생두명 순으로 정렬
        data.sort((a, b) => {
            const sA = a.supplier_name || '';
            const sB = b.supplier_name || '';
            if (sA !== sB) return sA.localeCompare(sB, 'ko');
            return (a.green_bean_name || '').localeCompare(b.green_bean_name || '', 'ko');
        });

        tbody.innerHTML = data.map(c => `
            <tr style="${c.is_bean_active === false ? 'opacity:0.6;' : ''}">
                <td style="color:var(--text-primary);font-weight:500">${c.supplier_name || '-'}${c.is_bean_active === false ? ' <span style="font-size:10px;color:var(--warning)">(비활성)</span>' : ''}</td>
                <td>${c.green_bean_name || '-'}</td>
                <td style="text-align:right">${formatNumber(c.month_consumption || 0)} kg</td>
                <td style="text-align:right">${formatNumber(c.system_stock || 0)} kg</td>
                <td style="text-align:right">
                    ${c.is_confirmed
                ? formatNumber(c.actual_stock || 0) + ' kg'
                : `<input type="number" step="0.1" min="0" value="${c.actual_stock || ''}"
                            class="actual-stock-input"
                            data-bean-id="${c.green_bean_id}" data-year="${year}" data-month="${month}"
                            style="width:80px;text-align:right;padding:4px 6px;background:var(--bg-input);border:1px solid var(--border);border-radius:4px;color:var(--text-primary);font-size:12px"
                            onchange="updateActualStock(${c.green_bean_id}, this.value, ${year}, ${month})"
                            onkeydown="if(event.key==='Enter'){event.preventDefault();const inputs=document.querySelectorAll('.actual-stock-input');const idx=[...inputs].indexOf(this);updateActualStock(${c.green_bean_id}, this.value, ${year}, ${month}, idx+1);}">`
            }
                </td>
                <td style="text-align:right;color:${(c.variance || 0) < 0 ? 'var(--error)' : 'var(--text-secondary)'}">${formatNumber(c.variance || 0)} kg</td>
                <td style="text-align:right">${formatNumber(c.price_per_kg || 0)}</td>
                <td style="text-align:right">${formatNumber(c.accounting_consumption || 0)} kg</td>
                <td style="text-align:right;color:var(--warning)">${formatNumber(c.consumption_cost || 0)}원</td>
                <td style="text-align:right;color:var(--gold)">${formatNumber(c.carryover || 0)} kg</td>
                <td style="text-align:right;color:var(--gold)">${formatNumber(c.inventory_cost || 0)}원</td>
                <td><span class="badge ${c.is_confirmed ? 'badge-confirmed' : 'badge-pending'}">${c.is_confirmed ? '확정' : '미확정'}</span></td>
            </tr>
        `).join('');

        // 합계 행 추가
        const totalConsumptionCost = data.reduce((s, c) => s + (c.consumption_cost || 0), 0);
        const totalInventoryCost = data.reduce((s, c) => s + (c.inventory_cost || 0), 0);
        tbody.innerHTML += `
            <tr style="border-top:2px solid var(--gold);font-weight:700;background:var(--bg-elevated)">
                <td colspan="7" style="text-align:right;color:var(--text-primary);padding:10px 12px">합계</td>
                <td style="text-align:right;color:var(--text-primary)">${formatNumber(data.reduce((s, c) => s + (c.accounting_consumption || 0), 0))} kg</td>
                <td style="text-align:right;color:var(--warning)">${formatNumber(totalConsumptionCost)}원</td>
                <td style="text-align:right;color:var(--gold)">${formatNumber(data.reduce((s, c) => s + (c.carryover || 0), 0))} kg</td>
                <td style="text-align:right;color:var(--gold)">${formatNumber(totalInventoryCost)}원</td>
                <td></td>
            </tr>
        `;
    } catch (e) { }
    loadCoffeeClosing();
    loadClosingStockIn();
}

let _closingBusy = false;
async function updateActualStock(beanId, value, year, month, focusNextIndex) {
    if (_closingBusy) return;
    _closingBusy = true;
    // 빈 값이면 null로 전송 (실재고 미입력 상태)
    const trimmed = String(value).trim();
    const numVal = trimmed === '' ? null : parseFloat(trimmed);
    if (numVal !== null && isNaN(numVal)) { _closingBusy = false; return; }
    // 실수로 0 입력 방지: 0이면 한번 더 확인
    if (numVal === 0) {
        if (!confirm('실재고를 0kg으로 입력하시겠습니까?')) {
            _closingBusy = false;
            loadClosing();
            return;
        }
    }
    try {
        await api(`/api/closing/actual-stock`, {
            method: 'PUT',
            body: JSON.stringify({
                green_bean_id: beanId,
                actual_stock: numVal,
                year: year,
                month: month,
            }),
        });
        await loadClosing();
        // 다음 input에 포커스
        if (focusNextIndex !== undefined) {
            const inputs = document.querySelectorAll('.actual-stock-input');
            if (inputs[focusNextIndex]) {
                inputs[focusNextIndex].focus();
            }
        }
    } catch (e) { }
    _closingBusy = false;
}

async function downloadClosingExcel() {
    const monthInput = document.getElementById('closingMonth');
    if (!monthInput.value) {
        showToast('결산 월을 선택하세요', 'error');
        return;
    }
    const [year, month] = monthInput.value.split('-').map(Number);
    try {
        showToast('엑셀 생성 중...');
        const res = await fetch(`/api/closing/export-excel?year=${year}&month=${month}`, { headers: { 'Authorization': 'Bearer ' + getToken() } });
        if (!res.ok) throw new Error('다운로드 실패');
        const blob = await res.blob();
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `월말마감_${year}-${String(month).padStart(2,'0')}.xlsx`;
        a.click();
        URL.revokeObjectURL(url);
        showToast('엑셀 다운로드 완료');
    } catch (e) {
        showToast('다운로드 실패', 'error');
    }
}

async function confirmClosing() {
    const monthInput = document.getElementById('closingMonth');
    if (!monthInput.value) {
        showToast('결산 월을 선택하세요', 'error');
        return;
    }
    const [year, month] = monthInput.value.split('-').map(Number);

    // 테이블에서 실재고 데이터 수집
    const inputs = document.querySelectorAll('.actual-stock-input');
    const items = [];
    let missingCount = 0;
    inputs.forEach(input => {
        const beanId = parseInt(input.dataset.beanId);
        const val = input.value.trim();
        if (val === '') {
            missingCount++;
        } else {
            items.push({ green_bean_id: beanId, actual_stock: parseFloat(val) });
        }
    });

    // 이미 확정된 항목도 수집 (input이 아닌 텍스트로 표시된 것)
    const rows = document.querySelectorAll('#closingBody tr');
    rows.forEach(row => {
        const cells = row.querySelectorAll('td');
        if (!cells.length) return;
        const input = row.querySelector('.actual-stock-input');
        if (!input) {
            // 확정된 항목: data-bean-id가 없으므로 이미 확정됨
            // 확정 항목은 서버에서 이미 처리됨
        }
    });

    if (inputs.length > 0 && missingCount > 0) {
        // 미입력 항목 있음 → 커스텀 모달로 확인
        showClosingConfirmModal(missingCount, items, inputs, year, month);
        return;
    }

    if (items.length === 0 && inputs.length === 0) {
        showToast('확정할 데이터가 없습니다', 'error');
        return;
    }

    if (!confirm('결산을 확정하시겠습니까? 확정 후에는 수정할 수 없습니다.')) return;
    await executeClosingConfirm(year, month, items);
}

function showClosingConfirmModal(missingCount, items, inputs, year, month) {
    // 기존 모달 제거
    const old = document.getElementById('closingConfirmModal');
    if (old) old.remove();

    const modal = document.createElement('div');
    modal.id = 'closingConfirmModal';
    modal.style.cssText = 'position:fixed;top:0;left:0;width:100%;height:100%;background:rgba(0,0,0,0.6);display:flex;align-items:center;justify-content:center;z-index:10000;backdrop-filter:blur(4px);';
    modal.innerHTML = `
        <div style="background:var(--bg-surface);border:1px solid var(--border);border-radius:12px;padding:28px 32px;max-width:420px;width:90%;box-shadow:0 20px 60px rgba(0,0,0,0.4);">
            <div style="display:flex;align-items:center;gap:10px;margin-bottom:16px;">
                <span style="font-size:28px;">⚠️</span>
                <h3 style="margin:0;font-size:17px;color:var(--warning);">실재고 미입력 경고</h3>
            </div>
            <p style="color:var(--text-secondary);font-size:13px;margin:0 0 8px;line-height:1.6;">
                실재고 미입력 항목이 <strong style="color:var(--error)">${missingCount}건</strong> 있습니다.<br>
                미입력 항목은 <strong>0kg</strong>으로 처리됩니다.
            </p>
            <p style="color:var(--text-muted);font-size:12px;margin:0 0 16px;">
                계속하려면 아래에 <strong style="color:var(--gold);">결산</strong>을 입력하세요.
            </p>
            <input type="text" id="closingConfirmInput" placeholder="결산" autocomplete="off"
                style="width:100%;padding:10px 14px;background:var(--bg-input);border:1px solid var(--border);border-radius:8px;color:var(--text-primary);font-size:14px;text-align:center;letter-spacing:2px;margin-bottom:16px;box-sizing:border-box;">
            <div style="display:flex;gap:8px;justify-content:flex-end;">
                <button onclick="closeClosingConfirmModal()" class="btn btn-outline" style="font-size:13px;padding:8px 20px;">취소</button>
                <button id="closingConfirmBtn" onclick="submitClosingConfirm()" class="btn" style="font-size:13px;padding:8px 20px;background:var(--error);color:white;border:none;opacity:0.5;cursor:not-allowed;" disabled>확정</button>
            </div>
        </div>
    `;
    document.body.appendChild(modal);

    // '결산' 입력 시 버튼 활성화
    const input = document.getElementById('closingConfirmInput');
    const btn = document.getElementById('closingConfirmBtn');
    input.addEventListener('input', () => {
        const match = input.value.trim() === '결산';
        btn.disabled = !match;
        btn.style.opacity = match ? '1' : '0.5';
        btn.style.cursor = match ? 'pointer' : 'not-allowed';
    });
    input.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' && input.value.trim() === '결산') submitClosingConfirm();
        if (e.key === 'Escape') closeClosingConfirmModal();
    });
    input.focus();

    // 데이터를 임시 저장
    window._closingConfirmData = { items, inputs, year, month };
}

function closeClosingConfirmModal() {
    const modal = document.getElementById('closingConfirmModal');
    if (modal) modal.remove();
    window._closingConfirmData = null;
}

async function submitClosingConfirm() {
    const data = window._closingConfirmData;
    if (!data) return;
    const { items, inputs, year, month } = data;

    // 미입력 항목을 0으로 추가
    inputs.forEach(input => {
        const beanId = parseInt(input.dataset.beanId);
        if (input.value.trim() === '' && !items.find(i => i.green_bean_id === beanId)) {
            items.push({ green_bean_id: beanId, actual_stock: 0 });
        }
    });

    closeClosingConfirmModal();
    await executeClosingConfirm(year, month, items);
}

async function executeClosingConfirm(year, month, items) {
    try {
        await api(`/api/closing/confirm`, {
            method: 'POST',
            body: JSON.stringify({ year, month, items }),
        });
        showToast('결산 확정 완료');
        loadClosing();

        // Check coffee closing status and show remind popup
        try {
            const coffeeData = await api(`/api/closing/coffee?year=${year}&month=${month}`);
            showClosingChecklistPopup(year, month, coffeeData.is_confirmed);
        } catch (e) {
            // Coffee closing check failed, skip popup
        }
    } catch (e) { }
}

// ============================================
// 결산 페이지 - 입고 내역
// ============================================
async function loadClosingStockIn() {
    const monthInput = document.getElementById('closingMonth');
    if (!monthInput.value) return;
    const [year, month] = monthInput.value.split('-').map(Number);

    const tbody = document.getElementById('closingStockInBody');
    const empty = document.getElementById('closingStockInEmpty');
    const table = document.getElementById('closingStockInTable');

    try {
        const data = await api(`/api/closing/stock-in?year=${year}&month=${month}`);
        const items = data.items || [];

        if (items.length === 0) {
            tbody.innerHTML = '';
            table.style.display = 'none';
            empty.style.display = 'block';
            return;
        }
        table.style.display = '';
        empty.style.display = 'none';

        tbody.innerHTML = items.map(s => `
            <tr>
                <td>${s.stock_date || '-'}</td>
                <td style="color:var(--text-primary);font-weight:500">${s.supplier_name || '-'}</td>
                <td>${s.green_bean_name || '-'}</td>
                <td style="text-align:right">${formatNumber(s.quantity_kg)} kg</td>
                <td style="text-align:right">${formatNumber(s.price_per_kg)}원</td>
                <td style="text-align:right;color:var(--gold)">${formatNumber(s.total_price)}원</td>
                <td style="color:var(--text-muted);font-size:12px">${s.note || '-'}</td>
            </tr>
        `).join('');

        // 합계 행
        tbody.innerHTML += `
            <tr style="border-top:2px solid var(--gold);font-weight:700;background:var(--bg-elevated)">
                <td colspan="3" style="text-align:right;color:var(--text-primary);padding:10px 12px">합계</td>
                <td style="text-align:right;color:var(--text-primary)">${formatNumber(data.total_quantity)} kg</td>
                <td></td>
                <td style="text-align:right;color:var(--gold)">${formatNumber(data.total_price)}원</td>
                <td></td>
            </tr>
        `;
    } catch (e) { }
}

// ============================================
// 원두(완제품) 결산
// ============================================
async function loadCoffeeClosing() {
    const monthInput = document.getElementById('closingMonth');
    if (!monthInput.value) return;
    const [year, month] = monthInput.value.split('-').map(Number);

    try {
        const data = await api(`/api/closing/coffee?year=${year}&month=${month}`);

        // 전월이월 - editable when no prev closing
        const prevEl = document.getElementById('coffeePrevCarryover');
        if (data.has_prev_closing === false && !data.is_confirmed) {
            prevEl.innerHTML = `
                <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">
                    <input type="number" step="0.1" min="0"
                        id="coffeeManualCarryoverInput"
                        value="${data.manual_prev_carryover !== null && data.manual_prev_carryover !== undefined ? data.manual_prev_carryover : ''}"
                        placeholder="수동 입력"
                        style="width:100px;text-align:right;padding:4px 6px;background:var(--bg-input);border:1px solid var(--warning);border-radius:4px;color:var(--text-primary);font-size:13px"
                        onchange="updateCoffeeManualCarryover(this.value)"
                        onkeydown="if(event.key==='Enter'){event.preventDefault();updateCoffeeManualCarryover(this.value);}"> kg
                    <span style="font-size:10px;color:var(--warning);font-weight:400">⚠ 전월 결산 없음 (수동 입력)</span>
                </div>`;
        } else {
            prevEl.textContent = `${formatNumber(data.prev_carryover || 0)} kg`;
        }

        // 출고 보정값 입력란 — 확정 시 잠금
        const corrInput = document.getElementById('coffeeShipmentCorrection');
        const correction = (data.shipment_correction !== null && data.shipment_correction !== undefined)
            ? data.shipment_correction : 1.0;
        if (corrInput) {
            corrInput.value = correction.toFixed(3);
            corrInput.disabled = !!data.is_confirmed;
            corrInput.style.opacity = data.is_confirmed ? '0.6' : '';
            corrInput.style.cursor = data.is_confirmed ? 'not-allowed' : '';
        }
        const adjShipment = data.adjusted_shipment || 0;
        const monthShip = data.month_shipment || 0;
        const adjLabel = document.getElementById('coffeeAdjustedShipmentLabel');
        if (adjLabel) {
            adjLabel.textContent = `실제출고: ${formatNumber(adjShipment)} kg (= ${formatNumber(monthShip)} × ${correction.toFixed(3)})`;
        }

        // 차감 항목 렌더링 (포장손실 자동 + 4개 수동)
        const packLoss = data.packaging_loss || 0;
        const lossRate = data.packaging_loss_rate || 0;
        const packEl = document.getElementById('coffeePackagingLoss');
        const packDesc = document.getElementById('coffeePackagingLossDesc');
        if (packEl) packEl.textContent = `${packLoss.toFixed(3)} kg`;
        if (packDesc) packDesc.textContent = `출고 × ${(lossRate * 100).toFixed(3)}%`;

        const dedMap = {
            sample: { id: 'coffeeSample', val: data.sample_kg },
            triple_a_free: { id: 'coffeeTripleAFree', val: data.triple_a_free_kg },
            showroom: { id: 'coffeeShowroom', val: data.showroom_kg },
            tasting: { id: 'coffeeTasting', val: data.tasting_kg },
        };
        for (const [cat, info] of Object.entries(dedMap)) {
            const inp = document.getElementById(info.id);
            if (!inp) continue;
            const v = info.val || 0;
            inp.value = v;
            inp.disabled = !!data.is_confirmed;
            inp.style.opacity = data.is_confirmed ? '0.6' : '';
            inp.style.cursor = data.is_confirmed ? 'not-allowed' : '';
        }

        // 기재고(원두) = 전월이월 + 당월생산 - (출고×보정 + 포장손실 + 샘플 + 트리플에이 + 쇼룸 + 테이스팅)
        const sysProd = document.getElementById('coffeeSystemProd');
        sysProd.innerHTML = `${formatNumber(data.system_production || 0)} kg`;
        const shipment = data.month_shipment || 0;
        const totalDed = data.total_deductions || 0;
        if (data.prev_carryover || shipment || totalDed) {
            let breakdown = `이월 ${formatNumber(data.prev_carryover || 0)}kg + 생산 ${formatNumber(data.month_production || 0)}kg − 차감 ${formatNumber(totalDed)}kg`;
            const dedParts = [];
            if (shipment > 0) {
                dedParts.push(correction !== 1
                    ? `출고 ${formatNumber(shipment)}×${correction.toFixed(3)}=${formatNumber(adjShipment)}`
                    : `출고 ${formatNumber(shipment)}`);
            }
            if (packLoss > 0) dedParts.push(`포장손실 ${packLoss.toFixed(3)}`);
            if ((data.sample_kg || 0) > 0) dedParts.push(`샘플 ${formatNumber(data.sample_kg)}`);
            if ((data.triple_a_free_kg || 0) > 0) dedParts.push(`트리플에이 ${formatNumber(data.triple_a_free_kg)}`);
            if ((data.showroom_kg || 0) > 0) dedParts.push(`쇼룸 ${formatNumber(data.showroom_kg)}`);
            if ((data.tasting_kg || 0) > 0) dedParts.push(`테이스팅 ${formatNumber(data.tasting_kg)}`);
            sysProd.innerHTML += `<div style="font-size:11px;font-weight:400;color:var(--text-secondary);margin-top:4px">${breakdown}</div>`;
            if (dedParts.length) {
                sysProd.innerHTML += `<div style="font-size:10px;font-weight:400;color:var(--text-muted);margin-top:2px">차감 = ${dedParts.join(' + ')}</div>`;
            }
        }

        // 실생산재고
        const input = document.getElementById('coffeeActualInput');
        const wrap = document.getElementById('coffeeActualWrap');
        if (data.is_confirmed) {
            wrap.innerHTML = `${formatNumber(data.actual_stock || 0)} kg`;
        } else {
            input.value = data.actual_stock !== null ? data.actual_stock : '';
        }

        // 오차
        const v = data.variance || 0;
        const vEl = document.getElementById('coffeeVariance');
        vEl.textContent = `${v > 0 ? '+' : ''}${formatNumber(v)} kg`;
        vEl.style.color = v < 0 ? 'var(--error)' : v > 0 ? 'var(--info)' : 'var(--text-secondary)';

        // 확정/취소 버튼
        document.getElementById('coffeeConfirmBtn').style.display = data.is_confirmed ? 'none' : '';
        document.getElementById('coffeeUnconfirmBtn').style.display = data.is_confirmed ? '' : 'none';

        // 블렌딩별 세부 - 로스터별 그룹핑
        const tbody = document.getElementById('coffeeDetailBody');
        const emptyEl = document.getElementById('coffeeDetailEmpty');
        const tableEl = document.getElementById('coffeeDetailTable');
        if (data.details && data.details.length > 0) {
            tableEl.style.display = '';
            emptyEl.style.display = 'none';
            // 로스터별 소계 계산
            const roasterTotals = {};
            data.details.forEach(d => {
                const rn = d.roaster_name || '로스터 미지정';
                if (!roasterTotals[rn]) roasterTotals[rn] = { batch: 0, kg: 0 };
                roasterTotals[rn].batch += d.batch_count || 0;
                roasterTotals[rn].kg += d.total_kg;
            });

            let lastRoaster = '';
            let totalKg = 0;
            let totalBatch = 0;
            tbody.innerHTML = data.details.map(d => {
                totalKg += d.total_kg;
                totalBatch += d.batch_count || 0;
                let sep = '';
                if (d.roaster_name !== lastRoaster) {
                    lastRoaster = d.roaster_name;
                    const rn = d.roaster_name || '로스터 미지정';
                    const rt = roasterTotals[rn];
                    sep = `<tr><td colspan="3" style="padding:10px 12px 4px;font-size:14px;font-weight:600;color:var(--gold);background:transparent;border-bottom:2px solid rgba(212,175,55,0.3);">
                        ${rn} <span style="font-size:12px;font-weight:400;color:var(--text-secondary);margin-left:8px">${rt.batch} 배치 · ${formatNumber(rt.kg)} kg</span>
                    </td></tr>`;
                }
                return sep + `<tr>
                    <td style="padding-left:24px">${d.name}</td>
                    <td style="text-align:right;color:var(--text-secondary)">${d.batch_count || 0} 배치</td>
                    <td style="text-align:right;font-weight:600">${formatNumber(d.total_kg)} kg</td>
                </tr>`;
            }).join('');
            // 합계 행
            tbody.innerHTML += `<tr style="border-top:2px solid var(--gold);font-weight:700;background:var(--bg-elevated)">
                <td style="text-align:right;padding:10px 12px;color:var(--text-primary)">합계</td>
                <td style="text-align:right;color:var(--text-primary)">${totalBatch} 배치</td>
                <td style="text-align:right;color:var(--primary);font-size:15px">${formatNumber(totalKg)} kg</td>
            </tr>`;
        } else {
            tableEl.style.display = 'none';
            emptyEl.style.display = 'block';
        }
    } catch (e) { }
}

async function updateCoffeeActualStock(val) {
    const monthInput = document.getElementById('closingMonth');
    const [year, month] = monthInput.value.split('-').map(Number);
    const numVal = val !== '' ? parseFloat(val) : null;
    try {
        await api('/api/closing/coffee/actual-stock', {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ year, month, actual_stock: numVal }),
        });
        await loadCoffeeClosing();
    } catch (e) { }
}

async function updateCoffeeDeduction(category, val) {
    const monthInput = document.getElementById('closingMonth');
    const [year, month] = monthInput.value.split('-').map(Number);
    const numVal = parseFloat(val);
    if (isNaN(numVal) || numVal < 0) {
        showToast('유효한 차감값을 입력하세요 (0 이상)', 'error');
        await loadCoffeeClosing();
        return;
    }
    try {
        await api(`/api/closing/coffee/deduction?year=${year}&month=${month}&category=${encodeURIComponent(category)}&value=${numVal}`, {
            method: 'PUT',
        });
        await loadCoffeeClosing();
    } catch (e) { }
}

async function updateCoffeeShipmentCorrection(val) {
    const monthInput = document.getElementById('closingMonth');
    const [year, month] = monthInput.value.split('-').map(Number);
    const numVal = parseFloat(val);
    if (isNaN(numVal) || numVal <= 0) {
        showToast('유효한 보정값을 입력하세요 (0보다 큰 숫자)', 'error');
        await loadCoffeeClosing();
        return;
    }
    try {
        await api(`/api/closing/coffee/shipment-correction?year=${year}&month=${month}&shipment_correction=${numVal}`, {
            method: 'PUT',
        });
        showToast(`출고 보정값 ${numVal.toFixed(3)} 설정 완료`);
        await loadCoffeeClosing();
    } catch (e) { }
}

async function updateCoffeeManualCarryover(val) {
    const monthInput = document.getElementById('closingMonth');
    const [year, month] = monthInput.value.split('-').map(Number);
    const numVal = parseFloat(val);
    if (isNaN(numVal) || numVal < 0) {
        showToast('유효한 숫자를 입력하세요', 'error');
        return;
    }
    try {
        await api(`/api/closing/coffee/manual-carryover?year=${year}&month=${month}&manual_prev_carryover=${numVal}`, {
            method: 'PUT',
        });
        showToast(`전월이월 ${numVal}kg 설정 완료`);
        await loadCoffeeClosing();
    } catch (e) { }
}

async function confirmCoffeeClosing() {
    const monthInput = document.getElementById('closingMonth');
    const [year, month] = monthInput.value.split('-').map(Number);
    const input = document.getElementById('coffeeActualInput');
    const val = parseFloat(input.value);
    if (isNaN(val)) {
        showToast('실생산재고를 입력해주세요', 'error');
        return;
    }
    if (!confirm(`${year}년 ${month}월 원두 결산을 확정하시겠습니까?\n실생산재고: ${val} kg`)) return;
    try {
        await api('/api/closing/coffee/confirm', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ year, month, actual_stock: val }),
        });
        showToast('원두 결산 확정 완료');
        loadCoffeeClosing();
    } catch (e) { }
}

async function unconfirmCoffeeClosing() {
    const monthInput = document.getElementById('closingMonth');
    const [year, month] = monthInput.value.split('-').map(Number);
    if (!confirm(`${year}년 ${month}월 원두 결산 확정을 취소하시겠습니까?`)) return;
    try {
        await api(`/api/closing/coffee/unconfirm?year=${year}&month=${month}`, { method: 'POST' });
        showToast('원두 결산 확정 취소');
        loadCoffeeClosing();
    } catch (e) { }
}

// ============================================
// Closing checklist reminder popup
// ============================================
function showClosingChecklistPopup(year, month, isCoffeeConfirmed) {
    const old = document.getElementById('closingChecklistModal');
    if (old) old.remove();

    const modal = document.createElement('div');
    modal.id = 'closingChecklistModal';
    modal.style.cssText = 'position:fixed;top:0;left:0;width:100%;height:100%;background:rgba(0,0,0,0.5);display:flex;align-items:center;justify-content:center;z-index:10000;backdrop-filter:blur(4px);';

    const coffeeIcon = isCoffeeConfirmed ? '✅' : '⬜';
    const coffeeStatus = isCoffeeConfirmed
        ? '<span style="color:var(--success)">확정 완료</span>'
        : '<span style="color:var(--warning)">미확정</span>';
    const coffeeAction = isCoffeeConfirmed
        ? ''
        : `<button onclick="closeChecklistPopup();document.getElementById('coffeeClosingSection').scrollIntoView({behavior:'smooth',block:'start'})"
             class="btn btn-primary" style="font-size:12px;padding:6px 14px;margin-left:8px;">
             원두 결산으로 이동 →
           </button>`;

    modal.innerHTML = `
        <div style="background:var(--bg-surface);border:1px solid var(--border);border-radius:12px;padding:28px 32px;max-width:420px;width:90%;box-shadow:0 20px 60px rgba(0,0,0,0.4);">
            <div style="display:flex;align-items:center;gap:10px;margin-bottom:20px;">
                <span style="font-size:24px;">📋</span>
                <h3 style="margin:0;font-size:17px;color:var(--text-primary);">${year}년 ${month}월 결산 체크리스트</h3>
            </div>
            <div style="display:flex;flex-direction:column;gap:12px;margin-bottom:20px;">
                <div style="display:flex;align-items:center;gap:10px;padding:10px 14px;background:rgba(74,222,128,0.08);border:1px solid rgba(74,222,128,0.2);border-radius:8px;">
                    <span style="font-size:18px;">✅</span>
                    <span style="font-size:14px;color:var(--text-primary);font-weight:500;">생두 결산 확정</span>
                    <span style="margin-left:auto;font-size:12px;color:var(--success);">확정 완료</span>
                </div>
                <div style="display:flex;align-items:center;gap:10px;padding:10px 14px;background:${isCoffeeConfirmed ? 'rgba(74,222,128,0.08)' : 'rgba(251,191,36,0.08)'};border:1px solid ${isCoffeeConfirmed ? 'rgba(74,222,128,0.2)' : 'rgba(251,191,36,0.25)'};border-radius:8px;flex-wrap:wrap;">
                    <span style="font-size:18px;">${coffeeIcon}</span>
                    <span style="font-size:14px;color:var(--text-primary);font-weight:500;">원두 결산 확정</span>
                    <span style="margin-left:auto;font-size:12px;">${coffeeStatus}</span>
                    ${coffeeAction}
                </div>
            </div>
            <div style="display:flex;justify-content:flex-end;">
                <button onclick="closeChecklistPopup()" class="btn btn-outline" style="font-size:13px;padding:8px 24px;">닫기</button>
            </div>
        </div>
    `;
    document.body.appendChild(modal);

    modal.addEventListener('click', (e) => {
        if (e.target === modal) closeChecklistPopup();
    });
}

function closeChecklistPopup() {
    const modal = document.getElementById('closingChecklistModal');
    if (modal) modal.remove();
}
