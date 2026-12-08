import { describe, expect, it } from "vitest";
import { countsAsDietDay, isReconstructedTimeEntry, buildReconstructionWarnings } from "./reconstructedTime.js";

describe("reconstructed contract hours", () => {
  it("does not create diet days for BUAK free", () => {
    expect(countsAsDietDay({ absence_type: "buak_frei" })).toBe(false);
    expect(countsAsDietDay({ note: "[BUAK frei] laut Kalender" })).toBe(false);
  });
  it("keeps reconstruction and missing vacation dates open even with a balanced month", () => {
    const employee = { id: 25, name: "Test", payroll_monthly_absences: [{ month: "2026-08", vacation_hours: 70 }] };
    const entries = [3, 4].map(d => ({ employee_id: 25, work_date: `2026-08-0${d}`, note: "[Rechnerischer Nachtrag]" }));
    const warnings = buildReconstructionWarnings({ entries, employees: [employee], from: "2026-08-01", to: "2026-08-31" });
    expect(warnings).toHaveLength(2);
    expect(warnings[0].text).toContain("2 Tage");
    expect(warnings[1].type).toBe("Urlaubsdaten offen");
    expect(warnings[1].date).toBe("2026-08");
  });
  it("does not leak warnings across employees or periods or flag ordinary entries", () => {
    const employee = { id: 25, name: "Test" };
    const entries = [{ employee_id: 25, work_date: "2026-08-03", note: "Buchhaltung" }, { employee_id: 26, work_date: "2026-08-03", note: "[Rechnerischer Nachtrag]" }, { employee_id: 25, work_date: "2026-07-03", note: "[Rechnerischer Nachtrag]" }];
    expect(buildReconstructionWarnings({ entries, employees: [employee], from: "2026-08-01", to: "2026-08-31" })).toEqual([]);
  });
  it("does not create diet days from a calculated backfill", () => {
    const entry = { note: "[Rechnerischer Nachtrag] 30 Wochenstunden; Verteilung nach Vorgabe." };
    expect(isReconstructedTimeEntry(entry)).toBe(true);
    expect(countsAsDietDay(entry)).toBe(false);
    expect(countsAsDietDay({ note: "Montage" })).toBe(true);
    expect(countsAsDietDay({ note: null })).toBe(true);
  });
});
