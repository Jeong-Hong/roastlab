// 소비 분석
// ============================================
function initConsumptionMonthSelect() {
    const sel = document.getElementById('consumptionMonth');
    if (sel.options.length > 0) return; // 이미 초기화됨
    const now = new Date();
    for (let i = 0; i < 12; i++) {
        const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
        const y = d.getFullYear();
        const m = d.getMonth() + 1;
        const opt = document.createElement('option');
        opt.value = `${y}-${m}`;
        opt.textContent = `${y}년 ${m}월`;
        sel.appendChild(opt);
    }
}

async function loadConsumptionAnalysis() {
    initConsumptionMonthSelect();
    const sel = document.getElementById('consumptionMonth');
    const [year, month] = sel.value.split('-').map(Number);

    try {
        const data = await api(`/api/consumption-analysis/?year=${year}&month=${month}`);
        const gridEl = document.getElementById('consumptionGrid');
        const emptyEl = document.getElementById('consumptionEmpty');

        if (!data.rows || data.rows.length === 0) {
            gridEl.innerHTML = '';
            emptyEl.style.display = '';
            return;
        }
        emptyEl.style.display = 'none';

        // 전체 날짜 표시
        const displayDates = data.dates;

        // 생두사별 그룹핑
        const groups = {};
        data.rows.forEach(r => {
            const key = r.supplier_name;
            if (!groups[key]) groups[key] = [];
            groups[key].push(r);
        });

        let html = `<table class="data-table" style="font-size:12px;white-space:nowrap">`;
        // 헤더
        html += `<thead><tr><th style="position:sticky;left:0;z-index:2;background:var(--card-bg);min-width:80px">생두사</th>`;
        html += `<th style="position:sticky;left:80px;z-index:2;background:var(--card-bg);min-width:100px">생두명</th>`;
        displayDates.forEach(d => {
            const day = new Date(d).getDate();
            html += `<th style="text-align:right;min-width:50px">${day}일</th>`;
        });
        html += `<th style="text-align:right;min-width:60px;font-weight:700">합계</th></tr></thead>`;

        // 내용
        html += `<tbody>`;
        const supplierNames = Object.keys(groups).sort();
        supplierNames.forEach(supplierName => {
            const beans = groups[supplierName];
            beans.forEach((bean, idx) => {
                html += `<tr>`;
                if (idx === 0) {
                    html += `<td style="position:sticky;left:0;background:var(--card-bg);font-weight:600;vertical-align:top" rowspan="${beans.length}">${supplierName}</td>`;
                }
                html += `<td style="position:sticky;left:80px;background:var(--card-bg)">${bean.green_bean_name}</td>`;
                displayDates.forEach(d => {
                    const val = bean.daily[d];
                    html += `<td style="text-align:right;${val ? 'color:var(--text-primary)' : 'color:var(--text-muted)'}">${val ? formatNumber(val) : '-'}</td>`;
                });
                html += `<td style="text-align:right;font-weight:700;color:var(--primary)">${bean.total > 0 ? formatNumber(bean.total) : '-'}</td>`;
                html += `</tr>`;
            });
        });

        // 일별 합계 행
        html += `<tr style="border-top:2px solid var(--border);font-weight:700">`;
        html += `<td style="position:sticky;left:0;background:var(--card-bg)" colspan="2">합계</td>`;
        displayDates.forEach(d => {
            const val = data.date_totals[d];
            html += `<td style="text-align:right;color:var(--primary)">${val ? formatNumber(val) : '-'}</td>`;
        });
        html += `<td style="text-align:right;color:var(--primary)">${formatNumber(data.grand_total)}</td>`;
        html += `</tr>`;

        // 출고 행
        if (data.shipments && Object.keys(data.shipments).length > 0) {
            const shipTotal = Object.values(data.shipments).reduce((s, v) => s + v, 0);
            html += `<tr style="font-weight:600">`;
            html += `<td style="position:sticky;left:0;background:var(--card-bg);color:var(--gold)" colspan="2">출고</td>`;
            displayDates.forEach(d => {
                const val = data.shipments[d];
                html += `<td style="text-align:right;color:${val ? 'var(--gold)' : 'var(--text-muted)'}">${val ? val.toFixed(1) : '-'}</td>`;
            });
            html += `<td style="text-align:right;color:var(--gold)">${shipTotal.toFixed(1)}</td>`;
            html += `</tr>`;
        }

        html += `</tbody></table>`;

        gridEl.innerHTML = html;
    } catch (e) {
        console.error('소비 분석 로드 에러:', e);
        showToast('소비 분석 데이터 로드 실패', 'error');
    }
}

// ============================================
// 원가 관리
// ============================================
async function exportCostExcel() {
    try {
        showToast('엑셀 생성 중...');
        const res = await fetch('/api/cost-analysis/export', { headers: { 'Authorization': 'Bearer ' + getToken() } });
        if (!res.ok) throw new Error('다운로드 실패');
        const blob = await res.blob();
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        const today = new Date().toISOString().slice(0, 10);
        a.href = url;
        a.download = `원가분석_${today}.xlsx`;
        a.click();
        URL.revokeObjectURL(url);
        showToast('엑셀 다운로드 완료');
    } catch (e) {
        showToast('다운로드 실패', 'error');
    }
}

async function loadCostAnalysis() {
    try {
        const data = await api('/api/cost-analysis/');
        const tbody = document.querySelector('#costTable tbody');
        const empty = document.getElementById('costEmpty');

        if (!data || data.length === 0) {
            tbody.innerHTML = '';
            empty.style.display = 'block';
            return;
        }
        empty.style.display = 'none';

        tbody.innerHTML = data.map(item => {
            const change = item.cost_change;
            const changeColor = change > 0 ? '#ef5350' : change < 0 ? '#42a5f5' : 'var(--text-secondary)';
            const changeIcon = change > 0 ? '▲' : change < 0 ? '▼' : '—';
            const changeSign = change > 0 ? '+' : '';

            return `<tr onclick="openCostHistory(${item.recipe_id}, '${item.blend_name.replace(/'/g, "\\'")}')" style="cursor:pointer" title="클릭하면 원가 변동 이력을 볼 수 있습니다">
                <td>
                    <strong>${item.blend_name}</strong>
                    ${item.roaster_name ? `<span style="color:var(--text-secondary);font-size:12px;margin-left:6px">${item.roaster_name}</span>` : ''}
                </td>
                <td style="text-align:right;color:var(--text-secondary)">${formatNumber(item.previous_cost)}원</td>
                <td style="text-align:right;font-weight:600">${formatNumber(item.current_cost)}원</td>
                <td style="text-align:right;color:${changeColor};font-weight:600">${changeSign}${formatNumber(change)}원</td>
                <td style="text-align:right;color:${changeColor}">${changeSign}${item.change_rate}%</td>
                <td style="text-align:center">
                    <span style="display:inline-block;padding:2px 10px;border-radius:12px;font-size:13px;font-weight:600;
                        background:${change > 0 ? '#ffebee' : change < 0 ? '#e3f2fd' : 'var(--bg-tertiary)'};
                        color:${changeColor}">
                        ${changeIcon} ${change === 0 ? '변동없음' : (change > 0 ? '상승' : '하락')}
                    </span>
                </td>
                <td style="text-align:right;font-weight:600;color:var(--primary)">${formatNumber(item.recommended_price)}원</td>
                <td style="text-align:right;color:${item.profit_rate >= 30 ? '#66bb6a' : '#ff9800'}">${item.profit_rate}%</td>
            </tr>`;
        }).join('');
    } catch (e) {
        console.error('원가 분석 로드 에러:', e);
        showToast('원가 분석 데이터 로드 실패', 'error');
    }
}

// 원가 변동 이력 모달
// 원가 이력 상태
let _costHistData = [];
let _costHistCurrentPage = 0;
const COST_HIST_PAGE_SIZE = 5;

async function openCostHistory(recipeId, blendName) {
    document.getElementById('costHistoryBlendName').textContent = blendName;
    const tbody = document.getElementById('costHistoryBody');
    const empty = document.getElementById('costHistoryEmpty');
    const chartWrap = document.getElementById('costChartWrap');
    const pagination = document.getElementById('costHistoryPagination');
    const beansWrap = document.getElementById('costHistBeans');
    const beanTags = document.getElementById('costHistBeanTags');
    tbody.innerHTML = '<tr><td colspan="3" style="text-align:center;padding:20px">로딩 중...</td></tr>';
    empty.style.display = 'none';
    chartWrap.style.display = 'none';
    pagination.style.display = 'none';
    beansWrap.style.display = 'none';
    openModal('costHistoryModal');

    try {
        const resp = await api(`/api/cost-analysis/history/${recipeId}`);
        const data = resp.history || [];
        const beans = resp.beans || [];

        // Render bean composition tags
        if (beans.length > 0) {
            beansWrap.style.display = 'block';
            beanTags.innerHTML = beans.map(b => {
                const suppliers = (b.supplier_names || []).join(', ');
                return `<span style="display:inline-flex;align-items:center;gap:4px;padding:4px 10px;border-radius:16px;font-size:12px;background:var(--bg-elevated);border:1px solid var(--border)">
                    <span style="color:var(--text-secondary)">${suppliers}</span>
                    <span style="color:var(--text-primary);font-weight:500">${b.bean_name}</span>
                    <span style="color:var(--text-muted)">${b.ratio_pct}%</span>
                </span>`;
            }).join('');
        }

        if (!data || data.length === 0) {
            tbody.innerHTML = '';
            empty.style.display = 'block';
            return;
        }
        empty.style.display = 'none';
        _costHistData = data;
        _costHistCurrentPage = 0;

        // 차트: 최신 6개 (시간순 정렬: 왼→오 = 오래된→최신)
        if (data.length >= 2) {
            chartWrap.style.display = 'block';
            const chartData = data.slice(0, 6).reverse();
            // requestAnimationFrame으로 Canvas 크기 안정화 후 그리기
            requestAnimationFrame(() => drawCostChart(chartData));
        }

        // 테이블 렌더
        renderCostHistPage();
    } catch (e) {
        console.error('원가 이력 조회 에러:', e);
        tbody.innerHTML = '<tr><td colspan="3" style="text-align:center;color:var(--error)">조회 실패</td></tr>';
    }
}

function renderCostHistPage() {
    const data = _costHistData;
    const page = _costHistCurrentPage;
    const start = page * COST_HIST_PAGE_SIZE;
    const end = Math.min(start + COST_HIST_PAGE_SIZE, data.length);
    const pageItems = data.slice(start, end);
    const totalPages = Math.ceil(data.length / COST_HIST_PAGE_SIZE);

    const tbody = document.getElementById('costHistoryBody');
    tbody.innerHTML = pageItems.map((h) => {
        const dt = new Date(h.created_at);
        const dateStr = `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')} ${String(dt.getHours()).padStart(2, '0')}:${String(dt.getMinutes()).padStart(2, '0')}`;

        return `<tr>
            <td style="white-space:nowrap;font-size:13px">${dateStr}</td>
            <td style="text-align:right;font-weight:600">${formatNumber(h.cost_per_kg)}원</td>
            <td style="font-size:13px;color:var(--text-secondary)">${h.reason}</td>
        </tr>`;
    }).join('');

    // 페이지네이션 UI
    const pagination = document.getElementById('costHistoryPagination');
    if (totalPages > 1) {
        pagination.style.display = 'block';
        document.getElementById('costHistPageInfo').textContent = `${page + 1} / ${totalPages}`;
        document.getElementById('costHistPrev').disabled = page === 0;
        document.getElementById('costHistNext').disabled = page >= totalPages - 1;
    } else {
        pagination.style.display = 'none';
    }
}

function costHistPage(dir) {
    const totalPages = Math.ceil(_costHistData.length / COST_HIST_PAGE_SIZE);
    _costHistCurrentPage = Math.max(0, Math.min(_costHistCurrentPage + dir, totalPages - 1));
    renderCostHistPage();
}

// Canvas 선차트 그리기
function drawCostChart(chartData) {
    const canvas = document.getElementById('costHistoryChart');
    const rect = canvas.parentElement.getBoundingClientRect();
    const dpr = window.devicePixelRatio || 1;
    canvas.width = rect.width * dpr;
    canvas.height = 140 * dpr;
    canvas.style.width = rect.width + 'px';
    canvas.style.height = '140px';

    const ctx = canvas.getContext('2d');
    ctx.scale(dpr, dpr);
    const W = rect.width;
    const H = 140;

    // 여백
    const pad = { top: 20, right: 20, bottom: 28, left: 20 };
    const plotW = W - pad.left - pad.right;
    const plotH = H - pad.top - pad.bottom;

    const values = chartData.map(d => d.cost_per_kg);
    const minV = Math.min(...values);
    const maxV = Math.max(...values);
    const range = maxV - minV || 1;
    const margin = range * 0.15;
    const yMin = minV - margin;
    const yMax = maxV + margin;

    // Y축 값 → 좌표
    const yScale = v => pad.top + plotH - ((v - yMin) / (yMax - yMin)) * plotH;
    const xScale = i => pad.left + (chartData.length === 1 ? plotW / 2 : (i / (chartData.length - 1)) * plotW);

    // 배경 그라데이션 영역
    ctx.beginPath();
    chartData.forEach((d, i) => {
        const x = xScale(i), y = yScale(d.cost_per_kg);
        i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y);
    });
    ctx.lineTo(xScale(chartData.length - 1), pad.top + plotH);
    ctx.lineTo(xScale(0), pad.top + plotH);
    ctx.closePath();
    const grad = ctx.createLinearGradient(0, pad.top, 0, pad.top + plotH);
    grad.addColorStop(0, 'rgba(99,102,241,0.25)');
    grad.addColorStop(1, 'rgba(99,102,241,0.02)');
    ctx.fillStyle = grad;
    ctx.fill();

    // 선
    ctx.beginPath();
    chartData.forEach((d, i) => {
        const x = xScale(i), y = yScale(d.cost_per_kg);
        i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y);
    });
    ctx.strokeStyle = '#6366f1';
    ctx.lineWidth = 2.5;
    ctx.lineJoin = 'round';
    ctx.stroke();

    // 점 + 값 라벨
    ctx.font = '11px -apple-system, sans-serif';
    ctx.textAlign = 'center';
    chartData.forEach((d, i) => {
        const x = xScale(i), y = yScale(d.cost_per_kg);

        // 점
        ctx.beginPath();
        ctx.arc(x, y, 4, 0, Math.PI * 2);
        ctx.fillStyle = '#6366f1';
        ctx.fill();
        ctx.beginPath();
        ctx.arc(x, y, 2, 0, Math.PI * 2);
        ctx.fillStyle = '#fff';
        ctx.fill();

        // 값 라벨 (상단)
        ctx.fillStyle = 'rgba(255,255,255,0.85)';
        ctx.fillText(formatNumber(d.cost_per_kg), x, y - 10);
    });

    // X축 날짜 라벨
    ctx.fillStyle = 'rgba(255,255,255,0.5)';
    ctx.font = '10px -apple-system, sans-serif';
    chartData.forEach((d, i) => {
        const dt = new Date(d.created_at);
        const label = `${dt.getMonth() + 1}/${dt.getDate()}`;
        ctx.fillText(label, xScale(i), H - 6);
    });
}


