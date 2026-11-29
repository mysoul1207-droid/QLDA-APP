// Nhập số liệu gói 02 vào app ĐANG CHẠY qua API (giữ nguyên dữ liệu đã có, chỉ đọc file Excel gốc).
// Chạy: node scripts/nhap-goi02-api.mjs --kl "<đường dẫn TH_KLBVTC...final.xlsx>" --tt "<đường dẫn HSTT DOT 18 (toi uu).xlsx>" [--url http://localhost:3000]
import fs from 'node:fs';
import path from 'node:path';

const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i > 0 ? process.argv[i + 1] : d; };
const URL_ = arg('url', 'http://localhost:3000');
const KL = arg('kl');
const TT = arg('tt');
if (!KL || !fs.existsSync(KL)) throw new Error('Không thấy file KL: ' + KL);

async function api(p, opts = {}) {
  if (opts.json) opts = { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(opts.json) };
  const r = await fetch(URL_ + p, opts);
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(`${p}: ${j.error ?? r.statusText}`);
  return j;
}
async function upload(p, file, fields) {
  const fd = new FormData();
  fd.append('file', await fs.openAsBlob(file), path.basename(file));
  for (const [k, v] of Object.entries(fields)) if (v !== undefined && v !== null) fd.append(k, typeof v === 'object' ? JSON.stringify(v) : String(v));
  return api(p, { method: 'POST', body: fd });
}

const PROJECT = 'DATP3 cao tốc Khánh Hòa – Buôn Ma Thuột GĐ1';
const CODE = 'Gói 02';

// 1. Dự án, gói thầu, nhà thầu (dùng lại nếu đã có)
let project = (await api('/api/projects')).find((p) => p.name === PROJECT);
const projectId = project?.id ?? (await api('/api/projects', { json: { name: PROJECT, code: '7973300', owner: 'Ban QLDA GT&NN Đắk Lắk', location: 'Đắk Lắk' } })).id;
let pkg = (await api('/api/packages?project=' + projectId)).find((p) => p.code === CODE);
const pkgId = pkg?.id ?? (await api('/api/packages', { json: { projectId, code: CODE, name: 'Xây lắp Km86+000 – Km101+500', contractNo: '09/2023/HĐXL ngày 15/8/2023', savingsRate: 0.05 } })).id;
let info = await api('/api/packages/' + pkgId);
const ensure = async (c) => info.contractors.find((x) => x.name === c.name)?.id ?? (await api(`/api/packages/${pkgId}/contractors`, { json: c })).id;
const tn = await ensure({ name: 'Tân Nam', role: 'chinh', scope: 'Km86+000 – Km95+200' });
const hn = await ensure({ name: 'Hoàng Nam', role: 'phu', scope: 'Km95+200 – Km101+500', parent_id: tn });

// 2. Phiên bản khối lượng từ sheet 'PL (cuoi cung)'
const sheet = 'PL (cuoi cung)';
const base = { stt: 5, name: 6, unit: 7, price: 17 };
const mPL = { headerRow: 37, cols: { ...base, qty: { 'Tân Nam': 8, 'Hoàng Nam': 9 }, amount: { 'Tân Nam': 18, 'Hoàng Nam': 19 } } };
const mDC = { headerRow: 37, cols: { ...base, qty: { 'Tân Nam': 11, 'Hoàng Nam': 12 }, amount: { 'Tân Nam': 24, 'Hoàng Nam': 25 } } };
const v1 = await upload(`/api/packages/${pkgId}/versions/import`, KL, { versionCode: 'PLHD14', versionName: 'KL theo PLHĐ đợt 14', decisionNo: 'PLHĐ đợt 14', status: 'duyet', sheet, mapping: mPL });
console.log(`PLHD14: ${v1.lines} dòng, tổng ${v1.total.toLocaleString('vi-VN')} đ, ${v1.issues.length} cảnh báo`);
const v2 = await upload(`/api/packages/${pkgId}/versions/import`, KL, { versionCode: 'DC4', versionName: 'BVTC điều chỉnh đến lần 4', status: 'trinh', sheet, mapping: mDC });
console.log(`DC4: ${v2.lines} dòng, tổng ${v2.total.toLocaleString('vi-VN')} đ, ${v2.issues.length} cảnh báo`);

// Lưu mẫu ánh xạ để lần sau nhập lại bằng giao diện
await api(`/api/packages/${pkgId}/profiles`, { json: { kind: 'phien_ban', name: 'PL cuối cùng – KL PLHĐ (H, I)', sheet, mapping: mPL } });
await api(`/api/packages/${pkgId}/profiles`, { json: { kind: 'phien_ban', name: 'PL cuối cùng – KL sau ĐC (K, L)', sheet, mapping: mDC } });

// 3. Khối lượng thanh toán Hoàng Nam từ HSTT đợt 18, sheet '3ATT-Đ16' (mẫu 03.a, đúng số liệu BB NTKL số 18).
//    A STT, B tên, C ĐVT, E/F KL lũy kế kỳ trước / kỳ này, H đơn giá, L/M thành tiền lũy kế kỳ trước / kỳ này.
//    Chưa có dữ liệu đợt 1–16 nên "đợt 17" ở đây là lũy kế đến hết đợt 17.
if (TT && fs.existsSync(TT)) {
  const sh = '3ATT-Đ16';
  const m = (qty, amount) => ({ headerRow: 19, cols: { stt: 1, name: 2, unit: 3, price: 8, qty, amount } });
  for (const [no, q, a, note] of [[17, 5, 12, 'Lũy kế đến hết đợt 17'], [18, 6, 13, 'BB NTKL số 18 ngày 29/9/2026']]) {
    const r = await upload(`/api/packages/${pkgId}/periods/import`, TT, { no, date: no === 18 ? '2026-09-29' : '', versionId: v1.versionId, sheet: sh, contractorName: 'Hoàng Nam', mapping: m(q, a) });
    const count = (t) => r.issues.filter((i) => i.type === t).length;
    console.log(`Đợt ${no} (${note}): ${r.lines} dòng, ${count('them_cong_viec')} công việc thêm mới (phát sinh), ${count('khong_khop')} dòng chưa khớp`);
  }
  // BB NTKL tính tiết kiệm 5,003% và làm tròn nghìn đồng mỗi đợt
  await api('/api/contractors/' + hn, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ savings_pct: '5.003', round_unit: 1000 }) });
  await api(`/api/packages/${pkgId}/profiles`, { json: { kind: 'dot', name: '03.a – KL, giá, thành tiền kỳ này (F, H, M)', sheet: sh, mapping: m(6, 13) } });
  // Mục G của 03.a: giảm trừ 2% thuế GTGT. Kỳ trước (dòng 3231–3233, cột L) nhập đúng số tiền của hồ sơ;
  // kỳ này tính theo tỷ lệ 2% × (giá trị sau tiết kiệm − phí cấp quyền đất đá, dòng 2970) / 1,1, làm tròn nghìn đồng.
  const { loadWorkbook, cellValue } = await import('../src/importer.js');
  const ws = (await loadWorkbook(fs.readFileSync(TT))).getWorksheet(sh);
  const val = (a) => cellValue(ws.getCell(a));
  const periods = (await api('/api/packages/' + pkgId)).periods;
  const pid = (no) => periods.find((p) => p.no === no).id;
  for (const no of [17, 18]) for (const d of await api(`/api/periods/${pid(no)}/deductions?contractor=${hn}`)) await api('/api/deductions/' + d.id, { method: 'DELETE' });
  for (const r of [3231, 3232, 3233]) {
    const amount = val('L' + r);
    if (typeof amount === 'number' && amount) await api(`/api/periods/${pid(17)}/deductions`, { json: { contractorId: hn, name: String(val('B' + r)).trim(), amount } });
  }
  await api(`/api/periods/${pid(18)}/deductions`, { json: { contractorId: hn, name: String(val('B3233')).trim(), rate_pct: 2, vat_pct: 10, base_exclude: Number(val('M2970')) || 0 } });
  const pay = await api(`/api/packages/${pkgId}/payments?contractor=${hn}`);
  const vn = (x) => x.toLocaleString('vi-VN');
  for (const row of pay.rows) console.log(`  Đợt ${row.no}: giá trị ${vn(row.value)}, sau tiết kiệm ${vn(row.afterSavings)}, lũy kế sau tiết kiệm ${vn(row.cum.afterSavings)}, giảm trừ thuế ${vn(row.deducted)}, đề nghị thanh toán ${vn(row.payable)}, lũy kế thanh toán ${vn(row.cum.payable)}`);
}
console.log('Xong. Mở', URL_, 'chọn dự án và Gói 02.');
