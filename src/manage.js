// Quản lý danh mục và chỉnh sửa dữ liệu trên giao diện: dự án, gói thầu, nhà thầu,
// phiên bản khối lượng, đợt thanh toán, mẫu ánh xạ cột, nhật ký.
import { D, amountOf, qtyStr } from './money.js';
import { log } from './db.js';
import { norm } from './importer.js';

const LOCKED = 'duyet';
const pick = (o, keys) => Object.fromEntries(keys.filter((k) => o[k] !== undefined).map((k) => [k, o[k] === '' ? null : o[k]]));
function update(db, table, id, fields) {
  const keys = Object.keys(fields);
  if (!keys.length) return;
  db.prepare(`UPDATE ${table} SET ${keys.map((k) => `${k} = ?`).join(', ')} WHERE id = ?`).run(...keys.map((k) => fields[k]), id);
}

// ---------- Dự án ----------
export const listProjects = (db) => db.prepare(`SELECT pr.*, (SELECT COUNT(*) FROM packages WHERE project_id = pr.id) AS packages
  FROM projects pr ORDER BY pr.id`).all();
export const listPackages = (db, projectId) => db.prepare(`SELECT * FROM packages ${projectId ? 'WHERE project_id = ?' : ''} ORDER BY id`).all(...(projectId ? [projectId] : []));

export function createProject(db, p) {
  if (!p.name) throw new Error('Cần nhập tên dự án');
  const id = Number(db.prepare('INSERT INTO projects (name, code, owner, location, note) VALUES (?,?,?,?,?)')
    .run(p.name, p.code || null, p.owner || null, p.location || null, p.note || null).lastInsertRowid);
  log(db, 'tao_du_an', { id, name: p.name });
  return id;
}
export function updateProject(db, id, p) {
  update(db, 'projects', id, pick(p, ['name', 'code', 'owner', 'location', 'note']));
  const pr = db.prepare('SELECT * FROM projects WHERE id = ?').get(id);
  db.prepare('UPDATE packages SET project_name = ?, project_code = ? WHERE project_id = ?').run(pr.name, pr.code, id);
  log(db, 'sua_du_an', { id, ...p });
}

// ---------- Gói thầu, nhà thầu ----------
export function updatePackage(db, id, p) {
  const f = pick(p, ['code', 'name', 'contract_no', 'owner', 'savings_rate']);
  if (f.savings_rate != null) f.savings_rate = D(f.savings_rate).toString();
  update(db, 'packages', id, f);
  log(db, 'sua_goi_thau', { id, ...p });
}

const CTR_FIELDS = ['name', 'role', 'scope', 'contract_no', 'contract_date', 'parent_id', 'contract_value', 'advance',
  'recover_start_pct', 'recover_end_pct', 'retention_pct', 'savings_pct', 'round_unit'];
function cleanContractor(c) {
  const f = pick(c, CTR_FIELDS);
  for (const k of ['contract_value', 'advance']) if (f[k] != null) f[k] = Math.round(D(f[k]).toNumber());
  for (const k of ['recover_start_pct', 'recover_end_pct', 'retention_pct', 'savings_pct']) if (f[k] != null) f[k] = D(f[k]).toString();
  if (f.round_unit != null) {
    f.round_unit = Number(f.round_unit) || 1;
    if (![1, 10, 100, 1000].includes(f.round_unit)) throw new Error('Làm tròn chỉ nhận 1, 10, 100 hoặc 1000 đồng');
  }
  if (f.role && !['chinh', 'phu'].includes(f.role)) throw new Error('Vai trò nhà thầu phải là chinh hoặc phu');
  return f;
}
export function addContractor(db, packageId, c) {
  if (!c.name) throw new Error('Cần nhập tên nhà thầu');
  const f = cleanContractor({ role: 'chinh', ...c });
  const keys = ['package_id', ...Object.keys(f)];
  const id = Number(db.prepare(`INSERT INTO contractors (${keys.join(',')}) VALUES (${keys.map(() => '?').join(',')})`)
    .run(packageId, ...Object.values(f)).lastInsertRowid);
  log(db, 'them_nha_thau', { packageId, id, name: c.name });
  return id;
}
export function updateContractor(db, id, c) {
  update(db, 'contractors', id, cleanContractor(c));
  log(db, 'sua_nha_thau', { id, ...c });
}

// ---------- Hạng mục, công việc ----------
export function addItem(db, packageId, { parentId, stt, code, name, unit, isLeaf = true }) {
  if (!name) throw new Error('Cần nhập tên công việc');
  const parent = parentId ? db.prepare('SELECT * FROM items WHERE id = ? AND package_id = ?').get(parentId, packageId) : null;
  if (parentId && !parent) throw new Error('Không tìm thấy nhóm cha');
  if (parent?.is_leaf) throw new Error('Không thể thêm vào dưới một công việc; hãy chọn một nhóm');
  const base = isLeaf ? `${parent?.key ?? ''}/${norm(code)}|${norm(name)}|${norm(unit)}` : `${parent?.key ?? ''}/${norm(name)}`;
  let key = base; let n = 1;
  while (db.prepare('SELECT 1 FROM items WHERE package_id = ? AND key = ?').get(packageId, key)) key = `${base}#${++n}`;
  // xếp ngay sau dòng cuối cùng của nhóm cha
  const after = parent
    ? db.prepare('WITH RECURSIVE t(id) AS (SELECT ? UNION ALL SELECT i.id FROM items i JOIN t ON i.parent_id = t.id) SELECT MAX(sort) m FROM items WHERE id IN t').get(parent.id).m
    : db.prepare('SELECT COALESCE(MAX(sort),0) m FROM items WHERE package_id = ?').get(packageId).m;
  db.prepare('UPDATE items SET sort = sort + 1 WHERE package_id = ? AND sort > ?').run(packageId, after);
  const id = Number(db.prepare('INSERT INTO items (package_id, parent_id, key, stt, code, name, unit, is_leaf, sort) VALUES (?,?,?,?,?,?,?,?,?)')
    .run(packageId, parent?.id ?? null, key, stt || null, code || null, name, unit || null, isLeaf ? 1 : 0, after + 1).lastInsertRowid);
  log(db, 'them_cong_viec', { packageId, id, name });
  return id;
}
export const listGroups = (db, packageId) => db.prepare('SELECT id, stt, name, parent_id FROM items WHERE package_id = ? AND is_leaf = 0 ORDER BY sort').all(packageId);

// ---------- Phiên bản ----------
function versionOf(db, id) {
  const v = db.prepare('SELECT * FROM versions WHERE id = ?').get(id);
  if (!v) throw new Error('Không tìm thấy phiên bản');
  return v;
}
function assertVersionEditable(v) {
  if (v.status === LOCKED) throw new Error(`Phiên bản ${v.code} đã duyệt nên bị khóa. Hãy chuyển về "nháp" hoặc sao chép thành phiên bản mới để sửa.`);
}
export function createVersion(db, packageId, { code, name, copyFromId, decisionNo, decisionDate }) {
  if (!code) throw new Error('Cần nhập mã phiên bản');
  if (db.prepare('SELECT 1 FROM versions WHERE package_id = ? AND code = ?').get(packageId, code)) throw new Error(`Đã có phiên bản ${code}`);
  return db.transaction(() => {
    const id = Number(db.prepare('INSERT INTO versions (package_id, code, name, decision_no, decision_date, status) VALUES (?,?,?,?,?,?)')
      .run(packageId, code, name || code, decisionNo || null, decisionDate || null, 'nhap').lastInsertRowid);
    if (copyFromId) {
      db.prepare(`INSERT INTO version_lines (version_id, item_id, contractor_id, qty, price, amount)
                  SELECT ?, item_id, contractor_id, qty, price, amount FROM version_lines WHERE version_id = ?`).run(id, copyFromId);
    }
    log(db, 'tao_phien_ban', { packageId, id, code, copyFromId });
    return id;
  })();
}
export function updateVersion(db, id, p) {
  const v = versionOf(db, id);
  const f = pick(p, ['code', 'name', 'decision_no', 'decision_date', 'status']);
  if (f.status && !['nhap', 'trinh', 'duyet'].includes(f.status)) throw new Error('Trạng thái không hợp lệ');
  if (f.status === LOCKED && !(f.decision_no ?? v.decision_no)) throw new Error('Cần số quyết định trước khi chuyển sang "đã duyệt"');
  update(db, 'versions', id, f);
  log(db, 'sua_phien_ban', { id, from: v.status, ...p });
}
export function deleteVersion(db, id) {
  const v = versionOf(db, id);
  assertVersionEditable(v);
  const used = db.prepare('SELECT no FROM periods WHERE version_id = ?').all(id);
  if (used.length) throw new Error(`Phiên bản đang được dùng cho đợt ${used.map((u) => u.no).join(', ')}`);
  db.prepare('DELETE FROM versions WHERE id = ?').run(id);
  log(db, 'xoa_phien_ban', { id, code: v.code });
}
/** Sửa một dòng khối lượng. qty = 0 hoặc rỗng là xóa dòng. price bỏ trống thì giữ giá cũ. */
export function setVersionLine(db, versionId, { itemId, contractorId, qty, price }) {
  const v = versionOf(db, versionId);
  assertVersionEditable(v);
  const old = db.prepare('SELECT * FROM version_lines WHERE version_id = ? AND item_id = ? AND contractor_id = ?').get(versionId, itemId, contractorId);
  const q = D(qty ?? old?.qty ?? 0);
  const pr = price === undefined || price === null || price === '' ? D(old?.price ?? sameItemPrice(db, versionId, itemId) ?? 0) : D(price);
  if (q.isZero()) {
    db.prepare('DELETE FROM version_lines WHERE version_id = ? AND item_id = ? AND contractor_id = ?').run(versionId, itemId, contractorId);
  } else {
    db.prepare(`INSERT INTO version_lines (version_id, item_id, contractor_id, qty, price, amount) VALUES (?,?,?,?,?,?)
      ON CONFLICT (version_id, item_id, contractor_id) DO UPDATE SET qty = excluded.qty, price = excluded.price, amount = excluded.amount, source_amount = NULL`)
      .run(versionId, itemId, contractorId, qtyStr(q), pr.toString(), amountOf(q, pr));
  }
  // Đơn giá là của công việc: đổi giá thì áp cho mọi nhà thầu trong phiên bản
  if (price !== undefined && price !== null && price !== '') {
    for (const l of db.prepare('SELECT * FROM version_lines WHERE version_id = ? AND item_id = ? AND contractor_id != ?').all(versionId, itemId, contractorId)) {
      db.prepare('UPDATE version_lines SET price = ?, amount = ? WHERE version_id = ? AND item_id = ? AND contractor_id = ?')
        .run(pr.toString(), amountOf(l.qty, pr), versionId, itemId, l.contractor_id);
    }
  }
  log(db, 'sua_kl_phien_ban', { version: v.code, itemId, contractorId, from: old ? { qty: old.qty, price: old.price } : null, to: { qty: q.toString(), price: pr.toString() } });
}
const sameItemPrice = (db, versionId, itemId) => db.prepare('SELECT price FROM version_lines WHERE version_id = ? AND item_id = ? LIMIT 1').get(versionId, itemId)?.price;

// ---------- Đợt thanh toán ----------
function periodOf(db, id) {
  const p = db.prepare('SELECT * FROM periods WHERE id = ?').get(id);
  if (!p) throw new Error('Không tìm thấy đợt thanh toán');
  return p;
}
function assertPeriodEditable(p) {
  if (p.status === LOCKED) throw new Error(`Đợt ${p.no} đã duyệt nên bị khóa`);
}
export function createPeriod(db, packageId, { no, date, versionId, note }) {
  const n = Number(no) || (db.prepare('SELECT COALESCE(MAX(no),0) m FROM periods WHERE package_id = ?').get(packageId).m + 1);
  if (db.prepare('SELECT 1 FROM periods WHERE package_id = ? AND no = ?').get(packageId, n)) throw new Error(`Đã có đợt ${n}`);
  const vid = versionId || db.prepare("SELECT id FROM versions WHERE package_id = ? ORDER BY (status='duyet') DESC, id DESC LIMIT 1").get(packageId)?.id;
  if (!vid) throw new Error('Gói thầu chưa có phiên bản khối lượng');
  const id = Number(db.prepare('INSERT INTO periods (package_id, no, date, version_id, note) VALUES (?,?,?,?,?)').run(packageId, n, date || null, vid, note || null).lastInsertRowid);
  log(db, 'tao_dot', { packageId, id, no: n });
  return id;
}
export function updatePeriod(db, id, p) {
  const per = periodOf(db, id);
  const f = pick(p, ['date', 'version_id', 'note', 'status']);
  if (f.status && !['nhap', 'trinh', 'duyet'].includes(f.status)) throw new Error('Trạng thái không hợp lệ');
  if (per.status === LOCKED && f.status !== 'nhap' && Object.keys(f).some((k) => k !== 'status')) assertPeriodEditable(per);
  if (f.status === LOCKED) f.approved_at = new Date().toISOString().slice(0, 10);
  update(db, 'periods', id, f);
  log(db, 'sua_dot', { id, no: per.no, ...p });
}
export function deletePeriod(db, id) {
  const p = periodOf(db, id);
  assertPeriodEditable(p);
  db.prepare('DELETE FROM periods WHERE id = ?').run(id);
  log(db, 'xoa_dot', { id, no: p.no });
}
export function setPeriodLine(db, periodId, { itemId, contractorId, qty }) {
  const p = periodOf(db, periodId);
  assertPeriodEditable(p);
  const q = D(qty);
  const old = db.prepare('SELECT qty, price FROM period_lines WHERE period_id = ? AND item_id = ? AND contractor_id = ?').get(periodId, itemId, contractorId);
  if (q.isZero()) db.prepare('DELETE FROM period_lines WHERE period_id = ? AND item_id = ? AND contractor_id = ?').run(periodId, itemId, contractorId);
  else db.prepare(`INSERT INTO period_lines (period_id, item_id, contractor_id, qty) VALUES (?,?,?,?)
    ON CONFLICT (period_id, item_id, contractor_id) DO UPDATE SET qty = excluded.qty, amount = CASE WHEN price IS NULL THEN NULL ELSE ? END`)
    .run(periodId, itemId, contractorId, qtyStr(q), old?.price ? amountOf(q, old.price) : null);
  log(db, 'sua_kl_dot', { no: p.no, itemId, contractorId, from: old?.qty ?? null, to: q.toString() });
}

// ---------- Giảm trừ theo đợt (thuế GTGT...) ----------
export const listDeductions = (db, periodId, contractorId) =>
  db.prepare('SELECT * FROM period_deductions WHERE period_id = ? AND contractor_id = ? ORDER BY id').all(periodId, contractorId);
export function addDeduction(db, periodId, { contractorId, name, amount, rate_pct, vat_pct, base_exclude }) {
  const p = periodOf(db, periodId);
  assertPeriodEditable(p);
  if (!name) throw new Error('Cần nhập tên khoản giảm trừ');
  const has = (v) => v !== undefined && v !== null && String(v).trim() !== '';
  if (has(amount) === has(rate_pct)) throw new Error('Nhập số tiền hoặc tỷ lệ %, một trong hai');
  const ctr = db.prepare('SELECT id FROM contractors WHERE id = ? AND package_id = ?').get(Number(contractorId), p.package_id);
  if (!ctr) throw new Error('Nhà thầu không thuộc gói thầu của đợt');
  const id = db.prepare('INSERT INTO period_deductions (period_id, contractor_id, name, amount, rate_pct, vat_pct, base_exclude) VALUES (?,?,?,?,?,?,?)')
    .run(periodId, ctr.id, String(name).trim(), has(amount) ? Math.round(D(amount).toNumber()) : null, has(rate_pct) ? D(rate_pct).toString() : null,
      has(vat_pct) ? D(vat_pct).toString() : '10', has(base_exclude) ? Math.round(D(base_exclude).toNumber()) : 0).lastInsertRowid;
  log(db, 'them_giam_tru', { no: p.no, contractorId: ctr.id, name, amount, rate_pct });
  return Number(id);
}
export function deleteDeduction(db, id) {
  const d = db.prepare('SELECT * FROM period_deductions WHERE id = ?').get(id);
  if (!d) throw new Error('Không tìm thấy khoản giảm trừ');
  assertPeriodEditable(periodOf(db, d.period_id));
  db.prepare('DELETE FROM period_deductions WHERE id = ?').run(id);
  log(db, 'xoa_giam_tru', d);
}

// ---------- Mẫu ánh xạ cột ----------
export const listProfiles = (db, packageId) => db.prepare('SELECT * FROM import_profiles WHERE package_id = ? OR package_id IS NULL ORDER BY name').all(packageId)
  .map((p) => ({ ...p, mapping: JSON.parse(p.mapping) }));
export function saveProfile(db, { packageId, kind, name, sheet, mapping }) {
  if (!name) throw new Error('Cần đặt tên cho mẫu');
  const m = typeof mapping === 'string' ? JSON.parse(mapping) : mapping;
  if (!m?.headerRow || !m?.cols?.name || !m?.cols?.qty) throw new Error('Ánh xạ cột cần có headerRow, cols.name và cols.qty');
  const ex = db.prepare('SELECT id FROM import_profiles WHERE package_id IS ? AND kind = ? AND name = ?').get(packageId ?? null, kind, name);
  if (ex) { db.prepare('UPDATE import_profiles SET sheet = ?, mapping = ? WHERE id = ?').run(sheet || null, JSON.stringify(m), ex.id); return ex.id; }
  return Number(db.prepare('INSERT INTO import_profiles (package_id, kind, name, sheet, mapping) VALUES (?,?,?,?,?)').run(packageId ?? null, kind, name, sheet || null, JSON.stringify(m)).lastInsertRowid);
}
export const deleteProfile = (db, id) => db.prepare('DELETE FROM import_profiles WHERE id = ?').run(id);

// ---------- Nhật ký ----------
export const auditLog = (db, limit = 300) => db.prepare('SELECT * FROM audit_log ORDER BY id DESC LIMIT ?').all(limit);
