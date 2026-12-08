import { describe, expect, it } from "vitest";
import {
  calcBuakSollHoursForMonth,
  calcBuakSollHoursForYear,
  getBuakWeekType,
  getBuakCalendarDay,
  isEmployeeBuakFreeDay,
  calcEmployeeSollHoursForRange,
  getAustrianHolidays,
  getBuakSollHoursForDay,
  getBuakWeekLabel,
  getEmployeeSollHoursForDay,
  getEmployeeWorkDay,
  getHolidayName,
  normalizeWorkTimeSettings,
} from "./time.js";

describe("BUAK time model", () => {
  it("counts only calendar-year days in the 2026 annual total", () => {
    expect(calcBuakSollHoursForYear(2026)).toBe(2031);
    expect(calcBuakSollHoursForYear(2026)).toBe(calcEmployeeSollHoursForRange({ work_time_model: "buak" }, "2026-01-01", "2026-12-31"));
    expect(calcBuakSollHoursForYear(2028)).toBe(0);
  });
  it("matches all 52 official 2027 weeks including holiday-related exceptions", () => {
    const shortWeeks = new Set([1,2,4,6,8,10,12,14,16,18,21,23,25,27,29,31,33,35,37,39,41,43,45,47,48,50]);
    for (let week = 1; week <= 52; week++) {
      const friday = new Date(Date.UTC(2027, 0, 8 + (week - 1) * 7)).toISOString().slice(0, 10);
      expect(getBuakWeekType(friday)).toBe(shortWeeks.has(week) ? "kurz" : "lang");
      expect(getEmployeeWorkDay({ work_time_model: "buak" }, friday).requiredMinutes).toBe(shortWeeks.has(week) ? 0 : 360);
    }
  });

  it("handles the ISO year boundary and calendar-year totals", () => {
    expect(getBuakWeekLabel("2027-01-01")).toBe("KW 53 - Lange Woche");
    expect(getBuakSollHoursForDay("2027-01-01")).toBe(6);
    expect(getBuakSollHoursForDay("2027-01-02")).toBe(0);
    expect(getBuakSollHoursForDay("2027-01-04")).toBe(9);
    const months = Array.from({ length: 12 }, (_, i) => calcBuakSollHoursForMonth(`2027-${String(i + 1).padStart(2, "0")}`));
    expect(months).toEqual([156,156,183,171,165,174,171,174,174,156,174,180]);
    expect(calcBuakSollHoursForYear(2027)).toBe(2034);
    expect(getHolidayName("2027-03-29")).toBe("Ostermontag");
    expect(getHolidayName("2027-05-06")).toBe("Christi Himmelfahrt");
    expect(getHolidayName("2027-05-17")).toBe("Pfingstmontag");
    expect(getHolidayName("2027-05-27")).toBe("Fronleichnam");
  });
  it("calculates short weeks with Monday to Thursday and no Friday hours", () => {
    expect(getBuakWeekLabel("2026-01-19")).toBe("KW 4 - Kurze Woche");
    expect(getBuakSollHoursForDay("2026-01-19")).toBe(9);
    expect(getBuakSollHoursForDay("2026-01-22")).toBe(9);
    expect(getBuakSollHoursForDay("2026-01-23")).toBe(0);
  });

  it("moves 9 hours from the free Monday to the replacement Friday in both 2026 calendar exceptions", () => {
    const employee = { work_time_model: "buak" };
    for (const [monday, friday] of [["2026-01-05", "2026-01-09"], ["2026-12-07", "2026-12-11"]]) {
      expect(getBuakSollHoursForDay(monday)).toBe(0);
      expect(getBuakSollHoursForDay(friday)).toBe(9);
      expect(getBuakCalendarDay(monday)).toMatchObject({ isFree: true, pairedDate: friday });
      expect(getBuakCalendarDay(friday)).toMatchObject({ isFree: false, isReplacementDay: true, pairedDate: monday });
      expect(calcEmployeeSollHoursForRange(employee, monday, friday)).toBe(36);
      expect(getEmployeeWorkDay(employee, monday).requiredMinutes).toBe(0);
      expect(getEmployeeWorkDay(employee, friday).requiredMinutes).toBe(540);
    }
    expect(getBuakSollHoursForDay("2026-12-08")).toBe(9);
    expect(getHolidayName("2026-12-08")).toBeTruthy();
    expect(getHolidayName("2026-12-07")).toBeFalsy();
    expect(calcBuakSollHoursForMonth("2026-12")).toBe(177);
  });

  it("limits BUAK free days to employed BUAK staff, known weekdays and non-holidays", () => {
    const employee = { work_time_model: "buak", employment_periods: [{ from: "2026-01-01", to: "2026-12-31" }] };
    expect(isEmployeeBuakFreeDay(employee, "2026-12-07")).toBe(true);
    expect(isEmployeeBuakFreeDay(employee, "2026-12-04")).toBe(true);
    for (const date of ["2026-12-06", "2026-12-08", "2026-12-11", "2028-12-04"]) {
      expect(isEmployeeBuakFreeDay(employee, date)).toBe(false);
    }
    expect(isEmployeeBuakFreeDay({ ...employee, employment_periods: [{ from: "2026-01-01", to: "2026-11-05" }] }, "2026-12-07")).toBe(false);
    for (const model of ["verwaltung", "individuell"]) {
      const office = { work_time_model: model };
      expect(isEmployeeBuakFreeDay(office, "2026-12-07")).toBe(false);
      expect(getEmployeeSollHoursForDay(office, "2026-12-07")).toBe(getEmployeeSollHoursForDay(office, "2026-11-30"));
    }
  });

  it("calculates long weeks with a six hour Friday", () => {
    expect(getBuakWeekLabel("2026-01-12")).toBe("KW 3 - Lange Woche");
    expect(getBuakSollHoursForDay("2026-01-12")).toBe(9);
    expect(getBuakSollHoursForDay("2026-01-16")).toBe(6);
  });
});

describe("Austrian holidays", () => {
  it("returns fixed and movable Austrian holidays", () => {
    expect(getHolidayName("2026-01-06")).toBe("Heilige Drei K\u00f6nige");
    expect(getHolidayName("2026-05-25")).toBe("Pfingstmontag");
    expect(getHolidayName("2026-12-08")).toBe("Mari\u00e4 Empf\u00e4ngnis");
  });

  it("builds the holiday map for a year", () => {
    const holidays = getAustrianHolidays(2026);
    expect(holidays["2026-04-06"]).toBe("Ostermontag");
    expect(holidays["2026-06-04"]).toBe("Fronleichnam");
  });
});

describe("employee work time models", () => {
  const officeEmployee = { role: "verwaltung" };

  it("keeps earlier hours after a dated increase, including paid holidays", () => {
    const week = (end) => Object.fromEntries(Array.from({ length: 7 }, (_, index) => [index + 1,
      { active: index < 5, start: "08:00", end, breakMinutes: 0 }]));
    const settings = { days: week("14:00"), effectiveFrom: "2026-04-01",
      history: [{ from: "2025-07-01", to: "2026-03-31", days: week("09:36") }] };
    const employee = { role: "buchhaltung", employment_periods: [{ from: "2025-07-01", to: null }],
      work_time_settings: normalizeWorkTimeSettings(settings) };
    expect(getEmployeeSollHoursForDay(employee, "2025-06-30")).toBe(0);
    expect(getEmployeeSollHoursForDay(employee, "2025-07-01")).toBe(1.6);
    expect(getEmployeeSollHoursForDay(employee, "2026-03-31")).toBe(1.6);
    expect(getEmployeeSollHoursForDay(employee, "2026-04-01")).toBe(6);
    expect(calcEmployeeSollHoursForRange(employee, "2026-03-30", "2026-04-03")).toBe(21.2);
    expect(calcEmployeeSollHoursForRange(employee, "2026-04-06", "2026-04-10", true)).toBe(30);
    expect(calcEmployeeSollHoursForRange(employee, "2026-04-06", "2026-04-10", false)).toBe(24);
    const edited = normalizeWorkTimeSettings(employee.work_time_settings);
    edited.days[1].end = "15:00";
    edited.history[0].days[1].end = "10:00";
    expect(settings.history[0].days[1].end).toBe("09:36");
    expect(employee.work_time_settings.history[0].days[1].end).toBe("09:36");
    expect(edited.effectiveFrom).toBe("2026-04-01");
    expect(getEmployeeSollHoursForDay(employee, "2026-03-30")).toBe(1.6);
  });

  it("uses the default office model for Verwaltung employees", () => {
    expect(getEmployeeSollHoursForDay(officeEmployee, "2026-01-05")).toBe(8);
    expect(getEmployeeSollHoursForDay(officeEmployee, "2026-01-09")).toBe(4);
    expect(getEmployeeSollHoursForDay(officeEmployee, "2026-01-10")).toBe(0);
  });

  it("uses custom individual work time settings", () => {
    const employee = {
      work_time_model: "individuell",
      work_time_settings: {
        days: {
          1: { active: true, start: "08:00", end: "12:00", breakMinutes: 0 },
          2: { active: true, start: "08:00", end: "17:00", breakMinutes: 60 },
          3: { active: false, start: "", end: "", breakMinutes: 0 },
        },
      },
    };

    expect(getEmployeeWorkDay(employee, "2026-01-05")).toMatchObject({
      model: "individuell",
      active: true,
      requiredMinutes: 240,
      requiredHours: 4,
    });
    expect(getEmployeeSollHoursForDay(employee, "2026-01-06")).toBe(8);
    expect(getEmployeeSollHoursForDay(employee, "2026-01-07")).toBe(0);
  });

  it("calculates ranges with or without paid holidays", () => {
    expect(calcEmployeeSollHoursForRange(officeEmployee, "2026-01-05", "2026-01-09", true)).toBe(36);
    expect(calcEmployeeSollHoursForRange(officeEmployee, "2026-01-05", "2026-01-09", false)).toBe(28);
  });
});
