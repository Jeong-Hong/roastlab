// 재고 계산기 - 40kg/60kg 통별 입력, 빈통+뚜껑 무게를 차감해 합산 + 기록 저장/조회
const CALC_TARES = { '40': 4.7, '60': 9.7 };
const CALC_HISTORY_PAGE_SIZE = 8;

let _calcHistoryYear = null;
let _calcHistoryMonth = null;
let _calcHistoryPage = 1;

function onCalcInput(el) {
    const sanitized = el.value.replace(/[^0-9.,\n]/g, '');
    if (sanitized !== el.value) {
        const pos = el.selectionStart - (el.value.length - sanitized.length);
        el.value = sanitized;
        try { el.setSelectionRange(pos, pos); } catch (_) {}
    }
    updateCalcSection(el.dataset.bin);
    updateGrandTotal();
}

function updateCalcSection(bin) {
    const tare = CALC_TARES[bin];
    const input = document.getElementById('calcInput' + bin);
    if (!input) return;
    const tokens = input.value.split(/[,\n]+/).map(t => t.trim()).filter(t => t.length > 0);

    let grossSum = 0;
    let validCount = 0;
    let warnCount = 0;
    const chips = [];
    for (const t of tokens) {
        const formatOk = /^\d+(\.\d+)?$|^\.\d+$|^\d+\.$/.test(t);
        const n = parseFloat(t);
        if (formatOk && !isNaN(n) && n >= tare) {
            grossSum += n;
            validCount++;
            chips.push({ text: t, kind: 'ok' });
        } else if (formatOk && !isNaN(n) && n < tare) {
            warnCount++;
            chips.push({ text: t, kind: 'warn' });
        } else {
            chips.push({ text: t, kind: 'err' });
        }
    }

    const netSum = grossSum - tare * validCount;
    input.dataset.netSum = netSum;
    input.dataset.validCount = validCount;
    input.dataset.warnCount = warnCount;

    const count = document.getElementById('calcCount' + bin);
    if (count) {
        const invalid = tokens.length - validCount - warnCount;
        const parts = [];
        if (warnCount > 0) parts.push(`경고 ${warnCount}개`);
        if (invalid > 0) parts.push(`오류 ${invalid}개`);
        count.textContent = parts.length
            ? `${validCount}개 (${parts.join(', ')})`
            : `${validCount}개`;
        count.style.color = invalid > 0 ? 'var(--red)' : (warnCount > 0 ? 'var(--gold)' : 'var(--text-muted)');
        count.title = warnCount > 0 ? `통 무게(${tare}kg) 미만 입력은 합산에서 제외됩니다` : '';
    }

    const subLabel = document.getElementById('calcSubLabel' + bin);
    if (subLabel) {
        subLabel.textContent = `소계 (총 ${grossSum.toFixed(2)} − ${tare} × ${validCount})`;
    }

    const subtotal = document.getElementById('calcSubtotal' + bin);
    if (subtotal) subtotal.textContent = netSum.toFixed(2);

    const chipBox = document.getElementById('calcChips' + bin);
    if (chipBox) {
        chipBox.innerHTML = '';
        for (const c of chips) {
            const span = document.createElement('span');
            span.textContent = c.text;
            if (c.kind === 'ok') {
                span.style.cssText = 'padding:3px 9px;border-radius:12px;background:var(--bg-tertiary);color:var(--text-primary);font-size:12px;font-variant-numeric:tabular-nums';
            } else if (c.kind === 'warn') {
                span.style.cssText = 'padding:3px 9px;border-radius:12px;background:rgba(212,175,55,0.15);color:var(--gold);font-size:12px;border:1px solid var(--gold);font-variant-numeric:tabular-nums';
                span.title = `통 무게(${tare}kg) 미만 — 합산 제외`;
            } else {
                span.style.cssText = 'padding:3px 9px;border-radius:12px;background:rgba(255,80,80,0.15);color:var(--red);font-size:12px;border:1px solid var(--red)';
            }
            chipBox.appendChild(span);
        }
    }
}

function updateGrandTotal() {
    let total = 0;
    for (const bin of Object.keys(CALC_TARES)) {
        const input = document.getElementById('calcInput' + bin);
        if (input && input.dataset.netSum) total += parseFloat(input.dataset.netSum) || 0;
    }
    const result = document.getElementById('calcResult');
    if (result) result.textContent = total.toFixed(2) + ' kg';
}

// ============ 저장 / 기록 ============

async function saveCalcRecord() {
    const input40 = document.getElementById('calcInput40');
    const input60 = document.getElementById('calcInput60');
    const memoEl = document.getElementById('calcMemo');

    const bin40Count = parseInt(input40?.dataset.validCount || '0') || 0;
    const bin40Net = parseFloat(input40?.dataset.netSum || '0') || 0;
    const bin60Count = parseInt(input60?.dataset.validCount || '0') || 0;
    const bin60Net = parseFloat(input60?.dataset.netSum || '0') || 0;
    const total = bin40Net + bin60Net;

    if (bin40Count === 0 && bin60Count === 0) {
        showToast('저장할 항목이 없습니다 (40kg/60kg 통 모두 비어있음)', 'error');
        return;
    }
    if (bin40Net < 0 || bin60Net < 0) {
        showToast('통 무게 미만 입력으로 합계가 음수입니다. 입력을 확인해주세요.', 'error');
        return;
    }

    try {
        await api('/api/bean-calc/', {
            method: 'POST',
            body: JSON.stringify({
                total_kg: round2(total),
                bin40_count: bin40Count,
                bin40_net: round2(bin40Net),
                bin60_count: bin60Count,
                bin60_net: round2(bin60Net),
                memo: memoEl ? memoEl.value : '',
            }),
        });
        showToast('저장 완료');
        if (memoEl) memoEl.value = '';
        // 저장한 기록은 항상 현재(이번 달) 사이드바에서 보이도록 이동
        const now = new Date();
        _calcHistoryYear = now.getFullYear();
        _calcHistoryMonth = now.getMonth() + 1;
        _calcHistoryPage = 1;
        await loadCalcHistory();
    } catch (e) {
        showToast('저장 실패. 입력값을 확인해주세요.', 'error');
    }
}

function round2(n) { return Math.round(n * 100) / 100; }

async function loadCalcHistory() {
    if (_calcHistoryYear === null || _calcHistoryMonth === null) {
        const now = new Date();
        _calcHistoryYear = now.getFullYear();
        _calcHistoryMonth = now.getMonth() + 1;
    }
    const label = document.getElementById('calcHistoryMonthLabel');
    if (label) label.textContent = `${_calcHistoryYear}년 ${_calcHistoryMonth}월`;

    try {
        const data = await api(
            `/api/bean-calc/?year=${_calcHistoryYear}&month=${_calcHistoryMonth}` +
            `&page=${_calcHistoryPage}&size=${CALC_HISTORY_PAGE_SIZE}`
        );
        renderCalcHistory(data);
    } catch (e) {
        renderCalcHistory({ items: [], total: 0, page: 1, size: CALC_HISTORY_PAGE_SIZE, total_pages: 0 });
    }
}

function renderCalcHistory(data) {
    const list = document.getElementById('calcHistoryList');
    const empty = document.getElementById('calcHistoryEmpty');
    const countEl = document.getElementById('calcHistoryCount');
    const pager = document.getElementById('calcHistoryPagination');

    if (countEl) countEl.textContent = `${data.total}건`;

    if (!data.items || data.items.length === 0) {
        list.innerHTML = '';
        empty.style.display = 'block';
    } else {
        empty.style.display = 'none';
        list.innerHTML = data.items.map(r => {
            const dt = new Date(r.created_at);
            const mm = String(dt.getMonth() + 1).padStart(2, '0');
            const dd = String(dt.getDate()).padStart(2, '0');
            const hh = String(dt.getHours()).padStart(2, '0');
            const mi = String(dt.getMinutes()).padStart(2, '0');
            const dateStr = `${mm}/${dd} ${hh}:${mi}`;
            const memo = r.memo ? `<div style="font-size:11px;color:var(--text-secondary);margin-top:4px;word-break:break-word">${escapeHtml(r.memo)}</div>` : '';
            return `
                <div style="padding:10px 12px;background:var(--bg-tertiary);border-radius:8px;border:1px solid var(--border);position:relative">
                    <button onclick="deleteCalcRecord(${r.id})" title="삭제"
                        style="position:absolute;top:6px;right:6px;background:transparent;border:none;color:var(--text-muted);cursor:pointer;font-size:14px;padding:2px 5px;line-height:1">×</button>
                    <div style="display:flex;align-items:baseline;justify-content:space-between;gap:8px;padding-right:18px">
                        <span style="font-size:11px;color:var(--text-muted)">${dateStr}</span>
                        <span style="font-size:15px;font-weight:600;color:var(--text-primary);font-variant-numeric:tabular-nums">${r.total_kg.toFixed(2)} kg</span>
                    </div>
                    <div style="display:flex;gap:8px;margin-top:4px;font-size:11px;color:var(--text-secondary);font-variant-numeric:tabular-nums">
                        <span>40kg ${r.bin40_count}개 → ${r.bin40_net.toFixed(2)}</span>
                        <span style="color:var(--border)">|</span>
                        <span>60kg ${r.bin60_count}개 → ${r.bin60_net.toFixed(2)}</span>
                    </div>
                    ${memo}
                </div>
            `;
        }).join('');
    }

    // 페이지네이션
    pager.innerHTML = '';
    if (data.total_pages > 1) {
        const mkBtn = (label, page, disabled, active) => {
            const btn = document.createElement('button');
            btn.textContent = label;
            btn.disabled = disabled;
            btn.style.cssText = `min-width:28px;padding:4px 8px;border-radius:6px;border:1px solid var(--border);background:${active ? 'var(--gold)' : 'var(--bg-tertiary)'};color:${active ? 'var(--bg-primary)' : 'var(--text-primary)'};font-size:12px;cursor:${disabled ? 'not-allowed' : 'pointer'};opacity:${disabled ? '0.4' : '1'}`;
            if (!disabled && !active) btn.onclick = () => { _calcHistoryPage = page; loadCalcHistory(); };
            return btn;
        };
        pager.appendChild(mkBtn('‹', data.page - 1, data.page <= 1, false));
        const maxButtons = 5;
        let start = Math.max(1, data.page - Math.floor(maxButtons / 2));
        let end = Math.min(data.total_pages, start + maxButtons - 1);
        if (end - start + 1 < maxButtons) start = Math.max(1, end - maxButtons + 1);
        for (let p = start; p <= end; p++) {
            pager.appendChild(mkBtn(String(p), p, false, p === data.page));
        }
        pager.appendChild(mkBtn('›', data.page + 1, data.page >= data.total_pages, false));
    }
}

function shiftCalcHistoryMonth(delta) {
    if (_calcHistoryYear === null || _calcHistoryMonth === null) {
        const now = new Date();
        _calcHistoryYear = now.getFullYear();
        _calcHistoryMonth = now.getMonth() + 1;
    }
    let m = _calcHistoryMonth + delta;
    let y = _calcHistoryYear;
    while (m < 1) { m += 12; y -= 1; }
    while (m > 12) { m -= 12; y += 1; }
    _calcHistoryYear = y;
    _calcHistoryMonth = m;
    _calcHistoryPage = 1;
    loadCalcHistory();
}

function goCalcHistoryToday() {
    const now = new Date();
    _calcHistoryYear = now.getFullYear();
    _calcHistoryMonth = now.getMonth() + 1;
    _calcHistoryPage = 1;
    loadCalcHistory();
}

async function deleteCalcRecord(id) {
    if (!confirm('이 기록을 삭제하시겠습니까?')) return;
    try {
        await api(`/api/bean-calc/${id}`, { method: 'DELETE' });
        showToast('삭제 완료');
        await loadCalcHistory();
    } catch (e) { }
}

function escapeHtml(s) {
    return String(s).replace(/[&<>"']/g, c => (
        { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
    ));
}

function loadCalculator() {
    for (const bin of Object.keys(CALC_TARES)) updateCalcSection(bin);
    updateGrandTotal();
    if (_calcHistoryYear === null || _calcHistoryMonth === null) {
        const now = new Date();
        _calcHistoryYear = now.getFullYear();
        _calcHistoryMonth = now.getMonth() + 1;
        _calcHistoryPage = 1;
    }
    loadCalcHistory();
}
