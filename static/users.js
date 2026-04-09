/**
 * 사용자 관리 (Admin 전용)
 */

function _escHtml(str) {
    return String(str || '').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&#39;');
}

async function loadUsers() {
    try {
        const users = await api('/api/auth/users');
        const tbody = document.getElementById('usersBody');
        const empty = document.getElementById('usersEmpty');

        if (!users || users.length === 0) {
            tbody.innerHTML = '';
            empty.style.display = '';
            return;
        }
        empty.style.display = 'none';

        tbody.innerHTML = users.map(u => {
            const un = _escHtml(u.username);
            const dn = _escHtml(u.display_name || '-');
            const dnRaw = _escHtml(u.display_name || '');
            return `<tr>
                <td><strong>${un}</strong></td>
                <td>${dn}</td>
                <td><span class="badge ${u.role === 'admin' ? 'badge-gold' : 'badge-default'}">${u.role === 'admin' ? '관리자' : '일반'}</span></td>
                <td><span class="badge ${u.is_active ? 'badge-green' : 'badge-red'}">${u.is_active ? '활성' : '비활성'}</span></td>
                <td>${formatDate(u.created_at)}</td>
                <td>
                    <div style="display:flex;gap:4px;">
                        <button class="btn btn-sm btn-outline" onclick="openEditUserModal(${u.id}, '${un}', '${dnRaw}', '${u.role}', ${u.is_active})">수정</button>
                        <button class="btn btn-sm btn-outline" onclick="resetUserPassword(${u.id}, '${un}')">PW초기화</button>
                        <button class="btn btn-sm ${u.is_active ? 'btn-danger' : 'btn-primary'}" onclick="toggleUserActive(${u.id}, '${un}', ${u.is_active})">${u.is_active ? '비활성화' : '활성화'}</button>
                    </div>
                </td>
            </tr>`;
        }).join('');
    } catch (e) {
        console.error('사용자 목록 로드 실패:', e);
    }
}

function openUserModal() {
    const html = `
        <div class="modal-header"><h3>사용자 추가</h3></div>
        <div class="modal-body">
            <div class="form-group">
                <label>아이디</label>
                <input type="text" id="newUsername" class="form-control" placeholder="영문/숫자 2자 이상">
            </div>
            <div class="form-group">
                <label>비밀번호</label>
                <input type="password" id="newPassword" class="form-control" placeholder="4자 이상">
            </div>
            <div class="form-group">
                <label>이름</label>
                <input type="text" id="newDisplayName" class="form-control" placeholder="표시 이름">
            </div>
            <div class="form-group">
                <label>역할</label>
                <select id="newRole" class="form-control">
                    <option value="user">일반</option>
                    <option value="admin">관리자</option>
                </select>
            </div>
        </div>
        <div class="modal-footer">
            <button class="btn btn-outline" onclick="closeGenericModal()">취소</button>
            <button class="btn btn-primary" onclick="saveNewUser()">저장</button>
        </div>
    `;
    showGenericModal(html);
}

function openEditUserModal(id, username, displayName, role, isActive) {
    const html = `
        <div class="modal-header"><h3>사용자 수정: ${username}</h3></div>
        <div class="modal-body">
            <div class="form-group">
                <label>이름</label>
                <input type="text" id="editDisplayName" class="form-control" value="${displayName}">
            </div>
            <div class="form-group">
                <label>역할</label>
                <select id="editRole" class="form-control">
                    <option value="user" ${role === 'user' ? 'selected' : ''}>일반</option>
                    <option value="admin" ${role === 'admin' ? 'selected' : ''}>관리자</option>
                </select>
            </div>
            <div class="form-group">
                <label>상태</label>
                <select id="editActive" class="form-control">
                    <option value="true" ${isActive ? 'selected' : ''}>활성</option>
                    <option value="false" ${!isActive ? 'selected' : ''}>비활성</option>
                </select>
            </div>
        </div>
        <div class="modal-footer">
            <button class="btn btn-outline" onclick="closeGenericModal()">취소</button>
            <button class="btn btn-primary" onclick="saveEditUser(${id})">저장</button>
        </div>
    `;
    showGenericModal(html);
}

async function saveNewUser() {
    const username = document.getElementById('newUsername').value.trim();
    const password = document.getElementById('newPassword').value;
    const display_name = document.getElementById('newDisplayName').value.trim();
    const role = document.getElementById('newRole').value;

    if (!username || !password) {
        showToast('아이디와 비밀번호를 입력하세요.', 'error');
        return;
    }

    try {
        await api('/api/auth/users', {
            method: 'POST',
            body: JSON.stringify({ username, password, display_name, role }),
        });
        showToast('사용자가 추가되었습니다.');
        closeGenericModal();
        loadUsers();
    } catch (e) {
        // api()에서 이미 toast 처리
    }
}

async function saveEditUser(id) {
    const display_name = document.getElementById('editDisplayName').value.trim();
    const role = document.getElementById('editRole').value;
    const is_active = document.getElementById('editActive').value === 'true';

    try {
        await api(`/api/auth/users/${id}`, {
            method: 'PUT',
            body: JSON.stringify({ display_name, role, is_active }),
        });
        showToast('사용자 정보가 수정되었습니다.');
        closeGenericModal();
        loadUsers();
    } catch (e) {
        // api()에서 이미 toast 처리
    }
}

async function toggleUserActive(id, username, currentActive) {
    const action = currentActive ? '비활성화' : '활성화';
    if (!confirm(`${username} 계정을 ${action}하시겠습니까?`)) return;

    try {
        await api(`/api/auth/users/${id}`, {
            method: 'PUT',
            body: JSON.stringify({ is_active: !currentActive }),
        });
        showToast(`${username} 계정이 ${action}되었습니다.`);
        loadUsers();
    } catch (e) {
        // api()에서 이미 toast 처리
    }
}

async function resetUserPassword(id, username) {
    const newPw = prompt(`${username}의 새 비밀번호를 입력하세요:`);
    if (!newPw) return;
    if (newPw.length < 4) {
        showToast('비밀번호는 4자 이상이어야 합니다.', 'error');
        return;
    }

    try {
        await api(`/api/auth/users/${id}/reset-password`, {
            method: 'PUT',
            body: JSON.stringify({ new_password: newPw }),
        });
        showToast(`${username}의 비밀번호가 초기화되었습니다.`);
    } catch (e) {
        // api()에서 이미 toast 처리
    }
}

// 범용 모달 (사용자 관리용) — 기존 모달 시스템 활용
function showGenericModal(html) {
    let overlay = document.getElementById('userModalOverlay');
    let modal = document.getElementById('userModal');
    if (!overlay) {
        overlay = document.createElement('div');
        overlay.id = 'userModalOverlay';
        overlay.className = 'modal-overlay';
        overlay.onclick = closeGenericModal;
        document.body.appendChild(overlay);

        modal = document.createElement('div');
        modal.id = 'userModal';
        modal.className = 'modal';
        document.body.appendChild(modal);
    }
    modal.innerHTML = html;
    overlay.classList.add('active');
    modal.classList.add('active');
}

function closeGenericModal() {
    const overlay = document.getElementById('userModalOverlay');
    const modal = document.getElementById('userModal');
    if (overlay) overlay.classList.remove('active');
    if (modal) modal.classList.remove('active');
}
