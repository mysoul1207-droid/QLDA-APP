import { test } from 'node:test';
import assert from 'node:assert/strict';
import ExcelJS from 'exceljs';
import { openDb } from '../src/db.js';
import { parseVnNumber, amountOf, fmt } from '../src/money.js';
import { importVersion } from '../src/importer.js';
import { createPackage, compareVersions, savePeriod, periodStatement, periodLedger, runChecks, importPeriodQty } from '../src/core.js';
import * as M from '../src/manage.js';
import { paymentSchedule } from '../src/finance.js';
import { export03a } from '../src/export03a.js';

test('đọc số kiểu Việt Nam và kiểu máy', () => {
  assert.equal(parseVnNumber('1.234.567,89'), '1234567.89');
  assert.equal(parseVnNumber('1,234,567.89'), '1234567.89');
  assert.equal(parseVnNumber('12,5'), '12.5');
  assert.equal(parseVnNumber('(1.000,5)'), '-1000.5');
  assert.equal(fmt(1234567.5, 1), '1.234.567,5');
});

test('thành tiền làm tròn đến đồng, không sai số dấu phẩy động', () => {
  assert.equal(amountOf('0.1', '3'), 0);
  assert.equal(amountOf('286300.25', '18450'), 5282239613); // 5282239612.5 -> làm tròn lên
  assert.equal(amountOf('1.005', '1000'), 1005);
});

async function boq(rows) {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('KL');
  ws.addRow(['STT', 'Mã hiệu', 'Nội dung công việc', 'Đơn vị', 'Khối lượng', 'Đơn giá', 'Thành tiền']);
  for (const r of rows) ws.addRow(r);
  return Buffer.from(await wb.xlsx.writeBuffer());
}

function setup() {
  const db = openDb(':memory:');
  const pkgId = createPackage(db, { projectName: 'DA test', code: 'G1', name: 'Gói test', contractors: [{ name: 'NT', role: 'chinh' }] });
  return { db, pkgId, ctr: 1 };
}

test('nhập, so sánh phiên bản, lũy kế đợt và kiểm tra vượt khối lượng', async () => {
  const { db, pkgId, ctr } = setup();
  const v1 = await importVersion(db, { packageId: pkgId, versionCode: 'V1', buffer: await boq([
    ['I', '', 'Nền đường'],
    ['1', 'AB.1', 'Đào đất', 'm3', 100, 1000, 100000],
    ['2', 'AB.2', 'Đắp đất', 'm3', 50, 2000, 100050],
    ['II', '', 'Mặt đường'],
    ['1', 'AD.1', 'Cấp phối', 'm3', 10, 5000, 50000],
  ]) });
  assert.equal(v1.lines, 3);
  assert.equal(v1.total, 250000);
  assert.equal(v1.issues.filter((i) => i.type === 'lech_thanh_tien').length, 1);

  // Phiên bản 2 đánh số lại nhóm (chèn nhóm mới lên đầu) mà công việc cũ vẫn phải khớp
  const v2 = await importVersion(db, { packageId: pkgId, versionCode: 'V2', buffer: await boq([
    ['I', '', 'Công tác chuẩn bị'],
    ['1', 'AA.1', 'Dọn mặt bằng', 'm2', 200, 100, 20000],
    ['II', '', 'Nền đường'],
    ['1', 'AB.1', 'Đào đất', 'm3', 120, 1000, 120000],
    ['2', 'AB.2', 'Đắp đất', 'm3', 50, 2000, 100000],
  ]) });
  const cmp = compareVersions(db, v1.versionId, v2.versionId);
  assert.deepEqual(cmp.summary, { them_moi: 1, bo: 1, doi_kl: 1, doi_gia: 0, doi_kl_va_gia: 0 });
  assert.equal(cmp.delta, 240000 - 250000);

  const items = Object.fromEntries(db.prepare('SELECT code, id FROM items WHERE is_leaf=1').all().map((r) => [r.code, r.id]));
  savePeriod(db, { packageId: pkgId, no: 1, versionId: v1.versionId, lines: [{ itemId: items['AB.1'], contractorId: ctr, qty: 60 }, { itemId: items['AD.1'], contractorId: ctr, qty: 10 }] });
  const p2 = savePeriod(db, { packageId: pkgId, no: 2, versionId: v2.versionId, lines: [{ itemId: items['AB.1'], contractorId: ctr, qty: 70 }] });
  const st = periodStatement(db, p2);
  const dao = st.rows.find((r) => r.code === 'AB.1');
  assert.equal(dao.prevQty, '60');
  assert.equal(dao.cumQty, '130');
  assert.equal(dao.over, true);
  assert.equal(st.totals.prevAmount, 60000 + 50000);
  assert.equal(st.totals.thisAmount, 70000);
  assert.equal(st.totals.cumAmount, 180000);
  const nhom = st.rows.find((r) => r.name === 'Nền đường');
  assert.equal(nhom.cumAmount, 130000);

  const ledger = periodLedger(db, pkgId);
  assert.deepEqual(ledger.map((l) => l.cumAmount), [110000, 180000]);

  const checks = runChecks(db, pkgId);
  assert.ok(checks.some((c) => c.type === 'vuot_khoi_luong' && c.message.includes('Đào đất')));
  assert.ok(checks.some((c) => c.type === 'vuot_khoi_luong' && c.message.includes('không còn')));

  const buf = await export03a(st);
  const wb = new ExcelJS.Workbook(); await wb.xlsx.load(buf);
  const ws = wb.worksheets[0];
  assert.equal(ws.getCell('A2').value, 'BẢNG XÁC ĐỊNH GIÁ TRỊ KHỐI LƯỢNG CÔNG VIỆC HOÀN THÀNH');
  let totalRow; ws.eachRow((row, n) => { if (row.getCell(1).value === 'TỔNG CỘNG') totalRow = n; });
  assert.equal(ws.getCell(totalRow, 12).value, 180000);
});

test('ô lỗi #REF! được báo, không làm hỏng việc nhập', async () => {
  const { db, pkgId } = setup();
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('KL');
  ws.addRow(['STT', 'Mã hiệu', 'Nội dung công việc', 'Đơn vị', 'Khối lượng', 'Đơn giá', 'Thành tiền']);
  ws.addRow(['1', 'X', 'Việc A', 'm3', 10, 100, 1000]);
  ws.addRow(['2', 'Y', 'Việc B', 'm3', { formula: 'A1+#REF!', result: { error: '#REF!' } }, 100, null]);
  const r = await importVersion(db, { packageId: pkgId, versionCode: 'V', buffer: Buffer.from(await wb.xlsx.writeBuffer()) });
  assert.equal(r.lines, 1);
  assert.ok(r.issues.some((i) => i.type === 'loi_o' && i.message.includes('#REF!')));
});

test('nhập đợt theo hồ sơ thanh toán: đơn giá phân biệt việc trùng tên, thành tiền theo hồ sơ, thêm việc phát sinh, làm tròn nghìn đồng', async () => {
  const { db, pkgId, ctr } = setup();
  const v = await importVersion(db, { packageId: pkgId, versionCode: 'V1', buffer: await boq([
    ['I', '', 'Cầu A'],
    ['1', '', 'Bê tông lót', 'm3', 10, 1000, 10000],
    ['II', '', 'Cầu B'],
    ['1', '', 'Bê tông lót', 'm3', 10, 1200, 12000],
  ]) });
  // Hồ sơ thanh toán gom các việc vào một nhóm khác tên, nên chỉ phân biệt được bằng đơn giá
  const hs = await boq([
    ['A', '', 'Phần cầu'],
    ['1', '', 'Bê tông lót', 'm3', 2.25, 1200, 2699], // hồ sơ làm tròn xuống (2700)
    ['2', '', 'Bê tông lót', 'm3', 1, 1000, 1000],
    ['3', '', 'Lan can phát sinh', 'm', 3, 500, 1500],
  ]);
  const map = { headerRow: 1, cols: { stt: 1, name: 3, unit: 4, qty: 5, price: 6, amount: 7 } };
  const r = await importPeriodQty(db, { packageId: pkgId, no: 1, versionId: v.versionId, buffer: hs, mapping: map, contractorName: 'NT' });
  assert.equal(r.issues.filter((i) => i.type === 'khong_khop').length, 0);
  assert.equal(r.issues.filter((i) => i.type === 'them_cong_viec').length, 1);
  const st = periodStatement(db, r.periodId, ctr);
  assert.equal(st.totals.thisAmount, 2699 + 1000 + 1500);
  const lineOf = (name) => st.rows.find((x) => x.name === name && x.thisQty !== '0' && x.parent_id);
  const b = db.prepare("SELECT i.id FROM items i JOIN items g ON g.id = i.parent_id WHERE g.name = 'Cầu B'").get().id;
  assert.equal(st.rows.find((x) => x.id === b).thisAmount, 2699);
  assert.ok(lineOf('Lan can phát sinh'));

  // Không cho thêm mới thì báo chưa khớp
  const r2 = await importPeriodQty(db, { packageId: pkgId, no: 2, versionId: v.versionId, buffer: await boq([['1', '', 'Việc lạ', 'm', 1, 10, 10]]), mapping: map, contractorName: 'NT', createMissing: false });
  assert.equal(r2.issues.filter((i) => i.type === 'khong_khop').length, 1);
  M.deletePeriod(db, r2.periodId);

  // Tiết kiệm 5,003%, làm tròn nghìn đồng như biên bản nghiệm thu
  const r3 = await importPeriodQty(db, { packageId: pkgId, no: 2, versionId: v.versionId, buffer: await boq([['1', '', 'Bê tông lót', 'm3', 5.5, 1000, 5500]]), mapping: map, contractorName: 'NT' });
  assert.ok(r3.periodId);
  M.updateContractor(db, ctr, { savings_pct: '5,003', round_unit: 1000 });
  const s = paymentSchedule(db, pkgId, ctr);
  assert.deepEqual(s.rows.map((x) => [x.value, x.savings, x.afterSavings]), [[5000, 0, 5000], [6000, 0, 6000]]);
  assert.equal(s.rows[1].cum.afterSavings, 11000);
  assert.throws(() => M.updateContractor(db, ctr, { round_unit: 7 }), /Làm tròn/);
});
