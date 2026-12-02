import { isOfficialZaStartAdjustment, roundHours, shouldCountZaAdjustment } from './overtime.js';

export function buildZaStatement(employee, calculation, adjustments = []) {
  const counted = adjustments.filter((a) => shouldCountZaAdjustment(a, employee)
    && (!calculation.endDate || a.adjustment_date <= calculation.endDate));
  const opening = counted.filter(isOfficialZaStartAdjustment).reduce((n, a) => n + Number(a.hours || 0), 0);
  const payouts = counted.filter((a) => !isOfficialZaStartAdjustment(a) &&
    (a.kind === 'payout' || /Referenz ZA-OCT2026-20261201/.test(a.note || '')))
    .reduce((n, a) => n + Number(a.hours || 0), 0);
  const used = Number(calculation.usedZa || 0);
  const movement = Number(calculation.generated || 0) + used;
  const corrections = Number(calculation.corrections || 0) - opening - payouts;
  return { opening: roundHours(opening), movement: roundHours(movement), used: roundHours(-used),
    payouts: roundHours(payouts), corrections: roundHours(corrections), closing: roundHours(calculation.balance || 0) };
}
