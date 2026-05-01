/**
 * ROAST LAB - 프론트엔드 애플리케이션
 * 모든 API 연동 및 UI 로직
 */

const API = '';

// ============================================
// 인증 관리
// ============================================
function getToken() { return localStorage.getItem('roastlab-token'); }
function setToken(token) { localStorage.setItem('roastlab-token', token); }
function clearToken() { localStorage.removeItem('roastlab-token'); localStorage.removeItem('roastlab-user'); }
function getUserInfo() {
    try { return JSON.parse(localStorage.getItem('roastlab-user')); }
    catch { return null; }
}
function setUserInfo(user) { localStorage.setItem('roastlab-user', JSON.stringify(user)); }

// 일반 사용자 허용 탭
const USER_ALLOWED_TABS = ['dashboard', 'roasting', 'roasting-records', 'forecast', 'journal'];

function showLoginPage() {
    document.getElementById('loginPage').style.display = 'flex';
    document.getElementById('sidebar').style.display = 'none';
    document.getElementById('mainContent').style.display = 'none';
    document.getElementById('mobileMenuToggle').style.display = 'none';
    const chatBtn = document.getElementById('chatFloatBtn');
    const chatPanel = document.getElementById('chatPanel');
    if (chatBtn) chatBtn.style.display = 'none';
    if (chatPanel) chatPanel.style.display = 'none';
}

function showApp() {
    document.getElementById('loginPage').style.display = 'none';
    document.getElementById('sidebar').style.display = '';
    document.getElementById('mainContent').style.display = '';
    document.getElementById('mobileMenuToggle').style.display = '';
    const chatBtn = document.getElementById('chatFloatBtn');
    const chatPanel = document.getElementById('chatPanel');
    if (chatBtn) chatBtn.style.display = '';
    if (chatPanel) chatPanel.style.display = '';
}

async function doLogin() {
    const username = document.getElementById('loginUsername').value.trim();
    const password = document.getElementById('loginPassword').value;
    const errorEl = document.getElementById('loginError');
    errorEl.textContent = '';

    if (!username || !password) {
        errorEl.textContent = '아이디와 비밀번호를 입력하세요.';
        return;
    }

    try {
        const resp = await fetch(API + '/api/auth/login', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ username, password }),
        });
        const data = await resp.json();
        if (!resp.ok) {
            errorEl.textContent = data.detail || '로그인에 실패했습니다.';
            return;
        }
        setToken(data.access_token);
        if (data.must_change_password) {
            await showForcePasswordChange();
            return;
        }
        await initApp();
    } catch (e) {
        errorEl.textContent = '서버에 연결할 수 없습니다.';
    }
}

function doLogout() {
    clearToken();
    showLoginPage();
    document.getElementById('loginUsername').value = '';
    document.getElementById('loginPassword').value = '';
    document.getElementById('loginError').textContent = '';
}

async function showForcePasswordChange() {
    const card = document.querySelector('.login-card');
    card.innerHTML = `
        <div class="login-logo">R</div>
        <h2>ROAST LAB</h2>
        <p style="color:var(--text-secondary);margin-bottom:8px;">초기 비밀번호를 변경해야 합니다</p>
        <input type="password" id="newPw1" class="form-control" placeholder="새 비밀번호 (4자 이상)"
               style="margin-bottom:12px;text-align:center;">
        <input type="password" id="newPw2" class="form-control" placeholder="새 비밀번호 확인"
               style="margin-bottom:16px;text-align:center;"
               onkeydown="if(event.key==='Enter')submitForcePasswordChange()">
        <button onclick="submitForcePasswordChange()" class="btn btn-primary" style="width:100%;padding:10px;">비밀번호 변경</button>
        <p id="pwChangeError" style="color:var(--red);margin-top:12px;font-size:13px;min-height:20px;"></p>
    `;
    document.getElementById('loginPage').style.display = 'flex';
}

async function submitForcePasswordChange() {
    const pw1 = document.getElementById('newPw1').value;
    const pw2 = document.getElementById('newPw2').value;
    const errorEl = document.getElementById('pwChangeError');
    errorEl.textContent = '';

    if (pw1.length < 4) { errorEl.textContent = '비밀번호는 4자 이상이어야 합니다.'; return; }
    if (pw1 !== pw2) { errorEl.textContent = '비밀번호가 일치하지 않습니다.'; return; }

    try {
        const resp = await fetch(API + '/api/auth/me/password', {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + getToken() },
            body: JSON.stringify({ current_password: '_force_change_', new_password: pw1 }),
        });

        if (!resp.ok) {
            // 현재 비밀번호 검증 우회 — 서버에서 처리 필요
            // fallback: 직접 로그인 페이지로
            errorEl.textContent = '변경에 실패했습니다. 관리자에게 문의하세요.';
            return;
        }
        showToast('비밀번호가 변경되었습니다.');
        // 로그인 페이지 복원 후 재로그인
        location.reload();
    } catch (e) {
        errorEl.textContent = '서버에 연결할 수 없습니다.';
    }
}

function applyRoleRestrictions(role) {
    const userNameEl = document.getElementById('currentUserName');
    const userInfo = getUserInfo();
    if (userNameEl && userInfo) {
        const roleLabel = role === 'admin' ? '관리자' : '일반';
        userNameEl.textContent = `${userInfo.display_name || userInfo.username} (${roleLabel})`;
    }

    if (role === 'admin') {
        // 관리자: 전체 탭 표시
        document.querySelectorAll('.nav-item[data-tab]').forEach(el => el.style.display = '');
        document.querySelectorAll('.nav-group-label').forEach(el => el.style.display = '');
        return;
    }

    // 일반 사용자: 허용 탭만 표시
    document.querySelectorAll('.nav-item[data-tab]').forEach(el => {
        el.style.display = USER_ALLOWED_TABS.includes(el.dataset.tab) ? '' : 'none';
    });

    // 빈 그룹 레이블 숨기기
    document.querySelectorAll('.nav-group-label').forEach(label => {
        let nextEl = label.nextElementSibling;
        let hasVisible = false;
        while (nextEl && !nextEl.classList.contains('nav-group-label')) {
            if (nextEl.classList.contains('nav-item') && nextEl.style.display !== 'none') {
                hasVisible = true;
                break;
            }
            nextEl = nextEl.nextElementSibling;
        }
        label.style.display = hasVisible ? '' : 'none';
    });
}

async function initApp() {
    const token = getToken();
    if (!token) { showLoginPage(); return; }
    try {
        const resp = await fetch(API + '/api/auth/me', {
            headers: { 'Authorization': 'Bearer ' + token },
        });
        if (!resp.ok) { clearToken(); showLoginPage(); return; }
        const user = await resp.json();
        setUserInfo(user);
        applyRoleRestrictions(user.role);
        showApp();
        // 일반 사용자는 허용된 첫번째 탭으로, admin은 대시보드로
        const defaultTab = user.role === 'admin' ? 'dashboard' : USER_ALLOWED_TABS[0];
        switchTab(defaultTab);
    } catch {
        clearToken();
        showLoginPage();
    }
}

// Theme
function setTheme(theme) {
    document.documentElement.setAttribute('data-theme', theme);
    localStorage.setItem('roastlab-theme', theme);
    document.querySelectorAll('[data-theme-btn]').forEach(btn => {
        btn.style.borderColor = btn.dataset.themeBtn === theme ? 'var(--gold)' : 'transparent';
    });
}
(function initTheme() {
    const saved = localStorage.getItem('roastlab-theme') || 'dark';
    document.documentElement.setAttribute('data-theme', saved);
    document.addEventListener('DOMContentLoaded', () => {
        document.querySelectorAll('[data-theme-btn]').forEach(btn => {
            btn.style.borderColor = btn.dataset.themeBtn === saved ? 'var(--gold)' : 'transparent';
        });
        // Auto-wrap data tables for responsive scroll
        document.querySelectorAll('.data-table').forEach(table => {
            if (!table.parentElement.classList.contains('table-responsive')) {
                const wrapper = document.createElement('div');
                wrapper.className = 'table-responsive';
                table.parentElement.insertBefore(wrapper, table);
                wrapper.appendChild(table);
            }
        });
        // 인증 확인 후 앱 초기화
        initApp();
    });
})();

// ============================================
// 유틸리티
// ============================================
function showToast(message, type = 'success') {
    const container = document.getElementById('toastContainer');
    const toast = document.createElement('div');
    toast.className = `toast ${type}`;
    toast.textContent = message;
    container.appendChild(toast);
    setTimeout(() => toast.remove(), 3000);
}

function formatNumber(num) {
    if (num === null || num === undefined) return '0';
    const n = Number(num);
    // 소수점이 있으면 1자리까지 표시, 정수는 그대로
    if (n % 1 !== 0) {
        return n.toLocaleString('ko-KR', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
    }
    return n.toLocaleString('ko-KR');
}

function formatDate(dateStr) {
    if (!dateStr) return '-';
    const d = new Date(dateStr);
    return d.toLocaleDateString('ko-KR');
}

function formatDateTime(dateStr) {
    if (!dateStr) return '-';
    const d = new Date(dateStr);
    return d.toLocaleDateString('ko-KR') + ' ' + d.toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit' });
}

function todayStr() {
    return new Date().toISOString().split('T')[0];
}

function currentMonthStr() {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

async function api(url, options = {}) {
    try {
        const token = getToken();
        const headers = { 'Content-Type': 'application/json', ...options.headers };
        if (token) headers['Authorization'] = 'Bearer ' + token;
        const resp = await fetch(API + url, {
            ...options,
            headers,
        });
        if (resp.status === 401) {
            clearToken();
            showLoginPage();
            throw new Error('인증이 만료되었습니다. 다시 로그인하세요.');
        }
        if (!resp.ok) {
            const err = await resp.json().catch(() => ({}));
            let msg = `HTTP ${resp.status}`;
            if (err.detail) {
                if (typeof err.detail === 'string') {
                    msg = err.detail;
                } else if (Array.isArray(err.detail)) {
                    msg = err.detail.map(e => e.msg || e.message || JSON.stringify(e)).join(', ');
                } else if (err.detail.shortages) {
                    // 422 재고 부족: 구조화된 에러로 전달
                    const stockErr = new Error(err.detail.message || '재고 부족');
                    stockErr.stockShortage = true;
                    stockErr.shortages = err.detail.shortages;
                    throw stockErr;
                } else {
                    msg = JSON.stringify(err.detail);
                }
            }
            throw new Error(msg);
        }
        if (resp.status === 204) return null;
        return await resp.json();
    } catch (e) {
        // 422 재고 부족 에러는 toast 없이 구조화 데이터로 전달
        if (e.stockShortage) throw e;
        showToast(e.message, 'error');
        throw e;
    }
}

// ============================================
// 공용 페이지네이션 렌더러
// ============================================
function renderPagination(containerId, total, currentPage, loadFn) {
    const container = document.getElementById(containerId);
    if (!container) return;
    const totalPages = Math.ceil(total / PAGE_SIZE);
    if (totalPages <= 1) { container.innerHTML = ''; return; }

    let html = `<div class="pagination-info">총 ${total}건 · ${currentPage} / ${totalPages} 페이지</div>`;
    html += '<div class="pagination-btns">';

    // 이전
    html += `<button class="pagination-btn" ${currentPage <= 1 ? 'disabled' : ''} onclick="(${loadFn.name})(${currentPage - 1})">‹ 이전</button>`;

    // 페이지 번호 (최대 7개)
    let startP = Math.max(1, currentPage - 3);
    let endP = Math.min(totalPages, startP + 6);
    if (endP - startP < 6) startP = Math.max(1, endP - 6);

    if (startP > 1) html += `<button class="pagination-btn" onclick="(${loadFn.name})(1)">1</button>`;
    if (startP > 2) html += '<span class="pagination-dots">…</span>';

    for (let i = startP; i <= endP; i++) {
        html += `<button class="pagination-btn ${i === currentPage ? 'active' : ''}" onclick="(${loadFn.name})(${i})">${i}</button>`;
    }

    if (endP < totalPages - 1) html += '<span class="pagination-dots">…</span>';
    if (endP < totalPages) html += `<button class="pagination-btn" onclick="(${loadFn.name})(${totalPages})">${totalPages}</button>`;

    // 다음
    html += `<button class="pagination-btn" ${currentPage >= totalPages ? 'disabled' : ''} onclick="(${loadFn.name})(${currentPage + 1})">다음 ›</button>`;
    html += '</div>';

    container.innerHTML = html;
}

// ============================================
// 탭 전환
// ============================================
function switchTab(tabName) {
    // 역할별 접근 제한 — 허용되지 않은 탭 차단
    const user = getUserInfo();
    if (user && user.role !== 'admin' && !USER_ALLOWED_TABS.includes(tabName)) {
        showToast('접근 권한이 없는 페이지입니다.', 'error');
        return;
    }

    // Close mobile sidebar on tab switch
    if (window.innerWidth <= 1024) {
        const sidebar = document.getElementById('sidebar');
        const overlay = document.getElementById('sidebarOverlay');
        if (sidebar) sidebar.classList.remove('open');
        if (overlay) overlay.classList.remove('visible');
    }

    // 네비게이션 활성 표시
    document.querySelectorAll('.nav-item').forEach(el => {
        el.classList.toggle('active', el.dataset.tab === tabName);
    });
    // 페이지 전환
    document.querySelectorAll('.page').forEach(el => {
        el.classList.toggle('active', el.id === `page-${tabName}`);
    });
    // 데이터 로드
    const loaders = {
        'dashboard': loadDashboard,
        'suppliers': loadSuppliers,
        'green-beans': loadGreenBeans,
        'roasters': loadRoasters,
        'recipes': loadRecipes,
        'production': loadProductionPage,
        'journal': loadJournal,
        'stock': loadStockIn,
        'inventory': loadInventory,
        'closing': loadClosing,
        'simulation': loadSimulations,
        'consumption': loadConsumptionAnalysis,
        'audit': loadAuditLog,
        'cost': loadCostAnalysis,
        'market-price': loadMarketPrice,
        'forecast': loadForecastTab,
        'roasting': loadRoastingTab,
        'roasting-records': loadRoastingRecords,
        'users': typeof loadUsers === 'function' ? loadUsers : null,
        'calculator': typeof loadCalculator === 'function' ? loadCalculator : null,
    };
    if (loaders[tabName]) loaders[tabName]();
}

// Mobile sidebar toggle
function toggleMobileSidebar() {
    const sidebar = document.getElementById('sidebar');
    const overlay = document.getElementById('sidebarOverlay');
    const isOpen = sidebar.classList.toggle('open');
    if (isOpen) {
        overlay.classList.add('visible');
    } else {
        overlay.classList.remove('visible');
    }
}

// ============================================
// 모달
// ============================================
function openModal(modalId) {
    document.getElementById('modalOverlay').classList.add('active');
    document.getElementById(modalId).classList.add('active');
}

function closeModal() {
    document.getElementById('modalOverlay').classList.remove('active');
    document.querySelectorAll('.modal').forEach(m => m.classList.remove('active'));
    // 생두 모달의 수정/추가 모드 초기화
    document.getElementById('beanId').value = '';
    // 로스팅 온도 입력칸 포커스 복원
    if (typeof _rstFocusBeforeModal !== 'undefined' && _rstFocusBeforeModal) {
        const el = _rstFocusBeforeModal;
        _rstFocusBeforeModal = null;
        setTimeout(() => el.focus(), 50);
    }
}

