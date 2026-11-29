// Giá trị đề nghị thanh toán theo từng đợt của một nhà thầu:
// giá trị KL hoàn thành → trừ tiết kiệm → thu hồi tạm ứng → giữ lại → đề nghị thanh toán.
//
// Quy ước (cấu hình được ở từng nhà thầu):
// - Tiết kiệm: % trên giá trị KL hoàn thành (theo nhà thầu, không có thì theo gói thầu).
// - Thu hồi tạm ứng: lũy kế thu hồi = tạm ứng × (tỷ lệ hoàn thành − ngưỡng bắt đầu) / (ngưỡng kết thúc − ngưỡng bắt đầu),
//   giới hạn trong [0, tạm ứng]; tỷ lệ hoàn thành = giá trị lũy kế sau tiết kiệm / giá trị HĐ.
//   Mặc định bắt đầu 0%, thu hồi hết khi đạt 80% giá trị HĐ (NĐ 99/2021 cho phép HĐ quy định khác).
// - Giữ lại: % trên giá trị sau tiết kiệm của mỗi đợt.
// - Giảm trừ (ví dụ 2% thuế GTGT theo nghị định): khoản nhập theo từng đợt, số tiền cố định hoặc
//   tỷ lệ trên giá trị sau tiết kiệm của đợt đã gồm thuế: (giá trị − phần loại trừ) / (1 + VAT) × tỷ lệ.
// - Đề nghị thanh toán = sau tiết kiệm − giảm trừ − thu hồi tạm ứng − giữ lại.
// Tất cả làm tròn đến đồng theo lũy kế rồi lấy hiệu, để tổng các đợt luôn khớp lũy kế.
// Nếu nhà thầu đặt làm tròn nghìn đồng (round_unit = 1000), làm như biên bản nghiệm thu thường làm:
// giá trị từng đợt và tiết kiệm từng đợt làm tròn đến nghìn đồng, lũy kế là tổng các đợt đã làm tròn.
import { D, roundDong } from './money.js';
import Decimal from 'decimal.js';
import { periodStatement } from './core.js';

export function paymentSchedule(db, packageId, contractorId, uptoPeriodId) {
  const ctr = db.prepare('SELECT * FROM contractors WHERE id = ? AND package_id = ?').get(contractorId, packageId);
  if (!ctr) throw new Error('Không tìm thấy nhà thầu trong gói thầu');
  const pkg = db.prepare('SELECT * FROM packages WHERE id = ?').get(packageId);
  let periods = db.prepare('SELECT * FROM periods WHERE package_id = ? ORDER BY no').all(packageId);
  if (uptoPeriodId) {
    const upto = periods.find((p) => p.id === Number(uptoPeriodId));
    periods = periods.filter((p) => p.no <= upto.no);
  }
  const savings = D(ctr.savings_pct ?? D(pkg.savings_rate ?? 0).times(100)).div(100);
  const retention = D(ctr.retention_pct ?? 0).div(100);
  const advance = D(ctr.advance ?? 0);
  const rs = D(ctr.recover_start_pct ?? 0).div(100);
  const re = D(ctr.recover_end_pct ?? 80).div(100);
  const unit = Number(ctr.round_unit ?? 1) || 1;
  const roundU = (v) => (unit === 1 ? roundDong(v) : D(v).div(unit).toDecimalPlaces(0, Decimal.ROUND_HALF_UP).times(unit).toNumber());

  const dedOf = db.prepare('SELECT * FROM period_deductions WHERE period_id = ? AND contractor_id = ? ORDER BY id');
  let prev = { value: 0, afterSavings: 0, deducted: 0, recovered: 0, retained: 0, payable: 0 };
  const rows = [];
  for (const p of periods) {
    const st = periodStatement(db, p.id, contractorId);
    const contractValue = D(ctr.contract_value ?? roundDong(D(st.totals.contractAmount).times(D(1).minus(savings))));
    let cumValue = st.totals.cumAmount;
    let cumAfter = roundDong(D(cumValue).times(D(1).minus(savings)));
    if (unit !== 1) {
      const v = roundU(st.totals.thisAmount + st.totals.prevAmount - (prev.raw ?? 0));
      cumValue = prev.value + v;
      cumAfter = prev.afterSavings + v - roundU(D(v).times(savings));
    }
    const ratio = contractValue.isZero() ? D(0) : D(cumAfter).div(contractValue);
    let k = re.eq(rs) ? (ratio.gte(re) ? D(1) : D(0)) : ratio.minus(rs).div(re.minus(rs));
    k = clamp01(k);
    const cumRecovered = roundU(advance.times(k));
    const cumRetained = roundU(D(cumAfter).times(retention));
    const periodAfter = cumAfter - prev.afterSavings;
    const deductions = dedOf.all(p.id, contractorId).map((d) => ({
      id: d.id, name: d.name, ratePct: d.rate_pct,
      amount: d.amount ?? roundU(D(periodAfter - d.base_exclude).div(D(1).plus(D(d.vat_pct).div(100))).times(D(d.rate_pct).div(100))),
    }));
    const cumDeducted = prev.deducted + deductions.reduce((t, d) => t + d.amount, 0);
    const cum = { raw: st.totals.cumAmount, value: cumValue, afterSavings: cumAfter, deducted: cumDeducted, recovered: cumRecovered, retained: cumRetained,
      payable: cumAfter - cumDeducted - cumRecovered - cumRetained };
    rows.push({
      periodId: p.id, no: p.no, date: p.date, status: p.status, version: st.version.code,
      contractValue: contractValue.toNumber(), completionPct: ratio.times(100).toDecimalPlaces(2).toNumber(),
      value: cum.value - prev.value, savings: (cum.value - cum.afterSavings) - (prev.value - prev.afterSavings),
      afterSavings: cum.afterSavings - prev.afterSavings, deducted: cum.deducted - prev.deducted, deductions, recovered: cum.recovered - prev.recovered,
      retained: cum.retained - prev.retained, payable: cum.payable - prev.payable,
      cum,
    });
    prev = cum;
  }
  return {
    contractor: ctr, package: pkg, rows,
    terms: { savingsPct: savings.times(100).toNumber(), retentionPct: retention.times(100).toNumber(), advance: advance.toNumber(),
      recoverStartPct: rs.times(100).toNumber(), recoverEndPct: re.times(100).toNumber(), contractValueSet: ctr.contract_value != null },
    advanceRemaining: advance.toNumber() - (prev.recovered ?? 0),
  };
}

function clamp01(k) {
  if (k.lt(0)) return D(0);
  if (k.gt(1)) return D(1);
  return k;
}
