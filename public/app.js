const $ = (s) => document.querySelector(s);
const api = async (url, opts) => {
  const r = await fetch(url, opts);
  const j = await r.json();
  if (!r.ok) throw new Error(j.error || r.statusText);
  return j;
};
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const fmt = (v, dp = 0) => {
  if (v === null || v === undefined || v === '') return '';
  const n = Number(v);
  if (!n) return '-';
  return n.toLocaleString('vi-VN', { minimumFractionDigits: dp, maximumFractionDigits: dp });
};
const fq = (v) => (v === null || v === undefined || Number(v) === 0 ? '-' : Number(v).toLocaleString('vi-VN', { maximumFractionDigits: 4 }));
const sign = (v) => (v > 0 ? 'pos' : v < 0 ? 'neg' : '');
const STATUS = { them_moi: 'Thêm mới', bo: 'Bỏ', doi_kl: 'Đổi KL', doi_gia: 'Đổi đơn giá', doi_kl_va_gia: 'Đổi KL và giá', khong_doi: '' };
const LEVEL = { loi: 'Lỗi', canh_bao: 'Cảnh báo', thong_tin: 'Thông tin' };
const VSTATUS = { nhap: 'Nháp', trinh: 'Đang trình', duyet: 'Đã duyệt' };

let pkg = null;

function opts(list, val, label, all) {
  return (all ? `<option value="">${all}</option>` : '') + list.map((x) => `<option value="${x[val]}">${esc(label(x))}</option>`).join('');
}
const nameCell = (r) => `<td style="padding-left:${8 + r.depth * 16}px">${r.is_leaf && r.code ? `<span class="muted">[${esc(r.code)}]</span> ` : ''}${esc(r.name)}</td>`;
const rowCls = (r) => (r.is_leaf ? '' : `g g${r.depth}`);

async function loadPackages() {
  const list = await api('/api/packages');
  $('#pkg').innerHTML = opts(list, 'id', (p) => `${p.code} – ${p.name}`);
  if (list.length) await selectPackage(list[0].id);
  else $('#tongquan').innerHTML = '<div class="card">Chưa có gói thầu. Chạy <code>npm run seed</code> để nạp dữ liệu mẫu.</div>';
}

async function selectPackage(id) {
  pkg = await api('/api/packages/' + id);
  $('#pkginfo').textContent = `${pkg.project_name} · HĐ ${pkg.contract_no ?? ''}`;
  const vopt = opts(pkg.versions, 'id', (v) => `${v.code} – ${v.name}`);
  for (const s of ['#pb-v', '#ss-a', '#ss-b', '#per-v']) $(s).innerHTML = vopt;
  if (pkg.versions.length > 1) $('#ss-b').value = pkg.versions[pkg.versions.length - 1].id;
  $('#pb-v').value = pkg.versions[pkg.versions.length - 1]?.id ?? '';
  $('#per-v').value = pkg.versions[pkg.versions.length - 1]?.id ?? '';
  document.querySelectorAll('.ctrsel').forEach((s) => { s.innerHTML = opts(pkg.contractors, 'id', (c) => `${c.name} (${c.role === 'chinh' ? 'chính' : 'phụ'})`, 'Cả gói'); });
  $('#per-c').innerHTML = opts(pkg.contractors, 'name', (c) => c.name);
  $('#tt-p').innerHTML = opts(pkg.periods, 'id', (p) => `Đợt ${p.no}${p.date ? ' – ' + p.date : ''} (${p.version_code})`);
  $('#tt-p').value = pkg.periods[pkg.periods.length - 1]?.id ?? '';
  const sub = pkg.contractors.find((c) => c.role === 'phu');
  if (sub) $('#tt-c').value = sub.id;
  await renderAll();
}

async function renderOverview() {
  const lastV = pkg.versions[pkg.versions.length - 1];
  const blocks = [];
  for (const c of pkg.contractors) {
    const ledger = await api(`/api/packages/${pkg.id}/ledger?contractor=${c.id}`);
    const last = ledger[ledger.length - 1];
    const vt = lastV ? await api(`/api/versions/${lastV.id}?contractor=${c.id}`) : { total: 0 };
    blocks.push(`<div class="card"><h3 style="margin-top:0">${esc(c.name)} <span class="muted" style="font-weight:400">${c.role === 'chinh' ? 'nhà thầu chính' : 'nhà thầu phụ'} · ${esc(c.scope ?? '')}</span></h3>
      <div class="kpis">
        <div class="kpi"><span>Giá trị theo ${esc(lastV?.code ?? '')}</span><b>${fmt(vt.total)}</b></div>
        <div class="kpi"><span>Lũy kế KL hoàn thành${last ? ' đến đợt ' + last.no : ''}</span><b>${fmt(last?.cumAmount ?? 0)}</b></div>
        <div class="kpi"><span>Còn lại</span><b>${fmt(vt.total - (last?.cumAmount ?? 0))}</b></div>
        <div class="kpi"><span>Tỷ lệ hoàn thành</span><b>${last?.percent ?? 0}%</b></div>
      </div>
      ${ledger.length ? `<div class="scroll" style="margin-top:12px;max-height:320px"><table><tr><th>Đợt</th><th>Ngày</th><th>Phiên bản</th><th class="n">Giá trị kỳ này</th><th class="n">Lũy kế</th><th class="n">% HĐ</th><th></th></tr>
      ${ledger.map((l) => `<tr><td>${l.no}</td><td>${esc(l.date ?? '')}</td><td>${esc(l.version)}</td><td class="n">${fmt(l.thisAmount)}</td><td class="n">${fmt(l.cumAmount)}</td><td class="n">${l.percent ?? ''}%</td><td><div class="bar"><i style="width:${Math.min(100, l.percent ?? 0)}%"></i></div></td></tr>`).join('')}
      </table></div>` : '<p class="muted">Chưa có đợt thanh toán.</p>'}</div>`);
  }
  $('#tongquan').innerHTML = `<div class="card"><h3 style="margin-top:0">Phiên bản khối lượng</h3><table><tr><th>Mã</th><th>Tên</th><th>Quyết định</th><th>Trạng thái</th><th>File nguồn</th><th class="n">Tổng giá trị</th></tr>
    ${pkg.versions.map((v) => `<tr><td>${esc(v.code)}</td><td>${esc(v.name)}</td><td>${esc(v.decision_no ?? '')} ${esc(v.decision_date ?? '')}</td><td>${VSTATUS[v.status]}</td><td class="muted">${esc((v.source_file ?? '').split(/[\\/]/).pop())}</td><td class="n">${fmt(v.total)}</td></tr>`).join('')}</table></div>` + blocks.join('');
}

async function renderVersion() {
  if (!$('#pb-v').value) return;
  const c = $('#pb-c').value;
  const t = await api(`/api/versions/${$('#pb-v').value}${c ? '?contractor=' + c : ''}`);
  $('#pb-out').innerHTML = `<div class="scroll"><table><tr><th>STT</th><th>Công việc</th><th>Đơn vị</th><th class="n">Khối lượng</th><th class="n">Đơn giá</th><th class="n">Thành tiền</th></tr>
    ${t.rows.map((r) => `<tr class="${rowCls(r)}"><td>${esc(r.stt)}</td>${nameCell(r)}<td>${r.is_leaf ? esc(r.unit) : ''}</td><td class="n">${r.is_leaf ? fq(r.qty) : ''}</td><td class="n">${r.is_leaf ? fmt(r.price) : ''}</td><td class="n">${fmt(r.amount)}</td></tr>`).join('')}
    <tr class="g"><td></td><td>TỔNG CỘNG</td><td></td><td></td><td></td><td class="n">${fmt(t.total)}</td></tr></table></div>`;
}

async function renderCompare() {
  if (!$('#ss-a').value) return;
  const c = $('#ss-c').value;
  const r = await api(`/api/compare?a=${$('#ss-a').value}&b=${$('#ss-b').value}${c ? '&contractor=' + c : ''}`);
  const only = $('#ss-only').checked;
  const rows = r.rows.filter((x) => !only || !x.is_leaf || x.status !== 'khong_doi').filter((x) => !only || x.is_leaf || x.delta !== 0);
  const s = r.summary;
  $('#ss-out').innerHTML = `<div class="kpis" style="margin-bottom:14px">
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
      <td>${x.is_leaf && STATUS[x.status] ? `<span class="tag t-${x.status}">${STATUS[x.status]}</span>` : ''}</td></tr>`).join('')}
    </table></div>`;
}

async function renderPeriod() {
  if (!$('#tt-p').value) { $('#tt-out').innerHTML = '<p class="muted">Chưa có đợt thanh toán.</p>'; return; }
  const c = $('#tt-c').value;
  const st = await api(`/api/periods/${$('#tt-p').value}/statement${c ? '?contractor=' + c : ''}`);
  const T = st.totals;
  $('#tt-out').innerHTML = `<div class="kpis" style="margin-bottom:14px">
      <div class="kpi"><span>Theo ${esc(st.version.code)}</span><b>${fmt(T.contractAmount)}</b></div>
      <div class="kpi"><span>Lũy kế đến hết kỳ trước</span><b>${fmt(T.prevAmount)}</b></div>
      <div class="kpi"><span>Thực hiện kỳ này</span><b>${fmt(T.thisAmount)}</b></div>
      <div class="kpi"><span>Lũy kế đến hết kỳ này</span><b>${fmt(T.cumAmount)}</b></div>
    </div>
    <div class="scroll"><table><tr><th>STT</th><th>Công việc</th><th>ĐVT</th><th class="n">KL HĐ</th><th class="n">LK kỳ trước</th><th class="n">Kỳ này</th><th class="n">LK kỳ này</th><th class="n">Đơn giá</th><th class="n">GT HĐ</th><th class="n">GT LK kỳ trước</th><th class="n">GT kỳ này</th><th class="n">GT LK kỳ này</th></tr>
    ${st.rows.map((r) => `<tr class="${rowCls(r)} ${r.over ? 'over' : ''}" title="${r.over ? 'Lũy kế vượt khối lượng phiên bản' : ''}"><td>${esc(r.stt)}</td>${nameCell(r)}<td>${r.is_leaf ? esc(r.unit) : ''}</td>
      ${r.is_leaf ? `<td class="n">${fq(r.contractQty)}</td><td class="n">${fq(r.prevQty)}</td><td class="n">${fq(r.thisQty)}</td><td class="n">${fq(r.cumQty)}</td><td class="n">${fmt(r.price)}</td>` : '<td></td><td></td><td></td><td></td><td></td>'}
      <td class="n">${fmt(r.contractAmount)}</td><td class="n">${fmt(r.prevAmount)}</td><td class="n">${fmt(r.thisAmount)}</td><td class="n">${fmt(r.cumAmount)}</td></tr>`).join('')}
    </table></div>`;
}

async function renderChecks() {
  const list = await api(`/api/packages/${pkg.id}/checks`);
  $('#kt-out').innerHTML = `<div class="card"><h3 style="margin-top:0">${list.length ? list.length + ' vấn đề cần xem' : 'Không phát hiện vấn đề'}</h3>
    <table><tr><th>Mức</th><th>Ở đâu</th><th>Nội dung</th></tr>${list.map((i) => `<tr><td><span class="tag t-${i.level}">${LEVEL[i.level]}</span></td><td>${esc(i.where)}</td><td>${esc(i.message)}</td></tr>`).join('')}</table></div>`;
}

async function renderAll() {
  await Promise.all([renderOverview(), renderVersion(), renderCompare(), renderPeriod(), renderChecks()]);
}

const show = (e) => { $('#nhap-out').innerHTML = `<div class="card">${e}</div>`; };
$('#f-ver').addEventListener('submit', async (ev) => {
  ev.preventDefault();
  try {
    const r = await api(`/api/packages/${pkg.id}/versions/import`, { method: 'POST', body: new FormData(ev.target) });
    show(`<b>Đã nhập ${r.lines} dòng</b>, sheet "${esc(r.sheet)}", tổng ${fmt(r.total)} đồng. ${r.issues.length ? r.issues.length + ' cảnh báo:' : ''}
      <ul>${r.issues.slice(0, 200).map((i) => `<li>Dòng ${i.row}: ${esc(i.message)}</li>`).join('')}</ul><pre>Ánh xạ cột đã dùng: ${esc(JSON.stringify(r.mapping))}</pre>`);
    await selectPackage(pkg.id);
  } catch (e) { show(`<span class="neg">${esc(e.message)}</span>`); }
});
$('#inspect').addEventListener('click', async () => {
  const fd = new FormData(); const f = $('#f-ver').file.files[0];
  if (!f) return show('Chọn file trước.');
  fd.append('file', f);
  try {
    const sheets = await api('/api/inspect', { method: 'POST', body: fd });
    show(sheets.map((s) => `<h4>Sheet "${esc(s.name)}" (${s.rows} dòng)</h4><pre>Tự nhận dạng: ${esc(JSON.stringify(s.mapping))}</pre>
      <div class="scroll" style="max-height:300px"><table>${s.preview.map((row, i) => `<tr><td class="muted">${i + 1}</td>${row.map((v) => `<td>${esc(v)}</td>`).join('')}</tr>`).join('')}</table></div>`).join(''));
  } catch (e) { show(`<span class="neg">${esc(e.message)}</span>`); }
});
$('#f-per').addEventListener('submit', async (ev) => {
  ev.preventDefault();
  try {
    const r = await api(`/api/packages/${pkg.id}/periods/import`, { method: 'POST', body: new FormData(ev.target) });
    show(`<b>Đã nhập ${r.lines} dòng khối lượng.</b> ${r.issues.length ? r.issues.length + ' cảnh báo:' : ''}<ul>${r.issues.map((i) => `<li>Dòng ${i.row}: ${esc(i.message)}</li>`).join('')}</ul>`);
    await selectPackage(pkg.id);
  } catch (e) { show(`<span class="neg">${esc(e.message)}</span>`); }
});

$('#tabs').addEventListener('click', (e) => {
  const t = e.target.dataset.t; if (!t) return;
  document.querySelectorAll('#tabs button').forEach((b) => b.classList.toggle('on', b.dataset.t === t));
  document.querySelectorAll('main > section').forEach((s) => s.classList.toggle('hidden', s.id !== t));
});
$('#pkg').addEventListener('change', (e) => selectPackage(e.target.value));
for (const s of ['#pb-v', '#pb-c']) $(s).addEventListener('change', renderVersion);
for (const s of ['#ss-a', '#ss-b', '#ss-c', '#ss-only']) $(s).addEventListener('change', renderCompare);
for (const s of ['#tt-p', '#tt-c']) $(s).addEventListener('change', renderPeriod);
$('#tt-dl').addEventListener('click', () => {
  const c = $('#tt-c').value;
  location.href = `/api/periods/${$('#tt-p').value}/03a.xlsx${c ? '?contractor=' + c : ''}`;
});
loadPackages().catch((e) => { document.querySelector('main').innerHTML = `<div class="card neg">${esc(e.message)}</div>`; });
