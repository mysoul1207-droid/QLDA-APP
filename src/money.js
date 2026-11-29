// Tính toán tiền và khối lượng bằng số thập phân chính xác.
import Decimal from 'decimal.js';

Decimal.set({ precision: 40, rounding: Decimal.ROUND_HALF_UP });

export const D = (v) => {
  if (v === null || v === undefined || v === '') return new Decimal(0);
  if (v instanceof Decimal) return v;
  if (typeof v === 'number') return new Decimal(v);
  return new Decimal(parseVnNumber(v));
};

// Đọc số kiểu Việt Nam ("1.234.567,89") hoặc kiểu máy ("1234567.89").
export function parseVnNumber(s) {
  let t = String(s).trim().replace(/\s/g, '');
  if (t === '' || t === '-') return '0';
  const neg = /^\(.*\)$/.test(t);
  t = t.replace(/[()]/g, '');
  const hasComma = t.includes(',');
  const hasDot = t.includes('.');
  if (hasComma && hasDot) {
    // dấu xuất hiện sau cùng là dấu thập phân
    if (t.lastIndexOf(',') > t.lastIndexOf('.')) t = t.replace(/\./g, '').replace(',', '.');
    else t = t.replace(/,/g, '');
  } else if (hasComma) {
    // một dấu phẩy: thập phân kiểu VN; nhiều dấu phẩy: phân cách nghìn kiểu Anh
    const parts = t.split(',');
    t = parts.length === 2 ? parts.join('.') : parts.join('');
  } else if (hasDot) {
    // nhiều dấu chấm: phân cách nghìn kiểu VN; một dấu chấm: thập phân
    const parts = t.split('.');
    if (parts.length > 2) t = parts.join('');
  }
  if (/^-?\d*(\.\d+)?e[+-]?\d+$/i.test(t)) return new Decimal(t).toFixed();
  if (!/^-?\d*(\.\d+)?$/.test(t)) throw new Error(`Không đọc được số: "${s}"`);
  return neg ? '-' + t : t;
}

// Thành tiền = khối lượng × đơn giá, làm tròn đến đồng (nửa lên).
export function amountOf(qty, price) {
  return D(qty).times(D(price)).toDecimalPlaces(0, Decimal.ROUND_HALF_UP).toNumber();
}

export function roundDong(v) {
  return D(v).toDecimalPlaces(0, Decimal.ROUND_HALF_UP).toNumber();
}

export const qtyStr = (v) => D(v).toString();

// Định dạng hiển thị kiểu Việt Nam
export function fmt(v, dp = 0) {
  const d = D(v);
  const [i, f] = d.toFixed(dp).split('.');
  const neg = i.startsWith('-');
  const digits = neg ? i.slice(1) : i;
  const grouped = digits.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return (neg ? '-' : '') + grouped + (f ? ',' + f : '');
}
