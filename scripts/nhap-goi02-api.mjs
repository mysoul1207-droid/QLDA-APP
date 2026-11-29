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
await ensure({ name: 'Hoàng Nam', role: 'phu', scope: 'Km95+200 – Km101+500', parent_id: tn });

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

// 3. Khối lượng thanh toán Hoàng Nam từ HSTT đợt 18, sheet 'THKL-Đ16'
if (TT && fs.existsSync(TT)) {
  const m = (col) => ({ headerRow: 17, cols: { stt: 1, name: 2, unit: 3, qty: col } });
  for (const [no, col, note] of [[17, 8, 'Lũy kế đến hết đợt 17'], [18, 9, 'BB NTKL số 18 ngày 29/9/2026']]) {
    const r = await upload(`/api/packages/${pkgId}/periods/import`, TT, { no, date: no === 18 ? '2026-09-29' : '', versionId: v1.versionId, sheet: 'THKL-Đ16', contractorName: 'Hoàng Nam', mapping: m(col) });
    const miss = r.issues.filter((i) => i.type === 'khong_khop');
    console.log(`Đợt ${no} (${note}): ${r.lines} dòng, ${miss.length} dòng chưa khớp`);
    for (const i of miss) console.log('   - dòng', i.row, i.message);
  }
  await api(`/api/packages/${pkgId}/profiles`, { json: { kind: 'dot', name: 'THKL đợt – chấp thuận kỳ này (cột I)', sheet: 'THKL-Đ16', mapping: m(9) } });
}
console.log('Xong. Mở', URL_, 'chọn dự án và Gói 02.');
