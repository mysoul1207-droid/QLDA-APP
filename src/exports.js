// Xuất Excel: bảng KL phiên bản, bảng so sánh phiên bản, bảng tổng hợp thanh toán theo đợt.
import ExcelJS from 'exceljs';
import { D } from './money.js';

const NUM = '#,##0;[Red]-#,##0;"-"';
const QTY = '#,##0.000;[Red]-#,##0.000;"-"';
const PCT = '0.00"%"';
const FONT = { name: 'Times New Roman', size: 11 };
const BORDER = { top: { style: 'thin' }, left: { style: 'thin' }, bottom: { style: 'thin' }, right: { style: 'thin' } };

function sheet(wb, name, widths) {
  const ws = wb.addWorksheet(name, { pageSetup: { paperSize: 9, orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0 } });
  ws.columns = widths.map((w) => ({ width: w }));
  return ws;
}
function titleRows(ws, lines, ncol) {
  lines.forEach((t, i) => {
    ws.mergeCells(i + 1, 1, i + 1, ncol);
    const c = ws.getCell(i + 1, 1);
    c.value = t; c.font = { ...FONT, bold: i === 0, size: i === 0 ? 13 : 11 }; c.alignment = { horizontal: i === 0 ? 'center' : 'left' };
  });
  return lines.length + 2;
}
function header(ws, r, labels) {
  labels.forEach((l, i) => {
    const c = ws.getCell(r, i + 1);
    c.value = l; c.font = { ...FONT, bold: true }; c.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true }; c.border = BORDER;
    c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFEFF2F6' } };
  });
  ws.getRow(r).height = 32;
  ws.views = [{ state: 'frozen', ySplit: r }];
}
function put(ws, r, values, fmts, bold) {
  values.forEach((v, i) => {
    const c = ws.getCell(r, i + 1);
    c.value = v; c.border = BORDER; c.font = { ...FONT, bold: !!bold };
    if (fmts[i]) c.numFmt = fmts[i];
  });
}
const name = (r) => (r.is_leaf && r.code ? `[${r.code}] ` : '') + r.name;
const num = (v) => (v === null || v === undefined || v === '' ? null : D(v).toNumber());

export async function exportVersion(t, pkg, contractor) {
  const wb = new ExcelJS.Workbook();
  const ws = sheet(wb, 'KL', [7, 55, 9, 15, 15, 18]);
  let r = titleRows(ws, ['BẢNG KHỐI LƯỢNG ' + t.version.name.toUpperCase(), `Dự án: ${pkg.project_name}`, `Gói thầu: ${pkg.code} – ${pkg.name}${contractor ? ' – ' + contractor.name : ''}`,
    `Quyết định: ${t.version.decision_no ?? '(chưa có)'} ${t.version.decision_date ?? ''}`], 6);
  header(ws, r++, ['STT', 'Tên công việc', 'Đơn vị', 'Khối lượng', 'Đơn giá', 'Thành tiền']);
  for (const x of t.rows) put(ws, r++, [x.stt, name(x), x.is_leaf ? x.unit : null, x.is_leaf ? num(x.qty) : null, x.is_leaf ? num(x.price) : null, x.amount], [null, null, null, QTY, NUM, NUM], !x.is_leaf);
  put(ws, r, [null, 'TỔNG CỘNG', null, null, null, t.total], [null, null, null, null, null, NUM], true);
  return wb.xlsx.writeBuffer();
}

const STATUS = { them_moi: 'Thêm mới', bo: 'Bỏ', doi_kl: 'Đổi KL', doi_gia: 'Đổi đơn giá', doi_kl_va_gia: 'Đổi KL và giá', khong_doi: '' };
export async function exportCompare(c, pkg, contractor, onlyChanged = true) {
  const wb = new ExcelJS.Workbook();
  const ws = sheet(wb, 'So sanh', [7, 50, 8, 14, 14, 14, 13, 13, 17, 17, 17, 13]);
  let r = titleRows(ws, [`SO SÁNH KHỐI LƯỢNG ${c.a.code} VÀ ${c.b.code}`, `Dự án: ${pkg.project_name}`,
    `Gói thầu: ${pkg.code} – ${pkg.name}${contractor ? ' – ' + contractor.name : ''}`,
    `Tổng ${c.a.code}: ${c.totalA.toLocaleString('vi-VN')} đ; tổng ${c.b.code}: ${c.totalB.toLocaleString('vi-VN')} đ; chênh lệch ${c.delta.toLocaleString('vi-VN')} đ`], 12);
  header(ws, r++, ['STT', 'Tên công việc', 'Đơn vị', `KL ${c.a.code}`, `KL ${c.b.code}`, 'Chênh lệch KL', `Đơn giá ${c.a.code}`, `Đơn giá ${c.b.code}`,
    `Giá trị ${c.a.code}`, `Giá trị ${c.b.code}`, 'Chênh lệch giá trị', 'Ghi chú']);
  for (const x of c.rows) {
    if (onlyChanged && ((x.is_leaf && x.status === 'khong_doi') || (!x.is_leaf && x.delta === 0))) continue;
    const L = x.is_leaf;
    put(ws, r++, [x.stt, name(x), L ? x.unit : null, L ? num(x.qtyA) : null, L ? num(x.qtyB) : null, L ? num(x.qtyDelta) : null,
      L ? num(x.priceA) : null, L ? num(x.priceB) : null, x.amountA, x.amountB, x.delta, L ? STATUS[x.status] : null],
    [null, null, null, QTY, QTY, QTY, NUM, NUM, NUM, NUM, NUM, null], !L);
  }
  put(ws, r, [null, 'TỔNG CỘNG', null, null, null, null, null, null, c.totalA, c.totalB, c.delta, null], [null, null, null, null, null, null, null, null, NUM, NUM, NUM, null], true);
  return wb.xlsx.writeBuffer();
}

export async function exportPayments(s) {
  const wb = new ExcelJS.Workbook();
  const ws = sheet(wb, 'Thanh toan', [7, 12, 10, 18, 16, 18, 16, 16, 16, 18, 18, 10]);
  const t = s.terms;
  let r = titleRows(ws, ['BẢNG TỔNG HỢP GIÁ TRỊ ĐỀ NGHỊ THANH TOÁN THEO ĐỢT', `Dự án: ${s.package.project_name}`, `Gói thầu: ${s.package.code} – ${s.package.name}`,
    `Nhà thầu: ${s.contractor.name}${s.contractor.contract_no ? '; HĐ số ' + s.contractor.contract_no : ''}`,
    `Tạm ứng: ${t.advance.toLocaleString('vi-VN')} đ, thu hồi từ ${t.recoverStartPct}% đến ${t.recoverEndPct}% giá trị HĐ; giữ lại ${t.retentionPct}%; tiết kiệm ${t.savingsPct}%`], 12);
  header(ws, r++, ['Đợt', 'Ngày', 'Phiên bản', 'Giá trị KL hoàn thành', 'Tiết kiệm', 'Giá trị sau tiết kiệm', 'Giảm trừ (thuế...)', 'Thu hồi tạm ứng', 'Giữ lại', 'Đề nghị thanh toán', 'Lũy kế đề nghị TT', '% HĐ']);
  const F = [null, null, null, NUM, NUM, NUM, NUM, NUM, NUM, NUM, NUM, PCT];
  for (const x of s.rows) {
    put(ws, r++, [x.no, x.date, x.version, x.value, x.savings, x.afterSavings, x.deducted, x.recovered, x.retained, x.payable, x.cum.payable, x.completionPct], F);
    for (const d of x.deductions ?? []) put(ws, r++, [null, '− ' + d.name, null, null, null, null, d.amount, null, null, null, null, null], F);
  }
  const last = s.rows[s.rows.length - 1]?.cum;
  if (last) put(ws, r, ['Lũy kế', null, null, last.value, last.value - last.afterSavings, last.afterSavings, last.deducted, last.recovered, last.retained, last.payable, last.payable, null], F, true);
  return wb.xlsx.writeBuffer();
}
