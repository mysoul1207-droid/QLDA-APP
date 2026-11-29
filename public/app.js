// Giao diện QLDA. Không dùng thư viện ngoài.
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

async function api(url, opts = {}) {
  if (opts.json !== undefined) {
    opts = { ...opts, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(opts.json) };
    if (!opts.method) opts.method = 'POST';
  }
  const r = await fetch(url, opts);
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || r.statusText);
  return j;
}
function toast(msg, err) {
  const d = document.createElement('div');
  d.textContent = msg; if (err) d.className = 'err';
  $('#toast').append(d); setTimeout(() => d.remove(), err ? 7000 : 3000);
}
const guard = (fn) => async (...a) => { try { await fn(...a); } catch (e) { toast(e.message, true); } };

const fmt = (v) => { if (v === null || v === undefined || v === '') return ''; const n = Number(v); return n ? n.toLocaleString('vi-VN', { maximumFractionDigits: 0 }) : '-'; };
const fq = (v) => (v === null || v === undefined || v === '' || Number(v) === 0 ? '-' : Number(v).toLocaleString('vi-VN', { maximumFractionDigits: 4 }));
const vn = (v) => (v === null || v === undefined || v === '' ? '' : Number(v).toLocaleString('vi-VN', { maximumFractionDigits: 6, useGrouping: false }));
const sign = (v) => (v > 0 ? 'pos' : v < 0 ? 'neg' : '');
const STATUS = { them_moi: 'Thêm mới', bo: 'Bỏ', doi_kl: 'Đổi KL', doi_gia: 'Đổi đơn giá', doi_kl_va_gia: 'Đổi KL và giá', khong_doi: '' };
const LEVEL = { loi: 'Lỗi', canh_bao: 'Cảnh báo', thong_tin: 'Thông tin' };
const VST = { nhap: 'Nháp', trinh: 'Đang trình', duyet: 'Đã duyệt' };
const stTag = (s) => `<span class="tag s-${s}">${VST[s] ?? s}</span>`;
const opts = (list, val, label, sel, empty) => (empty !== undefined ? `<option value="">${esc(empty)}</option>` : '') +
  list.map((x) => `<option value="${esc(x[val])}" ${String(x[val]) === String(sel) ? 'selected' : ''}>${esc(label(x))}</option>`).join('');
const nameCell = (r) => `<td style="padding-left:${8 + r.depth * 16}px">${r.is_leaf && r.code ? `<span class="muted">[${esc(r.code)}]</span> ` : ''}${esc(r.name)}</td>`;
const rowCls = (r) => (r.is_leaf ? '' : `g g${Math.min(r.depth, 1)}`);
const formData = (f) => Object.fromEntries(new FormData(f).entries());

const S = { projects: [], pkg: null, tab: localGet('tab') || 'tongquan' };
function localGet(k) { try { return localStorage.getItem('qlda.' + k); } catch { return null; } }
function localSet(k, v) { try { localStorage.setItem('qlda.' + k, v); } catch { /* bỏ qua */ } }

// ---------------- Chọn dự án, gói thầu ----------------
async function loadProjects(selectProject, selectPackage) {
  S.projects = await api('/api/projects');
  const pid = selectProject ?? localGet('project') ?? S.projects[0]?.id;
  $('#proj').innerHTML = opts(S.projects, 'id', (p) => p.name, pid, S.projects.length ? undefined : '(chưa có dự án)');
  await loadPackages(selectPackage);
}
async function loadPackages(selectPackage) {
  const pid = $('#proj').value;
  localSet('project', pid);
  const list = pid ? await api('/api/packages?project=' + pid) : [];
  const want = selectPackage ?? localGet('package');
  const pk = list.find((p) => String(p.id) === String(want)) ?? list[0];
  $('#pkg').innerHTML = list.length ? opts(list, 'id', (p) => `${p.code} – ${p.name}`, pk?.id) : '<option value="">(chưa có gói thầu)</option>';
  S.packages = list;
  if (pk) await selectPkg(pk.id); else { S.pkg = null; render(); }
}
async function selectPkg(id) {
  localSet('package', id);
  S.pkg = await api('/api/packages/' + id);
  const p = S.pkg;
  const last = p.versions[p.versions.length - 1];
  const keep = (sel, list, key, fallback) => { const cur = $(sel).value; return list.some((x) => String(x[key]) === cur) ? cur : fallback; };
  const vopt = (sel, def) => { $(sel).innerHTML = opts(p.versions, 'id', (v) => `${v.code} – ${v.name}`, keep(sel, p.versions, 'id', def)); };
  vopt('#kl-v', last?.id); vopt('#ss-a', p.versions[0]?.id); vopt('#ss-b', last?.id);
  $$('.versel').forEach((s) => { s.innerHTML = opts(p.versions, 'id', (v) => `${v.code} – ${v.name}`, last?.id); });
  const ctrLabel = (c) => `${c.name} (${c.role === 'chinh' ? 'chính' : 'phụ'})`;
  $$('.ctrsel').forEach((s) => { const cur = s.value; s.innerHTML = opts(p.contractors, 'id', ctrLabel, cur, 'Cả gói'); });
  const sub = p.contractors.find((c) => c.role === 'phu') ?? p.contractors[0];
  if (!$('#tt-c').value && sub) $('#tt-c').value = sub.id;
  $('#pay-c').innerHTML = opts(p.contractors, 'id', ctrLabel, keep('#pay-c', p.contractors, 'id', sub?.id));
  $('#per-c').innerHTML = opts(p.contractors, 'name', (c) => c.name);
  $('#tt-p').innerHTML = p.periods.length ? opts(p.periods, 'id', (x) => `Đợt ${x.no}${x.date ? ' – ' + x.date : ''} (${x.version_code})`, keep('#tt-p', p.periods, 'id', p.periods[p.periods.length - 1]?.id)) : '<option value="">(chưa có đợt)</option>';
  buildMapUI();
  await loadProfiles();
  render();
}

// ---------------- Vẽ các tab ----------------
const RENDER = {};
function render() { const f = RENDER[S.tab]; if (f) guard(f)(); }
function showTab(t) {
  S.tab = t; localSet('tab', t);
  $$('#tabs button').forEach((b) => b.classList.toggle('on', b.dataset.t === t));
  $$('main > section').forEach((s) => s.classList.toggle('hidden', s.id !== t));
  render();
}
const needPkg = (el) => { if (!S.pkg) { $(el).innerHTML = '<div class="card empty">Chưa có gói thầu. Vào tab <b>Dự án, gói thầu, hợp đồng</b> để tạo, hoặc chạy <code>npm run seed</code> để nạp dữ liệu mẫu.</div>'; return true; } return false; };

RENDER.tongquan = async () => {
  if (needPkg('#tongquan')) return;
  const p = S.pkg;
  const lastV = p.versions[p.versions.length - 1];
  const blocks = [];
  for (const c of p.contractors) {
    const [ledger, pay] = await Promise.all([api(`/api/packages/${p.id}/ledger?contractor=${c.id}`), api(`/api/packages/${p.id}/payments?contractor=${c.id}`)]);
    const last = ledger[ledger.length - 1];
    const lp = pay.rows[pay.rows.length - 1];
    const vt = lastV ? await api(`/api/versions/${lastV.id}?contractor=${c.id}`) : { total: 0 };
    blocks.push(`<div class="card"><h3>${esc(c.name)} <span class="muted" style="font-weight:400">${c.role === 'chinh' ? 'nhà thầu chính' : 'nhà thầu phụ'}${c.scope ? ' · ' + esc(c.scope) : ''}</span></h3>
      <div class="kpis">
        <div class="kpi"><span>Giá trị theo ${esc(lastV?.code ?? '')}</span><b>${fmt(vt.total)}</b></div>
        <div class="kpi"><span>Lũy kế KL hoàn thành${last ? ' đến đợt ' + last.no : ''}</span><b>${fmt(last?.cumAmount ?? 0)}</b></div>
        <div class="kpi"><span>Còn lại theo ${esc(lastV?.code ?? '')}</span><b>${fmt(vt.total - (last?.cumAmount ?? 0))}</b></div>
        <div class="kpi"><span>Lũy kế đề nghị thanh toán</span><b>${fmt(lp?.cum.payable ?? 0)}</b><span>tạm ứng còn phải thu hồi ${fmt(pay.advanceRemaining)}</span></div>
      </div>
      ${ledger.length ? `<div class="scroll" style="max-height:300px"><table><tr><th>Đợt</th><th>Ngày</th><th>Phiên bản</th><th class="n">Giá trị kỳ này</th><th class="n">Lũy kế</th><th class="n">% so với phiên bản</th><th></th></tr>
      ${ledger.map((l) => `<tr><td>${l.no}</td><td>${esc(l.date ?? '')}</td><td>${esc(l.version)}</td><td class="n">${fmt(l.thisAmount)}</td><td class="n">${fmt(l.cumAmount)}</td><td class="n">${l.percent ?? ''}%</td><td><div class="bar"><i style="width:${Math.min(100, l.percent ?? 0)}%"></i></div></td></tr>`).join('')}
      </table></div>` : '<p class="muted">Chưa có đợt thanh toán.</p>'}</div>`);
  }
  $('#tongquan').innerHTML = `<div class="card"><h3>${esc(p.project_name)} · ${esc(p.code)} – ${esc(p.name)}</h3>
    <p class="muted" style="margin:0 0 10px">Hợp đồng ${esc(p.contract_no ?? '')} · Chủ đầu tư ${esc(p.owner ?? '')}</p>
    <table><tr><th>Phiên bản</th><th>Tên</th><th>Quyết định</th><th>Trạng thái</th><th>File nguồn</th><th class="n">Tổng giá trị</th></tr>
    ${p.versions.map((v) => `<tr><td>${esc(v.code)}</td><td>${esc(v.name)}</td><td>${esc(v.decision_no ?? '')} ${esc(v.decision_date ?? '')}</td><td>${stTag(v.status)}</td><td class="muted">${esc((v.source_file ?? '').split(/[\\/]/).pop())}</td><td class="n">${fmt(v.total)}</td></tr>`).join('') || '<tr><td colspan="6" class="muted">Chưa có phiên bản khối lượng.</td></tr>'}</table></div>` + blocks.join('');
};

// ---------- Danh mục ----------
RENDER.danhmuc = async () => {
  $('#dm-projects').innerHTML = `<table><tr><th>Tên dự án</th><th>Mã</th><th>Chủ đầu tư</th><th>Địa điểm</th><th class="n">Gói thầu</th><th></th></tr>
    ${S.projects.map((p) => `<tr data-id="${p.id}"><td><input class="t" name="name" value="${esc(p.name)}"></td><td><input class="t" name="code" value="${esc(p.code ?? '')}"></td>
      <td><input class="t" name="owner" value="${esc(p.owner ?? '')}"></td><td><input class="t" name="location" value="${esc(p.location ?? '')}"></td><td class="n">${p.packages}</td>
      <td><button class="btn sm ghost" data-act="save-project">Lưu</button></td></tr>`).join('')}</table>`;
  $('#dm-packages').innerHTML = `<table><tr><th>Mã gói</th><th>Tên gói thầu</th><th>Số hợp đồng</th><th>Chủ đầu tư (nếu khác dự án)</th><th>Tiết kiệm (%)</th><th></th></tr>
    ${(S.packages ?? []).map((p) => `<tr data-id="${p.id}"><td><input class="t" name="code" value="${esc(p.code)}"></td><td><input class="t" name="name" value="${esc(p.name)}"></td>
      <td><input class="t" name="contract_no" value="${esc(p.contract_no ?? '')}"></td><td><input class="t" name="owner" value="${esc(p.owner ?? '')}"></td>
      <td><input class="t" name="savings_pct" value="${vn(Number(p.savings_rate) * 100)}" style="width:70px"></td><td><button class="btn sm ghost" data-act="save-package">Lưu</button></td></tr>`).join('')}</table>`;
  if (!S.pkg) { $('#dm-contractors').innerHTML = '<p class="empty">Chọn hoặc tạo gói thầu trước.</p>'; return; }
  const cs = S.pkg.contractors;
  const row = (c) => `<tr data-id="${c.id ?? ''}">
    <td><input class="t" name="name" value="${esc(c.name ?? '')}" placeholder="Tên nhà thầu"></td>
    <td><select name="role"><option value="chinh" ${c.role === 'chinh' ? 'selected' : ''}>Chính</option><option value="phu" ${c.role === 'phu' ? 'selected' : ''}>Phụ</option></select></td>
    <td><select name="parent_id">${opts(cs.filter((x) => x.id !== c.id), 'id', (x) => x.name, c.parent_id, '')}</select></td>
    <td><input class="t" name="scope" value="${esc(c.scope ?? '')}" placeholder="Km..."></td>
    <td><input class="t" name="contract_no" value="${esc(c.contract_no ?? '')}"></td>
    <td><input type="date" name="contract_date" value="${esc(c.contract_date ?? '')}"></td>
    <td><input class="t" name="contract_value" value="${vn(c.contract_value)}" style="min-width:130px"></td>
    <td><input class="t" name="advance" value="${vn(c.advance)}" style="min-width:120px"></td>
    <td><input class="t" name="recover_start_pct" value="${vn(c.recover_start_pct ?? 0)}" style="width:55px"></td>
    <td><input class="t" name="recover_end_pct" value="${vn(c.recover_end_pct ?? 80)}" style="width:55px"></td>
    <td><input class="t" name="retention_pct" value="${vn(c.retention_pct ?? 0)}" style="width:55px"></td>
    <td><input class="t" name="savings_pct" value="${vn(c.savings_pct)}" style="width:55px"></td>
    <td><select name="round_unit">${[[1, 'đồng'], [1000, 'nghìn đ']].map(([v, t]) => `<option value="${v}" ${Number(c.round_unit ?? 1) === v ? 'selected' : ''}>${t}</option>`).join('')}</select></td>
    <td><button class="btn sm ${c.id ? 'ghost' : ''}" data-act="save-contractor">${c.id ? 'Lưu' : 'Thêm'}</button></td></tr>`;
  $('#dm-contractors').innerHTML = `<table><tr><th>Nhà thầu</th><th>Vai trò</th><th>Thầu phụ của</th><th>Phạm vi</th><th>Số HĐ</th><th>Ngày HĐ</th><th>Giá trị HĐ (đ)</th><th>Tạm ứng (đ)</th>
    <th>Thu hồi từ %</th><th>đến %</th><th>Giữ lại %</th><th>Tiết kiệm %</th><th>Làm tròn</th><th></th></tr>${cs.map(row).join('')}${row({ role: 'phu', recover_end_pct: 80 })}</table>`;
};
const rowData = (tr) => Object.fromEntries($$('input, select', tr).map((i) => [i.name, i.value]));
document.addEventListener('click', guard(async (e) => {
  const b = e.target.closest('[data-act]'); if (!b) return;
  const tr = b.closest('tr'); const id = tr?.dataset.id;
  if (b.dataset.act === 'save-project') { await api('/api/projects/' + id, { method: 'PUT', json: rowData(tr) }); toast('Đã lưu dự án'); await loadProjects($('#proj').value, $('#pkg').value); }
  if (b.dataset.act === 'save-package') {
    const d = rowData(tr); d.savings_rate = String(Number(String(d.savings_pct).replace(',', '.')) / 100 || 0); delete d.savings_pct;
    await api('/api/packages/' + id, { method: 'PUT', json: d }); toast('Đã lưu gói thầu'); await loadPackages(id);
  }
  if (b.dataset.act === 'save-contractor') {
    const d = rowData(tr);
    if (id) await api('/api/contractors/' + id, { method: 'PUT', json: d });
    else await api(`/api/packages/${S.pkg.id}/contractors`, { json: d });
    toast('Đã lưu nhà thầu'); await selectPkg(S.pkg.id);
  }
}));
$('#f-project').addEventListener('submit', guard(async (e) => {
  e.preventDefault(); const r = await api('/api/projects', { json: formData(e.target) }); e.target.reset();
  toast('Đã thêm dự án'); await loadProjects(r.id);
}));
$('#f-package').addEventListener('submit', guard(async (e) => {
  e.preventDefault(); const d = formData(e.target);
  if (!$('#proj').value) throw new Error('Tạo dự án trước');
  const r = await api('/api/packages', { json: { projectId: Number($('#proj').value), code: d.code, name: d.name, contractNo: d.contractNo, savingsRate: Number(String(d.savingsPct).replace(',', '.')) / 100 || 0 } });
  e.target.reset(); toast('Đã thêm gói thầu. Thêm nhà thầu ở bảng bên dưới.'); await loadPackages(r.id);
}));

// ---------- Khối lượng (ma trận theo nhà thầu, sửa trực tiếp) ----------
RENDER.khoiluong = async () => {
  if (needPkg('#kl-out')) return;
  const vid = $('#kl-v').value;
  if (!vid) { $('#kl-out').innerHTML = '<div class="card empty">Chưa có phiên bản. Bấm "Phiên bản mới" hoặc nhập từ Excel.</div>'; $('#kl-status').innerHTML = ''; return; }
  const all = $('#kl-all')?.checked;
  const m = await api(`/api/versions/${vid}/matrix${all ? '?all=1' : ''}`);
  const locked = m.version.status === 'duyet';
  $('#kl-status').innerHTML = `${stTag(m.version.status)} <span class="muted">${esc(m.version.decision_no ?? '')} ${esc(m.version.decision_date ?? '')}</span>`;
  $('#kl-hint').innerHTML = locked ? 'Phiên bản đã duyệt nên bị khóa. Muốn sửa thì chuyển về "Nháp" hoặc tạo phiên bản mới sao chép từ phiên bản này.'
    : 'Sửa trực tiếp ô khối lượng hoặc đơn giá rồi bấm Enter hoặc rời ô để lưu. Để trống hoặc 0 là xóa khối lượng.';
  const C = m.contractors;
  const filt = ($('#kl-c').value);
  const cs = filt ? C.filter((c) => String(c.id) === filt) : C;
  const inp = (r, field, cid, val) => locked ? `<td class="n">${field === 'price' ? fmt(val) : fq(val)}</td>`
    : `<td class="n"><input class="cell" data-item="${r.id}" data-field="${field}" ${cid ? `data-ctr="${cid}"` : ''} value="${vn(val)}"></td>`;
  $('#kl-out').innerHTML = `<div class="row" style="margin-bottom:8px">
      <label class="inline"><input type="checkbox" id="kl-all" ${all ? 'checked' : ''}> Hiện cả công việc chưa có khối lượng</label>
      ${locked ? '' : '<button class="btn sm ghost" id="kl-additem">Thêm công việc</button>'}</div>
    <div id="kl-addform"></div>
    <div class="kpis">${cs.map((c) => `<div class="kpi"><span>${esc(c.name)}</span><b>${fmt(m.totals['amount_' + c.id])}</b></div>`).join('')}<div class="kpi"><span>Tổng phiên bản</span><b>${fmt(m.totals.amount)}</b></div></div>
    <div class="scroll"><table><tr><th>STT</th><th>Công việc</th><th>ĐVT</th>${cs.map((c) => `<th class="n">KL ${esc(c.name)}</th>`).join('')}<th class="n">Đơn giá</th>${cs.map((c) => `<th class="n">Thành tiền ${esc(c.name)}</th>`).join('')}${cs.length > 1 ? '<th class="n">Tổng</th>' : ''}</tr>
    ${m.rows.map((r) => `<tr class="${rowCls(r)}"><td>${esc(r.stt)}</td>${nameCell(r)}<td>${r.is_leaf ? esc(r.unit) : ''}</td>
      ${r.is_leaf ? cs.map((c) => inp(r, 'qty', c.id, r.qty?.[c.id])).join('') + inp(r, 'price', null, r.price) : cs.map(() => '<td></td>').join('') + '<td></td>'}
      ${cs.map((c) => `<td class="n">${fmt(r['amount_' + c.id])}</td>`).join('')}${cs.length > 1 ? `<td class="n">${fmt(r.amount)}</td>` : ''}</tr>`).join('')}
    </table></div>`;
  $('#kl-all').onchange = render;
  if ($('#kl-additem')) $('#kl-additem').onclick = guard(showAddItem);
};
async function saveCell(inp) {
  if (inp.value === inp.dataset.orig) return;
  if (inp.closest('#kl-out')) {
    const vid = $('#kl-v').value;
    const body = { itemId: Number(inp.dataset.item) };
    if (inp.dataset.field === 'price') {
      // đổi đơn giá: áp cho mọi nhà thầu đang có KL; nếu chưa có KL thì chỉ lưu khi nhập KL
      const row = inp.closest('tr');
      const firstQty = $$('input[data-field=qty]', row).find((i) => Number(i.value.replace(/\./g, '').replace(',', '.')) !== 0);
      if (!firstQty) { toast('Nhập khối lượng trước, rồi mới nhập đơn giá', true); return; }
      Object.assign(body, { contractorId: Number(firstQty.dataset.ctr), qty: firstQty.value, price: inp.value });
    } else {
      const price = $('input[data-field=price]', inp.closest('tr'))?.value;
      Object.assign(body, { contractorId: Number(inp.dataset.ctr), qty: inp.value || '0', price: price || undefined });
    }
    await api(`/api/versions/${vid}/lines`, { method: 'PUT', json: body });
  } else if (inp.closest('#tt-out')) {
    await api(`/api/periods/${$('#tt-p').value}/lines`, { method: 'PUT', json: { itemId: Number(inp.dataset.item), contractorId: Number($('#tt-c').value), qty: inp.value || '0' } });
  }
  inp.dataset.orig = inp.value;
  toast('Đã lưu');
  const y = window.scrollY; const sc = inp.closest('.scroll')?.scrollTop;
  await RENDER[S.tab]();
  window.scrollTo(0, y); const s2 = $(`#${S.tab} .scroll`); if (s2 && sc !== undefined) s2.scrollTop = sc;
}
document.addEventListener('focusin', (e) => { if (e.target.matches('input.cell')) e.target.dataset.orig ??= e.target.value; });
document.addEventListener('keydown', (e) => { if (e.target.matches('input.cell') && e.key === 'Enter') e.target.blur(); });
document.addEventListener('change', (e) => { if (e.target.matches('input.cell')) guard(saveCell)(e.target); });

async function showAddItem() {
  const groups = await api(`/api/packages/${S.pkg.id}/groups`);
  const C = S.pkg.contractors;
  $('#kl-addform').innerHTML = `<form class="card row" id="f-additem">
    <label>Thuộc nhóm<select name="parentId">${opts(groups, 'id', (g) => `${g.stt ?? ''} ${g.name}`, '', '(cấp ngoài cùng)')}</select></label>
    <label class="inline"><input type="checkbox" name="isGroup"> Là nhóm</label>
    <label>STT<input name="stt" size="4"></label><label>Mã hiệu<input name="code" size="10"></label>
    <label>Tên công việc<input name="name" required size="40"></label><label>ĐVT<input name="unit" size="5"></label>
    <label>Đơn giá<input name="price" size="10"></label>
    ${C.map((c) => `<label>KL ${esc(c.name)}<input name="qty_${c.id}" size="9"></label>`).join('')}
    <button class="btn">Thêm</button></form>`;
  $('#f-additem').onsubmit = guard(async (e) => {
    e.preventDefault(); const d = formData(e.target);
    const isLeaf = !d.isGroup;
    const r = await api(`/api/packages/${S.pkg.id}/items`, { json: { parentId: d.parentId ? Number(d.parentId) : null, stt: d.stt, code: d.code, name: d.name, unit: d.unit, isLeaf } });
    if (isLeaf) for (const c of C) if (d['qty_' + c.id]) await api(`/api/versions/${$('#kl-v').value}/lines`, { method: 'PUT', json: { itemId: r.id, contractorId: c.id, qty: d['qty_' + c.id], price: d.price || '0' } });
    toast('Đã thêm'); render();
  });
}
function versionForm(v) {
  const p = S.pkg;
  $('#kl-form').innerHTML = `<form class="card row" id="f-vmeta">
    ${v ? '' : `<label>Mã phiên bản<input name="code" required size="8" placeholder="DC5"></label>
      <label>Sao chép từ<select name="copyFromId">${opts(p.versions, 'id', (x) => x.code, p.versions[p.versions.length - 1]?.id, '(bảng trống)')}</select></label>`}
    <label>Tên<input name="name" value="${esc(v?.name ?? '')}" size="30"></label>
    <label>Số quyết định<input name="decision_no" value="${esc(v?.decision_no ?? '')}"></label>
    <label>Ngày QĐ<input type="date" name="decision_date" value="${esc(v?.decision_date ?? '')}"></label>
    ${v ? `<label>Trạng thái<select name="status">${opts(Object.entries(VST).map(([k, l]) => ({ k, l })), 'k', (x) => x.l, v.status)}</select></label>` : ''}
    <button class="btn">${v ? 'Lưu' : 'Tạo'}</button><button type="button" class="btn ghost" id="vf-cancel">Đóng</button>
    ${v ? '<button type="button" class="btn danger" id="vf-del">Xóa phiên bản</button>' : ''}</form>`;
  $('#vf-cancel').onclick = () => { $('#kl-form').innerHTML = ''; };
  if (v) $('#vf-del').onclick = guard(async () => { if (!confirm(`Xóa phiên bản ${v.code}?`)) return; await api('/api/versions/' + v.id, { method: 'DELETE' }); $('#kl-form').innerHTML = ''; toast('Đã xóa'); await selectPkg(p.id); });
  $('#f-vmeta').onsubmit = guard(async (e) => {
    e.preventDefault(); const d = formData(e.target);
    if (v) { await api('/api/versions/' + v.id, { method: 'PUT', json: d }); toast('Đã lưu phiên bản'); }
    else {
      const r = await api(`/api/packages/${p.id}/versions`, { json: { code: d.code, name: d.name, copyFromId: d.copyFromId ? Number(d.copyFromId) : null, decisionNo: d.decision_no, decisionDate: d.decision_date } });
      toast('Đã tạo phiên bản'); $('#kl-v').innerHTML += `<option value="${r.id}"></option>`; $('#kl-v').value = r.id;
    }
    $('#kl-form').innerHTML = ''; await selectPkg(p.id);
  });
}
$('#kl-new').onclick = () => S.pkg && versionForm(null);
$('#kl-edit').onclick = () => { const v = S.pkg?.versions.find((x) => String(x.id) === $('#kl-v').value); if (v) versionForm(v); };
$('#kl-xlsx').onclick = () => { const c = $('#kl-c').value; if ($('#kl-v').value) location.href = `/api/versions/${$('#kl-v').value}/export.xlsx${c ? '?contractor=' + c : ''}`; };

// ---------- So sánh ----------
RENDER.sosanh = async () => {
  if (needPkg('#ss-out')) return;
  if (!$('#ss-a').value) { $('#ss-out').innerHTML = '<div class="card empty">Cần ít nhất một phiên bản.</div>'; return; }
  const c = $('#ss-c').value;
  const r = await api(`/api/compare?a=${$('#ss-a').value}&b=${$('#ss-b').value}${c ? '&contractor=' + c : ''}`);
  const only = $('#ss-only').checked;
  const rows = r.rows.filter((x) => !only || (x.is_leaf ? x.status !== 'khong_doi' : x.delta !== 0));
  const s = r.summary;
  $('#ss-out').innerHTML = `<div class="kpis">
      <div class="kpi"><span>${esc(r.a.code)}</span><b>${fmt(r.totalA)}</b></div>
      <div class="kpi"><span>${esc(r.b.code)}</span><b>${fmt(r.totalB)}</b></div>
      <div class="kpi"><span>Chênh lệch</span><b class="${sign(r.delta)}">${r.delta > 0 ? '+' : ''}${fmt(r.delta)}</b></div>
      <div class="kpi"><span>Số dòng thay đổi</span><b>${s.them_moi + s.bo + s.doi_kl + s.doi_gia + s.doi_kl_va_gia}</b><span>thêm ${s.them_moi} · bỏ ${s.bo} · đổi KL ${s.doi_kl} · đổi giá ${s.doi_gia + s.doi_kl_va_gia}</span></div>
    </div>
    <div class="scroll"><table><tr><th>STT</th><th>Công việc</th><th>ĐVT</th><th class="n">KL ${esc(r.a.code)}</th><th class="n">KL ${esc(r.b.code)}</th><th class="n">± KL</th><th class="n">Giá ${esc(r.a.code)}</th><th class="n">Giá ${esc(r.b.code)}</th><th class="n">Giá trị ${esc(r.a.code)}</th><th class="n">Giá trị ${esc(r.b.code)}</th><th class="n">Chênh lệch</th><th></th></tr>
    ${rows.map((x) => `<tr class="${rowCls(x)}"><td>${esc(x.stt)}</td>${nameCell(x)}<td>${x.is_leaf ? esc(x.unit) : ''}</td>
      <td class="n">${x.is_leaf ? fq(x.qtyA) : ''}</td><td class="n">${x.is_leaf ? fq(x.qtyB) : ''}</td><td class="n ${sign(Number(x.qtyDelta))}">${x.is_leaf ? fq(x.qtyDelta) : ''}</td>
      <td class="n">${x.is_leaf ? fmt(x.priceA) : ''}</td><td class="n">${x.is_leaf ? fmt(x.priceB) : ''}</td>
      <td class="n">${fmt(x.amountA)}</td><td class="n">${fmt(x.amountB)}</td><td class="n ${sign(x.delta)}">${fmt(x.delta)}</td>
      <td>${x.is_leaf && STATUS[x.status] ? `<span class="tag t-${x.status}">${STATUS[x.status]}</span>` : ''}</td></tr>`).join('') || '<tr><td colspan="12" class="empty">Hai phiên bản giống nhau.</td></tr>'}
    </table></div>`;
};
$('#ss-xlsx').onclick = () => { const c = $('#ss-c').value; location.href = `/api/compare.xlsx?a=${$('#ss-a').value}&b=${$('#ss-b').value}${c ? '&contractor=' + c : ''}${$('#ss-only').checked ? '' : '&all=1'}`; };

// ---------- Đợt thanh toán ----------
RENDER.dot = async () => {
  if (needPkg('#tt-out')) return;
  const pid = $('#tt-p').value;
  if (!pid) { $('#tt-out').innerHTML = '<div class="card empty">Chưa có đợt thanh toán. Bấm "Đợt mới".</div>'; $('#tt-status').innerHTML = ''; $('#tt-hint').innerHTML = ''; return; }
  const c = $('#tt-c').value;
  const st = await api(`/api/periods/${pid}/statement${c ? '?contractor=' + c : ''}`);
  const locked = st.period.status === 'duyet';
  const editable = !locked && !!c;
  $('#tt-status').innerHTML = `${stTag(st.period.status)} <span class="muted">áp dụng ${esc(st.version.code)}</span>`;
  $('#tt-hint').innerHTML = locked ? 'Đợt đã duyệt nên bị khóa.' : c ? 'Nhập khối lượng thực hiện kỳ này vào cột "Kỳ này", Enter để lưu. Dòng tô đỏ là lũy kế vượt khối lượng phiên bản.' : 'Chọn một nhà thầu để nhập khối lượng kỳ này.';
  const only = $('#tt-only').checked;
  const rows = st.rows.filter((r) => !only || (r.is_leaf ? Number(r.cumQty) !== 0 : r.cumAmount !== 0));
  const T = st.totals;
  $('#tt-out').innerHTML = `<div class="kpis">
      <div class="kpi"><span>Theo ${esc(st.version.code)}</span><b>${fmt(T.contractAmount)}</b></div>
      <div class="kpi"><span>Lũy kế đến hết kỳ trước</span><b>${fmt(T.prevAmount)}</b></div>
      <div class="kpi"><span>Thực hiện kỳ này</span><b>${fmt(T.thisAmount)}</b></div>
      <div class="kpi"><span>Lũy kế đến hết kỳ này</span><b>${fmt(T.cumAmount)}</b></div>
    </div>
    <div class="scroll"><table><tr><th>STT</th><th>Công việc</th><th>ĐVT</th><th class="n">KL HĐ</th><th class="n">LK kỳ trước</th><th class="n">Kỳ này</th><th class="n">LK kỳ này</th><th class="n">Đơn giá</th><th class="n">GT HĐ</th><th class="n">GT LK kỳ trước</th><th class="n">GT kỳ này</th><th class="n">GT LK kỳ này</th></tr>
    ${rows.map((r) => `<tr class="${rowCls(r)} ${r.over ? 'over' : ''}" title="${r.over ? 'Lũy kế vượt khối lượng phiên bản' : ''}"><td>${esc(r.stt)}</td>${nameCell(r)}<td>${r.is_leaf ? esc(r.unit) : ''}</td>
      ${r.is_leaf ? `<td class="n">${fq(r.contractQty)}</td><td class="n">${fq(r.prevQty)}</td>
        ${editable ? `<td class="n"><input class="cell" data-item="${r.id}" value="${Number(r.thisQty) ? vn(r.thisQty) : ''}"></td>` : `<td class="n">${fq(r.thisQty)}</td>`}
        <td class="n">${fq(r.cumQty)}</td><td class="n">${fmt(r.price)}</td>` : '<td></td><td></td><td></td><td></td><td></td>'}
      <td class="n">${fmt(r.contractAmount)}</td><td class="n">${fmt(r.prevAmount)}</td><td class="n">${fmt(r.thisAmount)}</td><td class="n">${fmt(r.cumAmount)}</td></tr>`).join('')}
    </table></div>`;
};
function periodForm(per) {
  const p = S.pkg;
  const next = (p.periods[p.periods.length - 1]?.no ?? 0) + 1;
  $('#tt-form').innerHTML = `<form class="card row" id="f-pmeta">
    ${per ? '' : `<label>Đợt số<input name="no" type="number" min="1" value="${next}" style="width:80px"></label>`}
    <label>Ngày<input type="date" name="date" value="${esc(per?.date ?? '')}"></label>
    <label>Phiên bản áp dụng<select name="version_id">${opts(p.versions, 'id', (v) => `${v.code} – ${v.name}`, per?.version_id ?? p.versions[p.versions.length - 1]?.id)}</select></label>
    <label>Ghi chú<input name="note" value="${esc(per?.note ?? '')}" size="30"></label>
    ${per ? `<label>Trạng thái<select name="status">${opts(Object.entries(VST).map(([k, l]) => ({ k, l })), 'k', (x) => x.l, per.status)}</select></label>` : ''}
    <button class="btn">${per ? 'Lưu' : 'Tạo đợt'}</button><button type="button" class="btn ghost" id="pf-cancel">Đóng</button>
    ${per ? '<button type="button" class="btn danger" id="pf-del">Xóa đợt</button>' : ''}</form>`;
  $('#pf-cancel').onclick = () => { $('#tt-form').innerHTML = ''; };
  if (per) $('#pf-del').onclick = guard(async () => { if (!confirm(`Xóa đợt ${per.no} và toàn bộ khối lượng của đợt?`)) return; await api('/api/periods/' + per.id, { method: 'DELETE' }); $('#tt-form').innerHTML = ''; toast('Đã xóa'); await selectPkg(p.id); });
  $('#f-pmeta').onsubmit = guard(async (e) => {
    e.preventDefault(); const d = formData(e.target);
    if (per) { await api('/api/periods/' + per.id, { method: 'PUT', json: { ...d, version_id: Number(d.version_id) } }); toast('Đã lưu đợt'); }
    else { const r = await api(`/api/packages/${p.id}/periods`, { json: { no: Number(d.no), date: d.date, versionId: Number(d.version_id), note: d.note } }); toast('Đã tạo đợt ' + d.no); $('#tt-p').innerHTML += `<option value="${r.id}"></option>`; $('#tt-p').value = r.id; }
    $('#tt-form').innerHTML = ''; await selectPkg(p.id);
  });
}
$('#tt-new').onclick = () => S.pkg && (S.pkg.versions.length ? periodForm(null) : toast('Cần có phiên bản khối lượng trước', true));
$('#tt-edit').onclick = () => { const per = S.pkg?.periods.find((x) => String(x.id) === $('#tt-p').value); if (per) periodForm(per); };
$('#tt-dl').onclick = () => { const c = $('#tt-c').value; if ($('#tt-p').value) location.href = `/api/periods/${$('#tt-p').value}/03a.xlsx${c ? '?contractor=' + c : ''}`; };

// ---------- Giá trị thanh toán ----------
RENDER.thanhtoan = async () => {
  if (needPkg('#pay-out')) return;
  const c = $('#pay-c').value; if (!c) { $('#pay-out').innerHTML = '<div class="card empty">Gói thầu chưa có nhà thầu.</div>'; return; }
  const s = await api(`/api/packages/${S.pkg.id}/payments?contractor=${c}`);
  const t = s.terms; const last = s.rows[s.rows.length - 1];
  $('#pay-out').innerHTML = `<div class="card"><b>Điều khoản đang áp dụng cho ${esc(s.contractor.name)}:</b>
      giá trị HĐ ${t.contractValueSet ? fmt(s.contractor.contract_value) : '<i>lấy theo phiên bản của từng đợt</i>'} · tạm ứng ${fmt(t.advance)} · thu hồi từ ${t.recoverStartPct}% đến ${t.recoverEndPct}% · giữ lại ${t.retentionPct}% · tiết kiệm ${t.savingsPct}%.
      <span class="muted">Sửa ở tab "Dự án, gói thầu, hợp đồng".</span></div>
    <div class="kpis">
      <div class="kpi"><span>Lũy kế giá trị KL hoàn thành</span><b>${fmt(last?.cum.value ?? 0)}</b></div>
      <div class="kpi"><span>Lũy kế sau tiết kiệm</span><b>${fmt(last?.cum.afterSavings ?? 0)}</b></div>
      <div class="kpi"><span>Đã thu hồi tạm ứng</span><b>${fmt(last?.cum.recovered ?? 0)}</b><span>còn ${fmt(s.advanceRemaining)}</span></div>
      <div class="kpi"><span>Lũy kế giảm trừ</span><b>${fmt(last?.cum.deducted ?? 0)}</b></div>
      <div class="kpi"><span>Lũy kế giữ lại</span><b>${fmt(last?.cum.retained ?? 0)}</b></div>
      <div class="kpi"><span>Lũy kế đề nghị thanh toán</span><b>${fmt(last?.cum.payable ?? 0)}</b></div>
    </div>
    <div class="scroll"><table><tr><th>Đợt</th><th>Ngày</th><th>Trạng thái</th><th>Phiên bản</th><th class="n">Giá trị KL hoàn thành</th><th class="n">Tiết kiệm</th><th class="n">Sau tiết kiệm</th><th class="n">Giảm trừ</th><th class="n">Thu hồi tạm ứng</th><th class="n">Giữ lại</th><th class="n">Đề nghị thanh toán</th><th class="n">Lũy kế đề nghị TT</th><th class="n">% HĐ</th></tr>
    ${s.rows.map((x) => `<tr><td>${x.no}</td><td>${esc(x.date ?? '')}</td><td>${stTag(x.status)}</td><td>${esc(x.version)}</td><td class="n">${fmt(x.value)}</td><td class="n">${fmt(x.savings)}</td><td class="n">${fmt(x.afterSavings)}</td><td class="n" title="${esc((x.deductions ?? []).map((d) => d.name + ': ' + fmt(d.amount)).join('; '))}">${fmt(x.deducted)}</td><td class="n">${fmt(x.recovered)}</td><td class="n">${fmt(x.retained)}</td><td class="n"><b>${fmt(x.payable)}</b></td><td class="n">${fmt(x.cum.payable)}</td><td class="n">${x.completionPct}%</td></tr>`).join('') || '<tr><td colspan="13" class="empty">Chưa có đợt thanh toán.</td></tr>'}
    </table></div>
    <div class="card" style="margin-top:14px"><h3>Khoản giảm trừ theo đợt (ví dụ giảm 2% thuế GTGT theo nghị định)</h3>
      <table><tr><th>Đợt</th><th>Khoản giảm trừ</th><th class="n">Tỷ lệ</th><th class="n">Số tiền</th><th></th></tr>
      ${s.rows.flatMap((x) => x.deductions.map((d) => `<tr><td>${x.no}</td><td>${esc(d.name)}</td><td class="n">${d.ratePct ? vn(d.ratePct) + '%' : ''}</td><td class="n">${fmt(d.amount)}</td>
        <td>${x.status === 'duyet' ? '' : `<button class="btn sm danger" data-ded-del="${d.id}">Xóa</button>`}</td></tr>`)).join('') || '<tr><td colspan="5" class="muted">Chưa có khoản giảm trừ.</td></tr>'}</table>
      <form id="f-ded" class="row" style="margin-top:10px">
        <label>Đợt<select name="period">${s.rows.filter((x) => x.status !== 'duyet').map((x) => `<option value="${x.periodId}">${x.no}</option>`).join('')}</select></label>
        <label style="flex:1;min-width:260px">Tên khoản<input name="name" placeholder="Giảm trừ 2% thuế GTGT theo NĐ ..."></label>
        <label>Số tiền (đ)<input name="amount" style="width:140px"></label>
        <label>hoặc tỷ lệ %<input name="rate_pct" style="width:70px" placeholder="2"></label>
        <label>VAT %<input name="vat_pct" value="10" style="width:50px"></label>
        <label>Phần không chịu thuế (đ)<input name="base_exclude" style="width:130px"></label>
        <button class="btn">Thêm</button>
      </form>
      <p class="muted">Theo tỷ lệ: số tiền = (giá trị sau tiết kiệm của đợt − phần không chịu thuế) / (1 + VAT) × tỷ lệ, làm tròn theo cài đặt của nhà thầu.</p></div>`;
  $('#f-ded').onsubmit = guard(async (e) => {
    e.preventDefault(); const d = formData(e.target);
    await api(`/api/periods/${d.period}/deductions`, { json: { ...d, contractorId: c } }); toast('Đã thêm khoản giảm trừ'); render();
  });
  $$('[data-ded-del]').forEach((b) => { b.onclick = guard(async () => { await api('/api/deductions/' + b.dataset.dedDel, { method: 'DELETE' }); toast('Đã xóa'); render(); }); });
};
$('#pay-xlsx').onclick = () => { if ($('#pay-c').value) location.href = `/api/packages/${S.pkg.id}/payments.xlsx?contractor=${$('#pay-c').value}`; };

// ---------- Kiểm tra ----------
RENDER.kiemtra = async () => {
  if (needPkg('#kt-out')) return;
  const list = await api(`/api/packages/${S.pkg.id}/checks`);
  $('#kt-out').innerHTML = `<div class="card"><h3>${list.length ? list.length + ' vấn đề cần xem' : 'Không phát hiện vấn đề'}</h3>
    <div class="scroll"><table><tr><th>Mức</th><th>Ở đâu</th><th>Nội dung</th></tr>${list.map((i) => `<tr><td><span class="tag t-${i.level}">${LEVEL[i.level]}</span></td><td>${esc(i.where)}</td><td>${esc(i.message)}</td></tr>`).join('')}</table></div></div>`;
};

// ---------- Nhật ký ----------
const ACT = { tao_du_an: 'Tạo dự án', sua_du_an: 'Sửa dự án', tao_goi_thau: 'Tạo gói thầu', sua_goi_thau: 'Sửa gói thầu', them_nha_thau: 'Thêm nhà thầu', sua_nha_thau: 'Sửa nhà thầu',
  them_cong_viec: 'Thêm công việc', tao_phien_ban: 'Tạo phiên bản', sua_phien_ban: 'Sửa phiên bản', xoa_phien_ban: 'Xóa phiên bản', sua_kl_phien_ban: 'Sửa KL phiên bản',
  nhap_phien_ban: 'Nhập phiên bản từ Excel', tao_dot: 'Tạo đợt', sua_dot: 'Sửa đợt', xoa_dot: 'Xóa đợt', sua_kl_dot: 'Sửa KL đợt', them_giam_tru: 'Thêm giảm trừ', xoa_giam_tru: 'Xóa giảm trừ', luu_dot_thanh_toan: 'Nhập KL đợt' };
RENDER.nhatky = async () => {
  const list = await api('/api/audit');
  $('#log-out').innerHTML = `<div class="card"><h3>300 thay đổi gần nhất</h3><div class="scroll"><table><tr><th>Thời gian (UTC)</th><th>Việc</th><th>Chi tiết</th></tr>
    ${list.map((l) => `<tr><td style="white-space:nowrap">${esc(l.at)}</td><td>${esc(ACT[l.action] ?? l.action)}</td><td class="muted" style="font-family:monospace;font-size:12px">${esc(l.detail)}</td></tr>`).join('')}</table></div></div>`;
};

// ---------- Nhập Excel ----------
let inspected = null;
$('#f-inspect').addEventListener('submit', guard(async (e) => {
  e.preventDefault();
  const fd = new FormData(e.target);
  $('#insp-out').innerHTML = '<p class="muted">Đang đọc file...</p>';
  inspected = await api('/api/inspect', { method: 'POST', body: fd });
  const first = inspected.find((s) => !s.hidden) ?? inspected[0];
  $('#insp-out').innerHTML = `<div class="row"><label>Sheet<select id="insp-sheet">${inspected.map((s) => `<option ${s === first ? 'selected' : ''}>${esc(s.name)}</option>`).join('')}</select></label>
    <span class="muted">${inspected.length} sheet</span></div><div id="insp-prev" style="margin-top:8px"></div>`;
  $('#insp-sheet').onchange = () => showPreview(true);
  showPreview(true);
}));
function showPreview(applyDetected) {
  const s = inspected.find((x) => x.name === $('#insp-sheet').value);
  $$('.sheetname').forEach((i) => { i.value = s.name; });
  if (applyDetected && s.mapping && !$('#prof').value) setMapping(s.mapping);
  const ncol = Math.max(...s.preview.map((r) => r.length), 1);
  const hdr = Number($('#m-headerRow')?.value);
  $('#insp-prev').innerHTML = `<p class="muted">${s.mapping ? `Tự nhận dạng dòng tiêu đề ${s.mapping.headerRow}.` : 'Chưa tự nhận dạng được dòng tiêu đề; hãy bấm chọn dòng.'} Hiện 40 dòng đầu, 30 cột đầu.</p>
    <div class="scroll preview" style="max-height:340px"><table><tr><th>#</th>${Array.from({ length: ncol }, (_, i) => `<th>${i + 1} (${colName(i + 1)})</th>`).join('')}</tr>
    ${s.preview.map((r, i) => `<tr data-r="${i + 1}" class="${i + 1 === hdr ? 'hdr' : ''}"><td class="muted">${i + 1}</td>${r.map((v) => `<td title="${esc(v)}">${esc(v)}</td>`).join('')}</tr>`).join('')}</table></div>`;
  $$('#insp-prev tr[data-r]').forEach((tr) => { tr.onclick = () => { $('#m-headerRow').value = tr.dataset.r; syncJson(); showPreview(false); }; });
}
const colName = (n) => { let s = ''; while (n > 0) { const m = (n - 1) % 26; s = String.fromCharCode(65 + m) + s; n = Math.floor((n - 1) / 26); } return s; };

function buildMapUI() {
  const C = S.pkg?.contractors ?? [];
  const f = (k, label, w = 50) => `<label>${label}<input id="m-${k}" data-k="${k}" style="width:${w}px"></label>`;
  $('#map-ui').innerHTML = f('headerRow', 'Dòng tiêu đề', 60) + f('stt', 'Cột STT') + f('code', 'Cột mã hiệu') + f('name', 'Cột tên CV') + f('unit', 'Cột ĐVT') + f('price', 'Cột đơn giá') +
    C.map((c) => `<label>Cột KL ${esc(c.name)}<input id="m-q${c.id}" data-q="${esc(c.name)}" style="width:50px"></label><label>Cột thành tiền ${esc(c.name)}<input id="m-a${c.id}" data-a="${esc(c.name)}" style="width:50px"></label>`).join('');
  $$('#map-ui input').forEach((i) => { i.oninput = syncJson; });
}
function syncJson() {
  const n = (v) => (v === '' ? undefined : (/^\d+$/.test(v) ? Number(v) : colToNum(v)));
  const cols = {};
  for (const i of $$('#map-ui input[data-k]')) if (i.dataset.k !== 'headerRow' && n(i.value.trim())) cols[i.dataset.k] = n(i.value.trim());
  const qty = {}; const amount = {};
  for (const i of $$('#map-ui input[data-q]')) if (n(i.value.trim())) qty[i.dataset.q] = n(i.value.trim());
  for (const i of $$('#map-ui input[data-a]')) if (n(i.value.trim())) amount[i.dataset.a] = n(i.value.trim());
  if (Object.keys(qty).length) cols.qty = qty;
  if (Object.keys(amount).length) cols.amount = amount;
  const hr = n($('#m-headerRow').value.trim());
  $('#map-json').value = hr && cols.name ? JSON.stringify({ headerRow: hr, cols }) : '';
}
const colToNum = (s) => [...s.toUpperCase()].reduce((t, ch) => t * 26 + ch.charCodeAt(0) - 64, 0) || undefined;
function setMapping(m) {
  if (!m) return;
  $('#m-headerRow').value = m.headerRow ?? '';
  for (const k of ['stt', 'code', 'name', 'unit', 'price']) $('#m-' + k).value = m.cols?.[k] ?? '';
  const C = S.pkg?.contractors ?? [];
  for (const c of C) {
    const q = typeof m.cols?.qty === 'object' ? m.cols.qty[c.name] : (c === C[0] ? m.cols?.qty : undefined);
    const a = typeof m.cols?.amount === 'object' ? m.cols.amount?.[c.name] : (c === C[0] ? m.cols?.amount : undefined);
    $('#m-q' + c.id).value = q ?? ''; $('#m-a' + c.id).value = a ?? '';
  }
  $('#map-json').value = JSON.stringify(m);
}
let PROFILES = [];
async function loadProfiles() {
  if (!S.pkg) return;
  PROFILES = await api(`/api/packages/${S.pkg.id}/profiles`);
  $('#prof').innerHTML = opts(PROFILES, 'id', (p) => `${p.name} (${p.kind === 'dot' ? 'đợt' : 'phiên bản'}${p.package_id ? '' : ', dùng chung'})`, '', '(không dùng mẫu)');
}
$('#prof').onchange = () => {
  const p = PROFILES.find((x) => String(x.id) === $('#prof').value); if (!p) return;
  setMapping(p.mapping); if (p.sheet) $$('.sheetname').forEach((i) => { i.value = p.sheet; });
  $('#prof-name').value = p.name; $('#prof-kind').value = p.kind;
};
$('#prof-save').onclick = guard(async () => {
  await api(`/api/packages/${S.pkg.id}/profiles`, { json: { name: $('#prof-name').value, kind: $('#prof-kind').value, sheet: $('.sheetname').value, mapping: $('#map-json').value, shared: $('#prof-shared').checked } });
  toast('Đã lưu mẫu ánh xạ'); await loadProfiles();
});
$('#prof-del').onclick = guard(async () => { if (!$('#prof').value) return; await api('/api/profiles/' + $('#prof').value, { method: 'DELETE' }); toast('Đã xóa mẫu'); await loadProfiles(); });

const report = (html) => { $('#nhap-out').innerHTML = `<div class="card">${html}</div>`; };
async function submitImport(e, url) {
  e.preventDefault();
  const fd = new FormData(e.target);
  if ($('#map-json').value.trim()) fd.append('mapping', $('#map-json').value.trim());
  report('<p class="muted">Đang nhập...</p>');
  try {
    const r = await api(url, { method: 'POST', body: fd });
    const groups = {};
    for (const i of r.issues) (groups[i.type] ??= []).push(i);
    report(`<b>Đã nhập ${r.lines} dòng</b>${r.total !== undefined ? `, tổng ${fmt(r.total)} đồng` : ''}${r.sheet ? `, sheet "${esc(r.sheet)}"` : ''}.
      ${r.issues.length ? `<p>${r.issues.length} cảnh báo:</p>` : ''}
      ${Object.entries(groups).map(([t, l]) => `<details><summary>${esc(t)}: ${l.length}</summary><ul>${l.slice(0, 300).map((i) => `<li>Dòng ${i.row}: ${esc(i.message)}</li>`).join('')}</ul></details>`).join('')}
      ${r.mapping ? `<p class="muted">Ánh xạ đã dùng: <code>${esc(JSON.stringify(r.mapping))}</code></p>` : ''}`);
    await selectPkg(S.pkg.id);
  } catch (err) { report(`<span class="neg">${esc(err.message)}</span>`); }
}
$('#f-ver').addEventListener('submit', (e) => S.pkg ? submitImport(e, `/api/packages/${S.pkg.id}/versions/import`) : e.preventDefault());
$('#f-per').addEventListener('submit', (e) => S.pkg ? submitImport(e, `/api/packages/${S.pkg.id}/periods/import`) : e.preventDefault());

// ---------- Khởi động ----------
$('#tabs').addEventListener('click', (e) => { if (e.target.dataset.t) showTab(e.target.dataset.t); });
$('#proj').addEventListener('change', guard(() => loadPackages()));
$('#pkg').addEventListener('change', guard((e) => selectPkg(e.target.value)));
for (const s of ['#kl-v', '#kl-c']) $(s).addEventListener('change', render);
for (const s of ['#ss-a', '#ss-b', '#ss-c', '#ss-only']) $(s).addEventListener('change', render);
for (const s of ['#tt-p', '#tt-c', '#tt-only']) $(s).addEventListener('change', render);
$('#pay-c').addEventListener('change', render);
showTab(S.tab);
guard(loadProjects)();
