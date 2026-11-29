// Nhập số liệu thật gói 02 (file đặt trong data/that/, không đưa lên GitHub).
// Chạy: node scripts/nhap-goi02.js
import fs from 'node:fs';
import { openDb } from '../src/db.js';
import { importVersion } from '../src/importer.js';
import { createPackage, importPeriodQty } from '../src/core.js';

const KL = 'data/that/TH_KLBVTC_GOI_02_den_DOT 4_final.xlsx';
const TT = 'data/that/HSTT DOT 18 (toi uu).xlsx';
const dbFile = process.env.QLDA_DB ?? 'data/goi02.db';
if (fs.existsSync(dbFile)) fs.rmSync(dbFile);
const db = openDb(dbFile);
const pkgId = createPackage(db, {
  projectName: 'DATP3 cao tốc Khánh Hòa – Buôn Ma Thuột GĐ1', projectCode: '7973300', code: 'Gói 02', name: 'Xây lắp Km86+000 – Km101+500',
  contractNo: '09/2023/HĐXL ngày 15/8/2023', owner: 'Ban QLDA GT&NN Đắk Lắk', savingsRate: '0.05',
  contractors: [{ name: 'Tân Nam', role: 'chinh', scope: 'Km86+000 – Km95+200' }, { name: 'Hoàng Nam', role: 'phu', scope: 'Km95+200 – Km101+500' }],
});

// Sheet 'PL (cuoi cung)': tiêu đề cột dòng 35–37. E STT, F tên, G ĐVT, H/I KL PLHĐ đợt 14 (TN/HN),
// K/L KL BVTC ĐC đến lần 4 (TN/HN), Q đơn giá, R/S thành tiền PLHĐ (TN/HN), X/Y thành tiền sau ĐC (TN/HN).
const base = { stt: 5, name: 6, unit: 7, price: 17 };
const sheet = 'PL (cuoi cung)';
const v1 = await importVersion(db, { packageId: pkgId, versionCode: 'PLHD14', versionName: 'KL theo PLHĐ đợt 14', status: 'duyet', file: KL, sheet,
  mapping: { headerRow: 37, cols: { ...base, qty: { 'Tân Nam': 8, 'Hoàng Nam': 9 }, amount: { 'Tân Nam': 18, 'Hoàng Nam': 19 } } } });
const v2 = await importVersion(db, { packageId: pkgId, versionCode: 'DC4', versionName: 'BVTC điều chỉnh đến lần 4', status: 'trinh', file: KL, sheet,
  mapping: { headerRow: 37, cols: { ...base, qty: { 'Tân Nam': 11, 'Hoàng Nam': 12 }, amount: { 'Tân Nam': 24, 'Hoàng Nam': 25 } } } });
console.log('PLHD14:', v1.lines, 'dòng, tổng', v1.total, '| DC4:', v2.lines, 'dòng, tổng', v2.total);

// HSTT đợt 18, sheet 'THKL-Đ16' (phần Hoàng Nam): A STT, B tên, C ĐVT, H/I chấp thuận TT lũy kế kỳ trước / kỳ này.
// Chưa có dữ liệu đợt 1–16 nên "đợt 17" ở đây là lũy kế đến hết đợt 17.
if (fs.existsSync(TT)) {
  const m = (col) => ({ headerRow: 17, cols: { stt: 1, name: 2, unit: 3, qty: col } });
  for (const [no, col, note] of [[17, 8, 'Lũy kế đến hết đợt 17'], [18, 9, 'BB NTKL số 18']]) {
    const r = await importPeriodQty(db, { packageId: pkgId, no, versionId: v1.versionId, file: TT, sheet: 'THKL-Đ16', contractorName: 'Hoàng Nam', mapping: m(col) });
    console.log(`Đợt ${no} (${note}):`, r.lines, 'dòng,', r.issues.filter((i) => i.type === 'khong_khop').length, 'dòng chưa khớp');
  }
}
