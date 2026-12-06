import { describe, it, expect } from "vitest";
import { payrollMonthlyAbsences, payrollVacationHours } from "./payrollMonthlyAbsences";

describe("source-backed monthly vacation", () => {
  const employee = { payroll_monthly_absences: [{ month: "2026-08", vacation_hours: 70, source: "Lohnzettel" }] };
  it("retains the month total without inventing vacation dates", () => {
    expect(payrollMonthlyAbsences(employee, "2026-08-01", "2026-08-31")).toEqual(employee.payroll_monthly_absences);
    expect(payrollVacationHours(payrollMonthlyAbsences(employee, "2026-01-01", "2026-12-31"))).toBe(70);
  });
  it("does not leak totals across months or prorate undocumented days", () => {
    expect(payrollMonthlyAbsences(employee, "2026-05-01", "2026-05-31")).toEqual([]);
    expect(payrollMonthlyAbsences(employee, "2026-08-02", "2026-08-31")).toEqual([]);
    expect(payrollMonthlyAbsences(employee, "2026-08-01", "2026-08-30")).toEqual([]);
  });
  it("handles legacy employees and malformed or duplicated records", () => {
    expect(payrollMonthlyAbsences({}, "2026-01-01", "2026-12-31")).toEqual([]);
    const records = [...employee.payroll_monthly_absences, ...employee.payroll_monthly_absences, { month: "2026-13", vacation_hours: 70 }, { month: "2026-07", vacation_hours: -1 }];
    expect(payrollVacationHours(payrollMonthlyAbsences({ payroll_monthly_absences: records }, "2026-01-01", "2026-12-31"))).toBe(70);
  });
});
