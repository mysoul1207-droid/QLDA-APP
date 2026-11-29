// Tạo file Excel DỮ LIỆU MẪU (giả lập, không phải số liệu thật của gói 02) và nạp vào cơ sở dữ liệu.
// Chạy: npm run seed
import ExcelJS from 'exceljs';
import fs from 'node:fs';
import path from 'node:path';
import { openDb } from '../src/db.js';
import { importVersion } from '../src/importer.js';
import { createPackage, importPeriodQty } from '../src/core.js';

const outDir = path.resolve('data/mau');
fs.mkdirSync(outDir, { recursive: true });

// [stt, mã hiệu, tên, đơn vị, đơn giá, KL Tân Nam, KL Hoàng Nam]
const BVTC = [
  ['A', '', 'TUYẾN CHÍNH'],
  ['I', '', 'Nền đường'],
  ['1', 'AB.21133', 'Đào nền đường đất cấp III bằng máy đào 1,25m3', 'm3', 18450, 412500.5, 286300.25],
  ['2', 'AB.64124', 'Đắp nền đường K95 bằng máy đầm 16T', 'm3', 32700, 358200, 241750.8],
  ['3', 'AB.65130', 'Đắp nền đường K98 bằng máy đầm 25T', 'm3', 41200, 96800, 62300],
  ['II', '', 'Mặt đường'],
  ['1', 'AD.11222', 'Cấp phối đá dăm loại I dày 18cm', 'm3', 512000, 38600, 27450.4],
  ['2', 'AD.23234', 'Bê tông nhựa chặt 19 dày 7cm', 'm2', 168500, 221000, 158500],
  ['3', 'AD.23225', 'Bê tông nhựa chặt 12,5 dày 5cm', 'm2', 129800, 221000, 158500],
  ['B', '', 'CÔNG TRÌNH THOÁT NƯỚC'],
  ['1', 'AF.11213', 'Bê tông cống hộp 2x2m đá 1x2 M300', 'm3', 2456000, 1820.5, 1310.75],
  ['2', 'AF.61120', 'Cốt thép cống hộp d<=18mm', 'tấn', 21850000, 245.32, 176.18],
  ['C', '', 'AN TOÀN GIAO THÔNG'],
  ['1', 'AK.91211', 'Sơn kẻ đường nhiệt dẻo dày 2mm', 'm2', 285000, 6200, 4350],
];

// Điều chỉnh lần 1: đổi KL, thêm 1 công việc, bỏ 1 công việc, đổi 1 đơn giá
const DC1 = BVTC.map((r) => [...r]);
DC1[3][6] = 268900.8;            // đắp K95 Hoàng Nam tăng
DC1[6][4] = 525000;              // đơn giá CPĐD đổi
DC1.splice(9, 0, ['4', 'AD.24111', 'Tưới nhựa dính bám 0,5kg/m2', 'm2', 9800, 221000, 158500]);
DC1.splice(DC1.findIndex((r) => r[1] === 'AK.91211'), 1);
DC1.push(['1', 'AK.82110', 'Tôn lượn sóng hộ lan mạ kẽm', 'm', 1150000, 2800, 2100]);

async function writeBoq(file, rows, { brokenRow } = {}) {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('KL');
  ws.addRow(['DỮ LIỆU MẪU - KHÔNG PHẢI SỐ LIỆU THẬT']);
  ws.addRow([]);
  ws.addRow(['STT', 'Mã hiệu', 'Nội dung công việc', 'Đơn vị', 'Đơn giá', 'Khối lượng', '', 'Thành tiền', '']);
  ws.addRow(['', '', '', '', '', 'Tân Nam', 'Hoàng Nam', 'Tân Nam', 'Hoàng Nam']);
  rows.forEach((r, i) => {
    if (r.length === 3) { ws.addRow([r[0], r[1], r[2]]); return; }
    const [stt, code, name, unit, price, tn, hn] = r;
    const a = Math.round(price * tn); let b = Math.round(price * hn);
    if (brokenRow === i) b += 44800; // lỗi cộng tay như hay gặp
    ws.addRow([stt, code, name, unit, price, tn, hn, a, b]);
  });
  if (brokenRow !== undefined) ws.getCell(`I${5 + rows.length - 1}`).value = { formula: 'VLOOKUP(X1,Y:Z,2,0)', result: { error: '#N/A' } };
  await wb.xlsx.writeFile(file);
}

async function writePeriod(file, rows, frac) {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('HSTT');
  ws.addRow(['DỮ LIỆU MẪU - KHỐI LƯỢNG THANH TOÁN']);
  ws.addRow(['STT', 'Mã hiệu', 'Nội dung công việc', 'Đơn vị', 'Khối lượng hợp đồng', 'Khối lượng thực hiện kỳ này']);
  for (const r of rows) {
    if (r.length === 3) { ws.addRow([r[0], r[1], r[2]]); continue; }
    const q = Math.round(r[6] * frac * 1000) / 1000;
    ws.addRow([r[0], r[1], r[2], r[3], r[6], q || null]);
  }
  await wb.xlsx.writeFile(file);
}

const MAP = { headerRow: 4, cols: { stt: 1, code: 2, name: 3, unit: 4, price: 5, qty: { 'Tân Nam': 6, 'Hoàng Nam': 7 }, amount: { 'Tân Nam': 8, 'Hoàng Nam': 9 } } };

const dbFile = process.env.QLDA_DB ?? 'data/qlda.db';
if (fs.existsSync(dbFile)) fs.rmSync(dbFile);
const db = openDb(dbFile);
const pkgId = createPackage(db, {
  projectName: 'DỰ ÁN MẪU – Cao tốc (dữ liệu giả lập)', projectCode: 'MAU-01', code: 'Gói 02', name: 'Xây lắp Km86+000 – Km101+500 (mẫu)',
  contractNo: 'Số HĐ mẫu', owner: 'Ban QLDA (mẫu)', savingsRate: '0.05',
  contractors: [{ name: 'Tân Nam', role: 'chinh', scope: 'Km86+000 – Km95+200' }, { name: 'Hoàng Nam', role: 'phu', scope: 'Km95+200 – Km101+500' }],
});

await writeBoq(path.join(outDir, 'BVTC_duyet.xlsx'), BVTC);
await writeBoq(path.join(outDir, 'BVTC_DC1.xlsx'), DC1, { brokenRow: 3 });
const v0 = await importVersion(db, { packageId: pkgId, versionCode: 'BVTC', versionName: 'BVTC được duyệt', decisionNo: 'QĐ mẫu 01', decisionDate: '2024-01-15', status: 'duyet', file: path.join(outDir, 'BVTC_duyet.xlsx'), mapping: MAP });
const v1 = await importVersion(db, { packageId: pkgId, versionCode: 'DC1', versionName: 'BVTC điều chỉnh lần 1', status: 'trinh', file: path.join(outDir, 'BVTC_DC1.xlsx'), mapping: MAP });

for (const [no, frac, ver, rows] of [[1, 0.2, v0, BVTC], [2, 0.3, v0, BVTC], [3, 0.35, v1, DC1]]) {
  const f = path.join(outDir, `HSTT_dot${no}_HoangNam.xlsx`);
  await writePeriod(f, rows, frac);
  const r = await importPeriodQty(db, { packageId: pkgId, no, date: `2025-0${no * 3}-28`, versionId: ver.versionId, file: f, contractorName: 'Hoàng Nam' });
  console.log(`Đợt ${no}: ${r.lines} dòng, ${r.issues.length} cảnh báo`);
}
console.log('BVTC:', v0.lines, 'dòng, tổng', v0.total);
console.log('ĐC1:', v1.lines, 'dòng, tổng', v1.total, '| lỗi phát hiện khi nhập:', v1.issues.map((i) => i.message));
