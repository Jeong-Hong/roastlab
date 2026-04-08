// ============================================
// 로스팅 기록 조회
// ============================================

async function loadRoastingRecords() {
    const container = document.getElementById('rstRecordsTable');
    const empty = document.getElementById('rstRecordsEmpty');

    // 필터
    const dateFrom = document.getElementById('rstRecDateFrom').value || '';
    const dateTo = document.getElementById('rstRecDateTo').value || '';
    const roasterId = document.getElementById('rstRecRoaster').value || '';

    try {
        // 로스터기 드롭다운 채우기
        const roasters = await api('/api/roasters/');
        const roasterSel = document.getElementById('rstRecRoaster');
        const curRoaster = roasterSel.value;
        roasterSel.innerHTML = '<option value="">전체 로스터기</option>' +
            (roasters || []).map(r => `<option value="${r.id}" ${r.id == curRoaster ? 'selected' : ''}>${r.name}</option>`).join('');

        let url = '/api/roasting/sessions?';
        const params = [];
        if (dateFrom) params.push(`date_from=${dateFrom}`);
        if (dateTo) params.push(`date_to=${dateTo}`);
        if (roasterId) params.push(`roaster_id=${roasterId}`);
        url += params.join('&');

        const sessions = await api(url);

        if (!sessions || sessions.length === 0) {
            container.innerHTML = '';
            empty.style.display = 'block';
            return;
        }
        empty.style.display = 'none';

        container.innerHTML = `
            <div class="card" style="padding:0;overflow:visible">
                <table class="data-table" style="margin:0;border-radius:0;width:100%">
                    <thead><tr>
                        <th style="padding:10px 14px">\uB0A0\uC9DC</th>
                        <th style="padding:10px 14px">\uB85C\uC2A4\uD130\uAE30</th>
                        <th style="padding:10px 14px">\uC81C\uD488\uBA85</th>
                        <th style="text-align:center;padding:10px 14px">\uC2DC\uC791\uC2DC\uAC04</th>
                        <th style="text-align:right;padding:10px 14px">\uD22C\uC785\uB7C9</th>
                        <th style="text-align:right;padding:10px 14px">\uD22C\uC785\uC628\uB3C4</th>
                        <th style="text-align:right;padding:10px 14px">\uBC30\uCD9C\uC628\uB3C4</th>
                        <th style="text-align:center;padding:10px 14px">\uAC00\uC5F4\uC2DC\uAC04</th>
                        <th style="text-align:center;padding:10px 14px">\uC0C1\uD0DC</th>
                        <th style="width:60px"></th>
                    </tr></thead>
                    <tbody>${sessions.map(s => {
                        const duration = s.ended_at && s.started_at
                            ? _calcDuration(s.started_at, s.ended_at)
                            : (s.ended_at ? '-' : '<span style="color:#fb923c">\uC9C4\uD589\uC911</span>');
                        const statusBadge = s.is_confirmed
                            ? '<span style="padding:2px 8px;border-radius:12px;font-size:10px;background:rgba(52,211,153,0.15);color:#34d399">\uD655\uC815</span>'
                            : s.ended_at
                                ? '<span style="padding:2px 8px;border-radius:12px;font-size:10px;background:rgba(251,191,36,0.15);color:#fbbf24">\uB300\uAE30</span>'
                                : '<span style="padding:2px 8px;border-radius:12px;font-size:10px;background:rgba(251,146,60,0.15);color:#fb923c">\uC9C4\uD589</span>';
                        const startTime = s.started_at ? new Date(s.started_at).toLocaleTimeString('ko-KR', {hour:'2-digit',minute:'2-digit'}) : '-';
                        return `<tr style="cursor:pointer" onclick="loadRstRecordDetail(${s.id})">
                            <td style="padding:10px 14px;font-weight:500">${s.date}</td>
                            <td style="padding:10px 14px">${s.roaster_name}</td>
                            <td style="padding:10px 14px">${s.recipe_name}</td>
                            <td style="text-align:center;padding:10px 14px;font-family:monospace">${startTime}</td>
                            <td style="text-align:right;padding:10px 14px">${s.in_weight ? s.in_weight + 'kg' : '-'}</td>
                            <td style="text-align:right;padding:10px 14px">${s.input_temp ? s.input_temp + '\u2103' : '-'}</td>
                            <td style="text-align:right;padding:10px 14px">${s.end_temp ? s.end_temp + '\u2103' : '-'}</td>
                            <td style="text-align:center;padding:10px 14px;font-family:monospace">${duration}</td>
                            <td style="text-align:center;padding:10px 14px">${statusBadge}</td>
                            <td style="text-align:center;padding:10px 8px;white-space:nowrap">
                                ${!s.ended_at ? `<button class="btn btn-sm" onclick="event.stopPropagation();rstGoResume(${s.id})" style="font-size:10px;padding:3px 8px;margin-right:4px;color:#fb923c;border-color:#fb923c">\uC774\uC5B4\uD558\uAE30</button>` : ''}
                                <button class="btn-icon" onclick="event.stopPropagation();deleteRstRecord(${s.id})" title="\uC0AD\uC81C" style="color:var(--error);font-size:12px">\u2715</button>
                            </td>
                        </tr>`;
                    }).join('')}</tbody>
                </table>
            </div>`;

    } catch (e) {}
}

function _calcDuration(startStr, endStr) {
    const start = new Date(startStr);
    const end = new Date(endStr);
    const diffSec = Math.floor((end - start) / 1000);
    if (diffSec < 0) return '-';
    const m = Math.floor(diffSec / 60);
    const s = diffSec % 60;
    return `${m}:${String(s).padStart(2, '0')}`;
}

async function loadRstRecordDetail(id) {
    try {
        const s = await api(`/api/roasting/sessions/${id}`);
        const card = document.getElementById('rstRecordDetail');
        const body = document.getElementById('rstRecordDetailBody');

        const duration = s.ended_at && s.started_at ? _calcDuration(s.started_at, s.ended_at) : '-';
        const devTime = s.develop_time != null ? `${Math.floor(s.develop_time / 60)}:${String(s.develop_time % 60).padStart(2, '0')}` : '-';

        // ── 히어로 헤더: 블렌딩명 + 핵심 정보 ──
        const statusBadge = s.is_confirmed
            ? '<span style="padding:3px 10px;border-radius:12px;font-size:11px;font-weight:600;background:rgba(52,211,153,0.15);color:#34d399">\uD655\uC815</span>'
            : s.ended_at
                ? '<span style="padding:3px 10px;border-radius:12px;font-size:11px;font-weight:600;background:rgba(251,191,36,0.15);color:#fbbf24">\uB300\uAE30</span>'
                : '<span style="padding:3px 10px;border-radius:12px;font-size:11px;font-weight:600;background:rgba(251,146,60,0.15);color:#fb923c">\uC9C4\uD589</span>';

        let html = `
            <div style="margin-bottom:20px">
                <div style="display:flex;align-items:center;gap:12px;margin-bottom:6px">
                    <span style="font-size:22px;font-weight:700;color:var(--text-primary);letter-spacing:-0.3px">${s.recipe_name}</span>
                    ${statusBadge}
                </div>
                <div style="display:flex;align-items:center;gap:16px;font-size:12px;color:var(--text-muted)">
                    <span>${s.date}</span>
                    <span style="display:inline-flex;align-items:center;gap:4px">
                        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M20 21v-2a4 4 0 00-4-4H8a4 4 0 00-4 4v2"/><circle cx="12" cy="7" r="4"/></svg>
                        ${s.operator_name}
                    </span>
                    <span>${s.roaster_name}</span>
                </div>
            </div>`;

        // ── \uD575\uC2EC \uC9C0\uD45C \uCE74\uB4DC \uADF8\uB9AC\uB4DC ──
        const metrics = [
            { label: '\uD22C\uC785\uB7C9', value: s.in_weight ? s.in_weight + 'kg' : '-', color: 'var(--gold)' },
            { label: '\uC18C\uC694\uC2DC\uAC04', value: duration, color: '#ef4444' },
            { label: '\uB514\uBCA8\uB86D', value: devTime, color: '#a78bfa' },
        ];
        if (s.input_temp != null) metrics.push({ label: '\uD22C\uC785\uC628\uB3C4', value: s.input_temp + '\u2103', color: '#fb923c' });

        html += `<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(120px,1fr));gap:10px;margin-bottom:20px">
            ${metrics.map(m => `
                <div style="padding:14px 16px;border-radius:var(--radius-md);background:var(--bg-elevated);border:1px solid var(--border);border-top:3px solid ${m.color}">
                    <div style="font-size:10px;text-transform:uppercase;letter-spacing:0.5px;color:var(--text-muted);margin-bottom:6px">${m.label}</div>
                    <div style="font-size:20px;font-weight:700;color:${m.color};font-family:monospace;line-height:1">${m.value}</div>
                </div>
            `).join('')}
        </div>`;

        // ── \uBA38\uC2E0 \uC124\uC815 ──
        const settings = [
            ['\uD22C\uC785\uC628\uB3C4', s.input_temp, '\u2103'], ['\uC2DC\uC791\uD654\uB825', s.start_heat, ''], ['BBP', s.bbp, ''], ['DC', s.dc, ''],
            ['Damper', s.damper, ''], ['Drum', s.drum, 'rpm'], ['Blower', s.blower, '']
        ].filter(([,v]) => v != null);
        if (settings.length > 0) {
            html += `<div style="padding:16px 18px;border-radius:var(--radius-md);background:var(--bg-elevated);border:1px solid var(--border);margin-bottom:16px">
                <div style="font-size:11px;font-weight:600;text-transform:uppercase;letter-spacing:0.8px;color:var(--text-muted);margin-bottom:12px">\uBA38\uC2E0 \uC124\uC815</div>
                <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(90px,1fr));gap:8px">
                    ${settings.map(([k, v, unit]) => `
                        <div style="text-align:center;padding:10px 8px;border-radius:8px;background:var(--bg-base)">
                            <div style="font-size:10px;color:var(--text-muted);margin-bottom:4px">${k}</div>
                            <div style="font-size:16px;font-weight:700;color:var(--text-primary);font-family:monospace">${v}<span style="font-size:10px;font-weight:400;color:var(--text-muted)">${unit}</span></div>
                        </div>
                    `).join('')}
                </div>
            </div>`;
        }

        // ── \uBA54\uBAA8 ──
        if (s.memo) {
            html += `<div style="padding:14px 18px;border-radius:var(--radius-md);border-left:3px solid var(--gold);background:var(--gold-alpha-06);margin-bottom:16px">
                <div style="font-size:13px;color:var(--text-secondary);line-height:1.6;font-style:italic">${s.memo}</div>
            </div>`;
        }

        // ── \uC774\uBCA4\uD2B8 \uD0C0\uC784\uB77C\uC778 ──
        if (s.events && s.events.length > 0) {
            const colors = { TP: '#60a5fa', HEAT_CHANGE: '#fb923c', FIRST_CRACK: '#f472b6', END: '#ef4444' };
            const labels = { TP: 'TP', HEAT_CHANGE: '\uD654\uB825\uBCC0\uACBD', FIRST_CRACK: '1\uCC28\uD06C\uB799', END: '\uC885\uB8CC' };
            html += `<div style="padding:16px 18px;border-radius:var(--radius-md);background:var(--bg-elevated);border:1px solid var(--border);margin-bottom:16px">
                <div style="font-size:11px;font-weight:600;text-transform:uppercase;letter-spacing:0.8px;color:var(--text-muted);margin-bottom:14px">\uC774\uBCA4\uD2B8 \uD0C0\uC784\uB77C\uC778</div>
                <div style="position:relative;display:flex;align-items:flex-start;gap:0;padding-left:0">
                    ${s.events.map((e, i) => {
                        const m = Math.floor(e.elapsed_seconds / 60);
                        const sec = e.elapsed_seconds % 60;
                        const time = `${m}:${String(sec).padStart(2, '0')}`;
                        const color = colors[e.event_type] || 'var(--text-muted)';
                        const extra = e.value != null ? `<div style="font-size:10px;color:var(--text-muted)">\uD654\uB825 ${e.value}</div>` : '';
                        const connector = i < s.events.length - 1
                            ? `<div style="flex:1;height:2px;background:var(--border);margin-top:8px;min-width:16px"></div>`
                            : '';
                        return `<div style="display:flex;align-items:flex-start;flex:1;min-width:0">
                            <div style="display:flex;flex-direction:column;align-items:center;min-width:60px">
                                <div style="width:16px;height:16px;border-radius:50%;background:${color};box-shadow:0 0 0 4px ${color}22;margin-bottom:8px"></div>
                                <div style="font-size:11px;font-weight:700;color:${color};white-space:nowrap">${labels[e.event_type] || e.event_type}</div>
                                <div style="font-size:12px;font-weight:600;color:var(--text-primary);font-family:monospace">${time}</div>
                                ${e.temp != null ? `<div style="font-size:11px;color:var(--text-secondary)">${e.temp}\u2103</div>` : ''}
                                ${extra}
                            </div>
                            ${connector}
                        </div>`;
                    }).join('')}
                </div>
            </div>`;
        }

        // ── \uC628\uB3C4 \uB85C\uADF8 ──
        if (s.logs && s.logs.length > 0) {
            html += `<div style="padding:16px 18px;border-radius:var(--radius-md);background:var(--bg-elevated);border:1px solid var(--border)">
                <div style="font-size:11px;font-weight:600;text-transform:uppercase;letter-spacing:0.8px;color:var(--text-muted);margin-bottom:12px">\uC628\uB3C4 \uB85C\uADF8</div>
                <div style="overflow-x:auto">
                    <table style="width:100%;border-collapse:collapse;font-size:12px">
                        <thead><tr>
                            <th style="text-align:center;padding:8px 10px;font-size:10px;text-transform:uppercase;letter-spacing:0.5px;color:var(--text-muted);border-bottom:2px solid var(--border)">\uC2DC\uAC04</th>
                            <th style="text-align:center;padding:8px 10px;font-size:10px;text-transform:uppercase;letter-spacing:0.5px;color:var(--text-muted);border-bottom:2px solid var(--border)">\uC628\uB3C4(\u2103)</th>
                            <th style="text-align:center;padding:8px 10px;font-size:10px;text-transform:uppercase;letter-spacing:0.5px;color:var(--text-muted);border-bottom:2px solid var(--border)">RoR</th>
                        </tr></thead>
                        <tbody>${s.logs.map((l, i) => {
                            const m = Math.floor(l.elapsed_seconds / 60);
                            const sec = l.elapsed_seconds % 60;
                            const bg = i % 2 === 0 ? 'transparent' : 'var(--bg-base)';
                            return `<tr style="background:${bg}">
                                <td style="text-align:center;padding:7px 10px;font-family:monospace;color:var(--text-secondary)">${m}:${String(sec).padStart(2, '0')}</td>
                                <td style="text-align:center;padding:7px 10px;font-weight:700;color:#fb923c;font-family:monospace">${l.temp != null ? l.temp : '-'}</td>
                                <td style="text-align:center;padding:7px 10px;font-weight:600;color:#34d399;font-family:monospace">${l.ror != null ? l.ror : '-'}</td>
                            </tr>`;
                        }).join('')}</tbody>
                    </table>
                </div>
            </div>`;
        }

        body.innerHTML = html;
        card.style.display = '';
        card.scrollIntoView({ behavior: 'smooth', block: 'start' });
    } catch (e) {}
}

async function deleteRstRecord(id) {
    if (!confirm('\uC774 \uB85C\uC2A4\uD305 \uAE30\uB85D\uC744 \uC0AD\uC81C\uD558\uC2DC\uACA0\uC2B5\uB2C8\uAE4C?')) return;
    try {
        await api(`/api/roasting/sessions/${id}`, { method: 'DELETE' });
        showToast('\uC0AD\uC81C \uC644\uB8CC');
        document.getElementById('rstRecordDetail').style.display = 'none';
        loadRoastingRecords();
    } catch (e) {}
}

async function rstResetData() {
    if (!confirm('\uB85C\uC2A4\uD305 \uB370\uC774\uD130\uB97C \uBAA8\uB450 \uCD08\uAE30\uD654\uD558\uC2DC\uACA0\uC2B5\uB2C8\uAE4C?\n\uAE30\uC874 \uC0DD\uC0B0/\uC7AC\uACE0 \uB370\uC774\uD130\uB294 \uC601\uD5A5\uC744 \uBC1B\uC9C0 \uC54A\uC2B5\uB2C8\uB2E4.')) return;
    if (!confirm('\uC815\uB9D0 \uCD08\uAE30\uD654\uD558\uC2DC\uACA0\uC2B5\uB2C8\uAE4C? \uC774 \uC791\uC5C5\uC740 \uB418\uB3CC\uB9B4 \uC218 \uC5C6\uC2B5\uB2C8\uB2E4.')) return;
    try {
        await api('/api/roasting/reset', { method: 'DELETE' });
        showToast('\uB85C\uC2A4\uD305 \uB370\uC774\uD130 \uCD08\uAE30\uD654 \uC644\uB8CC');
        document.getElementById('rstRecordDetail').style.display = 'none';
        loadRoastingRecords();
    } catch (e) {}
}

function rstGoResume(sessionId) {
    // 로스팅 탭으로 이동 후 세션 재개
    switchTab('roasting');
    setTimeout(() => rstResumeSession(sessionId), 300);
}

function rstResetFilters() {
    document.getElementById('rstRecDateFrom').value = '';
    document.getElementById('rstRecDateTo').value = '';
    document.getElementById('rstRecRoaster').value = '';
    loadRoastingRecords();
}
