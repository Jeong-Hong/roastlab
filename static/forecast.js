// ============================================
// Weekly Production Forecast (Weighted Moving Average)
// With Shipment (Demand) Data Integration
// ============================================

let _forecastData = null;
let _showWeeklyCols = true;

const SHIPMENT_PAGE_SIZE = 15;
let _shipmentHistoryPage = 1;

function toggleWeeklyCols() {
  _showWeeklyCols = !_showWeeklyCols;
  document.querySelectorAll('.week-col').forEach(el => {
    el.style.display = _showWeeklyCols ? '' : 'none';
  });
  const btn = document.getElementById('toggleWeeklyBtn');
  if (btn) btn.textContent = _showWeeklyCols ? '주차별 숨기기' : '주차별 보기';
}

async function loadForecast(weeks = 4) {
  const tbody = document.getElementById('forecastTable');
  const weeksSelect = document.getElementById('forecastWeeks');

  if (!tbody) return;
  tbody.innerHTML = '<tr><td colspan="12" style="text-align:center;padding:40px;color:var(--text-muted)">분석 중...</td></tr>';

  try {
    const w = weeksSelect ? weeksSelect.value : weeks;
    const data = await api(`/api/production/forecast?weeks=${w}`);
    _forecastData = data;
    renderForecastSummary(data);
    renderForecastTable(data);
    renderBeanRequirements(data.green_bean_requirements || []);
    updateUploadStatus(data.has_shipment_data);
  } catch (e) {
    console.error('Forecast load error:', e);
    tbody.innerHTML = '<tr><td colspan="12" style="text-align:center;padding:40px;color:var(--error)">예측 데이터를 불러올 수 없습니다</td></tr>';
  }
}

function updateUploadStatus(hasData) {
  const statusEl = document.getElementById('shipmentDataStatus');
  if (!statusEl) return;
  if (hasData) {
    statusEl.innerHTML = '<span style="color:var(--gold);font-size:12px">출고 데이터 적용됨</span>';
  } else {
    statusEl.innerHTML = '<span style="color:var(--text-muted);font-size:12px">출고 데이터 없음</span>';
  }
}

function renderForecastSummary(data) {
  const el = document.getElementById('forecastSummary');
  if (!el) return;

  const forecasts = data.forecasts || [];
  const totalRecommended = forecasts.reduce((s, f) => s + f.recommended_kg, 0);
  const totalBatches = forecasts.reduce((s, f) => s + f.recommended_batches, 0);
  const totalShipment = forecasts.reduce((s, f) => s + (f.shipment_avg_kg || 0), 0);
  const upCount = forecasts.filter(f => f.trend === 'up').length;
  const downCount = forecasts.filter(f => f.trend === 'down').length;

  let html = `
    <div class="stat-card" style="flex:1;min-width:140px">
      <div class="stat-value">${data.weeks_analyzed}주</div>
      <div class="stat-label">분석 기간</div>
      <div class="stat-sub">${data.period_start || ''} ~ ${data.period_end || ''}</div>
    </div>
    <div class="stat-card" style="flex:1;min-width:140px">
      <div class="stat-value">${forecasts.length}</div>
      <div class="stat-label">분석 블렌딩</div>
    </div>
    <div class="stat-card" style="flex:1;min-width:140px">
      <div class="stat-value" style="color:var(--gold)">${formatNumber(totalRecommended)} kg</div>
      <div class="stat-label">추천 총 생산량</div>
    </div>
    <div class="stat-card" style="flex:1;min-width:140px">
      <div class="stat-value" style="color:var(--gold)">${totalBatches}</div>
      <div class="stat-label">추천 총 배치</div>
    </div>`;

  if (data.has_shipment_data) {
    html += `
    <div class="stat-card" style="flex:1;min-width:140px">
      <div class="stat-value" style="color:#6cb4ee">${formatNumber(totalShipment)} kg</div>
      <div class="stat-label">주간 평균 출고</div>
    </div>`;
  }

  html += `
    <div class="stat-card" style="flex:1;min-width:140px">
      <div class="stat-value">
        <span style="color:var(--gold)">${upCount}</span>
        <span style="color:var(--text-muted);font-size:14px;margin:0 4px">/</span>
        <span style="color:var(--error)">${downCount}</span>
      </div>
      <div class="stat-label">증가 / 감소</div>
    </div>`;

  el.innerHTML = html;
}

function renderForecastTable(data) {
  const tbody = document.getElementById('forecastTable');
  if (!tbody) return;

  const forecasts = data.forecasts || [];
  const weekLabels = data.week_labels || [];
  const weeks = data.weeks_analyzed || 4;
  const hasShipment = data.has_shipment_data || false;

  // Update table header
  const thead = document.getElementById('forecastThead');
  if (thead) {
    const wkDisplay = _showWeeklyCols ? '' : 'display:none;';
    let headerHtml = `
      <th style="padding:10px 12px">블렌딩</th>
      <th style="padding:10px 12px">로스터</th>`;
    weekLabels.forEach(label => {
      headerHtml += `<th class="week-col" style="text-align:right;padding:10px 8px;font-size:12px;white-space:nowrap;${wkDisplay}">${label}</th>`;
    });
    if (hasShipment) {
      headerHtml += `
      <th style="text-align:right;padding:10px 12px;color:#6cb4ee">출고 평균</th>`;
    }
    headerHtml += `
      <th style="text-align:right;padding:10px 12px">추천 생산</th>
      <th style="text-align:right;padding:10px 12px;width:70px">배치</th>
      <th style="text-align:center;padding:10px 8px;width:60px">추세</th>`;
    thead.innerHTML = `<tr>${headerHtml}</tr>`;
  }

  if (forecasts.length === 0) {
    const colSpan = 5 + weeks + (hasShipment ? 1 : 0);
    tbody.innerHTML = `<tr><td colspan="${colSpan}" style="text-align:center;padding:60px 20px;color:var(--text-muted);font-size:14px">분석 기간 내 데이터가 없습니다</td></tr>`;
    return;
  }

  const cellPad = 'padding:10px 12px';
  let html = '';
  let currentRoaster = null;

  forecasts.forEach(f => {
    // Roaster group separator
    if (f.roaster_name !== currentRoaster) {
      currentRoaster = f.roaster_name;
      const colSpan = 5 + weeks + (hasShipment ? 1 : 0);
      html += `<tr><td colspan="${colSpan}" style="padding:8px 12px;font-size:12px;font-weight:600;color:var(--gold);background:rgba(200,169,110,0.08);border-bottom:1px solid var(--gold-border);letter-spacing:1px">${currentRoaster || '미지정'}</td></tr>`;
    }

    const trendSymbol = f.trend === 'up' ? '▲' : f.trend === 'down' ? '▼' : '-';
    const trendColor = f.trend === 'up' ? 'var(--gold)' : f.trend === 'down' ? 'var(--error)' : 'var(--text-muted)';
    const trendPct = f.trend !== 'stable' ? `${Math.abs(f.trend_pct)}%` : '';

    html += '<tr>';
    html += `<td style="${cellPad};font-size:14px;color:var(--text-primary);font-weight:500;padding-left:24px">${f.recipe_name}</td>`;
    html += `<td style="${cellPad};font-size:13px;color:var(--text-muted)">${f.roaster_name}</td>`;

    // Weekly production data (hidden by default)
    const wkDisplay = _showWeeklyCols ? '' : 'display:none;';
    const maxWeekly = Math.max(...f.weekly_data, 1);
    f.weekly_data.forEach(val => {
      const barWidth = Math.round((val / maxWeekly) * 100);
      const isEmpty = val === 0;
      html += `<td class="week-col" style="text-align:right;padding:10px 8px;font-size:13px;color:${isEmpty ? 'var(--text-muted)' : 'var(--text-secondary)'};${wkDisplay}">
        <div style="position:relative">
          <div style="position:absolute;bottom:0;left:0;right:0;height:3px;background:var(--bg-elevated);border-radius:2px">
            <div style="width:${barWidth}%;height:100%;background:var(--gold-border);border-radius:2px"></div>
          </div>
          ${isEmpty ? '-' : formatNumber(val)}
        </div>
      </td>`;
    });

    if (hasShipment) {
      const shipAvg = f.shipment_avg_kg || 0;
      html += `<td style="text-align:right;${cellPad};font-size:14px;font-weight:600;color:#6cb4ee">${shipAvg > 0 ? formatNumber(shipAvg) + ' kg' : '-'}</td>`;
    }
    html += `<td style="text-align:right;${cellPad};font-size:14px;font-weight:600;color:var(--gold)">${formatNumber(f.recommended_kg)} kg</td>`;
    html += `<td style="text-align:right;${cellPad};font-size:14px;font-weight:700;color:var(--text-primary)">${f.recommended_batches}</td>`;
    html += `<td style="text-align:center;padding:10px 8px">
      <span style="color:${trendColor};font-weight:600;font-size:13px">${trendSymbol}</span>
      <span style="color:${trendColor};font-size:11px;margin-left:2px">${trendPct}</span>
    </td>`;

    html += '</tr>';
  });

  // Total row
  const totalRecommendedKg = forecasts.reduce((s, f) => s + f.recommended_kg, 0);
  const totalBatches = forecasts.reduce((s, f) => s + f.recommended_batches, 0);
  const totalShipKg = forecasts.reduce((s, f) => s + (f.shipment_avg_kg || 0), 0);
  const wkDisplayTotal = _showWeeklyCols ? '' : 'display:none;';
  const emptyWeekCols = weekLabels.map(() => `<td class="week-col" style="${wkDisplayTotal}"></td>`).join('');

  html += `<tr style="border-top:2px solid var(--gold);background:rgba(200,169,110,0.06)">
    <td style="${cellPad};font-size:14px;font-weight:700;color:var(--text-primary)">합계</td>
    <td></td>
    ${emptyWeekCols}`;
  if (hasShipment) {
    html += `<td style="text-align:right;${cellPad};font-size:15px;font-weight:700;color:#6cb4ee">${formatNumber(totalShipKg)} kg</td>`;
  }
  html += `
    <td style="text-align:right;${cellPad};font-size:15px;font-weight:700;color:var(--gold)">${formatNumber(totalRecommendedKg)} kg</td>
    <td style="text-align:right;${cellPad};font-size:15px;font-weight:700;color:var(--text-primary)">${totalBatches}</td>
    <td></td>
  </tr>`;

  tbody.innerHTML = html;
}

// ── Shipment Excel Upload ──

let _shipmentEventsInit = false;

function openShipmentUploadModal() {
  // Reset state
  const dropZone = document.getElementById('shipmentDropZone');
  const fileInput = document.getElementById('shipmentFileInput');
  const resultEl = document.getElementById('shipmentUploadResult');
  const uploadBtn = document.getElementById('shipmentUploadBtn');

  if (dropZone) {
    dropZone.innerHTML = `
      <div style="font-size:14px;color:var(--text-muted);margin-bottom:8px">엑셀 파일(.xlsx, .xls)을 드래그하거나 클릭하여 선택</div>
      <div style="font-size:12px;color:var(--text-muted)">여러 파일 동시 선택 가능 | 필수 헤더: 공급처 상품명, 출고량, 주문일</div>
    `;
  }
  if (fileInput) fileInput.value = '';
  if (resultEl) resultEl.style.display = 'none';
  if (uploadBtn) {
    uploadBtn.disabled = true;
    uploadBtn.style.opacity = '0.5';
    uploadBtn.style.cursor = 'not-allowed';
    uploadBtn.textContent = '업로드';
  }

  // Bind events once
  if (!_shipmentEventsInit && dropZone && fileInput) {
    dropZone.addEventListener('click', () => fileInput.click());
    dropZone.addEventListener('dragover', (e) => {
      e.preventDefault();
      dropZone.style.borderColor = 'var(--gold)';
    });
    dropZone.addEventListener('dragleave', () => {
      dropZone.style.borderColor = 'var(--border)';
    });
    dropZone.addEventListener('drop', (e) => {
      e.preventDefault();
      dropZone.style.borderColor = 'var(--border)';
      if (e.dataTransfer.files.length > 0) {
        fileInput.files = e.dataTransfer.files;
        onShipmentFileSelected(fileInput.files);
      }
    });
    fileInput.addEventListener('change', () => {
      if (fileInput.files.length > 0) {
        onShipmentFileSelected(fileInput.files);
      }
    });
    _shipmentEventsInit = true;
  }

  openModal('shipmentUploadModal');
  loadShipmentHistory(1);
}

function onShipmentFileSelected(files) {
  const dropZone = document.getElementById('shipmentDropZone');
  const uploadBtn = document.getElementById('shipmentUploadBtn');
  const count = files.length;
  if (dropZone) {
    if (count === 1) {
      dropZone.innerHTML = `
        <div style="font-size:14px;color:var(--gold);font-weight:500">${files[0].name}</div>
        <div style="font-size:12px;color:var(--text-muted);margin-top:4px">${(files[0].size / 1024).toFixed(1)} KB</div>
      `;
    } else {
      const totalSize = Array.from(files).reduce((s, f) => s + f.size, 0);
      dropZone.innerHTML = `
        <div style="font-size:14px;color:var(--gold);font-weight:500">${count}개 파일 선택됨</div>
        <div style="font-size:12px;color:var(--text-muted);margin-top:4px">총 ${(totalSize / 1024).toFixed(1)} KB</div>
      `;
    }
  }
  if (uploadBtn) {
    uploadBtn.disabled = false;
    uploadBtn.style.opacity = '1';
    uploadBtn.style.cursor = 'pointer';
  }
}

async function executeShipmentUpload() {
  console.log('[ShipmentUpload] executeShipmentUpload called');
  const fileInput = document.getElementById('shipmentFileInput');
  const resultEl = document.getElementById('shipmentUploadResult');
  const uploadBtn = document.getElementById('shipmentUploadBtn');

  if (!fileInput || !fileInput.files.length) {
    console.log('[ShipmentUpload] No files selected');
    return;
  }

  const files = Array.from(fileInput.files);
  console.log(`[ShipmentUpload] Uploading ${files.length} files`);
  uploadBtn.disabled = true;
  uploadBtn.style.opacity = '0.5';
  uploadBtn.textContent = `업로드 중... (0/${files.length})`;
  resultEl.style.display = 'none';

  let totalResult = { total_rows: 0, matched_rows: 0, saved_rows: 0, unmatched_names: new Set(), date_range_min: null, date_range_max: null };
  let errorFiles = [];

  for (let i = 0; i < files.length; i++) {
    uploadBtn.textContent = `업로드 중... (${i + 1}/${files.length})`;
    const formData = new FormData();
    formData.append('file', files[i]);
    console.log(`[ShipmentUpload] Uploading file ${i + 1}: ${files[i].name}`);

    try {
      const response = await fetch('/api/shipment/upload', { method: 'POST', body: formData });
      console.log(`[ShipmentUpload] Response status: ${response.status}`);
      const data = await response.json();
      console.log(`[ShipmentUpload] Response data:`, data);
      if (!response.ok) throw new Error(data.detail || '업로드 실패');

      totalResult.total_rows += data.total_rows;
      totalResult.matched_rows += data.matched_rows;
      totalResult.saved_rows += data.saved_rows;
      if (data.unmatched_names) data.unmatched_names.forEach(n => totalResult.unmatched_names.add(n));
      if (data.date_range) {
        const [minD, maxD] = data.date_range.split(' ~ ');
        if (!totalResult.date_range_min || minD < totalResult.date_range_min) totalResult.date_range_min = minD;
        if (!totalResult.date_range_max || maxD > totalResult.date_range_max) totalResult.date_range_max = maxD;
      }
    } catch (e) {
      console.error(`[ShipmentUpload] Error uploading ${files[i].name}:`, e);
      errorFiles.push({ name: files[i].name, error: e.message });
    }
  }

  const unmatchedArr = Array.from(totalResult.unmatched_names).sort();
  const dateRange = totalResult.date_range_min ? `${totalResult.date_range_min} ~ ${totalResult.date_range_max}` : '-';

  let resultHtml = `
    <div style="background:var(--bg-elevated);border-radius:8px;padding:16px;border:1px solid var(--border)">
      <div style="font-size:14px;font-weight:600;color:var(--text-primary);margin-bottom:8px">업로드 결과 (${files.length}개 파일)</div>
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;font-size:13px">
        <div style="color:var(--text-muted)">전체 행</div><div style="color:var(--text-primary)">${totalResult.total_rows}건</div>
        <div style="color:var(--text-muted)">매칭 성공</div><div style="color:var(--gold)">${totalResult.matched_rows}건</div>
        <div style="color:var(--text-muted)">저장 완료</div><div style="color:var(--gold)">${totalResult.saved_rows}건</div>
        <div style="color:var(--text-muted)">기간</div><div style="color:var(--text-primary)">${dateRange}</div>
      </div>`;

  if (errorFiles.length > 0) {
    resultHtml += `
      <div style="margin-top:12px;padding-top:12px;border-top:1px solid var(--border)">
        <div style="font-size:12px;color:var(--error);margin-bottom:4px">실패 파일 (${errorFiles.length}건)</div>
        <div style="font-size:12px;color:var(--text-muted)">${errorFiles.map(f => `${f.name}: ${f.error}`).join('<br>')}</div>
      </div>`;
  }
  if (unmatchedArr.length > 0) {
    resultHtml += `
      <div style="margin-top:12px;padding-top:12px;border-top:1px solid var(--border)">
        <div style="font-size:12px;color:var(--error);margin-bottom:4px">매칭 실패 상품명 (${unmatchedArr.length}건)</div>
        <div style="font-size:12px;color:var(--text-muted)">${unmatchedArr.join(', ')}</div>
      </div>`;
  }
  resultHtml += '</div>';
  resultEl.innerHTML = resultHtml;
  resultEl.style.display = 'block';

  if (totalResult.saved_rows > 0) loadForecast();
  loadShipmentHistory(1);

  uploadBtn.disabled = false;
  uploadBtn.style.opacity = '1';
  uploadBtn.textContent = '업로드';
}

async function deleteAllShipmentData() {
  if (!confirm('모든 출고 데이터를 삭제하시겠습니까?\n이 작업은 되돌릴 수 없습니다.')) return;

  try {
    const response = await fetch('/api/shipment/details/all', { method: 'DELETE' });
    const data = await response.json();
    if (!response.ok) throw new Error(data.detail || '삭제 실패');

    const resultEl = document.getElementById('shipmentUploadResult');
    if (resultEl) {
      resultEl.innerHTML = `<div style="color:var(--gold);font-size:13px;padding:12px;background:var(--bg-elevated);border-radius:8px">${data.message}</div>`;
      resultEl.style.display = 'block';
    }
    loadForecast();
    loadShipmentHistory(1);
  } catch (e) {
    alert('삭제 실패: ' + e.message);
  }
}

// ── Shipment History (Modal Table with Pagination) ──

async function loadShipmentHistory(page = 1) {
  _shipmentHistoryPage = page;
  const tbody = document.getElementById('shipmentHistoryBody');
  const emptyEl = document.getElementById('shipmentHistoryEmpty');
  const tableWrap = document.getElementById('shipmentHistoryTable')?.parentElement;
  const countEl = document.getElementById('shipmentHistoryCount');
  const paginationEl = document.getElementById('shipmentHistoryPagination');

  if (!tbody) return;

  tbody.innerHTML = `<tr><td colspan="3" style="text-align:center;padding:20px;color:var(--text-muted);font-size:13px">불러오는 중...</td></tr>`;
  if (emptyEl) emptyEl.style.display = 'none';
  if (tableWrap) tableWrap.style.display = '';

  try {
    const data = await api(`/api/shipment/uploads?page=${page}&page_size=${SHIPMENT_PAGE_SIZE}`);
    const items = data.items || [];
    const total = data.total || 0;

    if (countEl) countEl.textContent = total > 0 ? `(${total}회)` : '';

    if (items.length === 0) {
      tbody.innerHTML = '';
      if (tableWrap) tableWrap.style.display = 'none';
      if (emptyEl) emptyEl.style.display = 'block';
      if (paginationEl) paginationEl.innerHTML = '';
      return;
    }

    if (emptyEl) emptyEl.style.display = 'none';
    if (tableWrap) tableWrap.style.display = '';

    tbody.innerHTML = items.map(r => {
      const shortName = r.filename.length > 25 ? r.filename.substring(0, 22) + '...' : r.filename;
      return `
      <tr title="${r.filename}">
        <td style="padding:6px 12px;font-size:13px;color:var(--text-primary);font-weight:500;max-width:180px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${shortName}</td>
        <td style="padding:6px 12px;font-size:12px;color:var(--text-muted)">${r.uploaded_at}</td>
        <td style="padding:6px 12px;font-size:13px;text-align:right;color:var(--gold);font-weight:600">${r.saved_rows}건</td>
      </tr>
    `;
    }).join('');

    // Render pagination
    if (paginationEl) {
      const totalPages = Math.ceil(total / SHIPMENT_PAGE_SIZE);
      if (totalPages <= 1) {
        paginationEl.innerHTML = '';
      } else {
        let html = `<div class="pagination-info">총 ${total}건 · ${page} / ${totalPages} 페이지</div>`;
        html += '<div class="pagination-btns">';
        html += `<button class="pagination-btn" ${page <= 1 ? 'disabled' : ''} onclick="loadShipmentHistory(${page - 1})">‹ 이전</button>`;

        let startP = Math.max(1, page - 3);
        let endP = Math.min(totalPages, startP + 6);
        if (endP - startP < 6) startP = Math.max(1, endP - 6);

        if (startP > 1) html += `<button class="pagination-btn" onclick="loadShipmentHistory(1)">1</button>`;
        if (startP > 2) html += '<span class="pagination-dots">…</span>';
        for (let i = startP; i <= endP; i++) {
          html += `<button class="pagination-btn ${i === page ? 'active' : ''}" onclick="loadShipmentHistory(${i})">${i}</button>`;
        }
        if (endP < totalPages - 1) html += '<span class="pagination-dots">…</span>';
        if (endP < totalPages) html += `<button class="pagination-btn" onclick="loadShipmentHistory(${totalPages})">${totalPages}</button>`;

        html += `<button class="pagination-btn" ${page >= totalPages ? 'disabled' : ''} onclick="loadShipmentHistory(${page + 1})">다음 ›</button>`;
        html += '</div>';
        paginationEl.innerHTML = html;
      }
    }
  } catch (e) {
    console.error('Shipment history load error:', e);
    tbody.innerHTML = `<tr><td colspan="4" style="text-align:center;padding:20px;color:var(--error);font-size:13px">데이터를 불러올 수 없습니다</td></tr>`;
  }
}

function switchJournalView(view) {
  const journalContent = document.getElementById('journalContent');
  const forecastContent = document.getElementById('forecastContent');
  const btnJournal = document.getElementById('viewBtnJournal');
  const btnForecast = document.getElementById('viewBtnForecast');
  const excelBtn = document.getElementById('journalExcelBtn');

  if (view === 'forecast') {
    journalContent.style.display = 'none';
    forecastContent.style.display = 'block';
    btnJournal.classList.remove('active');
    btnForecast.classList.add('active');
  if (excelBtn) excelBtn.style.display = 'none';
    loadForecast();
  } else {
    journalContent.style.display = 'block';
    forecastContent.style.display = 'none';
    btnJournal.classList.add('active');
    btnForecast.classList.remove('active');
    if (excelBtn) excelBtn.style.display = '';
  }
}

// ============================================
// Forecast Tab (Standalone)
// ============================================

function loadForecastTab() {
  loadForecast();
}

// ============================================
// Green Bean Requirements Rendering
// ============================================

function renderBeanRequirements(requirements) {
  const section = document.getElementById('beanRequirementsSection');
  const container = document.getElementById('beanRequirementsContent');
  if (!section || !container) return;

  if (!requirements || requirements.length === 0) {
    section.style.display = 'none';
    return;
  }

  section.style.display = '';

  // Sort: danger first, then warning, then safe
  const order = { danger: 0, warning: 1, safe: 2 };
  const sorted = [...requirements].sort((a, b) => {
    const d = (order[a.status] || 2) - (order[b.status] || 2);
    return d !== 0 ? d : b.required_kg - a.required_kg;
  });

  const counts = { danger: 0, warning: 0, safe: 0 };
  sorted.forEach(r => counts[r.status] = (counts[r.status] || 0) + 1);

  // Summary badges
  const badges = [];
  if (counts.danger > 0) {
    badges.push(`<span style="display:inline-flex;align-items:center;gap:4px;padding:4px 10px;border-radius:20px;font-size:12px;font-weight:600;background:#fce4ec;color:#c62828">
      <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><path d="M12 9v4"/><path d="M12 17h.01"/><path d="M10.29 3.86L1.82 18a2 2 0 001.71 3h16.94a2 2 0 001.71-3L13.71 3.86a2 2 0 00-3.42 0z"/></svg>
      부족 ${counts.danger}건</span>`);
  }
  if (counts.warning > 0) {
    badges.push(`<span style="display:inline-flex;align-items:center;gap:4px;padding:4px 10px;border-radius:20px;font-size:12px;font-weight:600;background:#fff8e1;color:#e65100">
      빠듯 ${counts.warning}건</span>`);
  }
  badges.push(`<span style="display:inline-flex;align-items:center;gap:4px;padding:4px 10px;border-radius:20px;font-size:12px;font-weight:500;background:var(--bg-hover);color:var(--text-muted)">
    여유 ${counts.safe}건</span>`);

  // Alert cards (danger + warning)
  const dangerWarning = sorted.filter(r => r.status === 'danger' || r.status === 'warning');
  const safe = sorted.filter(r => r.status === 'safe');

  const alertCards = dangerWarning.map(r => {
    const isDanger = r.status === 'danger';
    const borderColor = isDanger ? '#ef5350' : '#ffa726';
    const bgColor = isDanger ? '#fce4ec' : '#fff8e1';
    const iconColor = isDanger ? '#c62828' : '#e65100';
    const label = isDanger ? '부족' : '빠듯';

    return `<div style="border:1px solid ${borderColor};border-left:4px solid ${borderColor};border-radius:10px;padding:14px 16px;background:${bgColor}">
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px">
        <span style="font-weight:600;font-size:14px;color:var(--text-primary)">${r.bean_name}</span>
        <span style="font-size:11px;font-weight:600;color:${iconColor};padding:2px 8px;border-radius:12px;background:rgba(255,255,255,0.6)">${label}</span>
      </div>
      <div style="display:flex;gap:20px;font-size:13px">
        <div><span style="color:var(--text-muted)">필요</span> <strong>${r.required_kg.toLocaleString()}kg</strong></div>
        <div><span style="color:var(--text-muted)">재고</span> <strong>${r.current_stock_kg.toLocaleString()}kg</strong></div>
        <div><span style="color:var(--text-muted)">차이</span> <strong style="color:${iconColor}">${r.diff_kg.toLocaleString()}kg</strong></div>
      </div>
    </div>`;
  }).join('');

  // Safe items - compact list
  const safeRows = safe.map(r => {
    return `<div style="display:flex;align-items:center;padding:8px 0;border-bottom:1px solid var(--border);gap:8px">
      <span style="flex:1;font-size:13px;font-weight:500;color:var(--text-primary)">${r.bean_name}</span>
      <span style="font-size:12px;color:var(--text-muted);min-width:70px;text-align:right">${r.required_kg.toLocaleString()}kg</span>
      <span style="font-size:12px;color:var(--text-muted);min-width:5px;text-align:center">/</span>
      <span style="font-size:12px;color:var(--success, #43a047);min-width:80px;text-align:right;font-weight:500">${r.current_stock_kg.toLocaleString()}kg</span>
    </div>`;
  }).join('');

  container.innerHTML = `
    <div class="card" style="padding:20px">
      <div style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:8px;margin-bottom:16px">
        <h3 style="margin:0;font-size:15px;font-weight:600;color:var(--text-primary)">생두 소요량</h3>
        <div style="display:flex;gap:6px;flex-wrap:wrap">${badges.join('')}</div>
      </div>

      ${dangerWarning.length > 0 ? `
        <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(280px,1fr));gap:10px;margin-bottom:16px">
          ${alertCards}
        </div>
      ` : ''}

      ${safe.length > 0 ? `
        <details ${dangerWarning.length === 0 ? 'open' : ''}>
          <summary style="cursor:pointer;font-size:13px;font-weight:500;color:var(--text-muted);padding:4px 0;user-select:none">
            재고 여유 (${safe.length}건)
          </summary>
          <div style="padding:4px 0">${safeRows}</div>
        </details>
      ` : ''}
    </div>`;
}

