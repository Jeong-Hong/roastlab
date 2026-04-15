// ============================================
// 로스팅 기록 조회
// ============================================

let rstRecPage = 1;
let rstRecInitialized = false;

function _rstTodayLocal() {
    const d = new Date();
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
}

async function loadRoastingRecords(page) {
    if (page !== undefined) rstRecPage = page;
    if (page === undefined && arguments.length === 0) rstRecPage = 1;

    // 최초 진입 시 기본 필터를 '오늘'로 설정
    if (!rstRecInitialized) {
        const today = _rstTodayLocal();
        document.getElementById('rstRecDateFrom').value = today;
        document.getElementById('rstRecDateTo').value = today;
        rstRecInitialized = true;
    }

    const container = document.getElementById('rstRecordsTable');
    const empty = document.getElementById('rstRecordsEmpty');

    // 필터
    const dateFrom = document.getElementById('rstRecDateFrom').value || '';
    const dateTo = document.getElementById('rstRecDateTo').value || '';
    const roasterId = document.getElementById('rstRecRoaster').value || '';

    try {
        // 로스터기 버튼 채우기 (g60 → p25 → l12 → stronghold 순)
        const roasters = await api('/api/roasters/');
        const roasterHidden = document.getElementById('rstRecRoaster');
        const curRoaster = roasterHidden.value;
        const roasterBtns = document.getElementById('rstRecRoasterBtns');
        const orderKeys = ['g60', 'p25', 'l12', 'stronghold'];
        const keyOf = name => {
            const n = (name || '').toLowerCase().replace(/\s+/g, '');
            const idx = orderKeys.findIndex(k => n.includes(k));
            return idx < 0 ? 999 : idx;
        };
        const sortedRoasters = (roasters || []).slice().sort((a, b) => keyOf(a.name) - keyOf(b.name));
        roasterBtns.innerHTML = sortedRoasters.map(r => {
            const active = String(r.id) === String(curRoaster);
            const style = active
                ? 'padding:6px 14px;border-radius:6px;border:1px solid var(--gold);background:var(--gold);color:#1a1a1a;font-size:13px;font-weight:600;cursor:pointer'
                : 'padding:6px 14px;border-radius:6px;border:1px solid var(--border);background:var(--bg-input);color:var(--text-primary);font-size:13px;cursor:pointer';
            return `<button type="button" onclick="rstRecToggleRoaster('${r.id}')" style="${style}">${r.name}</button>`;
        }).join('');

        const offset = (rstRecPage - 1) * PAGE_SIZE;
        let url = `/api/roasting/sessions?limit=${PAGE_SIZE}&offset=${offset}`;
        if (dateFrom) url += `&date_from=${dateFrom}`;
        if (dateTo) url += `&date_to=${dateTo}`;
        if (roasterId) url += `&roaster_id=${roasterId}`;

        const result = await api(url);
        const sessions = result.items || [];
        const total = result.total || 0;

        if (sessions.length === 0) {
            container.innerHTML = '';
            const today = _rstTodayLocal();
            if (dateFrom === today && dateTo === today && !roasterId) {
                empty.innerHTML = '오늘의 로스팅 기록이 없습니다.<br><span style="font-size:12px;color:var(--text-muted)">과거 기록을 보려면 날짜 필터를 조정하거나 <button class="btn btn-sm" style="margin-left:4px" onclick="rstRecShowAll()">전체 보기</button></span>';
            } else if (dateFrom || dateTo || roasterId) {
                empty.innerHTML = '해당 조건의 로스팅 기록이 없습니다.<br><span style="font-size:12px;color:var(--text-muted)">필터를 조정해 보세요</span>';
            } else {
                empty.textContent = '로스팅 기록이 없습니다';
            }
            empty.style.display = 'block';
            renderPagination('rstRecPagination', total, rstRecPage, loadRoastingRecords);
            return;
        }
        empty.style.display = 'none';

        // 서버에서 이미 "날짜 내림차순 + 같은 날 내 배치 오름차순"으로 정렬되어 옴
        const sorted = sessions;

        container.innerHTML = `
            <div class="card" style="padding:0;overflow:visible">
                <table class="data-table" style="margin:0;border-radius:0;width:100%">
                    <thead><tr>
                        <th style="padding:10px 14px">\uB0A0\uC9DC</th>
                        <th style="text-align:center;padding:10px 14px">\uBC30\uCE58</th>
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
                    <tbody>${sorted.map(s => {
                        const batchNum = s.batch_number != null ? s.batch_number : '-';
                        // 가열시간: 종료 버튼이 찍힌 END 이벤트의 elapsed_seconds를 그대로 사용.
                        // (사용자가 종료 시점에 타이머에서 본 값과 정확히 일치)
                        // END 이벤트가 없는 레거시 레코드는 (ended_at-started_at)+offset로 폴백.
                        let duration;
                        if (s.end_elapsed_seconds != null) {
                            duration = _fmtSeconds(s.end_elapsed_seconds);
                        } else if (s.ended_at && s.started_at) {
                            duration = _calcDuration(s.started_at, s.ended_at, s.timer_offset_seconds || 0);
                        } else {
                            duration = s.ended_at ? '-' : '<span style="color:#fb923c">\uC9C4\uD589\uC911</span>';
                        }
                        const statusBadge = s.is_confirmed
                            ? '<span style="padding:2px 8px;border-radius:12px;font-size:10px;background:rgba(52,211,153,0.15);color:#34d399">\uD655\uC815</span>'
                            : s.ended_at
                                ? '<span style="padding:2px 8px;border-radius:12px;font-size:10px;background:rgba(251,191,36,0.15);color:#fbbf24">\uB300\uAE30</span>'
                                : '<span style="padding:2px 8px;border-radius:12px;font-size:10px;background:rgba(251,146,60,0.15);color:#fb923c">\uC9C4\uD589</span>';
                        const startTime = s.started_at ? (() => {
                            const d = new Date(s.started_at);
                            const h = d.getHours();
                            const mm = String(d.getMinutes()).padStart(2, '0');
                            return `${h < 12 ? '오전' : '오후'} ${String(h).padStart(2, '0')}:${mm}`;
                        })() : '-';
                        return `<tr id="rstRow_${s.id}" style="cursor:pointer" onclick="loadRstRecordDetail(${s.id})">
                            <td style="padding:10px 14px;font-weight:500">${s.date}</td>
                            <td style="text-align:center;padding:10px 14px;font-weight:700;color:var(--text-secondary)">#${batchNum}</td>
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

        renderPagination('rstRecPagination', total, rstRecPage, loadRoastingRecords);
    } catch (e) {}
}

function _calcDuration(startStr, endStr, offsetSec = 0) {
    // 타이머 오프셋은 started_at/ended_at에 반영되지 않으므로
    // 사용자가 로스팅 중 타이머에서 본 시간과 일치시키려면 offsetSec을 더해야 한다.
    const start = new Date(startStr);
    const end = new Date(endStr);
    const diffSec = Math.floor((end - start) / 1000) + (offsetSec || 0);
    if (diffSec < 0) return '-';
    const m = Math.floor(diffSec / 60);
    const s = diffSec % 60;
    return `${m}:${String(s).padStart(2, '0')}`;
}

function _fmtSeconds(totalSec) {
    if (totalSec == null || totalSec < 0) return '-';
    const m = Math.floor(totalSec / 60);
    const s = Math.floor(totalSec % 60);
    return `${m}:${String(s).padStart(2, '0')}`;
}

async function loadRstRecordDetail(id) {
    // 선택 행 하이라이트
    document.querySelectorAll('#rstRecordsTable tr[id^="rstRow_"]').forEach(tr => {
        tr.style.background = '';
        tr.style.boxShadow = '';
    });
    const activeRow = document.getElementById(`rstRow_${id}`);
    if (activeRow) {
        activeRow.style.background = 'rgba(251,146,60,0.10)';
        activeRow.style.boxShadow = 'inset 3px 0 0 #fb923c';
    }

    try {
        const s = await api(`/api/roasting/sessions/${id}`);
        const card = document.getElementById('rstRecordDetail');
        const body = document.getElementById('rstRecordDetailBody');

        // 소요시간: END 이벤트의 elapsed_seconds가 있으면 그 값을 직접 사용
        // (사용자가 타이머에서 본 값과 가장 정확히 일치, 오프셋 포함).
        // 없으면 (ended_at - started_at) + timer_offset_seconds로 폴백.
        let duration = '-';
        if (s.ended_at && s.started_at) {
            const endEvt = (s.events || []).find(e => e.event_type === 'END');
            if (endEvt && endEvt.elapsed_seconds != null) {
                duration = _fmtSeconds(endEvt.elapsed_seconds);
            } else {
                duration = _calcDuration(s.started_at, s.ended_at, s.timer_offset_seconds || 0);
            }
        }
        let devTime = '-';
        if (s.develop_time != null) {
            const dm = Math.floor(s.develop_time / 60);
            const ds = s.develop_time % 60;
            const timeStr = `${dm}:${String(ds).padStart(2, '0')}`;
            // DTR = develop_time / 로스팅 경과 초. END 이벤트의 elapsed_seconds를 사용해야
            // 타이머 오프셋/보정이 있는 배치에서도 분자(develop_time)와 단위가 일치함.
            let dtrStr = '';
            const endEvent = (s.events || []).find(e => e.event_type === 'END');
            if (endEvent && endEvent.elapsed_seconds > 0) {
                const dtr = (s.develop_time / endEvent.elapsed_seconds * 100).toFixed(1);
                dtrStr = `<span style="font-size:15px;font-weight:700;color:var(--text-primary);margin-left:6px;font-family:monospace">(${dtr}%)</span>`;
            }
            devTime = `${timeStr}${dtrStr}`;
        }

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
        if (s.weather_temp != null) metrics.push({ label: '\uC678\uBD80\uC628\uB3C4', value: s.weather_temp + '\u2103', color: '#06b6d4' });
        if (s.weather_humidity != null) metrics.push({ label: '\uC2B5\uB3C4', value: s.weather_humidity + '%', color: '#0ea5e9' });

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
            html += `<div style="padding:16px 20px;border-radius:var(--radius-md);border-left:4px solid #ef4444;background:rgba(239,68,68,0.08);margin-bottom:16px">
                <div style="display:flex;align-items:center;gap:6px;margin-bottom:8px">
                    <span style="font-size:16px">&#9888;</span>
                    <span style="font-size:12px;font-weight:700;text-transform:uppercase;letter-spacing:0.5px;color:#ef4444">특이사항</span>
                </div>
                <div style="font-size:15px;font-weight:600;color:var(--text-primary);line-height:1.7">${s.memo}</div>
            </div>`;
        }

        // ── \uC774\uBCA4\uD2B8 \uD0C0\uC784\uB77C\uC778 ──
        if (s.events && s.events.length > 0) {
            const colors = { CHARGE: '#22d3ee', TP: '#60a5fa', HEAT_CHANGE: '#fb923c', FIRST_CRACK: '#f472b6', END: '#ef4444' };
            const labels = { CHARGE: '\uD22C\uC785', TP: 'TP', HEAT_CHANGE: '\uD654\uB825\uBCC0\uACBD', FIRST_CRACK: '1\uCC28\uD06C\uB799', END: '\uC885\uB8CC' };
            // 투입 이벤트를 맨 앞에 추가
            const chargeEvent = { event_type: 'CHARGE', elapsed_seconds: 0, temp: s.input_temp, value: null };
            const allEvents = [chargeEvent, ...s.events];
            html += `<div style="padding:16px 18px;border-radius:var(--radius-md);background:var(--bg-elevated);border:1px solid var(--border);margin-bottom:16px">
                <div style="font-size:11px;font-weight:600;text-transform:uppercase;letter-spacing:0.8px;color:var(--text-muted);margin-bottom:14px">\uC774\uBCA4\uD2B8 \uD0C0\uC784\uB77C\uC778</div>
                <div style="position:relative;display:flex;align-items:flex-start;gap:0;padding-left:0">
                    ${allEvents.map((e, i) => {
                        const m = Math.floor(e.elapsed_seconds / 60);
                        const sec = e.elapsed_seconds % 60;
                        const time = `${m}:${String(sec).padStart(2, '0')}`;
                        const color = colors[e.event_type] || 'var(--text-muted)';
                        const extra = e.value != null ? `<div style="font-size:10px;color:var(--text-muted)">\uD654\uB825 ${e.value}</div>` : '';
                        const connector = i < allEvents.length - 1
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

        // ── \uD654\uB825/\uC628\uB3C4 \uC785\uB825 (\uC2E0\uadDC) ──
        if (s.heat_slots && s.heat_slots.length > 0) {
            html += `<div style="padding:16px 18px;border-radius:var(--radius-md);background:var(--bg-elevated);border:1px solid var(--border);margin-bottom:16px">
                <div style="font-size:11px;font-weight:600;text-transform:uppercase;letter-spacing:0.8px;color:var(--text-muted);margin-bottom:12px">\uD654\uB825/\uC628\uB3C4 \uC785\uB825</div>
                <table style="width:100%;border-collapse:collapse;font-size:12px">
                    <thead><tr>
                        <th style="text-align:center;padding:8px 10px;font-size:10px;text-transform:uppercase;letter-spacing:0.5px;color:var(--text-muted);border-bottom:2px solid var(--border);width:50px">#</th>
                        <th style="text-align:center;padding:8px 10px;font-size:10px;text-transform:uppercase;letter-spacing:0.5px;color:var(--text-muted);border-bottom:2px solid var(--border)">\uC628\uB3C4</th>
                        <th style="text-align:center;padding:8px 10px;font-size:10px;text-transform:uppercase;letter-spacing:0.5px;color:var(--text-muted);border-bottom:2px solid var(--border)">\uD654\uB825</th>
                    </tr></thead>
                    <tbody>${s.heat_slots.map((hs, i) => {
                        const bg = i % 2 === 0 ? 'transparent' : 'var(--bg-base)';
                        const tempStr = hs.temp != null ? `${hs.temp}\u2103` : '-';
                        const heatStr = hs.heat != null ? hs.heat : '-';
                        return `<tr style="background:${bg}">
                            <td style="text-align:center;padding:7px 10px;font-family:monospace;color:var(--text-secondary)">${hs.slot_index}</td>
                            <td style="text-align:center;padding:7px 10px;font-weight:700;color:#fb923c;font-family:monospace">${tempStr}</td>
                            <td style="text-align:center;padding:7px 10px;font-weight:600;color:#fbbf24;font-family:monospace">${heatStr}</td>
                        </tr>`;
                    }).join('')}</tbody>
                </table>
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

function rstRecToggleRoaster(id) {
    const hidden = document.getElementById('rstRecRoaster');
    hidden.value = String(hidden.value) === String(id) ? '' : String(id);
    loadRoastingRecords(1);
}

function rstResetFilters() {
    const today = _rstTodayLocal();
    document.getElementById('rstRecDateFrom').value = today;
    document.getElementById('rstRecDateTo').value = today;
    document.getElementById('rstRecRoaster').value = '';
    loadRoastingRecords();
}

function rstRecShowAll() {
    document.getElementById('rstRecDateFrom').value = '';
    document.getElementById('rstRecDateTo').value = '';
    document.getElementById('rstRecRoaster').value = '';
    loadRoastingRecords();
}
