// Payroll month totals have no inferred day dates. They never create attendance,
// diet days, vacation requests or a deduction from the day-based vacation account.
export function payrollMonthlyAbsences(employee, from, to) {
  const records = employee?.payroll_monthly_absences;
  if (!Array.isArray(records)) return [];
  const months = new Map();
  for (const record of records) {
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(record?.month || "")) continue;
    const hours = Number(record.vacation_hours);
    if (!Number.isFinite(hours) || hours <= 0) continue;
    const [year, month] = record.month.split("-").map(Number);
    const last = `${record.month}-${new Date(year, month, 0).getDate()}`;
    // Never prorate undocumented days for a partial-month selection.
    if (`${record.month}-01` < from || last > to) continue;
    months.set(record.month, { ...record, vacation_hours: hours });
  }
  return [...months.values()].sort((a, b) => a.month.localeCompare(b.month));
}

export const payrollVacationHours = (records) => records.reduce((sum, r) => sum + r.vacation_hours, 0);
export const payrollVacationLabel = (record) =>
  `${record.month}: ${record.vacation_hours.toLocaleString("de-AT", { minimumFractionDigits: 2 })} h Urlaub laut Lohnzettel; Tagesdaten nicht ausgewiesen`;
