import { describe, expect, it, vi } from "vitest";
vi.mock("../lib/supabase", () => ({ supabase: {} }));
import { buildPayrollMonthlySummary } from "./YearOverview.jsx";

const employee = { id: 1, name: "Test", work_time_model: "buak" };
const summarize = (rows) => buildPayrollMonthlySummary(
  rows.map((row) => ({ employee_id: 1, employee_name: "Test", work_date: "2026-02-09", ...row })),
  ["2026-02"], [employee],
)[0];

describe("payroll ZA accounting", () => {
  it("keeps excluded workers out of payroll for mixed and empty selections", () => {
    const agency = { id: 2, name: "Leiharbeiter", include_in_payroll_export: false };
    const rows = [employee, agency].map(e => ({
      employee_id: e.id, employee_name: e.name, work_date: "2026-02-09", start_min: 420, end_min: 540,
    }));
    const summary = selected => buildPayrollMonthlySummary(rows, ["2026-02"], selected);
    expect(summary([employee, agency]).map(item => item.employee)).toEqual(["Test"]);
    expect(summary([agency])).toEqual([]);
    expect(summary([])).toEqual([]);
  });
  it("includes sourced paid vacation without inventing dates or counting it twice", () => {
    const employee = { id: 25, name: "Test", work_time_model: "verwaltung", payroll_monthly_absences: [{ month: "2026-08", vacation_hours: 70 }] };
    const work = { employee_id: 25, work_date: "2026-08-03", work_minutes: 56 * 60, note: "[Rechnerischer Nachtrag]" };
    const [result] = buildPayrollMonthlySummary([work], ["2026-08"], [employee]);
    expect(result).toMatchObject({ totalHours: 56, payrollHours: 126, monthlyVacationHours: 70, vacationDates: [], workDays: 1, reconstructedDays: 1 });
    const [dated] = buildPayrollMonthlySummary([work, { employee_id: 25, work_date: "2026-08-04", absence_type: "urlaub", work_minutes: 6 * 60 }], ["2026-08"], [employee]);
    expect(dated.payrollHours).toBe(126);
    const [other] = buildPayrollMonthlySummary([work], ["2026-08"], [{ ...employee, payroll_monthly_absences: [] }]);
    expect(other.payrollHours).toBe(56);
  });
  it("restricts monthly payroll targets to employment periods and retains actual entries", () => {
    const result=buildPayrollMonthlySummary([{employee_id:1,work_date:'2026-02-16',start_min:480,end_min:960,break_min:0}], ['2026-02'],
      [{id:1,name:'Test',work_time_model:'verwaltung',employment_periods:[{from:'2026-02-09',to:'2026-02-13'}]}])[0];
    expect(result.sollHours).toBe(36);
    expect(result.totalHours).toBe(8);
  });
  it("keeps employees with the same name separate and uses their own work models", () => {
    const employees = [{ id: 1, name: "Alex", work_time_model: "buak" }, { id: 2, name: "Alex", work_time_model: "verwaltung" }];
    const result = buildPayrollMonthlySummary([
      { employee_id: 1, employee_name: "Alter Name", work_date: "2026-02-09", start_min: 420, end_min: 960 },
      { employee_id: 2, employee_name: "Alex", work_date: "2026-02-09", start_min: 420, end_min: 900 },
    ], ["2026-02"], employees);
    expect(result).toHaveLength(2);
    expect(result.find((r) => r.employeeId === 1)).toMatchObject({ employee: "Alex", totalHours: 9, sollHours: 156 });
    expect(result.find((r) => r.employeeId === 2)).toMatchObject({ employee: "Alex", totalHours: 8, sollHours: 144 });
  });
  it("does not export an unselected employee merely because their name matches", () => {
    const result = buildPayrollMonthlySummary([{ employee_id: 2, employee_name: "Test", work_date: "2026-02-09", start_min: 420, end_min: 960 }], ["2026-02"], [employee]);
    expect(result).toHaveLength(1);
    expect(result[0].totalHours).toBe(0);
  });
  it("credits paid ZA separately without inventing work hours or deducting it twice", () => {
    const result = summarize([{ absence_type: "za", za_hours: 9, start_min: 0, end_min: 0 }]);
    expect(result.totalHours).toBe(0);
    expect(result.workDays).toBe(0);
    expect(result.timeCompHours).toBe(9);
    expect(result.payrollHours).toBe(9);
    expect(result.overtime).toBe(-result.sollHours);
  });
  it("keeps work and partial ZA separate even for legacy ZA rows containing clock times", () => {
    const result = summarize([
      { start_min: 420, end_min: 660, break_min: 0 },
      { note: "[Zeitausgleich]", za_hours: 5, start_min: 660, end_min: 960 },
    ]);
    expect(result).toMatchObject({ totalHours: 4, payrollHours: 9, timeCompHours: 5, workDays: 1 });
    expect(result.overtime).toBe(4 - result.sollHours);
  });
  it("leaves normal work unchanged", () => {
    const result = summarize([{ start_min: 420, end_min: 990, break_min: 30 }]);
    expect(result).toMatchObject({ totalHours: 9, payrollHours: 9, timeCompHours: 0 });
    expect(result.overtime).toBe(9 - result.sollHours);
  });
});
