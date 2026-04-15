// ============================================
// 로스팅 세션
// ============================================

let _rstSessionId = null;
let _rstTimerInterval = null;
let _rstStartTime = null;
let _rstOffsetSeconds = 0;
let _rstFirstCrackTime = null;
let _rstPrevLogs = [];
let _rstPrevEvents = [];
let _rstLastSettings = null; // 연속 배치용
let _rstCarryHeatSlots = null; // 같은 블렌딩 연속 배치 시 화력/온도 슬롯 이월 { recipe_id, slots }
let _rstLastHighlightMin = -1;
let _rstFocusBeforeModal = null;
let _rstWeatherInterval = null;

async function loadRoastingTab() {
    // 담당자 자동완성 로드
    try {
        const ops = await api('/api/roasting/operators');
        const dl = document.getElementById('rstOperatorList');
        dl.innerHTML = (ops || []).map(o => `<option value="${o.name}">`).join('');
        _renderOperatorChips(ops || []);
    } catch (e) {}

    // 로스터기 드롭다운
    try {
        _rstRoasters = await api('/api/roasters/') || [];
        const sel = document.getElementById('rstRoaster');
        sel.innerHTML = '<option value="">선택</option>' +
            _rstRoasters.map(r => `<option value="${r.id}">${r.name}</option>`).join('');
    } catch (e) {}

    // 블렌딩 목록 캐시
    try {
        _rstAllRecipes = await api('/api/recipes/?active_only=true') || [];
        _updateRecipeDropdown();
    } catch (e) {}

    // 연속 배치 설정 복원
    if (_rstLastSettings) {
        const s = _rstLastSettings;
        document.getElementById('rstOperator').value = s.operator || '';
        document.getElementById('rstRoaster').value = s.roaster_id || '';
        document.getElementById('rstRecipe').value = s.recipe_id || '';
        document.getElementById('rstInWeight').value = s.in_weight || '';
        document.getElementById('rstInputTemp').value = s.input_temp || '';
        document.getElementById('rstStartHeat').value = s.start_heat || '';
        document.getElementById('rstBbp').value = s.bbp || '';
        document.getElementById('rstDc').value = s.dc || '';
        document.getElementById('rstDamper').value = s.damper || '';
        document.getElementById('rstDrum').value = s.drum || '';
        document.getElementById('rstBlower').value = s.blower || '';
    }

    // 생산계획 블렌딩 드롭다운 (로스터기별 그룹, 전체 표시)
    _rstUpdatePlanFullRecipeDropdown();

    // 당일 계획 로드
    await rstLoadPlans();

    // 이미 진행 중인 세션이 있으면 active 화면 유지
    if (_rstSessionId && _rstTimerInterval) {
        _showView('active');
        document.removeEventListener('keydown', _rstKeyHandler);
        document.addEventListener('keydown', _rstKeyHandler);
        return;
    }

    // 진행중 세션 감지
    if (!_rstSessionId) {
        try {
            const res = await api('/api/roasting/sessions?confirmed=false&limit=100');
            const inProgress = (res.items || []).filter(s => !s.ended_at);
            if (inProgress.length > 0) {
                const s = inProgress[0];
                if (confirm(`\uC9C4\uD589\uC911\uC778 \uC138\uC158\uC774 \uC788\uC2B5\uB2C8\uB2E4.\n${s.recipe_name} (${s.roaster_name})\n\uC774\uC5B4\uD558\uC2DC\uACA0\uC2B5\uB2C8\uAE4C?`)) {
                    await rstResumeSession(s.id);
                    return;
                }
            }
        } catch (e) {}
    }

    // 뷰 상태 초기화
    _showView('setup');

    // 키보드 단축키
    document.removeEventListener('keydown', _rstKeyHandler);
    document.addEventListener('keydown', _rstKeyHandler);
}

let _rstRoasters = [];
let _rstAllRecipes = [];
let _rstHeatSlots = {};  // { slot_index: {temp, heat, _placeholder?} }
let _rstHeatSlotsRendered = [];  // 현재 렌더된 slot_index 목록 (정렬됨)

function _renderOperatorChips(ops) {
    const container = document.getElementById('rstOperatorChips');
    if (!ops || ops.length === 0) { container.innerHTML = ''; return; }
    container.innerHTML = ops.map(o => `<span style="display:inline-flex;align-items:center;gap:4px;padding:2px 8px;border-radius:12px;background:var(--bg-elevated);font-size:11px;color:var(--text-secondary);cursor:pointer" onclick="document.getElementById('rstOperator').value='${o.name.replace(/'/g, "\\'")}'">${o.name}<button onclick="event.stopPropagation();rstDeleteOperator(${o.id},'${o.name.replace(/'/g, "\\'")}')" style="background:none;border:none;color:var(--text-muted);cursor:pointer;padding:0 2px;font-size:13px;line-height:1" title="\uC0AD\uC81C">\u2715</button></span>`).join('');
}

async function rstDeleteOperator(id, name) {
    if (!confirm(`\uB2F4\uB2F9\uC790 "${name}"\uC744(\uB97C) \uC0AD\uC81C\uD558\uC2DC\uACA0\uC2B5\uB2C8\uAE4C?`)) return;
    try {
        await api(`/api/roasting/operators/${id}`, { method: 'DELETE' });
        showToast('\uC0AD\uC81C \uC644\uB8CC');
        // 목록 갱신
        const ops = await api('/api/roasting/operators');
        const dl = document.getElementById('rstOperatorList');
        dl.innerHTML = (ops || []).map(o => `<option value="${o.name}">`).join('');
        _renderOperatorChips(ops || []);
    } catch (e) {
        if (e.message) showToast(e.message, 'error');
    }
}

function _updateRecipeDropdown() {
    const sel = document.getElementById('rstRecipe');
    const roasterId = parseInt(document.getElementById('rstRoaster').value) || 0;
    const recipes = roasterId
        ? _rstAllRecipes.filter(r => r.roaster_id === roasterId)
        : _rstAllRecipes;

    const groups = {};
    recipes.forEach(r => {
        const rname = r.roaster_name || '미지정';
        if (!groups[rname]) groups[rname] = [];
        groups[rname].push(r);
    });
    let html = '<option value="">선택</option>';
    Object.keys(groups).sort((a, b) => a.localeCompare(b, 'ko')).forEach(rname => {
        html += `<optgroup label="${rname}">`;
        groups[rname].forEach(r => { html += `<option value="${r.id}">${r.name}</option>`; });
        html += '</optgroup>';
    });
    sel.innerHTML = html;
}

async function onRstRoasterChange() {
    const sel = document.getElementById('rstRoaster');
    if (!sel.value) return;
    const roaster = _rstRoasters.find(r => r.id === parseInt(sel.value));
    if (roaster) {
        document.getElementById('rstInWeight').value = roaster.batch_weight_kg || '';
    }
    _updateRecipeDropdown();
}

// ── 세션 시작 ──
async function startRoastingSession(e) {
    e.preventDefault();
    const operator = document.getElementById('rstOperator').value.trim();
    const roasterId = parseInt(document.getElementById('rstRoaster').value);
    const recipeId = parseInt(document.getElementById('rstRecipe').value);
    if (!operator || !roasterId || !recipeId) {
        showToast('담당자, 로스터기, 블렌딩을 모두 입력하세요', 'error');
        return;
    }

    // 확인 모달 표시 — 제품명 강조
    const recipeName = document.getElementById('rstRecipe').options[document.getElementById('rstRecipe').selectedIndex].text;
    const roasterName = document.getElementById('rstRoaster').options[document.getElementById('rstRoaster').selectedIndex].text;
    document.getElementById('rstConfirmRecipe').textContent = recipeName;
    document.getElementById('rstConfirmRoaster').textContent = `${roasterName} · 담당 ${operator}`;
    document.getElementById('modalOverlay').classList.add('active');
    document.getElementById('rstStartConfirmModal').classList.add('active');
    setTimeout(() => document.getElementById('rstConfirmStartBtn').focus(), 50);
}

async function rstConfirmStart() {
    // 모달 닫기
    closeModal();

    const operator = document.getElementById('rstOperator').value.trim();
    const roasterId = parseInt(document.getElementById('rstRoaster').value);
    const recipeId = parseInt(document.getElementById('rstRecipe').value);
    if (!operator || !roasterId || !recipeId) return;

    const offsetSec = _parseTimeInput(document.getElementById('rstTimerOffset').value);

    const body = {
        operator_name: operator,
        roaster_id: roasterId,
        recipe_id: recipeId,
        in_weight: parseFloat(document.getElementById('rstInWeight').value) || null,
        timer_offset_seconds: offsetSec,
        input_temp: parseFloat(document.getElementById('rstInputTemp').value) || null,
        start_heat: parseFloat(document.getElementById('rstStartHeat').value) || null,
        bbp: parseFloat(document.getElementById('rstBbp').value) || null,
        dc: parseFloat(document.getElementById('rstDc').value) || null,
        damper: parseFloat(document.getElementById('rstDamper').value) || null,
        drum: parseFloat(document.getElementById('rstDrum').value) || null,
        blower: parseFloat(document.getElementById('rstBlower').value) || null,
        memo: '',
    };

    // 연속 배치용 설정 저장
    _rstLastSettings = {
        operator: operator,
        roaster_id: roasterId,
        recipe_id: recipeId,
        in_weight: body.in_weight,
        input_temp: body.input_temp,
        start_heat: body.start_heat,
        bbp: body.bbp, dc: body.dc,
        damper: body.damper, drum: body.drum, blower: body.blower,
    };

    try {
        const res = await api('/api/roasting/sessions', {
            method: 'POST',
            body: JSON.stringify(body),
        });
        _rstSessionId = res.id;
        _rstOffsetSeconds = offsetSec;
        _rstFirstCrackTime = null;
        _rstLastHighlightMin = -1;

        // 디벨롭 타임 / DTR UI 리셋
        document.getElementById('rstDevTimeWrap').style.display = 'none';
        document.getElementById('rstDevTime').textContent = '00:00';
        document.getElementById('rstDtrWrap').style.display = 'none';
        document.getElementById('rstDtr').textContent = '0%';

        // 현재 온도/RoR 초기화
        document.getElementById('rstCurrentTemp').textContent = '-';
        document.getElementById('rstCurrentRor').textContent = '-';

        // BBP/DC 표시
        document.getElementById('rstCurrentBbp').textContent = body.bbp ? `${body.bbp}℃` : '-';
        document.getElementById('rstCurrentDc').textContent = body.dc ? `${body.dc}℃` : '-';

        // 세션 이름 표시
        const recipeName = document.getElementById('rstRecipe').options[document.getElementById('rstRecipe').selectedIndex].text;
        const roasterName = document.getElementById('rstRoaster').options[document.getElementById('rstRoaster').selectedIndex].text;
        document.getElementById('rstSessionName').textContent = recipeName;
        document.getElementById('rstSessionRoaster').textContent = `(${roasterName})`;

        // 배치 진행률 표시
        _updateBatchProgress(roasterId, recipeId);

        // 직전 배치 온도 + 이벤트 로드
        _rstPrevLogs = [];
        _rstPrevEvents = [];
        try {
            const prev = await api(`/api/roasting/sessions/${_rstSessionId}/previous-logs`);
            _rstPrevLogs = prev.logs || [];
            _rstPrevEvents = prev.events || [];
        } catch (e) {}
        _renderPrevEvents();

        // 온도 로그 테이블 생성 (17분)
        _buildLogTable();

        // 화력/온도 슬롯 초기화 (새 세션)
        _rstHeatSlots = {};

        // 같은 블렌딩 연속 배치면 직전 배치의 화력/온도 슬롯 복원
        if (
            _rstCarryHeatSlots &&
            _rstCarryHeatSlots.recipe_id === recipeId &&
            Object.keys(_rstCarryHeatSlots.slots).length > 0
        ) {
            const carried = _rstCarryHeatSlots.slots;
            for (const idxStr of Object.keys(carried)) {
                const idx = parseInt(idxStr);
                const slot = carried[idxStr];
                _rstHeatSlots[idx] = { temp: slot.temp, heat: slot.heat };
                try {
                    await api(`/api/roasting/sessions/${_rstSessionId}/heat-slots/${idx}`, {
                        method: 'PUT',
                        body: JSON.stringify({ temp: slot.temp, heat: slot.heat }),
                    });
                } catch (e) {}
            }
            showToast('직전 배치 화력/온도 복원');
        }
        _rstRenderHeatSlots();

        // 이벤트 로그 초기화
        document.getElementById('rstEventLog').innerHTML = '<div style="color:var(--text-muted);font-size:12px;text-align:center;padding:20px">이벤트가 없습니다</div>';

        // 타이머 시작
        _rstStartTime = Date.now() - (offsetSec * 1000);
        _startTimer();

        // 뷰 전환
        _showView('active');
        showToast('로스팅 시작');
        _rstStartWeather();
    } catch (e) {}
}

// ── 타이머 ──
function _startTimer() {
    if (_rstTimerInterval) clearInterval(_rstTimerInterval);
    _rstTimerInterval = setInterval(() => {
        const elapsed = Math.floor((Date.now() - _rstStartTime) / 1000);
        document.getElementById('rstTimer').textContent = _fmtTime(elapsed);

        // 디벨롭 타임 + DTR
        if (_rstFirstCrackTime != null) {
            document.getElementById('rstDevTimeWrap').style.display = '';
            document.getElementById('rstDtrWrap').style.display = '';
            const dev = elapsed - _rstFirstCrackTime;
            document.getElementById('rstDevTime').textContent = _fmtTime(dev);
            const dtr = elapsed > 0 ? ((dev / elapsed) * 100).toFixed(1) : 0;
            document.getElementById('rstDtr').textContent = `${dtr}%`;
        }

        // 현�� 분 행 하이라이트
        const currentMin = Math.floor(elapsed / 60);
        if (_rstLastHighlightMin !== currentMin) {
            _rstLastHighlightMin = currentMin;
            document.querySelectorAll('#rstLogTableBody tr').forEach(tr => {
                const min = parseInt(tr.dataset.minute);
                tr.style.background = min === currentMin ? 'rgba(251,146,60,0.08)' : '';
            });

            // 해당 분 입력칸 자동 포커스 (비어있고 다른 입력 중이 아닐 때)
            const activeInput = document.querySelector(`.rst-temp-input[data-min="${currentMin}"]`);
            const focused = document.activeElement;
            const isTyping = focused && focused.classList.contains('rst-temp-input');
            if (activeInput && !activeInput.value && !isTyping) {
                activeInput.focus();
            }

            // 자동 스크롤
            const activeRow = document.querySelector(`#rstLogTableBody tr[data-minute="${currentMin}"]`);
            if (activeRow) activeRow.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
        }
    }, 1000);
}

// ── 외부 온습도 ──
async function _rstLoadWeather() {
    try {
        const data = await api('/api/weather/');
        document.getElementById('rstWeatherTemp').textContent = data.temp != null ? `${data.temp}℃` : '-';
        document.getElementById('rstWeatherHumidity').textContent = data.humidity != null ? `${data.humidity}%` : '-';
    } catch (e) {
        document.getElementById('rstWeatherTemp').textContent = '-';
        document.getElementById('rstWeatherHumidity').textContent = '-';
    }
}

function _rstStartWeather() {
    _rstLoadWeather();
    if (_rstWeatherInterval) clearInterval(_rstWeatherInterval);
    _rstWeatherInterval = setInterval(_rstLoadWeather, 600000); // 10분
}

function _rstStopWeather() {
    if (_rstWeatherInterval) {
        clearInterval(_rstWeatherInterval);
        _rstWeatherInterval = null;
    }
}

function _fmtTime(totalSec) {
    const m = Math.floor(totalSec / 60);
    const s = totalSec % 60;
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

function _parseTimeInput(str) {
    // "1:30" → 90초, "0130" → 90초, "130" → 90초, "00:00" → 0초
    const s = (str || '').trim();
    if (s.includes(':')) {
        const [mm, ss] = s.split(':').map(Number);
        return (mm || 0) * 60 + (ss || 0);
    }
    // 콜론 없이 숫자만: 마지막 2자리가 초, 나머지가 분
    const padded = s.padStart(4, '0');
    const mm = parseInt(padded.slice(0, -2)) || 0;
    const ss = parseInt(padded.slice(-2)) || 0;
    return mm * 60 + ss;
}

// ── 온도 로그 테이블 ──
function _buildLogTable() {
    const tbody = document.getElementById('rstLogTableBody');
    let html = '';
    for (let min = 1; min <= 17; min++) {
        const prevLog = _rstPrevLogs.find(l => Math.floor(l.elapsed_seconds / 60) === min);
        const prevTemp = prevLog ? prevLog.temp : '';
        html += `<tr data-minute="${min}">
            <td style="text-align:center;padding:6px 8px;font-size:13px;font-weight:600;color:var(--text-secondary)">${min}:00</td>
            <td style="text-align:center;padding:4px 6px">
                <input type="number" class="rst-temp-input" data-min="${min}" step="1"
                    style="width:60px;padding:4px 6px;text-align:center;border:1px solid var(--border);border-radius:4px;background:var(--bg-input);color:var(--text-primary);font-size:13px"
                    onkeydown="if(event.key==='Enter'){event.preventDefault();rstLogTemp(${min},this.value);_focusNextTempInput(${min})}"
                    onblur="rstLogTemp(${min},this.value)">
            </td>
            <td style="text-align:center;padding:6px 8px;font-size:12px;color:#34d399" id="rstRor_${min}">-</td>
            <td style="text-align:center;padding:6px 8px;font-size:11px;color:var(--text-muted)">${prevTemp || '-'}</td>
        </tr>`;
    }
    tbody.innerHTML = html;
}

function _focusNextTempInput(currentMin) {
    const next = document.querySelector(`.rst-temp-input[data-min="${currentMin + 1}"]`);
    if (next) next.focus();
}

async function rstLogTemp(min, value) {
    if (!_rstSessionId || !value) return;
    const temp = parseFloat(value);
    const elapsedSec = min * 60;
    try {
        const res = await api(`/api/roasting/sessions/${_rstSessionId}/logs`, {
            method: 'POST',
            body: JSON.stringify({ elapsed_seconds: elapsedSec, temp: temp }),
        });
        // RoR 업데이트
        const rorEl = document.getElementById(`rstRor_${min}`);
        if (rorEl && res.ror != null) {
            rorEl.textContent = res.ror > 0 ? `+${res.ror}` : res.ror;
        }
        // 현재 온도/RoR 표시 업데이트
        document.getElementById('rstCurrentTemp').textContent = `${temp}\u2103`;
        if (res.ror != null) {
            document.getElementById('rstCurrentRor').textContent = `${res.ror > 0 ? '+' : ''}${res.ror}`;
        }
    } catch (e) {}
}

// ── 이벤트 ──
function _rstKeyHandler(e) {
    // 활성 세션이 아니면 무시
    if (!_rstSessionId || document.getElementById('roastingActive').style.display === 'none') return;

    if (e.key === 'Escape') { closeModal(); return; }

    // 모달 내 입력필드에서는 단축키 무시 (온도 입력칸 제외)
    const isTempInput = e.target.classList.contains('rst-temp-input');
    const isModalInput = ['INPUT', 'TEXTAREA', 'SELECT'].includes(e.target.tagName) && !isTempInput;
    if (isModalInput) return;

    // 온도 입력칸에서 T/F/C/E 누르면 단축키로 처리
    const key = e.key.toUpperCase();
    if (['T', 'C', 'E'].includes(key)) {
        e.preventDefault();
        if (isTempInput) _rstFocusBeforeModal = e.target;
        switch (key) {
            case 'T': rstTriggerEvent('TP'); break;
            case 'C': rstTriggerEvent('FIRST_CRACK'); break;
            case 'E': rstOpenEndModal(); break;
        }
        return;
    }
}

// ── TP 모달 ──
function rstTriggerEvent(type) {
    if (!_rstSessionId) return;
    if (type === 'TP') {
        document.getElementById('rstTpTemp').value = '';
        document.getElementById('modalOverlay').classList.add('active');
        document.getElementById('rstTpModal').classList.add('active');
        setTimeout(() => document.getElementById('rstTpTemp').focus(), 50);
    } else if (type === 'FIRST_CRACK') {
        document.getElementById('rstCrackTemp').value = '';
        document.getElementById('modalOverlay').classList.add('active');
        document.getElementById('rstCrackModal').classList.add('active');
        setTimeout(() => document.getElementById('rstCrackTemp').focus(), 50);
    }
}

async function rstConfirmTp() {
    if (!_rstSessionId) return;
    const elapsed = Math.floor((Date.now() - _rstStartTime) / 1000);
    const temp = parseFloat(document.getElementById('rstTpTemp').value) || null;
    try {
        const res = await api(`/api/roasting/sessions/${_rstSessionId}/events`, {
            method: 'POST',
            body: JSON.stringify({ event_type: 'TP', elapsed_seconds: elapsed, temp: temp, memo: '' }),
        });
        closeModal();
        _addEventToLog('TP', elapsed, temp, null, res.id);
        showToast('TP \uAE30\uB85D');
    } catch (e) {}
}

// ── 1차크랙 모달 ──
async function rstConfirmCrack() {
    if (!_rstSessionId) return;
    const elapsed = Math.floor((Date.now() - _rstStartTime) / 1000);
    const temp = parseFloat(document.getElementById('rstCrackTemp').value) || null;
    try {
        const res = await api(`/api/roasting/sessions/${_rstSessionId}/events`, {
            method: 'POST',
            body: JSON.stringify({ event_type: 'FIRST_CRACK', elapsed_seconds: elapsed, temp: temp, memo: '' }),
        });
        _rstFirstCrackTime = elapsed;
        closeModal();
        _addEventToLog('FIRST_CRACK', elapsed, temp, null, res.id);
        showToast('1\uCC28\uD06C\uB799 \uAE30\uB85D');
    } catch (e) {}
}

// ── 타이머 오프셋 조절 모달 ──
function rstOpenOffsetModal() {
    if (!_rstSessionId) return;
    const elapsed = Math.floor((Date.now() - _rstStartTime) / 1000);
    document.getElementById('rstOffsetCurrent').textContent = _fmtTime(elapsed);
    document.getElementById('rstOffsetNew').value = _fmtTime(elapsed);
    document.getElementById('modalOverlay').classList.add('active');
    document.getElementById('rstOffsetModal').classList.add('active');
    setTimeout(() => {
        const input = document.getElementById('rstOffsetNew');
        input.focus();
        input.select();
    }, 50);
}

async function rstConfirmOffset() {
    const newTime = _parseTimeInput(document.getElementById('rstOffsetNew').value);
    if (isNaN(newTime) || newTime < 0) { showToast('올바른 시간을 입력하세요', 'error'); return; }
    _rstStartTime = Date.now() - (newTime * 1000);

    // 서버에 오프셋 저장 (세션 재개 시 복원되도록)
    // 재개 공식: elapsed = (now - started_at)/1000 + offset
    // 따라서: offset = newTime - (now - started_at)/1000
    if (_rstSessionId) {
        try {
            const s = await api(`/api/roasting/sessions/${_rstSessionId}`);
            const realElapsed = (Date.now() - new Date(s.started_at).getTime()) / 1000;
            const newOffset = Math.round(newTime - realElapsed);
            await api(`/api/roasting/sessions/${_rstSessionId}`, {
                method: 'PATCH',
                body: JSON.stringify({ timer_offset_seconds: newOffset }),
            });
        } catch (e) {}
    }

    closeModal();
    showToast(`타이머 ${_fmtTime(newTime)}으로 조절`);
}

// ── 종료 모달 ──
function rstOpenEndModal() {
    if (!_rstSessionId) return;
    const elapsed = Math.floor((Date.now() - _rstStartTime) / 1000);
    document.getElementById('rstEndTime').value = '';
    document.getElementById('rstEndTemp').value = '';
    document.getElementById('modalOverlay').classList.add('active');
    document.getElementById('rstEndModal').classList.add('active');
    setTimeout(() => document.getElementById('rstEndTime').focus(), 50);
}

async function rstConfirmEnd() {
    if (!_rstSessionId) return;
    const timeVal = document.getElementById('rstEndTime').value.trim();
    if (!timeVal) {
        showToast('\uC885\uB8CC \uC2DC\uAC04\uC744 \uC785\uB825\uD574\uC8FC\uC138\uC694', 'error');
        document.getElementById('rstEndTime').focus();
        return;
    }
    const elapsed = _parseTimeInput(timeVal);
    if (elapsed <= 0) {
        showToast('\uC885\uB8CC \uC2DC\uAC04\uC774 \uC62C\uBC14\uB974\uC9C0 \uC54A\uC2B5\uB2C8\uB2E4', 'error');
        document.getElementById('rstEndTime').focus();
        return;
    }
    const tempVal = document.getElementById('rstEndTemp').value.trim();
    if (!tempVal) {
        showToast('\uBC30\uCD9C \uC628\uB3C4\uB97C \uC785\uB825\uD574\uC8FC\uC138\uC694', 'error');
        document.getElementById('rstEndTemp').focus();
        return;
    }
    const temp = parseFloat(tempVal);

    try {
        await api(`/api/roasting/sessions/${_rstSessionId}/events`, {
            method: 'POST',
            body: JSON.stringify({
                event_type: 'END',
                elapsed_seconds: elapsed,
                temp: temp,
                memo: '',
            }),
        });

        // 다음 연속 배치용 화력/온도 슬롯 보존
        const _carriedSlots = {};
        Object.keys(_rstHeatSlots).forEach(k => {
            const s = _rstHeatSlots[k];
            if (s && !s._placeholder && (s.temp != null || s.heat != null)) {
                _carriedSlots[k] = { temp: s.temp, heat: s.heat };
            }
        });
        _rstCarryHeatSlots = {
            recipe_id: _rstLastSettings ? _rstLastSettings.recipe_id : null,
            slots: _carriedSlots,
        };

        closeModal();

        // 타이머 정지
        if (_rstTimerInterval) {
            clearInterval(_rstTimerInterval);
            _rstTimerInterval = null;
        }
        _rstStopWeather();

        // 완료 정보
        const recipeName = document.getElementById('rstSessionName').textContent;
        const devTime = _rstFirstCrackTime != null ? _fmtTime(elapsed - _rstFirstCrackTime) : '-';
        document.getElementById('rstCompleteInfo').innerHTML =
            `<strong>${recipeName}</strong> | \uBC30\uCD9C \uC628\uB3C4: ${temp || '-'}\u2103 | \uC18C\uC694\uC2DC\uAC04: ${_fmtTime(elapsed)} | \uB514\uBCA8\uB86D: ${devTime}`;

        _showView('complete');
        showToast('로스팅 완료');
        rstLoadPlans();
    } catch (e) {}
}

// ── 메모 ──
async function rstSaveMemo() {
    if (!_rstSessionId) return;
    const memo = document.getElementById('rstMemo').value.trim();
    if (!memo) return;
    try {
        await api(`/api/roasting/sessions/${_rstSessionId}`, {
            method: 'PATCH',
            body: JSON.stringify({ memo: memo }),
        });
        showToast('\uBA54\uBAA8 \uC800\uC7A5');
    } catch (e) {}
}

// ── 이벤트 로그 UI ──
function _addEventToLog(type, elapsed, temp, value, eventId) {
    const el = document.getElementById('rstEventLog');
    // 빈 상태 메시지 제거
    const emptyMsg = el.querySelector('div[style*="text-align:center"]');
    if (emptyMsg) emptyMsg.remove();

    const colors = { TP: '#60a5fa', HEAT_CHANGE: '#fb923c', FIRST_CRACK: '#f472b6', END: '#ef4444' };
    const color = colors[type] || 'var(--text-muted)';
    const label = _eventLabel(type);
    const extra = value != null ? ` (\uD654\uB825:${value})` : '';
    const tempStr = temp != null ? `${temp}\u2103` : '';
    const timeStr = type === 'HEAT_CHANGE' ? '' : `<span style="color:var(--text-secondary);font-weight:600">${_fmtTime(elapsed)}</span>`;

    const div = document.createElement('div');
    div.style.cssText = 'display:flex;align-items:center;gap:8px;padding:6px 0;border-bottom:1px solid var(--border-light);font-size:12px;cursor:pointer';
    div.dataset.eventId = eventId || '';
    div.dataset.eventType = type;
    div.dataset.elapsed = elapsed;
    div.dataset.temp = temp != null ? temp : '';
    div.dataset.value = value != null ? value : '';
    div.onclick = function() { rstOpenEventEditModal(this); };
    div.innerHTML = `
        <span style="display:inline-block;padding:2px 8px;border-radius:12px;font-size:10px;font-weight:600;color:#fff;background:${color}">${label}</span>
        ${timeStr}
        <span style="color:var(--text-muted)">${tempStr}${extra}</span>
    `;
    el.prepend(div);
}

function rstOpenEventEditModal(el) {
    const eventId = el.dataset.eventId;
    if (!eventId) return;
    const type = el.dataset.eventType;
    const elapsed = parseInt(el.dataset.elapsed) || 0;
    const temp = el.dataset.temp;

    document.getElementById('rstEditEventId').value = eventId;
    document.getElementById('rstEditEventType').textContent = _eventLabel(type);
    document.getElementById('rstEditEventTime').value = _fmtTime(elapsed);
    document.getElementById('rstEditEventTemp').value = temp;

    const deleteBtn = document.getElementById('rstEditEventDeleteBtn');
    deleteBtn.style.display = type === 'END' ? 'none' : '';

    document.getElementById('modalOverlay').classList.add('active');
    document.getElementById('rstEditEventModal').classList.add('active');
    setTimeout(() => document.getElementById('rstEditEventTemp').focus(), 50);
}

async function rstConfirmEventEdit() {
    const eventId = document.getElementById('rstEditEventId').value;
    if (!eventId) return;
    const elapsed = _parseTimeInput(document.getElementById('rstEditEventTime').value);
    const temp = parseFloat(document.getElementById('rstEditEventTemp').value) || null;

    const body = {};
    if (elapsed >= 0) body.elapsed_seconds = elapsed;
    if (temp != null) body.temp = temp;

    try {
        await api(`/api/roasting/events/${eventId}`, {
            method: 'PATCH',
            body: JSON.stringify(body),
        });
        closeModal();
        showToast('이벤트 수정 완료');
        // 이벤트 로그 갱신
        await _refreshEventLog();
    } catch (e) {}
}

async function rstDeleteEvent() {
    const eventId = document.getElementById('rstEditEventId').value;
    if (!eventId) return;
    if (!confirm('이 이벤트를 삭제하시겠습니까?')) return;
    try {
        await api(`/api/roasting/events/${eventId}`, { method: 'DELETE' });
        closeModal();
        showToast('이벤트 삭제 완료');
        await _refreshEventLog();
    } catch (e) {}
}

async function _refreshEventLog() {
    if (!_rstSessionId) return;
    try {
        const s = await api(`/api/roasting/sessions/${_rstSessionId}`);
        const el = document.getElementById('rstEventLog');
        el.innerHTML = '';
        _rstFirstCrackTime = null;
        const events = (s.events || []).sort((a, b) => b.elapsed_seconds - a.elapsed_seconds);
        // HEAT_CHANGE는 폐기된 이벤트 타입 — 과거 데이터가 있어도 라이브 화면에 표시하지 않음
        events
            .filter(e => e.event_type !== 'HEAT_CHANGE')
            .forEach(e => {
                _addEventToLog(e.event_type, e.elapsed_seconds, e.temp, e.value, e.id);
                if (e.event_type === 'FIRST_CRACK') _rstFirstCrackTime = e.elapsed_seconds;
            });
        // 1차크랙이 없으면 디벨롭/DTR 숨김
        if (_rstFirstCrackTime == null) {
            document.getElementById('rstDevTimeWrap').style.display = 'none';
            document.getElementById('rstDevTime').textContent = '00:00';
            document.getElementById('rstDtrWrap').style.display = 'none';
            document.getElementById('rstDtr').textContent = '0%';
        }
        if (events.length === 0) {
            el.innerHTML = '<div style="color:var(--text-muted);font-size:12px;text-align:center;padding:20px">\uC774\uBCA4\uD2B8\uAC00 \uC5C6\uC2B5\uB2C8\uB2E4</div>';
        }
    } catch (e) {}
}

function _eventLabel(type) {
    return { TP: 'TP', HEAT_CHANGE: '화력변경', FIRST_CRACK: '1차크랙', END: '종료' }[type] || type;
}

function _renderPrevEvents() {
    const el = document.getElementById('rstPrevEventLog');
    if (!el) return;

    if (!_rstPrevEvents || _rstPrevEvents.length === 0) {
        el.innerHTML = '<div style="text-align:center;color:var(--text-muted);padding:20px;font-size:12px">직전 배치 없음</div>';
        return;
    }

    const colors = { TP: '#60a5fa', HEAT_CHANGE: '#fb923c', FIRST_CRACK: '#f472b6', END: '#ef4444' };

    el.innerHTML = _rstPrevEvents.map(e => {
        const color = colors[e.event_type] || 'var(--text-muted)';
        const label = _eventLabel(e.event_type);
        const extra = e.value != null ? ` (화력:${e.value})` : '';
        const tempStr = e.temp != null ? `${e.temp}℃` : '';
        return `<div style="display:flex;align-items:center;gap:8px;padding:6px 0;border-bottom:1px solid var(--border-light);font-size:12px">
            <span style="display:inline-block;padding:2px 8px;border-radius:12px;font-size:10px;font-weight:600;color:#fff;background:${color}">${label}</span>
            <span style="color:var(--text-secondary);font-weight:600">${_fmtTime(e.elapsed_seconds)}</span>
            <span style="color:var(--text-muted)">${tempStr}${extra}</span>
        </div>`;
    }).join('');
}

// ── 뷰 전환 ──
function _showView(view) {
    document.getElementById('roastingSetup').style.display = view === 'setup' ? '' : 'none';
    document.getElementById('roastingActive').style.display = view === 'active' ? '' : 'none';
    document.getElementById('roastingComplete').style.display = view === 'complete' ? '' : 'none';
}

// ── 완료 후 ──
function rstContinueBatch() {
    _rstSessionId = null;
    _showView('setup');
    // _rstLastSettings는 유지되므로 loadRoastingTab에서 자동 복원
    loadRoastingTab();
}

// ── 세션 재개 ──
async function rstResumeSession(sessionId) {
    try {
        const s = await api(`/api/roasting/sessions/${sessionId}`);
        _rstSessionId = s.id;
        _rstFirstCrackTime = null;
        _rstLastHighlightMin = -1;

        // started_at + 오프셋에서 경과 시간 복원
        const startedAt = new Date(s.started_at);
        _rstOffsetSeconds = s.timer_offset_seconds || 0;
        _rstStartTime = startedAt.getTime() - (_rstOffsetSeconds * 1000);

        // 연속 배치/슬롯 이월을 위해 _rstLastSettings 재구성 (재개 세션에서도 동작하도록)
        _rstLastSettings = {
            operator: s.operator_name || '',
            roaster_id: s.roaster_id,
            recipe_id: s.recipe_id,
            in_weight: s.in_weight,
            input_temp: s.input_temp,
            start_heat: s.start_heat,
            bbp: s.bbp,
            dc: s.dc,
            damper: s.damper,
            drum: s.drum,
            blower: s.blower,
        };

        // 세션 정보 표시
        document.getElementById('rstSessionName').textContent = s.recipe_name;
        document.getElementById('rstSessionRoaster').textContent = `(${s.roaster_name})`;

        // BBP/DC 표시
        document.getElementById('rstCurrentBbp').textContent = s.bbp ? `${s.bbp}℃` : '-';
        document.getElementById('rstCurrentDc').textContent = s.dc ? `${s.dc}℃` : '-';

        // 배치 진행률
        _updateBatchProgress(s.roaster_id, s.recipe_id);

        // 직전 배치 로그 + 이벤트 로드
        _rstPrevLogs = [];
        _rstPrevEvents = [];
        try {
            const prev = await api(`/api/roasting/sessions/${_rstSessionId}/previous-logs`);
            _rstPrevLogs = prev.logs || [];
            _rstPrevEvents = prev.events || [];
        } catch (e) {}
        _renderPrevEvents();

        // 온도 로그 테이블 빌드
        _buildLogTable();

        // 화력/온도 슬롯 복원
        _rstHeatSlots = {};
        if (s.heat_slots && s.heat_slots.length > 0) {
            s.heat_slots.forEach(hs => {
                _rstHeatSlots[hs.slot_index] = { temp: hs.temp, heat: hs.heat };
            });
        }
        _rstRenderHeatSlots();

        // 기존 로그 복원
        (s.logs || []).forEach(l => {
            const min = Math.floor(l.elapsed_seconds / 60);
            const input = document.querySelector(`.rst-temp-input[data-min="${min}"]`);
            if (input && l.temp != null) input.value = l.temp;
            const rorEl = document.getElementById(`rstRor_${min}`);
            if (rorEl && l.ror != null) rorEl.textContent = l.ror > 0 ? `+${l.ror}` : l.ror;
        });

        // 기존 이벤트 복원
        document.getElementById('rstEventLog').innerHTML = '';
        const events = (s.events || []).sort((a, b) => b.elapsed_seconds - a.elapsed_seconds);
        events.forEach(e => {
            _addEventToLog(e.event_type, e.elapsed_seconds, e.temp, e.value, e.id);
            if (e.event_type === 'FIRST_CRACK') {
                _rstFirstCrackTime = e.elapsed_seconds;
            }
        });
        if (events.length === 0) {
            document.getElementById('rstEventLog').innerHTML = '<div style="color:var(--text-muted);font-size:12px;text-align:center;padding:20px">\uC774\uBCA4\uD2B8\uAC00 \uC5C6\uC2B5\uB2C8\uB2E4</div>';
        }

        // 현재 온도/RoR 표시
        const lastLog = (s.logs || []).filter(l => l.temp != null).sort((a, b) => b.elapsed_seconds - a.elapsed_seconds)[0];
        if (lastLog) {
            document.getElementById('rstCurrentTemp').textContent = `${lastLog.temp}\u2103`;
            if (lastLog.ror != null) document.getElementById('rstCurrentRor').textContent = `${lastLog.ror > 0 ? '+' : ''}${lastLog.ror}`;
        }

        // 디벨롭 타임 + DTR 표시
        if (_rstFirstCrackTime != null) {
            document.getElementById('rstDevTimeWrap').style.display = '';
            document.getElementById('rstDtrWrap').style.display = '';
        }

        // 타이머 시작
        _startTimer();

        // 뷰 전환
        _showView('active');

        // 키보드 단축키
        document.removeEventListener('keydown', _rstKeyHandler);
        document.addEventListener('keydown', _rstKeyHandler);

        showToast('\uC138\uC158 \uC774\uC5B4\uD558\uAE30');
        _rstStartWeather();
    } catch (e) {
        showToast('\uC138\uC158 \uBCF5\uC6D0 \uC2E4\uD328', 'error');
    }
}

function rstNewSession() {
    _rstSessionId = null;
    _rstLastSettings = null;
    _rstCarryHeatSlots = null;
    _showView('setup');
    document.getElementById('roastingSetupForm').reset();
    loadRoastingTab();
}

async function _updateBatchProgress(roasterId, recipeId) {
    const el = document.getElementById('rstBatchProgress');
    const nextEl = document.getElementById('rstNextBatch');
    try {
        const list = (await api('/api/roasting/plans')) || [];
        const rid = parseInt(roasterId);
        const recId = parseInt(recipeId);
        const curIdx = list.findIndex(p => p.roaster_id === rid && p.recipe_id === recId);
        const plan = curIdx >= 0 ? list[curIdx] : null;

        if (plan) {
            el.textContent = `${plan.completed_count + 1}/${plan.batch_count} \uBC30\uCE58`;
            el.style.display = '';
        } else {
            el.style.display = 'none';
        }

        // ── 다음 배치 계산 ──
        let next = null;
        if (plan) {
            // 현재 세션이 끝난 후 예상 완료 수
            const projected = plan.completed_count + 1;
            if (projected < plan.batch_count) {
                next = { plan, batchNum: projected + 1, same: true };
            }
        }
        if (!next) {
            // 현재 plan 이후(또는 전체)에서 미완료 plan 탐색
            const startIdx = curIdx >= 0 ? curIdx + 1 : 0;
            for (let i = startIdx; i < list.length; i++) {
                const p = list[i];
                if (p.completed_count < p.batch_count) {
                    next = { plan: p, batchNum: p.completed_count + 1, same: false };
                    break;
                }
            }
        }

        if (next) {
            const p = next.plan;
            const sameMark = next.same
                ? '<span style="color:var(--text-muted);font-size:11px;margin-right:4px">(\uC774\uC5B4\uC11C)</span>'
                : '';
            nextEl.innerHTML =
                '<span style="color:var(--text-muted);font-size:12px;font-weight:600;text-transform:uppercase;letter-spacing:0.5px">\uB2E4\uC74C \u2192</span>' +
                sameMark +
                `<span style="font-size:18px;font-weight:700;color:var(--text-primary);letter-spacing:-0.2px">${p.recipe_name}</span>` +
                `<span style="color:var(--text-muted);font-size:12px">(${p.roaster_name})</span>` +
                `<span style="color:var(--gold);font-weight:700;font-size:15px">${next.batchNum}/${p.batch_count}</span>`;
            nextEl.style.display = 'inline-flex';
        } else {
            nextEl.innerHTML = '<span style="color:var(--text-muted);font-size:13px">\uB2E4\uC74C \u2192 \uACC4\uD68D \uC5C6\uC74C</span>';
            nextEl.style.display = 'inline-flex';
        }
    } catch (e) {
        el.style.display = 'none';
        nextEl.style.display = 'none';
    }
}

function _rstUpdatePlanFullRecipeDropdown() {
    const groups = {};
    _rstAllRecipes.forEach(r => {
        const rname = r.roaster_name || '미지정';
        if (!groups[rname]) groups[rname] = [];
        groups[rname].push(r);
    });
    let html = '<option value="">블렌딩 선택</option>';
    Object.keys(groups).sort((a, b) => a.localeCompare(b, 'ko')).forEach(rname => {
        html += `<optgroup label="${rname}">`;
        groups[rname].forEach(r => { html += `<option value="${r.id}" data-roaster="${r.roaster_id}">${r.name}</option>`; });
        html += '</optgroup>';
    });
    document.getElementById('rstPlanRecipe').innerHTML = html;
}

function rstOnPlanRecipeChange() {
    const sel = document.getElementById('rstPlanRecipe');
    const opt = sel.options[sel.selectedIndex];
    if (opt && opt.dataset.roaster) {
        document.getElementById('rstPlanRoaster').value = opt.dataset.roaster;
    }
}

// ── 당일 생산 계획 ──
let _rstPlanIds = [];

async function rstLoadPlans() {
    const list = document.getElementById('rstPlanList');
    const empty = document.getElementById('rstPlanEmpty');
    try {
        const plans = await api('/api/roasting/plans');
        if (!plans || plans.length === 0) {
            _rstPlanIds = [];
            list.innerHTML = '';
            empty.style.display = '';
            return;
        }
        empty.style.display = 'none';
        _rstPlanIds = plans.map(p => p.id);
        list.innerHTML = plans.map((p, i) => {
            const pct = p.batch_count > 0 ? Math.round(p.completed_count / p.batch_count * 100) : 0;
            const isDone = p.completed_count >= p.batch_count;
            const barColor = isDone ? '#34d399' : 'var(--gold)';
            const isFirst = i === 0;
            const isLast = i === plans.length - 1;
            return `<div style="display:flex;align-items:center;gap:10px;padding:8px 0;border-bottom:1px solid var(--border-light);${isDone ? 'opacity:0.5' : ''}">
                <div style="display:flex;flex-direction:column;gap:1px">
                    <button class="btn-icon" onclick="rstMovePlan(${p.id},-1)" title="\uC704\uB85C" ${isFirst ? 'disabled' : ''} style="font-size:10px;padding:1px 4px;line-height:1;${isFirst ? 'opacity:0.25;cursor:not-allowed' : ''}">\u25B2</button>
                    <button class="btn-icon" onclick="rstMovePlan(${p.id},1)" title="\uC544\uB798\uB85C" ${isLast ? 'disabled' : ''} style="font-size:10px;padding:1px 4px;line-height:1;${isLast ? 'opacity:0.25;cursor:not-allowed' : ''}">\u25BC</button>
                </div>
                <div style="flex:1;min-width:0">
                    <div style="font-size:13px;font-weight:600;color:var(--text-primary)">${p.recipe_name}</div>
                    <div style="font-size:11px;color:var(--text-muted)">${p.roaster_name}</div>
                </div>
                <div style="width:60px;text-align:right;font-size:13px;font-weight:600;color:${barColor}">${p.completed_count}/${p.batch_count}</div>
                <div style="width:60px;background:var(--bg-elevated);border-radius:3px;height:6px;overflow:hidden">
                    <div style="width:${pct}%;height:100%;background:${barColor};border-radius:3px;transition:width 0.3s"></div>
                </div>
                <button class="btn-icon" onclick="rstDeletePlan(${p.id})" title="\uC0AD\uC81C" style="color:var(--error);font-size:10px">\u2715</button>
            </div>`;
        }).join('');
    } catch (e) {
        _rstPlanIds = [];
        list.innerHTML = '';
        empty.style.display = '';
    }
}

async function rstMovePlan(id, delta) {
    const idx = _rstPlanIds.indexOf(id);
    if (idx < 0) return;
    const target = idx + delta;
    if (target < 0 || target >= _rstPlanIds.length) return;
    const next = _rstPlanIds.slice();
    [next[idx], next[target]] = [next[target], next[idx]];
    try {
        await api('/api/roasting/plans/reorder', {
            method: 'PUT',
            body: JSON.stringify(next),
        });
        await rstLoadPlans();
    } catch (e) {}
}

async function rstAddPlan() {
    const roasterId = document.getElementById('rstPlanRoaster').value;
    const recipeId = document.getElementById('rstPlanRecipe').value;
    const batch = parseInt(document.getElementById('rstPlanBatch').value) || 1;
    if (!recipeId || !roasterId) {
        showToast('\uBE14\uB80C\uB529\uC744 \uC120\uD0DD\uD574\uC8FC\uC138\uC694', 'error');
        return;
    }
    try {
        await api(`/api/roasting/plans?roaster_id=${roasterId}&recipe_id=${recipeId}&batch_count=${batch}`, { method: 'POST' });
        showToast('\uACC4\uD68D \uCD94\uAC00');
        await rstLoadPlans();
    } catch (e) {}
}

async function rstDeletePlan(id) {
    try {
        await api(`/api/roasting/plans/${id}`, { method: 'DELETE' });
        await rstLoadPlans();
    } catch (e) {}
}

// ── 생산입력 가입력 대기 (블렌딩별 그룹핑) ──
async function loadProductionDrafts() {
    const section = document.getElementById('prodDraftSection');
    const body = document.getElementById('prodDraftBody');
    const countEl = document.getElementById('prodDraftCount');

    try {
        const res = await api('/api/roasting/sessions?confirmed=false&limit=100');
        const pending = (res.items || []).filter(d => d.ended_at);

        if (pending.length === 0) {
            section.style.display = 'none';
            return;
        }
        section.style.display = '';
        countEl.textContent = `${pending.length}\uAC74 \uB300\uAE30 \uC911`;

        // \uBE14\uB80C\uB529\uBCC4 \uADF8\uB8F9\uD551 (date + recipe_name \uAE30\uC900)
        const groups = {};
        pending.forEach(d => {
            const key = `${d.date}__${d.recipe_name}__${d.roaster_name}`;
            if (!groups[key]) groups[key] = { date: d.date, recipe_name: d.recipe_name, roaster_name: d.roaster_name, items: [] };
            groups[key].items.push(d);
        });

        let html = '';
        Object.values(groups).forEach((g, gi) => {
            const totalWeight = g.items.reduce((sum, d) => sum + (d.in_weight || 0), 0);
            const batchCount = g.items.length;
            const groupId = `draftGroup_${gi}`;

            html += `
            <div style="border-bottom:1px solid var(--border)">
                <div style="display:flex;align-items:center;padding:16px 24px;cursor:pointer;gap:16px" onclick="document.getElementById('${groupId}').style.display=document.getElementById('${groupId}').style.display==='none'?'':'none';this.querySelector('.draft-arrow').classList.toggle('draft-arrow-open')">
                    <span class="draft-arrow" style="display:inline-block;transition:transform 0.2s;font-size:11px;color:var(--text-muted)">\u25B6</span>
                    <div style="flex:1;min-width:0">
                        <div style="display:flex;align-items:baseline;gap:10px;margin-bottom:2px">
                            <span style="font-size:15px;font-weight:700;color:var(--text-primary)">${g.recipe_name}</span>
                            <span style="font-size:13px;color:var(--text-muted)">${g.roaster_name}</span>
                        </div>
                        <span style="font-size:12px;color:var(--text-muted)">${g.date}</span>
                    </div>
                    <div style="display:flex;align-items:center;gap:20px;flex-shrink:0">
                        <div style="text-align:center">
                            <div style="font-size:10px;color:var(--text-muted);margin-bottom:2px">\uBC30\uCE58</div>
                            <div style="font-size:16px;font-weight:700;color:var(--text-primary)">${batchCount}</div>
                        </div>
                        <div style="text-align:center">
                            <div style="font-size:10px;color:var(--text-muted);margin-bottom:2px">\uCD1D \uD22C\uC785\uB7C9</div>
                            <div style="font-size:16px;font-weight:700;color:var(--gold)">${totalWeight ? totalWeight.toFixed(1) + 'kg' : '-'}</div>
                        </div>
                        <button class="btn btn-sm btn-primary" onclick="event.stopPropagation();confirmDraftGroup([${g.items.map(d=>d.id).join(',')}])" style="font-size:13px;padding:8px 18px;font-weight:600">\uC77C\uAD04 \uD655\uC815</button>
                    </div>
                </div>
                <div id="${groupId}" style="display:none;background:var(--bg-elevated)">
                    <table style="width:100%;border-collapse:collapse">
                        <thead><tr>
                            <th style="padding:10px 20px 10px 48px;text-align:left;font-size:12px;color:var(--text-muted);font-weight:600">\uB2F4\uB2F9\uC790</th>
                            <th style="padding:10px 20px;text-align:right;font-size:12px;color:var(--text-muted);font-weight:600">\uD22C\uC785\uB7C9</th>
                            <th style="padding:10px 20px;text-align:center;font-size:12px;color:var(--text-muted);font-weight:600">\uAC00\uC5F4\uC2DC\uAC04</th>
                            <th style="padding:10px 20px;text-align:center;font-size:12px;color:var(--text-muted);font-weight:600">\uC2DC\uC791</th>
                            <th style="padding:10px 20px;text-align:center;font-size:12px;color:var(--text-muted);font-weight:600">\uC885\uB8CC</th>
                            <th style="width:100px"></th>
                        </tr></thead>
                        <tbody>${g.items.map(d => {
                            // 종료 버튼이 찍힌 END 이벤트의 elapsed_seconds 우선 사용
                            let dur = '-';
                            if (d.end_elapsed_seconds != null) {
                                const m = Math.floor(d.end_elapsed_seconds / 60);
                                const sec = Math.floor(d.end_elapsed_seconds % 60);
                                dur = `${m}:${String(sec).padStart(2, '0')}`;
                            } else if (d.ended_at && d.started_at) {
                                dur = _calcDraftDuration(d.started_at, d.ended_at, d.timer_offset_seconds || 0);
                            }
                            const startT = d.started_at ? new Date(d.started_at).toLocaleTimeString('ko-KR',{hour:'2-digit',minute:'2-digit'}) : '-';
                            const endT = d.ended_at ? new Date(d.ended_at).toLocaleTimeString('ko-KR',{hour:'2-digit',minute:'2-digit'}) : '-';
                            return `<tr style="border-top:1px solid var(--border-light)">
                                <td style="padding:10px 20px 10px 48px;font-size:13px">${d.operator_name}</td>
                                <td style="padding:10px 20px;text-align:right;font-size:13px">${d.in_weight ? d.in_weight + 'kg' : '-'}</td>
                                <td style="padding:10px 20px;text-align:center;font-size:13px;font-family:monospace">${dur}</td>
                                <td style="padding:10px 20px;text-align:center;font-size:13px;font-family:monospace">${startT}</td>
                                <td style="padding:10px 20px;text-align:center;font-size:13px;font-family:monospace">${endT}</td>
                                <td style="padding:10px 14px;text-align:center;white-space:nowrap">
                                    <button class="btn btn-sm" onclick="confirmDraftSession(${d.id})" style="font-size:12px;padding:5px 12px">\uD655\uC815</button>
                                    <button class="btn-icon" onclick="dismissDraft(${d.id})" title="\uC0AD\uC81C" style="color:var(--error);font-size:13px;margin-left:4px">\u2715</button>
                                </td>
                            </tr>`;
                        }).join('')}</tbody>
                    </table>
                </div>
            </div>`;
        });

        body.innerHTML = `<style>.draft-arrow-open{transform:rotate(90deg)!important}</style>` + html;
    } catch (e) {
        section.style.display = 'none';
    }
}

function _calcDraftDuration(startStr, endStr, offsetSec = 0) {
    // 타이머 오프셋은 started_at/ended_at에 기록되지 않으므로
    // 사용자가 타이머에서 본 가열시간과 맞추려면 offsetSec을 더해야 한다.
    const start = new Date(startStr);
    const end = new Date(endStr);
    const diffSec = Math.floor((end - start) / 1000) + (offsetSec || 0);
    if (diffSec < 0) return '-';
    const m = Math.floor(diffSec / 60);
    const s = diffSec % 60;
    return `${m}:${String(s).padStart(2, '0')}`;
}

async function confirmDraftGroup(ids) {
    if (!confirm(`${ids.length}\uAC74\uC744 \uC77C\uAD04 \uD655\uC815\uD558\uC2DC\uACA0\uC2B5\uB2C8\uAE4C?`)) return;
    let forceAll = false;
    try {
        for (const id of ids) {
            try {
                const url = forceAll
                    ? `/api/roasting/sessions/${id}/confirm?force=true`
                    : `/api/roasting/sessions/${id}/confirm`;
                await api(url, { method: 'POST' });
            } catch (e) {
                if (e.stockShortage && !forceAll) {
                    const msg = e.shortages.map(s =>
                        `\u2022 ${s.bean_name}: \uD604\uC7AC ${s.current_stock}kg / \uD544\uC694 ${s.need_kg}kg (\uBD80\uC871 ${s.shortage}kg)`
                    ).join('\n');
                    if (confirm(`\u26A0\uFE0F \uC7AC\uACE0 \uBD80\uC871 \uACBD\uACE0\n\n${msg}\n\n\uADF8\uB798\uB3C4 \uC804\uCCB4 \uC9C4\uD589\uD558\uC2DC\uACA0\uC2B5\uB2C8\uAE4C?`)) {
                        forceAll = true;
                        await api(`/api/roasting/sessions/${id}/confirm?force=true`, { method: 'POST' });
                    } else {
                        showToast('\uD655\uC815 \uCDE8\uC18C', 'error');
                        loadProductionDrafts();
                        return;
                    }
                } else {
                    throw e;
                }
            }
        }
        showToast(`${ids.length}건 확정 완료`);
        loadProductionDrafts();
        rstLoadPlans();
        if (typeof loadTodayProduction === 'function') loadTodayProduction();
    } catch (e) {}
}

async function confirmDraftSession(sessionId, force = false) {
    try {
        const url = force
            ? `/api/roasting/sessions/${sessionId}/confirm?force=true`
            : `/api/roasting/sessions/${sessionId}/confirm`;
        await api(url, { method: 'POST' });
        showToast('확정 완료');
        loadProductionDrafts();
        rstLoadPlans();
        if (typeof loadTodayProduction === 'function') loadTodayProduction();
    } catch (e) {
        if (e.stockShortage) {
            const msg = e.shortages.map(s =>
                `\u2022 ${s.bean_name}: \uD604\uC7AC ${s.current_stock}kg / \uD544\uC694 ${s.need_kg}kg (\uBD80\uC871 ${s.shortage}kg)`
            ).join('\n');
            if (confirm(`\u26A0\uFE0F \uC7AC\uACE0 \uBD80\uC871 \uACBD\uACE0\n\n${msg}\n\n\uADF8\uB798\uB3C4 \uC9C4\uD589\uD558\uC2DC\uACA0\uC2B5\uB2C8\uAE4C?`)) {
                confirmDraftSession(sessionId, true);
            }
        }
    }
}

async function dismissDraft(sessionId) {
    if (!confirm('\uC774 \uAC00\uC785\uB825\uC744 \uC0AD\uC81C\uD558\uC2DC\uACA0\uC2B5\uB2C8\uAE4C?')) return;
    try {
        await api(`/api/roasting/sessions/${sessionId}`, { method: 'DELETE' });
        showToast('\uC0AD\uC81C \uC644\uB8CC');
        loadProductionDrafts();
    } catch (e) {}
}

// ============================================
// 화력/온도 슬롯
// ============================================

function _rstRenderHeatSlots() {
    const body = document.getElementById('rstHeatSlotBody');
    if (!body) return;

    // 렌더할 slot_index 목록 계산
    const stored = Object.keys(_rstHeatSlots).map(Number).sort((a, b) => a - b);
    const indices = new Set([1, 2, 3, 4, 5, 6]);  // 상시 슬롯
    stored.forEach(i => { if (i >= 7) indices.add(i); });  // 추가 슬롯만
    const sorted = Array.from(indices).sort((a, b) => a - b);
    _rstHeatSlotsRendered = sorted;

    body.innerHTML = sorted.map(idx => {
        const data = _rstHeatSlots[idx] || {};
        const tempVal = data.temp != null ? data.temp : '';
        const heatVal = data.heat != null ? data.heat : '';
        const delBtn = idx >= 7
            ? `<button class="btn-icon" onclick="rstDeleteHeatSlot(${idx})" title="삭제" style="color:var(--error);font-size:11px">✕</button>`
            : '';
        return `<tr>
            <td style="text-align:center;padding:3px;color:var(--text-muted);font-size:11px">${idx}</td>
            <td style="padding:3px"><input type="number" step="0.1" min="0" inputmode="decimal" class="rst-heat-slot-temp" data-slot="${idx}" value="${tempVal}" onblur="rstSaveHeatSlot(${idx})" onkeydown="rstHeatSlotKeydown(event, this)" style="width:100%;padding:4px 6px;border-radius:4px;border:1px solid var(--border);background:var(--bg-input);color:var(--text-primary);font-size:12px;text-align:center;font-family:monospace"></td>
            <td style="padding:3px"><input type="number" step="0.1" min="0" inputmode="decimal" class="rst-heat-slot-heat" data-slot="${idx}" value="${heatVal}" onblur="rstSaveHeatSlot(${idx})" onkeydown="rstHeatSlotKeydown(event, this)" style="width:100%;padding:4px 6px;border-radius:4px;border:1px solid var(--border);background:var(--bg-input);color:var(--text-primary);font-size:12px;text-align:center;font-family:monospace"></td>
            <td style="text-align:center;padding:3px">${delBtn}</td>
        </tr>`;
    }).join('');
}

function rstHeatSlotKeydown(event, el) {
    // 숫자 입력만 허용 — e/E (지수), +/- (부호) 차단
    if (['e', 'E', '+', '-'].includes(event.key)) {
        event.preventDefault();
        return;
    }
    // Enter → 다음 입력칸으로 포커스 이동 (blur에 의해 저장 트리거)
    if (event.key === 'Enter') {
        event.preventDefault();
        const inputs = Array.from(document.querySelectorAll('#rstHeatSlotBody .rst-heat-slot-temp, #rstHeatSlotBody .rst-heat-slot-heat'));
        const idx = inputs.indexOf(el);
        if (idx >= 0 && idx + 1 < inputs.length) {
            inputs[idx + 1].focus();
            inputs[idx + 1].select();
        } else {
            el.blur();
        }
    }
}

async function rstSaveHeatSlot(slotIndex) {
    if (!_rstSessionId) return;
    const tempInput = document.querySelector(`.rst-heat-slot-temp[data-slot="${slotIndex}"]`);
    const heatInput = document.querySelector(`.rst-heat-slot-heat[data-slot="${slotIndex}"]`);
    if (!tempInput || !heatInput) return;

    const tempStr = tempInput.value.trim();
    const heatStr = heatInput.value.trim();
    const temp = tempStr === '' ? null : parseFloat(tempStr);
    const heat = heatStr === '' ? null : parseFloat(heatStr);

    // 이전 상태와 동일하면 저장 스킵
    const prev = _rstHeatSlots[slotIndex];
    if (prev && prev.temp === temp && prev.heat === heat) return;
    if (!prev && temp === null && heat === null) return;

    try {
        const res = await api(`/api/roasting/sessions/${_rstSessionId}/heat-slots/${slotIndex}`, {
            method: 'PUT',
            body: JSON.stringify({ temp, heat }),
        });
        if (res.deleted) {
            delete _rstHeatSlots[slotIndex];
        } else {
            _rstHeatSlots[slotIndex] = { temp: res.temp, heat: res.heat };
        }
    } catch (e) {
        showToast('슬롯 저장에 실패했습니다', 'error');
    }
}

function rstAddHeatSlot() {
    // 현재 렌더된 slot_index 중 최대값 + 1 (없으면 7부터 시작)
    const max = _rstHeatSlotsRendered.length > 0
        ? Math.max(..._rstHeatSlotsRendered)
        : 6;
    const next = max + 1;
    // placeholder 플래그로 등록 (DB에는 없지만 UI에 빈 행으로 보이도록)
    _rstHeatSlots[next] = { temp: null, heat: null, _placeholder: true };
    _rstRenderHeatSlots();
}

async function rstDeleteHeatSlot(slotIndex) {
    if (slotIndex < 7) return;  // 상시 슬롯은 삭제 불가
    const existing = _rstHeatSlots[slotIndex];
    const wasPlaceholder = existing && existing._placeholder;

    // UI에서 제거
    delete _rstHeatSlots[slotIndex];
    _rstRenderHeatSlots();

    // DB에 실제 데이터가 있었다면 DELETE 호출
    if (existing && !wasPlaceholder && _rstSessionId) {
        try {
            await api(`/api/roasting/sessions/${_rstSessionId}/heat-slots/${slotIndex}`, { method: 'DELETE' });
        } catch (e) {
            showToast('슬롯 삭제에 실패했습니다', 'error');
        }
    }
}
