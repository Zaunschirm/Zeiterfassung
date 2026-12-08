import { describe, expect, it } from "vitest";
import {
  calculateZaBalanceForEmployee,
  calculateZaBalanceDelta,
  calculateZaDailyChange,
  getEntryWorkHoursForZa,
  parseHoursValue,
  shouldCountZaAdjustment,
} from "./overtime.js";

const buakEmployee = { role: "mitarbeiter", work_time_model: "buak" };

describe("overtime / ZA helpers", () => {
  it("keeps BUAK free neutral and requires 9 hours on the replacement Friday", () => {
    const result = calculateZaBalanceForEmployee({
      employee: buakEmployee, from: "2026-12-07", to: "2026-12-11",
      entries: [
        { work_date: "2026-12-07", absence_type: "buak_frei", start_min: 0, end_min: 0, za_hours: 0 },
        ...["2026-12-09", "2026-12-10", "2026-12-11"].map(work_date => ({ work_date, start_min: 405, end_min: 975, break_min: 30 })),
      ],
    });
    expect(result).toMatchObject({ worked: 27, soll: 36, usedZa: 0, generated: 0, missingDays: [] });
    expect(result.days[0]).toMatchObject({ soll: 0, generated: 0, entryStatus: "not_required" });
    expect(result.days[4]).toMatchObject({ soll: 9, worked: 9, generated: 0 });
    expect(calculateZaDailyChange({ employee: buakEmployee, date: "2026-12-07" })).toMatchObject({ soll: 0, generated: 0, isMissingEntry: false });
    expect(calculateZaDailyChange({ employee: buakEmployee, date: "2026-12-11" })).toMatchObject({ soll: 9, generated: -9, isMissingEntry: true });
  });
  it("uses the 2027 calendar for ZA without double deduction", () => {
    const day = { worked: 0, usedZa: 6, hasZa: true, hasPaidAbsence: false };
    expect(calculateZaDailyChange({ day, employee: buakEmployee, date: "2027-01-22" })).toMatchObject({ soll: 6, usedZa: 6, generated: -6 });
    expect(calculateZaDailyChange({ day: { worked: 0, usedZa: 0 }, employee: buakEmployee, date: "2027-01-15" })).toMatchObject({ soll: 0, generated: 0 });
  });
  it("parses hour values from common inputs", () => {
    expect(parseHoursValue("1,5 h")).toBe(1.5);
    expect(parseHoursValue("-2.25")).toBe(-2.25);
    expect(parseHoursValue(null)).toBe(0);
  });

  it("calculates the centrally rounded change between two ZA balances", () => {
    expect(calculateZaBalanceDelta("38,25", 17)).toBe(-21.25);
    expect(calculateZaBalanceDelta(50.75, 51.5)).toBe(0.75);
  });

  it("calculates worked hours including travel for normal rows only", () => {
    expect(getEntryWorkHoursForZa({ start_min: 420, end_min: 960, break_min: 30, travel_minutes: 60 })).toBe(9.5);
    expect(getEntryWorkHoursForZa({ start_min: 420, end_min: 960, break_min: 30, note: "[Zeitausgleich]", za_hours: 8 })).toBe(0);
    expect(getEntryWorkHoursForZa({ start_min: 420, end_min: 960, break_min: 30, note: "[Urlaub]" })).toBe(0);
    expect(getEntryWorkHoursForZa({ start_min: 420, end_min: 960, break_min: 30, note: "[Schule]" })).toBe(0);
  });

  it("does not double-subtract a full ZA day", () => {
    const day = { worked: 0, usedZa: 9, hasZa: true, hasPaidAbsence: false };
    expect(calculateZaDailyChange({ day, employee: buakEmployee, date: "2026-01-07" })).toMatchObject({
      soll: 9,
      usedZa: 9,
      generated: -9,
    });
  });

  it("does not double-subtract ZA on a mixed work and ZA day", () => {
    const result = calculateZaBalanceForEmployee({
      employee: buakEmployee,
      from: "2026-01-07",
      to: "2026-01-07",
      entries: [
        { work_date: "2026-01-07", start_min: 420, end_min: 660, break_min: 0 },
        { work_date: "2026-01-07", note: "[Zeitausgleich]", za_hours: 5 },
      ],
    });

    expect(result).toMatchObject({ worked: 4, soll: 9, usedZa: 5, generated: -5, balance: -5 });
  });

  it("uses the daily target as fallback when a ZA row has no hours", () => {
    const result = calculateZaBalanceForEmployee({
      employee: buakEmployee,
      from: "2026-01-07",
      to: "2026-01-07",
      entries: [{ work_date: "2026-01-07", note: "[Zeitausgleich]" }],
    });

    expect(result).toMatchObject({ usedZa: 9, generated: -9, balance: -9 });
  });

  it("keeps vacation and sick days neutral for the ZA balance", () => {
    const day = { worked: 0, usedZa: 0, hasZa: false, hasPaidAbsence: true };
    expect(calculateZaDailyChange({ day, employee: buakEmployee, date: "2026-01-07" }).generated).toBe(0);
  });

  it("keeps school days neutral without paid absence or missing day", () => {
    const result = calculateZaBalanceForEmployee({
      employee: buakEmployee,
      from: "2026-01-07",
      to: "2026-01-07",
      entries: [{ work_date: "2026-01-07", note: "[Schule] Berufsschule", absence_type: "schule" }],
    });

    expect(result).toMatchObject({
      worked: 0,
      soll: 9,
      usedZa: 0,
      generated: 0,
      balance: 0,
      missingDays: [],
      missingSoll: 0,
    });
    expect(result.days[0]).toMatchObject({ entryStatus: "neutral_absence", isMissingEntry: false });
  });

  it("keeps Austrian holidays neutral in every ZA account", () => {
    expect(calculateZaDailyChange({
      employee: buakEmployee,
      date: "2026-01-01",
    }).generated).toBe(0);
  });

  it("marks an empty required workday as missing without changing the established ZA formula", () => {
    const result = calculateZaBalanceForEmployee({
      employee: buakEmployee,
      from: "2026-01-07",
      to: "2026-01-07",
      entries: [],
    });

    expect(result).toMatchObject({
      generated: -9,
      balance: -9,
      missingDays: ["2026-01-07"],
      missingSoll: 9,
    });
    expect(result.days[0]).toMatchObject({ entryStatus: "missing", isMissingEntry: true });
  });

  it("does not flag holidays, free days or recorded absences as missing", () => {
    const holiday = calculateZaBalanceForEmployee({
      employee: buakEmployee,
      from: "2026-01-01",
      to: "2026-01-01",
    });
    const weekend = calculateZaBalanceForEmployee({
      employee: buakEmployee,
      from: "2026-01-03",
      to: "2026-01-04",
    });
    const vacation = calculateZaBalanceForEmployee({
      employee: buakEmployee,
      from: "2026-01-07",
      to: "2026-01-07",
      entries: [{ work_date: "2026-01-07", note: "[Urlaub]" }],
    });

    expect(holiday.missingDays).toEqual([]);
    expect(weekend.missingDays).toEqual([]);
    expect(vacation.missingDays).toEqual([]);
  });

  it("keeps real vacation and sick entries neutral across a range", () => {
    const result = calculateZaBalanceForEmployee({
      employee: buakEmployee,
      from: "2026-01-07",
      to: "2026-01-08",
      entries: [
        { work_date: "2026-01-07", note: "[Urlaub]" },
        { work_date: "2026-01-08", note: "[Krank]" },
      ],
    });

    expect(result).toMatchObject({ generated: 0, balance: 0 });
  });

  it("calculates balances from entries and corrections", () => {
    const result = calculateZaBalanceForEmployee({
      employee: buakEmployee,
      from: "2026-01-07",
      to: "2026-01-08",
      entries: [
        { work_date: "2026-01-07", start_min: 405, end_min: 990, break_min: 30, travel_minutes: 0 },
        { work_date: "2026-01-08", note: "[Zeitausgleich]", za_hours: 9 },
      ],
      adjustments: [{ adjustment_date: "2026-01-08", hours: 1.5 }],
    });

    expect(result).toMatchObject({
      worked: 9.25,
      soll: 18,
      usedZa: 9,
      generated: -8.75,
      corrections: 1.5,
      balance: -7.25,
    });
    expect(result.days[1]).toMatchObject({ corrections: 1.5 });
  });

  it("filters corrections and assigns them to the correct side of a month change", () => {
    const result = calculateZaBalanceForEmployee({
      employee: buakEmployee,
      from: "2026-01-30",
      to: "2026-02-02",
      adjustments: [
        { adjustment_date: "2026-01-29", hours: 99 },
        { adjustment_date: "2026-01-31", hours: 2 },
        { adjustment_date: "2026-02-01", hours: -0.5 },
        { adjustment_date: "2026-02-03", hours: 99 },
      ],
    });

    expect(result.corrections).toBe(1.5);
    expect(result.days.map((day) => [day.date, day.corrections])).toEqual([
      ["2026-01-30", 0],
      ["2026-01-31", 2],
      ["2026-02-01", -0.5],
      ["2026-02-02", 0],
    ]);
  });

  it("uses only the official ZA start value and ignores delayed legacy start corrections", () => {
    const employee = { ...buakEmployee, za_start_date: "2026-06-01" };
    const official = {
      adjustment_date: "2026-06-01",
      hours: 38.25,
      note: "Startwert ZA Tagesende 31.05.2026 lt. Mai-Lohnzettel",
    };
    const duplicate = {
      id: 22,
      adjustment_date: "2026-06-02",
      hours: 24.5,
      note: "Startwert aktueller ZA-Stand",
    };
    const realCorrection = {
      adjustment_date: "2026-06-03",
      hours: 1,
      note: "Manuelle Korrektur",
    };

    expect(shouldCountZaAdjustment(official, employee)).toBe(true);
    expect(shouldCountZaAdjustment(duplicate, employee)).toBe(false);
    expect(shouldCountZaAdjustment(realCorrection, employee)).toBe(true);

    const result = calculateZaBalanceForEmployee({
      employee,
      from: "2026-06-01",
      to: "2026-06-03",
      adjustments: [official, duplicate, realCorrection],
    });

    expect(result.corrections).toBe(39.25);
  });

  it("counts real corrections independently of their notes, including on the start date", () => {
    const employee = { ...buakEmployee, za_start_date: "2026-06-01" };
    for (const note of ["Abgleich Oktober laut Lohnzettel", "Korrektur Mai 2027", "Korrektur 31.05.2027", "Startwert neuer Mitarbeiter", "", "Abgleich 01.06.2027"]) {
      for (const adjustment_date of ["2026-06-01", "2026-10-31", "2027-05-31"]) {
        const adjustment = { id: 100, adjustment_date, hours: 5, note };
        expect(shouldCountZaAdjustment(adjustment, employee)).toBe(true);
        expect(calculateZaBalanceForEmployee({ employee, from: adjustment_date, to: adjustment_date, adjustments: [adjustment] }).corrections).toBe(5);
      }
    }
    expect(shouldCountZaAdjustment({ adjustment_date: "2026-05-31", hours: 5 }, employee)).toBe(false);
    expect(shouldCountZaAdjustment({ id: 22, adjustment_date: "2026-06-02", note: "edited" }, employee)).toBe(false);
    expect(shouldCountZaAdjustment({ id: 100, adjustment_date: "2026-06-02", note: "Startwert aktueller ZA-Stand" }, employee)).toBe(true);
  });
});
