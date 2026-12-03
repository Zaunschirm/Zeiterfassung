import { describe, expect, it } from "vitest";
import {
  auditDisplayValue,
  auditFieldLabel,
  buildCreateAuditRows,
  buildDeleteAuditRows,
  buildUpdateAuditRows,
  formatStoredAuditValue,
  auditChangeLabel,
} from "./timeAudit.js";

const asUuidOrNull = (value) => value || null;
const displayValue = (field, value) =>
  auditDisplayValue(field, value, {
    getProjectNameById: (id) => `Projekt ${id}`,
    toHM: (minutes) => `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`,
  });

describe("time audit helpers", () => {
  it('displays a deleted vacation snapshot as a dated absence without technical fields', () => {
    const snapshot = JSON.stringify({id:2019,employee_id:18,work_date:'2026-11-10',absence_type:'urlaub',note:'[Urlaub] aus Arbeitseinteilung eingetragen',owner:null,weather_source:null});
    expect(formatStoredAuditValue('Eintrag',snapshot)).toBe('Urlaub am 10.11.2026');
    expect(auditChangeLabel({field_name:'Eintrag',change_type:'delete'})).toBe('Eintrag gelöscht');
    expect(JSON.parse(snapshot).id).toBe(2019);
  });
  it('preserves working times and ZA hours in stored snapshots', () => {
    expect(formatStoredAuditValue('Eintrag',JSON.stringify({work_date:'2026-11-02',absence_type:'za',za_hours:9}))).toBe('ZA am 02.11.2026 · 9 h');
    expect(formatStoredAuditValue('Eintrag',JSON.stringify({work_date:'2026-11-02',start_min:405,end_min:930,break_min:30,travel_minutes:45,note:'Montage'}))).toBe('Arbeit am 02.11.2026 · 06:45–15:30 · Pause 30 min · Fahrzeit 45 min · Montage');
  });
  it('keeps already formatted values and user notes intact, tolerating malformed JSON', () => {
    for (const value of ['07:00','Urlaub am 02.11.2026','{invalid','{"other":42}']) expect(formatStoredAuditValue('Eintrag',value)).toBe(value);
    const note='{"work_date":"2026-11-02","absence_type":"urlaub"}';
    expect(formatStoredAuditValue('note',note)).toBe(note);
    expect(formatStoredAuditValue('Eintrag',null)).toBe('—');
  });
  it("labels audit fields", () => {
    expect(auditFieldLabel("project_id")).toBe("Projekt");
    expect(auditFieldLabel("unknown")).toBe("unknown");
  });

  it("formats audit values", () => {
    expect(displayValue("project_id", "p1")).toBe("Projekt p1");
    expect(displayValue("start_min", 420)).toBe("07:00");
    expect(displayValue("travel_minutes", 45)).toBe("45 min");
    expect(displayValue("bad_weather", true)).toBe("Ja");
  });

  it("builds create audit rows", () => {
    const rows = buildCreateAuditRows(
      [{ id: "entry-1", employee_id: "emp-1" }],
      { actor: "actor-1", asUuidOrNull, summary: () => "summary" }
    );

    expect(rows).toEqual([
      expect.objectContaining({
        entry_id: "entry-1",
        employee_id: "emp-1",
        changed_by: "actor-1",
        change_type: "create",
        field_name: "Eintrag",
        new_value: "summary",
      }),
    ]);
  });

  it("builds update audit rows only for changed fields", () => {
    const rows = buildUpdateAuditRows(
      { id: "entry-1", employee_id: "emp-1", start_min: 420, end_min: 960 },
      { start_min: 420, end_min: 990 },
      { actor: "actor-1", asUuidOrNull, displayValue }
    );

    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      field_name: "end_min",
      old_value: "16:00",
      new_value: "16:30",
      change_type: "update",
    });
  });

  it("builds delete audit rows", () => {
    const rows = buildDeleteAuditRows(
      { id: "entry-1", employee_id: "emp-1" },
      { actor: "actor-1", asUuidOrNull, summary: () => "deleted entry" }
    );

    expect(rows).toEqual([
      expect.objectContaining({
        entry_id: "entry-1",
        employee_id: "emp-1",
        change_type: "delete",
        old_value: "deleted entry",
        new_value: null,
      }),
    ]);
  });
});
