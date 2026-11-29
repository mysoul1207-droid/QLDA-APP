// Nhập bảng khối lượng từ file Excel vào một phiên bản.
// Hỗ trợ tự nhận dạng tiêu đề cột, hoặc khai báo ánh xạ cột (mapping) cho file phức tạp
// như bảng tách cột Tân Nam / Hoàng Nam.
import ExcelJS from 'exceljs';
import { D, amountOf, qtyStr, roundDong } from './money.js';
import { log } from './db.js';

export const norm = (s) => String(s ?? '')
  .normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D')
  .toLowerCase().replace(/\s+/g, ' ').trim();

// Giá trị hiển thị của ô (xử lý công thức, rich text, ô lỗi)
export function cellValue(cell) {
  let v = cell?.value;
  if (v && typeof v === 'object') {
    if ('error' in v) return { error: v.error };
    if ('result' in v) {
      v = v.result;
      if (v && typeof v === 'object' && 'error' in v) return { error: v.error };
    } else if ('formula' in v || 'sharedFormula' in v) {
      // ExcelJS bỏ kết quả bằng 0 của công thức (<v>0</v>), nên coi là 0
      return 0;
    } else if ('richText' in v) v = v.richText.map((r) => r.text).join('');
    else if ('text' in v) v = v.text;
    else if (v instanceof Date) v = v.toISOString().slice(0, 10);
  }
  return v ?? null;
}

const HEADER_RULES = {
  stt: (h) => /^(stt|tt|so tt)$/.test(h),
  code: (h) => /ma (hieu|cong viec|dinh muc|hieu don gia)|^ma hieu|^ma$|^ma so/.test(h),
  name: (h) => /(ten|noi dung).*(cong viec|hang muc|cong tac)|^noi dung|^ten cong viec|^hang muc|^dien giai/.test(h),
  unit: (h) => /^(don vi|dvt|don vi tinh|d\.?v\.?t)/.test(h),
  qty: (h) => /^khoi luong|^kl\b/.test(h),
  price: (h) => /^don gia/.test(h),
  amount: (h) => /^thanh tien|^gia tri/.test(h),
};

// Tìm dòng tiêu đề trong 30 dòng đầu và ánh xạ cột
export function detectMapping(ws, { requirePrice = true } = {}) {
  for (let r = 1; r <= Math.min(30, ws.rowCount); r++) {
    const row = ws.getRow(r);
    const found = {};
    row.eachCell({ includeEmpty: false }, (cell, c) => {
      const h = norm(cellValue(cell));
      for (const [k, rule] of Object.entries(HEADER_RULES)) {
        if (!found[k] && rule(h)) { found[k] = c; break; }
      }
    });
    if (found.name && found.qty && (!requirePrice || found.price || found.amount)) {
      return { headerRow: r, cols: found };
    }
  }
  return null;
}

const ROMAN = /^(?=[ivxlc]+$)c{0,3}(xc|xl|l?x{0,3})(ix|iv|v?i{0,3})$/i;
// ctx.lastLetter: chữ cái phần lớn gần nhất (A, B, C...). "I", "C" vừa là chữ cái vừa là số La Mã:
// coi là chữ cái phần lớn nếu nó đúng là chữ kế tiếp (sau B là C), ngược lại là số La Mã.
function groupLevel(stt, ctx = {}) {
  const s = String(stt ?? '').trim().replace(/[.)]$/, '');
  if (/^(phan|hang muc)\b/i.test(norm(s))) return 0;
  if (/^[A-Z]$/.test(s)) {
    const next = ctx.lastLetter ? String.fromCharCode(ctx.lastLetter.charCodeAt(0) + 1) : 'A';
    if (s === next || !ROMAN.test(s)) { ctx.lastLetter = s; return 0; }
    return 1;
  }
  if (ROMAN.test(s)) return 1;
  if (/^\d+$/.test(s)) return 2;
  if (/^\d+(\.\d+)+$/.test(s)) return 1 + s.split('.').length;
  return 9;
}

/**
 * Đọc sheet thành danh sách dòng chuẩn hóa.
 * mapping: { sheet?, headerRow, cols: { stt, code, name, unit, price,
 *            qty: number | { [tenNhaThau]: number }, amount?: number | { [tenNhaThau]: number } } }
 * Khi qty là một số, toàn bộ khối lượng gán cho defaultContractor.
 */
export function readRows(ws, mapping, defaultContractor) {
  const { headerRow, cols } = mapping;
  const qtyCols = typeof cols.qty === 'object' ? cols.qty : { [defaultContractor]: cols.qty };
  const amtCols = cols.amount == null ? {} : typeof cols.amount === 'object' ? cols.amount : { [defaultContractor]: cols.amount };
  const rows = [];
  const issues = [];
  const get = (row, c) => (c ? cellValue(row.getCell(c)) : null);
  const num = (v, r, label) => {
    if (v && typeof v === 'object' && v.error) {
      issues.push({ row: r, type: 'loi_o', message: `Ô ${label} bị lỗi ${v.error}` });
      return null;
    }
    if (v === null || v === '' ) return null;
    try { return typeof v === 'number' ? D(v).toDecimalPlaces(10) : D(v); } catch { issues.push({ row: r, type: 'khong_phai_so', message: `Ô ${label} không phải số: "${v}"` }); return null; }
  };

  for (let r = headerRow + 1; r <= ws.rowCount; r++) {
    const row = ws.getRow(r);
    const nameV = get(row, cols.name);
    const name = nameV && typeof nameV === 'object' ? '' : String(nameV ?? '').trim();
    if (!name) continue;
    if (/^\(?\d+\)?$/.test(name) && r <= headerRow + 2) continue; // dòng đánh số cột (1) (2) (3)
    const stt = String(get(row, cols.stt) ?? '').trim();
    const codeV = get(row, cols.code);
    const code = codeV && typeof codeV === 'object' ? '' : String(codeV ?? '').trim();
    const unitV = get(row, cols.unit);
    const unit = unitV && typeof unitV === 'object' ? '' : String(unitV ?? '').trim();
    const price = num(get(row, cols.price), r, 'đơn giá');
    const byContractor = {};
    let anyQty = false;
    for (const [ctr, c] of Object.entries(qtyCols)) {
      const q = num(get(row, c), r, `khối lượng ${ctr}`);
      const a = amtCols[ctr] ? num(get(row, amtCols[ctr]), r, `thành tiền ${ctr}`) : null;
      if (q !== null) anyQty = true;
      byContractor[ctr] = { qty: q, sourceAmount: a };
    }
    const isLeaf = !!unit || price !== null || anyQty;
    rows.push({ row: r, stt, code, name, unit, price, byContractor, isLeaf });
  }
  return { rows, issues };
}

export async function loadWorkbook(fileOrBuffer) {
  const wb = new ExcelJS.Workbook();
  if (Buffer.isBuffer(fileOrBuffer)) await wb.xlsx.load(fileOrBuffer);
  else await wb.xlsx.readFile(fileOrBuffer);
  return wb;
}

/**
 * Nhập một sheet vào phiên bản (tạo mới nếu chưa có). Trả về thống kê và danh sách lỗi.
 */
export async function importVersion(db, { packageId, versionCode, versionName, decisionNo, decisionDate, status = 'nhap',
  file, buffer, fileName, sheet, mapping, defaultContractor }) {
  const wb = await loadWorkbook(buffer ?? file);
  const ws = sheet ? wb.getWorksheet(sheet) : wb.worksheets[0];
  if (!ws) throw new Error(`Không tìm thấy sheet "${sheet}"`);
  const map = mapping ?? detectMapping(ws);
  if (!map) throw new Error('Không nhận ra dòng tiêu đề (cần có cột Tên công việc, Khối lượng, Đơn giá hoặc Thành tiền). Hãy khai báo ánh xạ cột.');

  const contractors = db.prepare('SELECT id, name FROM contractors WHERE package_id = ?').all(packageId);
  const ctrByName = Object.fromEntries(contractors.map((c) => [c.name, c.id]));
  const defCtr = defaultContractor ?? contractors[0]?.name;
  const { rows, issues } = readRows(ws, map, defCtr);
  for (const name of Object.keys(typeof map.cols.qty === 'object' ? map.cols.qty : { [defCtr]: 1 })) {
    if (!ctrByName[name]) throw new Error(`Nhà thầu "${name}" chưa được khai báo trong gói thầu`);
  }

  const tx = db.transaction(() => {
    let v = db.prepare('SELECT id FROM versions WHERE package_id = ? AND code = ?').get(packageId, versionCode);
    if (v) {
      db.prepare('DELETE FROM version_lines WHERE version_id = ?').run(v.id);
      db.prepare('UPDATE versions SET name=?, decision_no=?, decision_date=?, status=?, source_file=? WHERE id=?')
        .run(versionName ?? versionCode, decisionNo ?? null, decisionDate ?? null, status, fileName ?? file ?? null, v.id);
    } else {
      v = { id: db.prepare('INSERT INTO versions (package_id, code, name, decision_no, decision_date, status, source_file) VALUES (?,?,?,?,?,?,?)')
        .run(packageId, versionCode, versionName ?? versionCode, decisionNo ?? null, decisionDate ?? null, status, fileName ?? file ?? null).lastInsertRowid };
    }

    const findItem = db.prepare('SELECT id FROM items WHERE package_id = ? AND key = ?');
    const insItem = db.prepare('INSERT INTO items (package_id, parent_id, key, stt, code, name, unit, is_leaf, sort) VALUES (?,?,?,?,?,?,?,?,?)');
    const updItem = db.prepare('UPDATE items SET stt=?, unit=COALESCE(NULLIF(?,\'\'), unit), sort=? WHERE id=?');
    const insLine = db.prepare('INSERT INTO version_lines (version_id, item_id, contractor_id, qty, price, amount, source_amount, source_row) VALUES (?,?,?,?,?,?,?,?)');

    const keyed = buildKeys(rows);
    const idByKey = new Map();
    let lines = 0; let sort = 0; let total = 0;
    for (const row of keyed) {
      sort++;
      const parentId = row.parentKey ? idByKey.get(row.parentKey) ?? null : null;
      let it = findItem.get(packageId, row.key);
      if (!it) it = { id: insItem.run(packageId, parentId, row.key, row.stt, row.code, row.name, row.unit, row.isLeaf ? 1 : 0, sort).lastInsertRowid };
      else updItem.run(row.stt, row.unit, sort, it.id);
      idByKey.set(row.key, it.id);
      if (!row.isLeaf) continue;

      for (const [ctr, { qty, sourceAmount }] of Object.entries(row.byContractor)) {
        if (qty === null || qty.isZero()) continue;
        const price = row.price ?? (sourceAmount && !qty.isZero() ? sourceAmount.div(qty) : D(0));
        const amount = amountOf(qty, price);
        if (sourceAmount !== null && Math.abs(amount - roundDong(sourceAmount)) > 1) {
          issues.push({ row: row.row, type: 'lech_thanh_tien', message: `${row.name} (${ctr}): KL × đơn giá = ${amount}, file ghi ${roundDong(sourceAmount)}` });
        }
        insLine.run(v.id, it.id, ctrByName[ctr], qtyStr(qty), price.toString(), amount, sourceAmount === null ? null : roundDong(sourceAmount), row.row);
        lines++; total += amount;
      }
    }
    log(db, 'nhap_phien_ban', { packageId, versionCode, file: fileName ?? file, lines, total, issues: issues.length });
    return { versionId: Number(v.id), lines, total, issues, mapping: map, sheet: ws.name };
  });
  return tx();
}

// Gán khóa ổn định cho từng dòng: đường dẫn nhóm + mã hiệu + tên + đơn vị.
// Cùng một công việc ở hai phiên bản sẽ có cùng khóa nên so sánh được.
export function buildKeys(rows) {
  const stack = [];
  const seen = new Map();
  const ctx = {};
  return rows.map((row) => {
    if (!row.isLeaf) {
      const level = groupLevel(row.stt, ctx);
      while (stack.length && stack[stack.length - 1].level >= level) stack.pop();
      const parent = stack[stack.length - 1];
      const key = uniqueKey(seen, `${parent?.key ?? ''}/${norm(row.name)}`);
      stack.push({ level, key });
      return { ...row, key, parentKey: parent?.key ?? null };
    }
    const parent = stack[stack.length - 1];
    const key = uniqueKey(seen, `${parent?.key ?? ''}/${norm(row.code)}|${norm(row.name)}|${norm(row.unit)}`);
    return { ...row, key, parentKey: parent?.key ?? null };
  });
}

function uniqueKey(seen, base) {
  const n = (seen.get(base) ?? 0) + 1;
  seen.set(base, n);
  return n === 1 ? base : `${base}#${n}`;
}
