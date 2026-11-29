import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openDb } from '../src/db.js';
import { createPackage, versionMatrix, periodStatement, getPackage } from '../src/core.js';
import * as M from '../src/manage.js';
import { paymentSchedule } from '../src/finance.js';
import { exportCompare, exportPayments, exportVersion } from '../src/exports.js';
import { compareVersions, versionTable } from '../src/core.js';

function setup() {
  const db = openDb(':memory:');
  const projectId = M.createProject(db, { name: 'Dự án A', owner: 'Ban QLDA A' });
  const pkgId = createPackage(db, { projectId, code: 'G1', name: 'Gói 1' });
  const main = M.addContractor(db, pkgId, { name: 'NT chính', role: 'chinh' });
  const sub = M.addContractor(db, pkgId, { name: 'NT phụ', role: 'phu', parent_id: main });
  return { db, projectId, pkgId, main, sub };
}

test('tạo dự án, gói thầu, nhà thầu; gói thầu nhận tên dự án', () => {
  const { db, pkgId, projectId, sub, main } = setup();
  const p = getPackage(db, pkgId);
  assert.equal(p.project_name, 'Dự án A');
  assert.equal(p.owner, 'Ban QLDA A');
  assert.equal(p.contractors.find((c) => c.id === sub).parent_id, main);
  M.updateProject(db, projectId, { name: 'Dự án A (đổi tên)' });
  assert.equal(getPackage(db, pkgId).project_name, 'Dự án A (đổi tên)');
  assert.throws(() => M.addContractor(db, pkgId, { name: 'X', role: 'khac' }), /Vai trò/);
});

test('sửa KL trên giao diện, sao chép phiên bản, khóa khi duyệt', () => {
  const { db, pkgId, main, sub } = setup();
  const g = M.addItem(db, pkgId, { name: 'Nền đường', isLeaf: false, stt: 'I' });
  const a = M.addItem(db, pkgId, { parentId: g, stt: '1', code: 'AB.1', name: 'Đào đất', unit: 'm3' });
  const v1 = M.createVersion(db, pkgId, { code: 'V1', name: 'BVTC' });
  M.setVersionLine(db, v1, { itemId: a, contractorId: main, qty: '100', price: '1000' });
  M.setVersionLine(db, v1, { itemId: a, contractorId: sub, qty: '50,5' }); // giá lấy theo công việc
  let m = versionMatrix(db, v1);
  assert.equal(m.totals.amount, 150500);
  assert.equal(m.rows.find((r) => r.id === g).amount, 150500);

  // đổi đơn giá áp cho mọi nhà thầu
  M.setVersionLine(db, v1, { itemId: a, contractorId: main, qty: '100', price: '1200' });
  m = versionMatrix(db, v1);
  assert.equal(m.totals['amount_' + sub], 60600);

  assert.throws(() => M.updateVersion(db, v1, { status: 'duyet' }), /số quyết định/);
  M.updateVersion(db, v1, { status: 'duyet', decision_no: 'QĐ 1' });
  assert.throws(() => M.setVersionLine(db, v1, { itemId: a, contractorId: main, qty: 1 }), /khóa/);

  const v2 = M.createVersion(db, pkgId, { code: 'V2', copyFromId: v1 });
  M.setVersionLine(db, v2, { itemId: a, contractorId: sub, qty: 0 }); // xóa dòng
  assert.equal(versionMatrix(db, v2).totals.amount, 120000);
  assert.throws(() => M.createVersion(db, pkgId, { code: 'V2' }), /Đã có/);

  // công việc thêm vào nhóm nằm ngay dưới nhóm, trước nhóm sau
  const g2 = M.addItem(db, pkgId, { name: 'Mặt đường', isLeaf: false, stt: 'II' });
  const b = M.addItem(db, pkgId, { parentId: g, stt: '2', name: 'Đắp đất', unit: 'm3' });
  const order = db.prepare('SELECT id FROM items WHERE package_id = ? ORDER BY sort').all(pkgId).map((r) => r.id);
  assert.deepEqual(order, [g, a, b, g2]);
});

test('đợt thanh toán: nhập KL trên giao diện, thu hồi tạm ứng, giữ lại, tiết kiệm', async () => {
  const { db, pkgId, sub } = setup();
  const a = M.addItem(db, pkgId, { name: 'Việc A', unit: 'm3' });
  const v = M.createVersion(db, pkgId, { code: 'V1' });
  M.setVersionLine(db, v, { itemId: a, contractorId: sub, qty: '1000', price: '1000' }); // 1.000.000
  M.updateContractor(db, sub, { advance: '200000', recover_start_pct: '0', recover_end_pct: '80', retention_pct: '5', savings_pct: '5' });
  const p1 = M.createPeriod(db, pkgId, { date: '2026-01-31' });
  M.setPeriodLine(db, p1, { itemId: a, contractorId: sub, qty: '400' });
  const p2 = M.createPeriod(db, pkgId, {});
  M.setPeriodLine(db, p2, { itemId: a, contractorId: sub, qty: '500' });

  const s = paymentSchedule(db, pkgId, sub);
  assert.equal(s.rows.length, 2);
  const [r1, r2] = s.rows;
  // HĐ sau tiết kiệm = 950.000; đợt 1: 400.000 → sau TK 380.000 = 40% HĐ → thu hồi 200.000 × 40/80 = 100.000
  assert.equal(r1.contractValue, 950000);
  assert.equal(r1.afterSavings, 380000);
  assert.equal(r1.recovered, 100000);
  assert.equal(r1.retained, 19000);
  assert.equal(r1.payable, 380000 - 100000 - 19000);
  // đợt 2: lũy kế 900.000 → 855.000 = 90% > 80% → thu hồi hết 200.000
  assert.equal(r2.cum.recovered, 200000);
  assert.equal(r2.recovered, 100000);
  assert.equal(s.advanceRemaining, 0);
  assert.equal(r1.payable + r2.payable, r2.cum.payable);

  M.updatePeriod(db, p1, { status: 'duyet' });
  assert.throws(() => M.setPeriodLine(db, p1, { itemId: a, contractorId: sub, qty: 1 }), /khóa/);
  assert.throws(() => M.deleteVersion(db, v), /đang được dùng/);
  assert.equal(periodStatement(db, p2, sub).totals.cumAmount, 900000);

  for (const buf of [await exportPayments(s), await exportVersion(versionTable(db, v), getPackage(db, pkgId)),
    await exportCompare(compareVersions(db, v, v), getPackage(db, pkgId))]) assert.ok(buf.byteLength > 1000);
});

test('mẫu ánh xạ cột lưu và dùng lại', () => {
  const { db, pkgId } = setup();
  const id = M.saveProfile(db, { packageId: pkgId, kind: 'phien_ban', name: 'PL', sheet: 'PL', mapping: '{"headerRow":4,"cols":{"name":3,"qty":5}}' });
  M.saveProfile(db, { packageId: pkgId, kind: 'phien_ban', name: 'PL', mapping: { headerRow: 5, cols: { name: 3, qty: 6 } } });
  const list = M.listProfiles(db, pkgId);
  assert.equal(list.length, 1);
  assert.equal(list[0].id, id);
  assert.equal(list[0].mapping.headerRow, 5);
  assert.throws(() => M.saveProfile(db, { packageId: pkgId, kind: 'dot', name: 'x', mapping: { cols: {} } }), /headerRow/);
});

test('giảm trừ thuế GTGT theo đợt: số tiền cố định và theo tỷ lệ', async () => {
  const { db, pkgId, sub } = setup();
  const a = M.addItem(db, pkgId, { name: 'Việc A', unit: 'm3' });
  const v = M.createVersion(db, pkgId, { code: 'V1' });
  M.setVersionLine(db, v, { itemId: a, contractorId: sub, qty: '10000', price: '1000000' });
  M.updateContractor(db, sub, { savings_pct: '5,003', round_unit: 1000 });
  const p1 = M.createPeriod(db, pkgId, {});
  M.setPeriodLine(db, p1, { itemId: a, contractorId: sub, qty: '100' }); // 100.000.000
  const p2 = M.createPeriod(db, pkgId, {});
  M.setPeriodLine(db, p2, { itemId: a, contractorId: sub, qty: '8189,225' }); // 8.189.225.000 như đợt 18 Hoàng Nam
  M.addDeduction(db, p1, { contractorId: sub, name: 'Giảm 2% GTGT NĐ 72/2024', amount: '1.000.000' });
  M.addDeduction(db, p2, { contractorId: sub, name: 'Giảm 2% GTGT NĐ 174/2025', rate_pct: '2' });
  assert.throws(() => M.addDeduction(db, p2, { contractorId: sub, name: 'x' }), /một trong hai/);
  const s = paymentSchedule(db, pkgId, sub);
  const [r1, r2] = s.rows;
  assert.equal(r1.deducted, 1000000);
  assert.equal(r2.afterSavings, 7779518000);
  assert.equal(r2.deducted, 141446000); // ROUND(7.779.518.000 / 1,1 × 2%, -3)
  assert.equal(r2.payable, 7638072000);
  assert.equal(r2.cum.payable, r1.payable + r2.payable);
  M.updatePeriod(db, p2, { status: 'duyet' });
  assert.throws(() => M.deleteDeduction(db, s.rows[1].deductions[0].id), /khóa/);
  assert.ok((await exportPayments(s)).byteLength > 1000);
});
