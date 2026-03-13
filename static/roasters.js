// ============================================
// 로스터 CRUD
// ============================================
async function loadRoasters() {
    try {
        const data = await api('/api/roasters/');
        const tbody = document.querySelector('#roastersTable tbody');
        const empty = document.getElementById('roastersEmpty');
        if (data.length === 0) {
            tbody.innerHTML = '';
            empty.style.display = 'block';
            return;
        }
        empty.style.display = 'none';
        tbody.innerHTML = data.map(r => `
            <tr>
                <td>${r.id}</td>
                <td style="color:var(--text-primary);font-weight:500">${r.name}</td>
                <td style="text-align:center">${r.batch_weight_kg} kg</td>
                <td style="text-align:center">${r.output_weight_kg} kg</td>
                <td>
                    <button class="btn-icon" onclick="editRoaster(${r.id})" title="수정">✏</button>
                    <button class="btn-icon" onclick="deleteRoaster(${r.id})" title="삭제" style="color:var(--error)">✕</button>
                </td>
            </tr>
        `).join('');
    } catch (e) { }
}

async function submitRoaster(e) {
    e.preventDefault();
    const id = document.getElementById('roasterId').value;
    const body = {
        name: document.getElementById('roasterName').value,
        batch_weight_kg: parseFloat(document.getElementById('roasterCapacity').value),
        output_weight_kg: parseFloat(document.getElementById('roasterOutput').value),
    };
    try {
        if (id) {
            await api(`/api/roasters/${id}`, { method: 'PUT', body: JSON.stringify(body) });
            showToast('로스터 수정 완료');
        } else {
            await api('/api/roasters/', { method: 'POST', body: JSON.stringify(body) });
            showToast('로스터 등록 완료');
        }
        closeModal();
        loadRoasters();
        document.getElementById('roasterId').value = '';
        e.target.reset();
    } catch (e) { }
}

async function editRoaster(id) {
    try {
        const r = await api(`/api/roasters/${id}`);
        document.getElementById('roasterId').value = r.id;
        document.getElementById('roasterName').value = r.name;
        document.getElementById('roasterCapacity').value = r.batch_weight_kg;
        document.getElementById('roasterOutput').value = r.output_weight_kg;
        document.getElementById('roasterModalTitle').textContent = '로스터 수정';
        openModal('roasterModal');
    } catch (e) { }
}

async function deleteRoaster(id) {
    if (!confirm('이 로스터를 삭제하시겠습니까?')) return;
    try {
        await api(`/api/roasters/${id}`, { method: 'DELETE' });
        showToast('로스터 삭제 완료');
        loadRoasters();
    } catch (e) { }
}
