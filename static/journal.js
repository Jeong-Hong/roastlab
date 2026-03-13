// ============================================
// ============================================
// 생산 일지
// ============================================
function setJournalMode(mode) {
    // 버튼 활성화 토글
    document.querySelectorAll('.journal-mode-btn').forEach(btn => {
        btn.classList.toggle('active', btn.dataset.mode === mode);
    });
    // 필터 영역 토글
    document.getElementById('journalFilterDay').style.display = mode === 'day' ? '' : 'none';
    document.getElementById('journalFilterMonth').style.display = mode === 'month' ? '' : 'none';
    document.getElementById('journalFilterYear').style.display = mode === 'year' ? '' : 'none';
    document.getElementById('journalFilterRange').style.display = mode === 'range' ? '' : 'none';

    // 기본값 설정
    const now = new Date();
    if (mode === 'day' && !document.getElementById('journalDate').value) {
        document.getElementById('journalDate').value = now.toISOString().slice(0, 10);
    }
    if (mode === 'month' && !document.getElementById('journalMonth').value) {
        document.getElementById('journalMonth').value = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
    }
    if (mode === 'year' && !document.getElementById('journalYear').value) {
        document.getElementById('journalYear').value = now.getFullYear();
    }
    // 현재 모드 저장
    document.getElementById('journalFilterDay').dataset.currentMode = mode;
    loadJournal();
}

let _lastJournalData = null;

async function loadJournal() {
    // 레시피 목록 로드 (최초 1회, 로스터별 그룹)
    const recipeSel = document.getElementById('journalRecipeFilter');
    if (recipeSel.options.length <= 1) {
        try {
            const recipes = await api('/api/recipes/');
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
            let optionsHtml = '<option value="">전체 블렌딩</option>';
            sortedKeys.forEach(roasterName => {
                optionsHtml += `<optgroup label="${roasterName}">`;
                grouped[roasterName].forEach(r => {
                    optionsHtml += `<option value="${r.id}">${r.name}</option>`;
                });
                optionsHtml += '</optgroup>';
            });
            recipeSel.innerHTML = optionsHtml;
        } catch (e) { }
    }

    // 현재 모드 (기본: day)
    const modeEl = document.getElementById('journalFilterDay');
    let mode = modeEl.dataset.currentMode || 'day';

    // 최초 진입 시 기본값
    const now = new Date();
    if (mode === 'day' && !document.getElementById('journalDate').value) {
        document.getElementById('journalDate').value = now.toISOString().slice(0, 10);
    }
    if (mode === 'month' && !document.getElementById('journalMonth').value) {
        document.getElementById('journalMonth').value = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
    }

    let params = `mode=${mode}`;

    // 블렌딩 필터
    const recipeId = recipeSel.value;
    if (recipeId) params += `&recipe_id=${recipeId}`;

    if (mode === 'day') {
        const d = document.getElementById('journalDate').value;
        if (!d) return;
        params += `&date=${d}`;
    } else if (mode === 'month') {
        const m = document.getElementById('journalMonth').value;
        if (!m) {
            // 기본값 설정
            const now = new Date();
            document.getElementById('journalMonth').value = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
        }
        const [y, mo] = document.getElementById('journalMonth').value.split('-');
        params += `&year=${y}&month=${mo}`;
    } else if (mode === 'year') {
        const y = document.getElementById('journalYear').value;
        if (!y) return;
        params += `&year=${y}`;
    } else if (mode === 'range') {
        const s = document.getElementById('journalStartDate').value;
        const e = document.getElementById('journalEndDate').value;
        if (s) params += `&start_date=${s}`;
        if (e) params += `&end_date=${e}`;
    }

    try {
        const data = await api(`/api/journal/?${params}`);
        _lastJournalData = data;  // 엑셀 내보내기용 캐시
        const summary = data.summary;
        const items = data.items;

        // 요약 카드
        const yieldRate = summary.total_input_kg > 0
            ? ((summary.total_output_kg / summary.total_input_kg) * 100).toFixed(1)
            : '0.0';
        document.getElementById('journalSummary').innerHTML = `
            <div class="stat-card" style="flex:1;min-width:120px">
                <div class="stat-value">${summary.total_records}</div>
                <div class="stat-label">생산 건수</div>
            </div>
            <div class="stat-card" style="flex:1;min-width:120px">
                <div class="stat-value">${formatNumber(summary.total_batches)}</div>
                <div class="stat-label">총 배치 수</div>
            </div>
            <div class="stat-card" style="flex:1;min-width:120px">
                <div class="stat-value">${formatNumber(summary.total_input_kg)} kg</div>
                <div class="stat-label">총 투입량</div>
            </div>
            <div class="stat-card" style="flex:1;min-width:120px">
                <div class="stat-value" style="color:var(--gold)">${formatNumber(summary.total_output_kg)} kg</div>
                <div class="stat-label">총 생산량</div>
            </div>
            <div class="stat-card" style="flex:1;min-width:120px">
                <div class="stat-value" style="color:${parseFloat(yieldRate) >= 80 ? '#4ecdc4' : '#ff6b6b'}">${yieldRate}%</div>
                <div class="stat-label">수율</div>
            </div>
            <div class="stat-card" style="flex:1;min-width:120px">
                <div class="stat-value" style="color:var(--gold)">${(summary.total_shipment_kg || 0).toFixed(1)} kg</div>
                <div class="stat-label">출고량</div>
            </div>
        `;

        // 테이블
        const tbody = document.getElementById('journalTable');
        if (items.length === 0) {
            tbody.innerHTML = '<tr><td colspan="7" style="text-align:center;padding:60px 20px;color:var(--text-muted);font-size:14px">해당 기간 생산 기록이 없습니다</td></tr>';
            return;
        }

        // 일자별 그룹핑
        const grouped = {};
        items.forEach(i => {
            if (!grouped[i.date]) grouped[i.date] = [];
            grouped[i.date].push(i);
        });

        const cellPad = 'padding:10px 12px';
        const weekdays = ['일', '월', '화', '수', '목', '금', '토'];

        function fmtDate(dateStr) {
            const d = new Date(dateStr + 'T00:00:00');
            const mm = String(d.getMonth() + 1).padStart(2, '0');
            const dd = String(d.getDate()).padStart(2, '0');
            const wd = weekdays[d.getDay()];
            const wdColor = d.getDay() === 0 ? '#ff6b6b' : d.getDay() === 6 ? '#4ecdc4' : 'var(--text-primary)';
            return `${d.getFullYear()}-${mm}-${dd} <span style="color:${wdColor};font-weight:500">(${wd})</span>`;
        }

        let html = '';
        const dates = Object.keys(grouped).sort();
        dates.forEach((dt, dtIdx) => {
            const dayItems = grouped[dt];
            const dayBatches = dayItems.reduce((s, i) => s + i.batch_count, 0);
            const dayInput = dayItems.reduce((s, i) => s + i.input_kg, 0);
            const dayOutput = dayItems.reduce((s, i) => s + i.output_kg, 0);
            const topBorder = dtIdx > 0 ? 'border-top:2px solid var(--border);' : '';

            dayItems.forEach((item, idx) => {
                html += `<tr style="${idx === 0 ? topBorder : ''}">
                    <td style="padding:10px 8px;text-align:center"><input type="checkbox" class="journal-check" value="${item.id}" onchange="updateJournalBulkBar()" style="cursor:pointer;width:16px;height:16px;accent-color:var(--gold)"></td>
                    <td style="${cellPad};font-weight:${idx === 0 ? '600' : '400'};font-size:13px">${idx === 0 ? fmtDate(item.date) : ''}</td>
                    <td style="${cellPad};font-size:14px;color:var(--text-primary)">${item.recipe_name}</td>
                    <td style="${cellPad};text-align:right;font-size:14px;font-weight:600;color:var(--text-primary)">${item.batch_count}</td>
                    <td style="${cellPad};text-align:right;font-size:14px;color:var(--text-secondary)">${formatNumber(item.input_kg)} kg</td>
                    <td style="${cellPad};text-align:right;font-size:14px;font-weight:600;color:var(--gold)">${formatNumber(item.output_kg)} kg</td>
                    <td style="${cellPad};text-align:center;white-space:nowrap">
                        <button onclick="editJournalBatch(${item.id}, ${item.batch_count})" style="background:none;border:1px solid var(--gold);border-radius:4px;cursor:pointer;font-size:12px;padding:3px 8px;color:var(--gold)">수정</button>
                        <button onclick="deleteJournalEntry(${item.id})" style="background:none;border:1px solid var(--border);border-radius:4px;cursor:pointer;font-size:12px;padding:3px 8px;color:var(--text-muted);margin-left:4px">삭제</button>
                    </td>
                </tr>`;
            });

            // 일별 소계 (2건 이상)
            if (dayItems.length > 1) {
                html += `<tr style="background:rgba(255,255,255,.03)">
                    <td></td>
                    <td style="${cellPad};text-align:right;font-size:12px;color:var(--text-muted);font-weight:600">소계</td>
                    <td></td>
                    <td style="${cellPad};text-align:right;font-size:13px;font-weight:600">${dayBatches}</td>
                    <td style="${cellPad};text-align:right;font-size:13px;font-weight:600;color:var(--text-secondary)">${formatNumber(dayInput)} kg</td>
                    <td style="${cellPad};text-align:right;font-size:13px;font-weight:600;color:var(--gold)">${formatNumber(dayOutput)} kg</td>
                    <td></td>
                </tr>`;
            }
        });

        // 전체 합계
        html += `<tr style="border-top:3px solid var(--gold);background:rgba(212,175,55,.08)">
            <td></td>
            <td style="${cellPad};font-size:15px;font-weight:700;color:var(--text-primary)">합계</td>
            <td style="${cellPad};font-size:13px;color:var(--text-muted)">${dates.length}일간</td>
            <td style="${cellPad};text-align:right;font-size:15px;font-weight:700;color:var(--text-primary)">${formatNumber(summary.total_batches)}</td>
            <td style="${cellPad};text-align:right;font-size:15px;font-weight:700;color:var(--text-secondary)">${formatNumber(summary.total_input_kg)} kg</td>
            <td style="${cellPad};text-align:right;font-size:15px;font-weight:700;color:var(--gold)">${formatNumber(summary.total_output_kg)} kg</td>
            <td></td>
        </tr>`;

        tbody.innerHTML = html;
    } catch (e) {
        console.error('Journal load error:', e);
    }
}

async function editJournalBatch(logId, currentBatch) {
    document.getElementById('journalEditLogId').value = logId;
    document.getElementById('journalEditCurrent').textContent = currentBatch;
    document.getElementById('journalEditInput').value = currentBatch;
    document.getElementById('journalEditOverlay').classList.add('active');
    document.getElementById('journalEditModal').classList.add('active');
    setTimeout(() => document.getElementById('journalEditInput').select(), 100);
}

async function deleteJournalEntry(logId) {
    document.getElementById('journalDeleteLogId').value = logId;
    document.getElementById('journalDeleteOverlay').classList.add('active');
    document.getElementById('journalDeleteModal').classList.add('active');
}

function closeJournalModal() {
    document.getElementById('journalEditOverlay').classList.remove('active');
    document.getElementById('journalEditModal').classList.remove('active');
    document.getElementById('journalDeleteOverlay').classList.remove('active');
    document.getElementById('journalDeleteModal').classList.remove('active');
}

async function confirmEditBatch() {
    const logId = document.getElementById('journalEditLogId').value;
    const currentBatch = parseInt(document.getElementById('journalEditCurrent').textContent);
    const count = parseInt(document.getElementById('journalEditInput').value);
    if (!count || count < 1) { showToast('1 이상의 숫자를 입력하세요', 'error'); return; }
    if (count === currentBatch) { closeJournalModal(); return; }
    try {
        await api(`/api/production/${logId}?batch_count=${count}`, { method: 'PUT' });
        showToast(`배치 수 수정: ${currentBatch} → ${count}`);
        closeJournalModal();
        loadJournal();
    } catch (e) { showToast('수정 실패', 'error'); }
}

async function confirmDeleteEntry() {
    const logId = document.getElementById('journalDeleteLogId').value;
    try {
        await api(`/api/production/${logId}`, { method: 'DELETE' });
        showToast('생산 기록 삭제 완료');
        closeJournalModal();
        loadJournal();
    } catch (e) { showToast('삭제 실패', 'error'); }
}

// 일괄 선택/삭제
function toggleJournalSelectAll(master) {
    document.querySelectorAll('.journal-check').forEach(cb => cb.checked = master.checked);
    updateJournalBulkBar();
}

function updateJournalBulkBar() {
    const checked = document.querySelectorAll('.journal-check:checked');
    const bar = document.getElementById('journalBulkBar');
    const allCbs = document.querySelectorAll('.journal-check');
    const master = document.getElementById('journalSelectAll');
    if (checked.length > 0) {
        bar.style.display = 'flex';
        document.getElementById('journalBulkCount').textContent = `${checked.length}건 선택`;
    } else {
        bar.style.display = 'none';
    }
    if (master) master.checked = allCbs.length > 0 && checked.length === allCbs.length;
}

function clearJournalSelection() {
    document.querySelectorAll('.journal-check').forEach(cb => cb.checked = false);
    const master = document.getElementById('journalSelectAll');
    if (master) master.checked = false;
    document.getElementById('journalBulkBar').style.display = 'none';
}

async function bulkDeleteJournal() {
    const ids = Array.from(document.querySelectorAll('.journal-check:checked')).map(cb => cb.value);
    if (ids.length === 0) return;
    if (!confirm(`선택한 ${ids.length}건의 생산 기록을 삭제하시겠습니까?\n\n⚠️ 삭제 후 복구할 수 없습니다.`)) return;
    let success = 0, fail = 0;
    for (const id of ids) {
        try {
            await api(`/api/production/${id}`, { method: 'DELETE' });
            success++;
        } catch (e) { fail++; }
    }
    if (fail > 0) {
        showToast(`${success}건 삭제, ${fail}건 실패`, 'error');
    } else {
        showToast(`${success}건 삭제 완료`);
    }
    clearJournalSelection();
    loadJournal();
}

// 엑셀 내보내기
function exportJournalExcel() {
    if (!_lastJournalData || !_lastJournalData.items || _lastJournalData.items.length === 0) {
        showToast('내보낼 데이터가 없습니다', 'error');
        return;
    }
    const { summary, items } = _lastJournalData;

    // ── 공통 스타일 정의 ──
    const borderThin = { style: 'thin', color: { rgb: 'AAAAAA' } };
    const borderAll = { top: borderThin, bottom: borderThin, left: borderThin, right: borderThin };

    const headerStyle = {
        font: { bold: true, color: { rgb: 'FFFFFF' }, sz: 11 },
        fill: { fgColor: { rgb: '4A4A4A' } },
        border: borderAll,
        alignment: { horizontal: 'center', vertical: 'center' }
    };

    const headerStyleRight = {
        ...headerStyle,
        alignment: { horizontal: 'right', vertical: 'center' }
    };

    const cellStyle = {
        font: { sz: 11 },
        border: borderAll,
        alignment: { vertical: 'center' }
    };

    const cellStyleRight = {
        font: { sz: 11 },
        border: borderAll,
        alignment: { horizontal: 'right', vertical: 'center' }
    };

    const cellStyleNum = {
        font: { sz: 11 },
        border: borderAll,
        alignment: { horizontal: 'right', vertical: 'center' },
        numFmt: '#,##0.0'
    };

    const cellStyleInt = {
        font: { sz: 11 },
        border: borderAll,
        alignment: { horizontal: 'right', vertical: 'center' },
        numFmt: '#,##0'
    };

    const subtotalStyle = {
        font: { bold: true, sz: 11 },
        fill: { fgColor: { rgb: 'F0F0F0' } },
        border: borderAll,
        alignment: { vertical: 'center' }
    };

    const subtotalStyleRight = {
        font: { bold: true, sz: 11 },
        fill: { fgColor: { rgb: 'F0F0F0' } },
        border: borderAll,
        alignment: { horizontal: 'right', vertical: 'center' }
    };

    const subtotalStyleNum = {
        font: { bold: true, sz: 11 },
        fill: { fgColor: { rgb: 'F0F0F0' } },
        border: borderAll,
        alignment: { horizontal: 'right', vertical: 'center' },
        numFmt: '#,##0.0'
    };

    const subtotalStyleInt = {
        font: { bold: true, sz: 11 },
        fill: { fgColor: { rgb: 'F0F0F0' } },
        border: borderAll,
        alignment: { horizontal: 'right', vertical: 'center' },
        numFmt: '#,##0'
    };

    const totalStyle = {
        font: { bold: true, sz: 12, color: { rgb: '000000' } },
        fill: { fgColor: { rgb: 'D4AF37' } },
        border: { top: { style: 'medium', color: { rgb: '000000' } }, bottom: { style: 'medium', color: { rgb: '000000' } }, left: borderThin, right: borderThin },
        alignment: { vertical: 'center' }
    };

    const totalStyleRight = {
        ...totalStyle,
        alignment: { horizontal: 'right', vertical: 'center' }
    };

    const totalStyleNum = {
        ...totalStyle,
        alignment: { horizontal: 'right', vertical: 'center' },
        numFmt: '#,##0.0'
    };

    const totalStyleInt = {
        ...totalStyle,
        alignment: { horizontal: 'right', vertical: 'center' },
        numFmt: '#,##0'
    };

    // ── 시트1: 상세 기록 ──
    const headers1 = ['일자', '블렌딩명', '배치 수', '투입량(kg)', '생산량(kg)'];
    const ws1Data = [headers1];

    // 일자별 그룹핑
    const grouped = {};
    items.forEach(it => {
        if (!grouped[it.date]) grouped[it.date] = [];
        grouped[it.date].push(it);
    });
    const dates = Object.keys(grouped).sort();

    dates.forEach(dt => {
        const dayItems = grouped[dt];
        dayItems.forEach(it => {
            ws1Data.push([it.date, it.recipe_name, it.batch_count, it.input_kg, it.output_kg]);
        });
        if (dayItems.length > 1) {
            const dayBatches = dayItems.reduce((s, i) => s + i.batch_count, 0);
            const dayInput = dayItems.reduce((s, i) => s + i.input_kg, 0);
            const dayOutput = dayItems.reduce((s, i) => s + i.output_kg, 0);
            ws1Data.push([dt + ' 소계', '', dayBatches, dayInput, dayOutput]);
        }
    });

    ws1Data.push(['합계', '', summary.total_batches, summary.total_input_kg, summary.total_output_kg]);

    const ws1 = XLSX.utils.aoa_to_sheet(ws1Data);
    ws1['!cols'] = [{ wch: 14 }, { wch: 22 }, { wch: 10 }, { wch: 14 }, { wch: 14 }];

    // 스타일 적용 - 시트1
    const range1 = XLSX.utils.decode_range(ws1['!ref']);
    for (let R = range1.s.r; R <= range1.e.r; R++) {
        for (let C = range1.s.c; C <= range1.e.c; C++) {
            const addr = XLSX.utils.encode_cell({ r: R, c: C });
            if (!ws1[addr]) ws1[addr] = { v: '', t: 's' };
            const cell = ws1[addr];

            if (R === 0) {
                // 헤더
                cell.s = C >= 2 ? headerStyleRight : headerStyle;
            } else if (R === range1.e.r) {
                // 합계 행
                if (C === 0) cell.s = totalStyle;
                else if (C === 1) cell.s = totalStyle;
                else if (C === 2) cell.s = totalStyleInt;
                else cell.s = totalStyleNum;
            } else {
                // 소계 행 체크
                const cellA = ws1[XLSX.utils.encode_cell({ r: R, c: 0 })];
                const isSubtotal = cellA && typeof cellA.v === 'string' && cellA.v.includes('소계');
                if (isSubtotal) {
                    if (C === 0) cell.s = subtotalStyle;
                    else if (C === 1) cell.s = subtotalStyle;
                    else if (C === 2) cell.s = subtotalStyleInt;
                    else cell.s = subtotalStyleNum;
                } else {
                    // 일반 데이터
                    if (C >= 2) {
                        cell.s = C === 2 ? cellStyleInt : cellStyleNum;
                    } else {
                        cell.s = cellStyle;
                    }
                }
            }
        }
    }

    // ── 시트2: 블렌딩별 요약 ──
    const blendMap = {};
    items.forEach(it => {
        if (!blendMap[it.recipe_name]) {
            blendMap[it.recipe_name] = { batches: 0, input: 0, output: 0 };
        }
        blendMap[it.recipe_name].batches += it.batch_count;
        blendMap[it.recipe_name].input += it.input_kg;
        blendMap[it.recipe_name].output += it.output_kg;
    });

    const headers2 = ['블렌딩명', '총 배치 수', '총 투입량(kg)', '총 생산량(kg)'];
    const ws2Data = [headers2];

    Object.entries(blendMap)
        .sort((a, b) => b[1].batches - a[1].batches)
        .forEach(([name, v]) => {
            ws2Data.push([name, v.batches, Math.round(v.input * 100) / 100, Math.round(v.output * 100) / 100]);
        });

    ws2Data.push(['합계', summary.total_batches, summary.total_input_kg, summary.total_output_kg]);

    const ws2 = XLSX.utils.aoa_to_sheet(ws2Data);
    ws2['!cols'] = [{ wch: 22 }, { wch: 14 }, { wch: 16 }, { wch: 16 }];

    // 스타일 적용 - 시트2
    const range2 = XLSX.utils.decode_range(ws2['!ref']);
    for (let R = range2.s.r; R <= range2.e.r; R++) {
        for (let C = range2.s.c; C <= range2.e.c; C++) {
            const addr = XLSX.utils.encode_cell({ r: R, c: C });
            if (!ws2[addr]) ws2[addr] = { v: '', t: 's' };
            const cell = ws2[addr];

            if (R === 0) {
                cell.s = C >= 1 ? headerStyleRight : headerStyle;
            } else if (R === range2.e.r) {
                if (C === 0) cell.s = totalStyle;
                else if (C === 1) cell.s = totalStyleInt;
                else cell.s = totalStyleNum;
            } else {
                if (C === 0) cell.s = cellStyle;
                else if (C === 1) cell.s = cellStyleInt;
                else cell.s = cellStyleNum;
                // 짝수 행 배경색 (얼룩말 패턴)
                if (R % 2 === 0 && R !== range2.e.r) {
                    cell.s = {
                        ...cell.s,
                        fill: { fgColor: { rgb: 'F7F7F7' } }
                    };
                }
            }
        }
    }

    // ── 워크북 생성 ──
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws1, '상세 기록');
    XLSX.utils.book_append_sheet(wb, ws2, '블렌딩별 요약');

    // 파일명
    const modeEl = document.getElementById('journalFilterDay');
    const mode = modeEl.dataset.currentMode || 'day';
    let period = '';
    if (mode === 'day') period = document.getElementById('journalDate').value;
    else if (mode === 'month') period = document.getElementById('journalMonth').value;
    else if (mode === 'year') period = document.getElementById('journalYear').value + '년';
    else if (mode === 'range') {
        const s = document.getElementById('journalStartDate').value;
        const e = document.getElementById('journalEndDate').value;
        period = `${s}_${e}`;
    }

    XLSX.writeFile(wb, `생산일지_${period || 'export'}.xlsx`);
    showToast('엑셀 다운로드 완료');
}
