// Nghiệp vụ: xem phiên bản, so sánh phiên bản, bảng giá trị KL hoàn thành (mẫu 03.a), kiểm tra số liệu.
import { D, amountOf, qtyStr, roundDong } from './money.js';
import { log } from './db.js';
import { loadWorkbook, detectMapping, readRows, buildKeys, cellValue } from './importer.js';

export function createPackage(db, p) {
  let project = p.projectId ? db.prepare('SELECT * FROM projects WHERE id = ?').get(p.projectId) : null;
  if (!project) {
    const pid = db.prepare('INSERT INTO projects (name, code, owner) VALUES (?,?,?)').run(p.projectName, p.projectCode ?? null, p.owner ?? null).lastInsertRowid;
    project = db.prepare('SELECT * FROM projects WHERE id = ?').get(pid);
  }
  const id = db.prepare('INSERT INTO packages (project_id, project_name, project_code, code, name, contract_no, owner, savings_rate) VALUES (?,?,?,?,?,?,?,?)')
    .run(project.id, project.name, project.code, p.code, p.name, p.contractNo ?? null, p.owner ?? project.owner ?? null, String(p.savingsRate ?? 0)).lastInsertRowid;
  for (const c of p.contractors ?? []) {
    db.prepare('INSERT INTO contractors (package_id, name, role, scope) VALUES (?,?,?,?)').run(id, c.name, c.role, c.scope ?? null);
  }
  log(db, 'tao_goi_thau', { id: Number(id), code: p.code });
  return Number(id);
}

export const getPackage = (db, id) => ({
  ...db.prepare(`SELECT pk.*, pr.name AS project_name, pr.code AS project_code, COALESCE(pk.owner, pr.owner) AS owner
                 FROM packages pk LEFT JOIN projects pr ON pr.id = pk.project_id WHERE pk.id = ?`).get(id),
  contractors: db.prepare('SELECT * FROM contractors WHERE package_id = ? ORDER BY id').all(id),
  versions: db.prepare(`SELECT v.*, (SELECT COALESCE(SUM(amount),0) FROM version_lines WHERE version_id=v.id) AS total
                        FROM versions v WHERE package_id = ? ORDER BY id`).all(id),
  periods: db.prepare(`SELECT p.*, v.code AS version_code FROM periods p JOIN versions v ON v.id=p.version_id
                       WHERE p.package_id = ? ORDER BY no`).all(id),
});

function itemsOf(db, packageId) {
  return db.prepare('SELECT * FROM items WHERE package_id = ? ORDER BY sort, id').all(packageId);
}

// Gộp dòng lá lên các nhóm cha, giữ thứ tự cây.
function rollup(items, valuesByItem, fields) {
  const byId = new Map(items.map((i) => [i.id, { ...i, ...Object.fromEntries(fields.map((f) => [f, 0])) }]));
  for (const [id, vals] of valuesByItem) {
    let node = byId.get(id);
    if (!node) continue;
    Object.assign(node, vals);
    let pid = node.parent_id;
    while (pid) {
      const p = byId.get(pid);
      if (!p) break;
      for (const f of fields) p[f] += vals[f] ?? 0;
      pid = p.parent_id;
    }
  }
  const used = new Set();
  for (const id of valuesByItem.keys()) {
    let n = byId.get(id);
    while (n) { used.add(n.id); n = n.parent_id ? byId.get(n.parent_id) : null; }
  }
  const depth = (n) => { let d = 0; while (n.parent_id) { d++; n = byId.get(n.parent_id); if (!n) break; } return d; };
  return items.filter((i) => used.has(i.id)).map((i) => ({ ...byId.get(i.id), depth: depth(byId.get(i.id)) }));
}

const ctrFilter = (contractorId) => (contractorId ? ' AND contractor_id = ' + Number(contractorId) : '');

/** Bảng khối lượng của một phiên bản, có cộng nhóm. */
export function versionTable(db, versionId, contractorId) {
  const v = db.prepare('SELECT * FROM versions WHERE id = ?').get(versionId);
  const lines = db.prepare(`SELECT item_id, qty, price, amount FROM version_lines WHERE version_id = ?${ctrFilter(contractorId)}`).all(versionId);
  const vals = new Map();
  for (const l of lines) {
    const cur = vals.get(l.item_id) ?? { qty: D(0), price: l.price, amount: 0 };
    cur.qty = cur.qty.plus(D(l.qty)); cur.amount += l.amount;
    vals.set(l.item_id, cur);
  }
  const flat = new Map([...vals].map(([k, x]) => [k, { qty: x.qty.toString(), price: x.price, amount: x.amount }]));
  const rows = rollup(itemsOf(db, v.package_id), flat, ['amount']);
  return { version: v, rows, total: lines.reduce((s, l) => s + l.amount, 0) };
}

/** So sánh hai phiên bản theo từng công việc. */
export function compareVersions(db, aId, bId, contractorId) {
  const a = db.prepare('SELECT * FROM versions WHERE id = ?').get(aId);
  const b = db.prepare('SELECT * FROM versions WHERE id = ?').get(bId);
  const q = db.prepare(`SELECT item_id, SUM(amount) AS amount, GROUP_CONCAT(qty, ';') AS qtys, MAX(price) AS price
                        FROM version_lines WHERE version_id = ?${ctrFilter(contractorId)} GROUP BY item_id`);
  const sumQ = (s) => (s ? s.split(';').reduce((t, x) => t.plus(D(x)), D(0)) : D(0));
  const A = new Map(q.all(aId).map((r) => [r.item_id, r]));
  const B = new Map(q.all(bId).map((r) => [r.item_id, r]));
  const vals = new Map();
  for (const id of new Set([...A.keys(), ...B.keys()])) {
    const ra = A.get(id); const rb = B.get(id);
    const qa = sumQ(ra?.qtys); const qb = sumQ(rb?.qtys);
    const amtA = ra?.amount ?? 0; const amtB = rb?.amount ?? 0;
    let status = 'khong_doi';
    if (!ra) status = 'them_moi';
    else if (!rb) status = 'bo';
    else if (!qa.eq(qb) && ra.price !== rb.price) status = 'doi_kl_va_gia';
    else if (!qa.eq(qb)) status = 'doi_kl';
    else if (ra.price !== rb.price) status = 'doi_gia';
    vals.set(id, { qtyA: qa.toString(), qtyB: qb.toString(), qtyDelta: qb.minus(qa).toString(),
      priceA: ra?.price ?? null, priceB: rb?.price ?? null, amountA: amtA, amountB: amtB, delta: amtB - amtA, status });
  }
  const rows = rollup(itemsOf(db, a.package_id), vals, ['amountA', 'amountB', 'delta']);
  const changed = [...vals.values()].filter((x) => x.status !== 'khong_doi');
  const totalA = [...vals.values()].reduce((s, x) => s + x.amountA, 0);
  const totalB = [...vals.values()].reduce((s, x) => s + x.amountB, 0);
  return { a, b, rows, totalA, totalB, delta: totalB - totalA,
    summary: Object.fromEntries(['them_moi', 'bo', 'doi_kl', 'doi_gia', 'doi_kl_va_gia'].map((s) => [s, changed.filter((x) => x.status === s).length])) };
}

/** Tạo hoặc cập nhật đợt thanh toán với khối lượng kỳ này. lines: [{itemId, contractorId, qty, price?, amount?}] */
export function savePeriod(db, { packageId, no, date, versionId, note, lines }) {
  return db.transaction(() => {
    let p = db.prepare('SELECT id FROM periods WHERE package_id = ? AND no = ?').get(packageId, no);
    if (p) db.prepare('UPDATE periods SET date=?, version_id=?, note=? WHERE id=?').run(date ?? null, versionId, note ?? null, p.id);
    else p = { id: db.prepare('INSERT INTO periods (package_id, no, date, version_id, note) VALUES (?,?,?,?,?)').run(packageId, no, date ?? null, versionId, note ?? null).lastInsertRowid };
    if (lines) {
      db.prepare('DELETE FROM period_lines WHERE period_id = ?').run(p.id);
      const ins = db.prepare('INSERT INTO period_lines (period_id, item_id, contractor_id, qty, price, amount) VALUES (?,?,?,?,?,?)');
      for (const l of lines) if (!D(l.qty).isZero()) ins.run(p.id, l.itemId, l.contractorId, qtyStr(l.qty), l.price ?? null, l.amount ?? null);
    }
    log(db, 'luu_dot_thanh_toan', { packageId, no, lines: lines?.length });
    return Number(p.id);
  })();
}

/**
 * Nhập khối lượng kỳ này từ Excel. Dòng được khớp với công việc theo khóa
 * (nhóm + mã hiệu + tên + đơn vị), nếu không có thì theo mã hiệu + tên.
 */
export async function importPeriodQty(db, { packageId, no, date, versionId, file, buffer, sheet, mapping, contractorName, createMissing }) {
  const wb = await loadWorkbook(buffer ?? file);
  const ws = sheet ? wb.getWorksheet(sheet) : wb.worksheets[0];
  let map = mapping;
  if (!map) {
    map = detectMapping(ws, { requirePrice: false });
    if (!map) throw new Error('Không nhận ra dòng tiêu đề');
    const kyNay = findColumn(ws, map.headerRow, /ky nay/);
    if (!kyNay) throw new Error('Không thấy cột "kỳ này". Hãy khai báo ánh xạ cột.');
    map = { headerRow: map.headerRow, cols: { ...map.cols, qty: kyNay, amount: undefined } };
  }
  const ctr = db.prepare('SELECT id, name FROM contractors WHERE package_id = ? AND name = ?').get(packageId, contractorName)
    ?? db.prepare('SELECT id, name FROM contractors WHERE package_id = ? ORDER BY id').get(packageId);
  const { rows, issues } = readRows(ws, map, ctr.name);
  const allKeyed = buildKeys(rows);
  const keyed = allKeyed.filter((r) => r.isLeaf);
  const items = db.prepare('SELECT id, key FROM items WHERE package_id = ? AND is_leaf = 1').all(packageId);
  const byKey = new Map(items.map((i) => [i.key, i.id]));
  const prices = new Map(db.prepare('SELECT item_id, price FROM version_lines WHERE version_id = ?').all(versionId).map((l) => [l.item_id, l.price]));
  const match = buildMatcher(items, prices);
  const withPrice = map.cols.price != null;
  // Dòng không có trong phiên bản (thường là phát sinh): tạo công việc mới theo cây nhóm của file,
  // giá trị lấy theo đơn giá trong hồ sơ. Mặc định bật khi file có cột đơn giá.
  const create = createMissing ?? withPrice;
  const rowByKey = new Map(allKeyed.map((r) => [r.key, r]));
  const findItem = db.prepare('SELECT id FROM items WHERE package_id = ? AND key = ?');
  const insItem = db.prepare('INSERT INTO items (package_id, parent_id, key, stt, code, name, unit, is_leaf, sort) VALUES (?,?,?,?,?,?,?,?,?)');
  let sort = db.prepare('SELECT COALESCE(MAX(sort), 0) s FROM items WHERE package_id = ?').get(packageId).s;
  const ensureItem = (r) => {
    const found = findItem.get(packageId, r.key);
    if (found) return found.id;
    const parentId = r.parentKey ? ensureItem(rowByKey.get(r.parentKey)) : null;
    return Number(insItem.run(packageId, parentId, r.key, r.stt, r.code, r.name, r.unit, r.isLeaf ? 1 : 0, ++sort).lastInsertRowid);
  };
  // Thêm công việc mới và lưu đợt trong cùng một giao dịch
  return db.transaction(() => {
    const lines = [];
    for (const r of keyed) {
      const q = r.byContractor[ctr.name]?.qty;
      if (!q || q.isZero()) continue;
      const price = withPrice && r.price !== null ? r.price.toString() : null;
      const src = r.byContractor[ctr.name]?.sourceAmount ?? null; // thành tiền ghi trong hồ sơ (nếu có cột)
      let id = byKey.get(r.key);
      if (id) match.markUsed(id); else id = match(r.key, price);
      if (!id && create && (price !== null || src !== null)) {
        id = ensureItem(r);
        issues.push({ row: r.row, type: 'them_cong_viec', message: `Thêm công việc chưa có trong phiên bản (giá theo hồ sơ): ${r.name}` });
      }
      if (!id) { issues.push({ row: r.row, type: 'khong_khop', message: `Không khớp công việc: ${r.code} ${r.name}` }); continue; }
      let amount = price !== null ? amountOf(q, price) : null;
      if (src !== null) {
        if (amount !== null && Math.abs(amount - roundDong(src)) > 1) {
          issues.push({ row: r.row, type: 'lech_thanh_tien', message: `${r.name}: KL × đơn giá = ${amount}, hồ sơ ghi ${roundDong(src)} (lấy theo hồ sơ)` });
        }
        amount = roundDong(src);
      }
      const prev = lines.find((l) => l.itemId === id);
      if (prev) {
        prev.qty = D(prev.qty).plus(q).toString();
        if (prev.amount !== null || amount !== null) prev.amount = (prev.amount ?? amountOf(prev.qty, prices.get(id) ?? 0)) + (amount ?? amountOf(q, prices.get(id) ?? 0));
        issues.push({ row: r.row, type: 'trung_dong', message: `Cộng dồn vào công việc đã khớp trước đó: ${r.name}` });
      } else lines.push({ itemId: id, contractorId: ctr.id, qty: q.toString(), price, amount });
      if (price !== null && prices.has(id) && !D(prices.get(id)).eq(price)) {
        issues.push({ row: r.row, type: 'khac_gia', message: `Đơn giá hồ sơ ${price} khác phiên bản ${prices.get(id)}: ${r.name}` });
      }
    }
    const periodId = savePeriod(db, { packageId, no, date, versionId, lines });
    return { periodId, lines: lines.length, issues };
  })();
}

// Khớp công việc khi cây nhóm của file thanh toán khác file khối lượng:
// lấy các công việc cùng tên + đơn vị (bỏ qua mã hiệu nếu một bên không có),
// rồi chọn công việc có nhiều tên nhóm cha trùng nhất. Hòa điểm thì chọn công việc cùng đơn giá với hồ sơ;
// vẫn hòa thì không khớp (báo để người dùng xử lý).
const segs = (k) => k.replace(/#\d+$/, '').split('/').filter(Boolean);
const leafParts = (k) => { const [code, name, unit] = segs(k).pop().split('|'); return { code, name, unit }; };
function buildMatcher(items, prices = new Map()) {
  const byNameUnit = new Map();
  for (const i of items) {
    const p = leafParts(i.key);
    const k = `${p.name}|${p.unit}`;
    if (!byNameUnit.has(k)) byNameUnit.set(k, []);
    byNameUnit.get(k).push({ id: i.id, code: p.code, groups: new Set(segs(i.key).slice(0, -1)), used: false });
  }
  const all = [...byNameUnit.values()].flat();
  const fn = (rowKey, price = null) => {
    const p = leafParts(rowKey);
    let cands = (byNameUnit.get(`${p.name}|${p.unit}`) ?? []).filter((c) => !p.code || !c.code || c.code === p.code);
    if (!cands.length) return null;
    const rowGroups = segs(rowKey).slice(0, -1);
    const score = (c) => rowGroups.reduce((s, g, idx) => s + (c.groups.has(g) ? 1 + idx : 0), 0); // nhóm sâu hơn nặng hơn
    const free = cands.filter((c) => !c.used);
    if (free.length) cands = free;
    const samePrice = (c) => price !== null && prices.has(c.id) && D(prices.get(c.id)).eq(price);
    let scored = cands.map((c) => ({ c, s: score(c) })).sort((a, b) => b.s - a.s);
    // Hòa điểm: dùng đơn giá trong hồ sơ để phân biệt
    if (scored.length > 1 && scored[0].s === scored[1].s) {
      const top = scored.filter((x) => x.s === scored[0].s && samePrice(x.c));
      if (top.length !== 1) return null;
      scored = top;
    }
    scored[0].c.used = true;
    return scored[0].c.id;
  };
  fn.markUsed = (id) => { const c = all.find((x) => x.id === id); if (c) c.used = true; };
  return fn;
}

function findColumn(ws, headerRow, re) {
  for (let r = headerRow; r <= headerRow + 2; r++) {
    let found = null;
    ws.getRow(r).eachCell((cell, c) => {
      const v = cellValue(cell);
      const h = String(v ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd').toLowerCase();
      if (!found && re.test(h)) found = c;
    });
    if (found) return found;
  }
  return null;
}

/**
 * Bảng xác định giá trị khối lượng công việc hoàn thành (theo bố cục mẫu 03.a/TT, NĐ 99/2021).
 * Khối lượng và đơn giá "theo hợp đồng" lấy từ phiên bản áp dụng cho đợt.
 * Giá trị lũy kế kỳ trước = tổng giá trị đã xác định ở các đợt trước (theo đơn giá phiên bản của từng đợt).
 */
export function periodStatement(db, periodId, contractorId) {
  const period = db.prepare('SELECT * FROM periods WHERE id = ?').get(periodId);
  const pkg = db.prepare('SELECT * FROM packages WHERE id = ?').get(period.package_id);
  const cf = ctrFilter(contractorId);
  const contract = db.prepare(`SELECT item_id, qty, price, amount FROM version_lines WHERE version_id = ?${cf}`).all(period.version_id);
  const priceOf = db.prepare('SELECT price FROM version_lines WHERE version_id = ? AND item_id = ? LIMIT 1');
  const prevPeriods = db.prepare('SELECT id, version_id FROM periods WHERE package_id = ? AND no < ? ORDER BY no').all(period.package_id, period.no);
  const linesOf = db.prepare(`SELECT item_id, qty, price, amount FROM period_lines WHERE period_id = ?${cf}`);

  const vals = new Map();
  const get = (id) => {
    if (!vals.has(id)) vals.set(id, { cQty: D(0), price: null, cAmt: 0, pQty: D(0), pAmt: 0, tQty: D(0), tAmt: 0 });
    return vals.get(id);
  };
  for (const l of contract) { const x = get(l.item_id); x.cQty = x.cQty.plus(D(l.qty)); x.price = l.price; x.cAmt += l.amount; }
  const missingPrice = [];
  for (const pp of prevPeriods) {
    for (const l of linesOf.all(pp.id)) {
      const x = get(l.item_id);
      const price = l.price ?? priceOf.get(pp.version_id, l.item_id)?.price ?? priceOf.get(period.version_id, l.item_id)?.price;
      x.pQty = x.pQty.plus(D(l.qty)); x.pAmt += l.amount ?? amountOf(l.qty, price ?? 0);
      if (!price && l.amount == null) missingPrice.push(l.item_id);
    }
  }
  for (const l of linesOf.all(periodId)) {
    const x = get(l.item_id);
    const price = l.price ?? x.price ?? priceOf.get(period.version_id, l.item_id)?.price;
    if (!price && l.amount == null) missingPrice.push(l.item_id);
    x.tQty = x.tQty.plus(D(l.qty)); x.tAmt += l.amount ?? amountOf(l.qty, price ?? 0);
  }
  const flat = new Map([...vals].map(([id, x]) => [id, {
    contractQty: x.cQty.toString(), price: x.price, contractAmount: x.cAmt,
    prevQty: x.pQty.toString(), prevAmount: x.pAmt, thisQty: x.tQty.toString(), thisAmount: x.tAmt,
    cumQty: x.pQty.plus(x.tQty).toString(), cumAmount: x.pAmt + x.tAmt,
    over: x.pQty.plus(x.tQty).gt(x.cQty),
  }]));
  const rows = rollup(itemsOf(db, period.package_id), flat, ['contractAmount', 'prevAmount', 'thisAmount', 'cumAmount']);
  const sum = (f) => [...flat.values()].reduce((s, x) => s + x[f], 0);
  return {
    pkg, period,
    version: db.prepare('SELECT * FROM versions WHERE id = ?').get(period.version_id),
    contractor: contractorId ? db.prepare('SELECT * FROM contractors WHERE id = ?').get(contractorId) : null,
    rows,
    totals: { contractAmount: sum('contractAmount'), prevAmount: sum('prevAmount'), thisAmount: sum('thisAmount'), cumAmount: sum('cumAmount') },
    missingPrice: [...new Set(missingPrice)],
  };
}

/** Lũy kế theo từng đợt (bảng theo dõi 18 đợt). */
export function periodLedger(db, packageId, contractorId) {
  const periods = db.prepare('SELECT * FROM periods WHERE package_id = ? ORDER BY no').all(packageId);
  let cum = 0;
  return periods.map((p) => {
    const st = periodStatement(db, p.id, contractorId);
    cum = st.totals.cumAmount;
    return { no: p.no, date: p.date, version: st.version.code, contractAmount: st.totals.contractAmount,
      thisAmount: st.totals.thisAmount, cumAmount: cum,
      percent: st.totals.contractAmount ? Math.round((cum / st.totals.contractAmount) * 10000) / 100 : null };
  });
}

/** Kiểm tra số liệu trước khi xuất hồ sơ. */
export function runChecks(db, packageId) {
  const issues = [];
  const name = db.prepare('SELECT stt, code, name FROM items WHERE id = ?');
  const ctrName = db.prepare('SELECT name FROM contractors WHERE id = ?');
  const label = (id) => { const i = name.get(id); return `${i.stt ? i.stt + ' ' : ''}${i.code ? '[' + i.code + '] ' : ''}${i.name}`; };

  // 1. Thành tiền trong file gốc khác KL × đơn giá
  for (const r of db.prepare(`SELECT vl.*, v.code AS vcode FROM version_lines vl JOIN versions v ON v.id = vl.version_id
      WHERE v.package_id = ? AND vl.source_amount IS NOT NULL AND ABS(vl.source_amount - vl.amount) > 1`).all(packageId)) {
    issues.push({ level: 'canh_bao', type: 'lech_thanh_tien', where: `${r.vcode}, dòng ${r.source_row}`,
      message: `${label(r.item_id)} (${ctrName.get(r.contractor_id).name}): file ghi ${r.source_amount}, tính lại ${r.amount}, lệch ${r.source_amount - r.amount}` });
  }
  // 2. Lũy kế thanh toán vượt khối lượng phiên bản áp dụng
  const periods = db.prepare('SELECT * FROM periods WHERE package_id = ? ORDER BY no').all(packageId);
  const last = periods[periods.length - 1];
  if (last) {
    for (const c of db.prepare('SELECT * FROM contractors WHERE package_id = ?').all(packageId)) {
      const st = periodStatement(db, last.id, c.id);
      for (const r of st.rows) if (r.is_leaf && r.over) {
        issues.push({ level: 'loi', type: 'vuot_khoi_luong', where: `Đợt ${last.no}, ${c.name}`,
          message: D(r.contractQty).isZero()
            ? `${label(r.id)}: đã thanh toán lũy kế ${r.cumQty} nhưng không còn trong ${st.version.code}`
            : `${label(r.id)}: lũy kế ${r.cumQty} > KL ${st.version.code} ${r.contractQty}` });
      }
      for (const id of st.missingPrice) {
        issues.push({ level: 'loi', type: 'khong_co_don_gia', where: `${c.name}`, message: `${label(id)} có KL thanh toán nhưng không có trong phiên bản ${st.version.code}` });
      }
    }
  }
  // 3. Đợt thanh toán bị thiếu số
  for (let i = 1; i < periods.length; i++) {
    if (periods[i].no !== periods[i - 1].no + 1) {
      issues.push({ level: 'canh_bao', type: 'thieu_dot', where: 'Đợt thanh toán', message: `Thiếu dữ liệu đợt ${periods[i - 1].no + 1} đến ${periods[i].no - 1}` });
    }
  }
  if (periods.length && periods[0].no !== 1) {
    issues.push({ level: 'canh_bao', type: 'thieu_dot', where: 'Đợt thanh toán', message: `Chưa có dữ liệu đợt 1 đến ${periods[0].no - 1}; lũy kế kỳ trước sẽ thiếu` });
  }
  // 4. Phiên bản chưa có quyết định
  for (const v of db.prepare("SELECT * FROM versions WHERE package_id = ? AND (decision_no IS NULL OR status != 'duyet')").all(packageId)) {
    issues.push({ level: 'thong_tin', type: 'chua_duyet', where: v.code, message: `Phiên bản ${v.name} chưa có quyết định phê duyệt` });
  }
  return issues;
}

/**
 * Bảng khối lượng phiên bản dạng ma trận: mỗi công việc một dòng, mỗi nhà thầu một cột KL.
 * all = true: hiện cả công việc chưa có khối lượng trong phiên bản (để nhập mới).
 */
export function versionMatrix(db, versionId, { all = false } = {}) {
  const v = db.prepare('SELECT * FROM versions WHERE id = ?').get(versionId);
  if (!v) throw new Error('Không tìm thấy phiên bản');
  const ctrs = db.prepare('SELECT id, name FROM contractors WHERE package_id = ? ORDER BY id').all(v.package_id);
  const vals = new Map();
  for (const l of db.prepare('SELECT item_id, contractor_id, qty, price, amount FROM version_lines WHERE version_id = ?').all(versionId)) {
    const x = vals.get(l.item_id) ?? { price: l.price, qty: {}, amount: 0 };
    x.qty[l.contractor_id] = l.qty;
    x.amount += l.amount;
    for (const c of ctrs) x['amount_' + c.id] = (x['amount_' + c.id] ?? 0) + (c.id === l.contractor_id ? l.amount : 0);
    vals.set(l.item_id, x);
  }
  const items = itemsOf(db, v.package_id);
  if (all) for (const i of items) if (i.is_leaf && !vals.has(i.id)) vals.set(i.id, { price: null, qty: {}, amount: 0 });
  const rows = rollup(items, vals, ['amount', ...ctrs.map((c) => 'amount_' + c.id)]);
  const totals = { amount: 0 };
  for (const c of ctrs) totals['amount_' + c.id] = 0;
  for (const x of vals.values()) { totals.amount += x.amount; for (const c of ctrs) totals['amount_' + c.id] += x['amount_' + c.id] ?? 0; }
  return { version: v, contractors: ctrs, rows, totals };
}
