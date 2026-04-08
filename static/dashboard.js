// ============================================
// 대시보드
// ============================================
// ── 전광판 (커피지수 / 환율) ──
async function loadTicker() {
    try {
        const data = await api('/api/dashboard/ticker');
        const el = document.getElementById('tickerContent');
        const clone = document.getElementById('tickerContentClone');
        if (!el) return;

        const items = [];

        if (data.coffee) {
            const c = data.coffee;
            const arrow = c.change >= 0 ? '▲' : '▼';
            const cls = c.change > 0 ? 'up' : c.change < 0 ? 'down' : 'flat';
            items.push(`
                <span class="ticker-item">
                    <span class="ticker-label">☕ 커피 선물 (KC)</span>
                    <span class="ticker-price">${c.price.toFixed(2)} ¢/lb</span>
                    <span class="ticker-change ${cls}">${arrow} ${Math.abs(c.change).toFixed(2)} (${c.change_pct >= 0 ? '+' : ''}${c.change_pct}%)</span>
                </span>
            `);
        }

        if (data.usdkrw) {
            const u = data.usdkrw;
            const arrow = u.change >= 0 ? '▲' : '▼';
            const cls = u.change > 0 ? 'up' : u.change < 0 ? 'down' : 'flat';
            items.push(`
                <span class="ticker-item">
                    <span class="ticker-label">💱 USD/KRW</span>
                    <span class="ticker-price">${u.price.toFixed(2)} 원</span>
                    <span class="ticker-change ${cls}">${arrow} ${Math.abs(u.change).toFixed(2)} (${u.change_pct >= 0 ? '+' : ''}${u.change_pct}%)</span>
                </span>
            `);
        }

        if (data.updated_at) {
            items.push(`
                <span class="ticker-item" style="font-size:11px;color:var(--text-muted)">
                    갱신 ${data.updated_at}
                </span>
            `);
        }

        if (items.length === 0) {
            el.innerHTML = '<span class="ticker-loading">시세 정보를 가져올 수 없습니다</span>';
            clone.innerHTML = '';
            return;
        }

        const html = items.join('<span class="ticker-divider"></span>');
        el.innerHTML = html;
        clone.innerHTML = html;
    } catch (e) {
        const el = document.getElementById('tickerContent');
        if (el) el.innerHTML = '<span class="ticker-loading">시세 정보를 가져올 수 없습니다</span>';
    }
}

async function loadDashboard() {
    loadTicker();  // 전광판 비동기 로드
    try {
        const data = await api('/api/dashboard/');
        const s = data.stats || {};

        // 상단 카드
        document.getElementById('stat-monthly-production').textContent = `${formatNumber(s.monthly_production_kg || 0)} kg`;
        document.getElementById('stat-monthly-shipment').textContent = `${(s.monthly_shipment_kg || 0).toFixed(1)} kg`;

        const yieldEl = document.getElementById('stat-monthly-yield');
        const yieldVal = s.monthly_yield || 0;
        yieldEl.textContent = `${yieldVal}%`;
        yieldEl.style.color = yieldVal >= 80 ? '#4ecdc4' : '#ff6b6b';

        document.getElementById('stat-recipe-count').textContent = formatNumber(s.active_recipe_count || 0);

        // ── 전월 대비 증감 표시 ──
        renderStatChange('stat-change-production', s.change_production_pct, s.prev_production_kg, 'kg', true);
        renderStatChange('stat-change-shipment', s.change_shipment_pct, s.prev_shipment_kg, 'kg', true);
        renderStatChange('stat-change-yield', s.change_yield_pct, s.prev_yield, '%', true);

        // 최근 활동
        const activities = data.recent_activities || [];
        const actEl = document.getElementById('recentActivity');
        if (activities.length > 0) {
            actEl.innerHTML = activities.map(a => `
                <div class="activity-item">
                    <div class="activity-dot ${a.type || 'production'}"></div>
                    <span class="activity-text">${a.description || ''}</span>
                    <span class="activity-time">${a.time || ''}</span>
                </div>
            `).join('');
        } else {
            actEl.innerHTML = '<div class="empty-state">최근 활동이 없습니다</div>';
        }

        // 재고 알림
        const alerts = data.stock_alerts || [];
        const alertEl = document.getElementById('stockAlerts');
        if (alerts.length > 0) {
            const statusColor = { danger: '#ff6b6b', warning: '#ffd93d', safe: '#4ecdc4', no_data: '#888' };
            const statusDot = { danger: '●', warning: '●', safe: '●', no_data: '○' };
            alertEl.innerHTML = `
                <div style="max-height:300px;overflow-y:auto;padding:4px 12px 4px 4px">
                ${alerts.map(a => `
                    <div style="display:flex;align-items:center;justify-content:space-between;padding:12px 0;border-bottom:1px solid var(--border-light)">
                        <div style="display:flex;align-items:center;gap:10px;min-width:0;flex:1">
                            <span style="color:${statusColor[a.status]};font-size:10px;flex-shrink:0">${statusDot[a.status]}</span>
                            <div style="min-width:0">
                                <div style="font-size:13px;font-weight:500;color:var(--text-primary);white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${a.bean_name}</div>
                                <div style="font-size:11px;color:var(--text-muted);margin-top:2px">${a.supplier_name} · ${a.current_stock_kg}kg · ${a.daily_avg_kg}kg/일${a.inherited ? ' <span style="color:#c8a96e;font-size:10px">(추정)</span>' : ''}</div>
                            </div>
                        </div>
                        <div style="text-align:right;min-width:70px;flex-shrink:0;margin-left:8px">
                            <div style="font-size:${a.status === 'no_data' ? '12' : '15'}px;font-weight:${a.status === 'no_data' ? '500' : '700'};color:${statusColor[a.status]}">${a.status === 'no_data' ? '데이터 수집 중' : (a.days_remaining != null ? a.days_remaining + '영업일' : '-')}</div>
                            ${a.depletion_date ? `<div style="font-size:13px;font-weight:500;color:${statusColor[a.status]}">${(() => { const p = a.depletion_date.split('-'); const dayNames = ['일','월','화','수','목','금','토']; const dow = dayNames[new Date(a.depletion_date).getDay()]; return parseInt(p[1]) + '/' + parseInt(p[2]) + '(' + dow + ') 소진'; })()}</div>` : ''}
                        </div>
                    </div>
                `).join('')}
                </div>`;
        } else {
            alertEl.innerHTML = '<div class="empty-state">등록된 생두가 없습니다</div>';
        }

        // 월간 생두 소비량
        const consumption = data.monthly_consumption || [];
        const consEl = document.getElementById('monthlyConsumption');
        if (consumption.length > 0) {
            const maxKg = Math.max(...consumption.map(c => c.total_kg), 1);
            consEl.innerHTML = `
                <div style="max-height:300px;overflow-y:auto;padding:4px 12px 4px 4px">
                ${consumption.map(c => `
                    <div style="padding:12px 0;border-bottom:1px solid var(--border-light)">
                        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px">
                            <div style="min-width:0;flex:1;overflow:hidden">
                                <span style="font-size:13px;font-weight:500;color:var(--text-primary)">${c.bean_name}</span>
                                <span style="font-size:11px;color:var(--text-muted);margin-left:6px">${c.supplier_name}</span>
                            </div>
                            <span style="font-size:14px;font-weight:600;color:var(--gold);flex-shrink:0;margin-left:8px">${c.total_kg.toFixed(1)} kg</span>
                        </div>
                        <div style="height:6px;background:var(--bg-hover);border-radius:3px;overflow:hidden">
                            <div style="height:100%;width:${(c.total_kg / maxKg) * 100}%;background:var(--gold);border-radius:3px;transition:width 0.5s ease"></div>
                        </div>
                    </div>
                `).join('')}
                </div>`;
        } else {
            consEl.innerHTML = '<div class="empty-state">이번 달 소비 데이터가 없습니다</div>';
        }

        // ── 요일별 생산 패턴 차트 ──
        renderWeekdayPattern(data.weekday_pattern || []);

        // ── 블렌딩별 생산 추이 차트 ──
        renderRecipeTrend(data.recipe_trend || {});

        // ── To-Do 리스트 로드 ──
        loadTodos();

    } catch (e) { /* 에러는 api()에서 토스트로 표시함 */ }
}

// 재고 알림 도움말 토글
function toggleStockAlertHelp(e) {
    e.stopPropagation();
    const popup = document.getElementById('stockAlertHelp');
    const isActive = popup.classList.contains('active');
    popup.classList.toggle('active');
    if (!isActive) {
        // 바깥 클릭 시 닫기
        setTimeout(() => {
            document.addEventListener('click', function closeHelp(ev) {
                if (!popup.contains(ev.target)) {
                    popup.classList.remove('active');
                    document.removeEventListener('click', closeHelp);
                }
            });
        }, 0);
    }
}

// 전월 대비 증감 표시 렌더링
function renderStatChange(elementId, changePct, prevValue, unit, upIsGood = true) {
    const el = document.getElementById(elementId);
    if (!el) return;

    if (changePct === null || changePct === undefined) {
        el.className = 'stat-change neutral';
        el.textContent = '전월 데이터 없음';
        return;
    }

    const isUp = changePct > 0;
    const isDown = changePct < 0;
    const arrow = isUp ? '▲' : isDown ? '▼' : '―';
    const cls = isUp ? (upIsGood ? 'up' : 'down') : isDown ? (upIsGood ? 'down' : 'up') : 'neutral';

    el.className = `stat-change ${cls}`;
    el.innerHTML = `${arrow} ${Math.abs(changePct)}% <span style="font-weight:400;color:var(--text-muted);font-size:11px">전월 ${formatNumber(prevValue)}${unit}</span>`;
}

// 요일별 생산·출고 패턴 듀얼 바 차트 렌더링
function renderWeekdayPattern(pattern) {
    const el = document.getElementById('weekdayPattern');
    if (!el) return;

    if (!pattern.length || pattern.every(p => p.avg_kg === 0 && (p.avg_ship_kg || 0) === 0)) {
        el.innerHTML = '<div class="empty-state">생산 데이터가 없습니다</div>';
        return;
    }

    // 생산·출고 중 최대값으로 스케일 통일
    const maxKg = Math.max(
        ...pattern.map(p => p.avg_kg),
        ...pattern.map(p => p.avg_ship_kg || 0),
        1
    );
    const todayWeekday = new Date().getDay();
    // Mon-Fri only (0-4), weekend returns -1 (no highlight)
    const todayIdx = (todayWeekday >= 1 && todayWeekday <= 5) ? todayWeekday - 1 : -1;

    el.innerHTML = `
        <div class="weekday-chart">
            ${pattern.map((p, i) => {
        const prodPct = maxKg > 0 ? (p.avg_kg / maxKg * 100) : 0;
        const shipPct = maxKg > 0 ? ((p.avg_ship_kg || 0) / maxKg * 100) : 0;
        const isToday = i === todayIdx;
        const net = (p.avg_kg - (p.avg_ship_kg || 0)).toFixed(0);
        const netSign = net > 0 ? '+' : '';
        const batches = p.avg_batches || 0;
        const totalBatches = p.total_batches || 0;
        const tooltip = `${p.day}요일 (최근 90일)\n─────────\n생산: 평균 ${p.avg_kg}kg (${p.production_days}일간 총 ${p.total_kg}kg)\n출고: 평균 ${p.avg_ship_kg || 0}kg (${p.ship_days || 0}일간 총 ${(p.total_ship_kg || 0)}kg)\n순생산: ${netSign}${net}kg/일\n배치: 평균 ${batches}회 (총 ${totalBatches}배치)`;
        return `
                    <div class="weekday-bar-wrapper">
                        <div class="weekday-dual-values">
                            ${p.avg_kg > 0 ? `<span class="weekday-val-prod">${p.avg_kg.toFixed(0)}</span>` : '<span></span>'}
                            ${(p.avg_ship_kg || 0) > 0 ? `<span class="weekday-val-ship">${(p.avg_ship_kg).toFixed(0)}</span>` : '<span></span>'}
                        </div>
                        <div class="weekday-dual-bars" title="${tooltip}">
                            <div class="weekday-bar-prod" style="height:${Math.max(prodPct, 2)}%;${isToday ? 'box-shadow:0 0 8px rgba(200,169,110,0.5);' : ''}"></div>
                            <div class="weekday-bar-ship" style="height:${Math.max(shipPct, 2)}%;${isToday ? 'box-shadow:0 0 8px rgba(96,165,250,0.4);' : ''}"></div>
                        </div>
                        <span class="weekday-bar-label ${isToday ? 'active-day' : ''}">${p.day}</span>
                        ${batches > 0 ? `<span class="weekday-batch-label">${batches}배치</span>` : '<span class="weekday-batch-label"></span>'}
                    </div>`;
    }).join('')}
        </div>
        <div class="weekday-chart-footer">
            <div class="weekday-legend">
                <span class="weekday-legend-item"><span class="weekday-legend-dot" style="background:linear-gradient(to top,#c8a96e,#d4bb85)"></span>생산</span>
                <span class="weekday-legend-item"><span class="weekday-legend-dot" style="background:linear-gradient(to top,#60a5fa,#93c5fd)"></span>출고</span>
            </div>
            <span class="weekday-chart-hint">평균 (kg/일) · 바에 마우스를 올려 상세 확인</span>
        </div>`;
}

// 블렌딩별 생산 추이 테이블 차트 렌더링
function renderRecipeTrend(trend) {
    const el = document.getElementById('recipeTrend');
    if (!el) return;

    const months = trend.months || [];
    const series = trend.series || [];

    if (!series.length || !months.length) {
        el.innerHTML = '<div class="empty-state">생산 추이 데이터가 없습니다</div>';
        return;
    }

    // 색상 팔레트
    const colors = [
        '#c8a96e', '#60a5fa', '#4ade80', '#f87171', '#a78bfa',
        '#fb923c', '#2dd4bf', '#f472b6', '#facc15', '#818cf8',
    ];

    // 전체 최대값 (바 너비 계산용)
    const allValues = series.flatMap(s => s.data);
    const maxVal = Math.max(...allValues, 1);

    // 범례
    let html = '<div class="trend-chart">';
    html += '<div class="trend-legend">';
    series.forEach((s, i) => {
        html += `<div class="trend-legend-item">
            <span class="trend-legend-dot" style="background:${colors[i % colors.length]}"></span>
            ${s.name}
        </div>`;
    });
    html += '</div>';

    // 테이블 형태 차트
    html += '<div style="max-height:320px;overflow-y:auto">';
    html += '<table class="trend-table"><thead><tr>';
    html += '<th>블렌딩</th>';
    months.forEach(m => { html += `<th>${m}</th>`; });
    html += '<th>합계</th></tr></thead><tbody>';

    series.forEach((s, i) => {
        const color = colors[i % colors.length];
        const total = s.data.reduce((sum, v) => sum + v, 0);
        const batches = s.batches || [];
        const totalBatches = batches.reduce((sum, v) => sum + v, 0);
        html += '<tr>';
        html += `<td><span style="display:inline-block;width:8px;height:8px;border-radius:50%;background:${color};margin-right:6px;vertical-align:middle"></span>${s.name}</td>`;
        s.data.forEach((v, mi) => {
            const widthPct = maxVal > 0 ? (v / maxVal * 100) : 0;
            const batchCount = batches[mi] || 0;
            html += `<td class="trend-bar-cell">
                <div class="trend-bar-container">
                    <div class="trend-bar" style="width:${Math.max(widthPct, 0)}%;background:${color};opacity:0.7"></div>
                    ${v > 0 ? `<span class="trend-bar-value">${v.toFixed(0)}<span style="font-size:9px;color:var(--text-muted);margin-left:2px">(${batchCount})</span></span>` : ''}
                </div>
            </td>`;
        });
        html += `<td style="font-weight:600;color:${color}">${formatNumber(total.toFixed(0))} <span style="font-size:11px;font-weight:500">kg</span><div style="font-size:10px;color:var(--text-muted);font-weight:400;margin-top:2px">${totalBatches}배치</div></td>`;
        html += '</tr>';
    });

    html += '</tbody></table></div></div>';
    el.innerHTML = html;
}

// ─── 전체 활동 이력 모달 ───
let _activityCurrentPage = 1;
let _activityCurrentType = 'all';

async function openActivityModal() {
    document.getElementById('activityOverlay').classList.add('active');
    document.getElementById('activityModal').classList.add('active');
    document.querySelectorAll('.activity-filter-btn').forEach(b => {
        b.classList.toggle('active', b.dataset.filter === 'all');
    });
    _activityCurrentPage = 1;
    _activityCurrentType = 'all';
    await loadActivityModal('all', 1);
}

function closeActivityModal() {
    document.getElementById('activityOverlay').classList.remove('active');
    document.getElementById('activityModal').classList.remove('active');
}

async function filterActivities(type) {
    document.querySelectorAll('.activity-filter-btn').forEach(b => {
        b.classList.toggle('active', b.dataset.filter === type);
    });
    _activityCurrentType = type;
    _activityCurrentPage = 1;
    await loadActivityModal(type, 1);
}

async function goActivityPage(page) {
    _activityCurrentPage = page;
    await loadActivityModal(_activityCurrentType, page);
}

async function loadActivityModal(type, page = 1) {
    const el = document.getElementById('activityModalContent');
    el.innerHTML = '<div class="empty-state">불러오는 중...</div>';

    try {
        const data = await api(`/api/dashboard/activities?type=${type}&page=${page}&per_page=30`);
        const items = data.items || [];

        if (!items.length) {
            el.innerHTML = '<div class="empty-state">활동 이력이 없습니다</div>';
            return;
        }

        // Group by date
        const grouped = {};
        items.forEach(a => {
            const dateKey = a.date || a.time?.substring(0, 5) || '기타';
            if (!grouped[dateKey]) grouped[dateKey] = [];
            grouped[dateKey].push(a);
        });

        const typeLabel = { production: '생산', stock_in: '입고' };
        const typeColor = { production: '#4ecdc4', stock_in: '#c8a96e' };

        let html = '';
        for (const [dateKey, dateItems] of Object.entries(grouped)) {
            html += `<div style="margin-bottom:16px">
                <div style="font-size:12px;font-weight:600;color:var(--gold);margin-bottom:8px;padding-bottom:4px;border-bottom:1px solid var(--border-light)">${dateKey}</div>`;
            dateItems.forEach(a => {
                html += `
                <div style="display:flex;align-items:center;gap:10px;padding:8px 0;border-bottom:1px solid var(--border-light)">
                    <span style="font-size:10px;color:${typeColor[a.type] || '#999'};flex-shrink:0">●</span>
                    <span style="display:inline-block;font-size:11px;padding:2px 8px;border-radius:4px;background:${a.type === 'production' ? 'rgba(78,205,196,0.15)' : 'rgba(200,169,110,0.15)'};color:${typeColor[a.type]};flex-shrink:0">${typeLabel[a.type] || a.type}</span>
                    <span style="font-size:13px;color:var(--text-primary);flex:1">${a.description}</span>
                    <span style="font-size:11px;color:var(--text-muted);flex-shrink:0">${a.time || ''}</span>
                </div>`;
            });
            html += '</div>';
        }

        // Pagination controls
        const totalPages = data.total_pages || 1;
        const currentPage = data.page || 1;
        const total = data.total || 0;

        if (totalPages > 1) {
            html += `<div style="display:flex;align-items:center;justify-content:center;gap:8px;padding:16px 0;border-top:1px solid var(--border)">
                <button onclick="goActivityPage(${currentPage - 1})" ${currentPage <= 1 ? 'disabled' : ''}
                    style="padding:6px 12px;border-radius:6px;border:1px solid var(--border);background:var(--bg-input);color:var(--text-primary);cursor:${currentPage <= 1 ? 'not-allowed' : 'pointer'};opacity:${currentPage <= 1 ? '0.4' : '1'};font-size:13px">
                    ← 이전
                </button>
                <span style="font-size:13px;color:var(--text-muted)">${currentPage} / ${totalPages} <span style="font-size:11px">(총 ${total}건)</span></span>
                <button onclick="goActivityPage(${currentPage + 1})" ${currentPage >= totalPages ? 'disabled' : ''}
                    style="padding:6px 12px;border-radius:6px;border:1px solid var(--border);background:var(--bg-input);color:var(--text-primary);cursor:${currentPage >= totalPages ? 'not-allowed' : 'pointer'};opacity:${currentPage >= totalPages ? '0.4' : '1'};font-size:13px">
                    다음 →
                </button>
            </div>`;
        } else {
            html += `<div style="text-align:center;padding:12px 0;font-size:12px;color:var(--text-muted)">총 ${total}건</div>`;
        }

        el.innerHTML = html;
    } catch (e) { el.innerHTML = '<div class="empty-state">로드 실패</div>'; }
}
