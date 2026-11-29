// Xuất bảng xác định giá trị KL hoàn thành theo bố cục Mẫu số 03.a/TT (Phụ lục NĐ 99/2021/NĐ-CP).
// Bố cục cần đối chiếu lại với mẫu đang có hiệu lực trước khi nộp Kho bạc.
import ExcelJS from 'exceljs';
import { D } from './money.js';

const NUM = '#,##0;[Red]-#,##0;"-"';
const QTY = '#,##0.000;[Red]-#,##0.000;"-"';

export async function export03a(st) {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'QLDA';
  const ws = wb.addWorksheet('03a', {
    pageSetup: { paperSize: 9, orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0, printTitlesRow: '10:12' },
    views: [{ state: 'frozen', ySplit: 12 }],
  });
  ws.columns = [
    { width: 6 }, { width: 46 }, { width: 8 }, // STT, tên, ĐVT
    { width: 13 }, { width: 13 }, { width: 13 }, { width: 13 }, // KL: HĐ, lũy kế trước, kỳ này, lũy kế
    { width: 14 }, // đơn giá
    { width: 17 }, { width: 17 }, { width: 17 }, { width: 17 }, // thành tiền
    { width: 12 },
  ];
  const font = { name: 'Times New Roman', size: 11 };
  const title = (r, text, opts = {}) => {
    ws.mergeCells(r, 1, r, 13);
    const c = ws.getCell(r, 1);
    c.value = text; c.font = { ...font, ...opts.font }; c.alignment = { horizontal: opts.align ?? 'center', vertical: 'middle' };
  };
  ws.getCell('M1').value = 'Mẫu số 03.a/TT'; ws.getCell('M1').font = { ...font, bold: true }; ws.getCell('M1').alignment = { horizontal: 'right' };
  title(2, 'BẢNG XÁC ĐỊNH GIÁ TRỊ KHỐI LƯỢNG CÔNG VIỆC HOÀN THÀNH', { font: { bold: true, size: 13 } });
  const who = st.contractor ? ` – ${st.contractor.name}${st.contractor.scope ? ' (' + st.contractor.scope + ')' : ''}` : '';
  const info = [
    `Tên dự án: ${st.pkg.project_name}${st.pkg.project_code ? '     Mã dự án: ' + st.pkg.project_code : ''}`,
    `Tên gói thầu: ${st.pkg.code} – ${st.pkg.name}${who}`,
    `Hợp đồng số: ${st.pkg.contract_no ?? ''}`,
    `Bên giao thầu: ${st.pkg.owner ?? ''}`,
    `Căn cứ khối lượng: ${st.version.name}${st.version.decision_no ? ', ' + st.version.decision_no : ''}${st.version.decision_date ? ' ngày ' + st.version.decision_date : ''}`,
    `Thanh toán lần thứ: ${st.period.no}${st.period.date ? '     Ngày: ' + st.period.date : ''}`,
  ];
  info.forEach((t, i) => title(3 + i, t, { align: 'left' }));
  ws.getCell('M9').value = 'Đơn vị tính: đồng'; ws.getCell('M9').font = { ...font, italic: true }; ws.getCell('M9').alignment = { horizontal: 'right' };

  // Tiêu đề bảng 3 dòng
  const H1 = 10, H2 = 11, H3 = 12;
  const head = (r1, c1, r2, c2, text) => {
    if (r1 !== r2 || c1 !== c2) ws.mergeCells(r1, c1, r2, c2);
    const c = ws.getCell(r1, c1); c.value = text;
  };
  head(H1, 1, H2, 1, 'STT'); head(H1, 2, H2, 2, 'Tên công việc'); head(H1, 3, H2, 3, 'Đơn vị tính');
  head(H1, 4, H1, 7, 'Khối lượng');
  head(H2, 4, H2, 4, 'Theo hợp đồng'); head(H2, 5, H2, 5, 'Lũy kế đến hết kỳ trước'); head(H2, 6, H2, 6, 'Thực hiện kỳ này'); head(H2, 7, H2, 7, 'Lũy kế đến hết kỳ này');
  head(H1, 8, H2, 8, 'Đơn giá thanh toán');
  head(H1, 9, H1, 12, 'Thành tiền');
  head(H2, 9, H2, 9, 'Theo hợp đồng'); head(H2, 10, H2, 10, 'Lũy kế đến hết kỳ trước'); head(H2, 11, H2, 11, 'Thực hiện kỳ này'); head(H2, 12, H2, 12, 'Lũy kế đến hết kỳ này');
  head(H1, 13, H2, 13, 'Ghi chú');
  for (let c = 1; c <= 13; c++) ws.getCell(H3, c).value = `(${c})`;
  for (const r of [H1, H2, H3]) {
    ws.getRow(r).eachCell({ includeEmpty: true }, (cell) => {
      cell.font = { ...font, bold: r !== H3, italic: r === H3 };
      cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
    });
  }
  ws.getRow(H2).height = 45;

  let r = H3 + 1;
  for (const row of st.rows) {
    const x = ws.getRow(r);
    const leaf = !!row.is_leaf;
    x.getCell(1).value = row.stt || null;
    x.getCell(2).value = (row.code && leaf ? `[${row.code}] ` : '') + row.name;
    x.getCell(2).alignment = { wrapText: true, indent: Math.min(row.depth, 4) };
    x.getCell(3).value = leaf ? row.unit : null;
    if (leaf) {
      [4, 5, 6, 7].forEach((c, i) => { x.getCell(c).value = D([row.contractQty, row.prevQty, row.thisQty, row.cumQty][i]).toNumber(); x.getCell(c).numFmt = QTY; });
      x.getCell(8).value = row.price ? D(row.price).toNumber() : null; x.getCell(8).numFmt = NUM;
      if (row.over) x.getCell(13).value = 'Vượt KL';
    }
    [9, 10, 11, 12].forEach((c, i) => { x.getCell(c).value = [row.contractAmount, row.prevAmount, row.thisAmount, row.cumAmount][i]; x.getCell(c).numFmt = NUM; });
    x.eachCell({ includeEmpty: true }, (cell) => { cell.font = { ...font, bold: !leaf }; });
    r++;
  }
  const tot = ws.getRow(r);
  ws.mergeCells(r, 1, r, 8);
  tot.getCell(1).value = 'TỔNG CỘNG';
  [st.totals.contractAmount, st.totals.prevAmount, st.totals.thisAmount, st.totals.cumAmount].forEach((v, i) => { tot.getCell(9 + i).value = v; tot.getCell(9 + i).numFmt = NUM; });
  tot.eachCell({ includeEmpty: true }, (cell) => { cell.font = { ...font, bold: true }; });
  tot.getCell(1).alignment = { horizontal: 'center' };

  for (let rr = H1; rr <= r; rr++) {
    for (let c = 1; c <= 13; c++) {
      ws.getCell(rr, c).border = { top: { style: 'thin' }, left: { style: 'thin' }, bottom: { style: 'thin' }, right: { style: 'thin' } };
    }
  }
  r += 2;
  ws.mergeCells(r, 1, r, 4); ws.getCell(r, 1).value = 'ĐẠI DIỆN BÊN GIAO THẦU';
  ws.mergeCells(r, 9, r, 13); ws.getCell(r, 9).value = 'ĐẠI DIỆN BÊN NHẬN THẦU';
  for (const c of [1, 9]) { ws.getCell(r, c).font = { ...font, bold: true }; ws.getCell(r, c).alignment = { horizontal: 'center' }; }
  ws.mergeCells(r + 1, 1, r + 1, 4); ws.getCell(r + 1, 1).value = '(Ký, ghi rõ họ tên, chức vụ và đóng dấu)';
  ws.mergeCells(r + 1, 9, r + 1, 13); ws.getCell(r + 1, 9).value = '(Ký, ghi rõ họ tên, chức vụ và đóng dấu)';
  for (const c of [1, 9]) { ws.getCell(r + 1, c).font = { ...font, italic: true }; ws.getCell(r + 1, c).alignment = { horizontal: 'center' }; }

  return wb.xlsx.writeBuffer();
}
