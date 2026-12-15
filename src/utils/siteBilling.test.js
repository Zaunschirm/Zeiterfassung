import { describe, expect, it } from "vitest";
import { buildSiteBilling } from "./siteBilling";

const row = {
  project_id: 1, project_name: "Dach", employee_id: 23, employee_name: "Leiharbeiter",
  include_in_payroll_export: false, work_date: "2026-12-10", start_min: 420, end_min: 540,
};

describe("Baustelleneinsatz", () => {
  it("trennt Baustellen, zählt jede Person je Tag und Zeitraum einmal und trennt Fahrzeiten", () => {
    const { sites, rows, people } = buildSiteBilling([
      { ...row, break_min: 15, travel_minutes: 30, private_pkw_km: "2,5" },
      { ...row, start_min: 540, end_min: 600, private_pkw_km: 3 },
      { ...row, employee_id: 24 },
      { ...row, employee_id: 5, include_in_payroll_export: true },
      { ...row, project_id: 2, start_min: 600, end_min: 720 },
      { ...row, work_date: "2026-12-11" },
    ]);
    expect(people.size).toBe(3);
    expect(sites[0]).toMatchObject({ work: 525, travel: 30, km: 5.5 });
    expect(sites[0].people.size).toBe(3);
    expect(sites[0].days.get(row.work_date).people.size).toBe(3);
    expect(sites[0].days.get(row.work_date).work).toBe(405);
    expect(sites[0].days.get("2026-12-11").people.size).toBe(1);
    expect(sites[1].work).toBe(120);
    expect(rows).toHaveLength(5);
    expect(rows[0]).toMatchObject({ _mins: 195, _travel: 30 });
  });

  it("lässt Abwesenheiten aus und zählt reine Fahrzeit nicht als Anwesenheit", () => {
    const { sites, people } = buildSiteBilling([
      { ...row, absence_type: "urlaub" }, { ...row, absence_type: "za" },
      { ...row, bad_weather: true }, { ...row, end_min: 420, travel_minutes: 45 },
    ]);
    expect(people.size).toBe(0);
    expect(sites[0].days.size).toBe(0);
    expect(sites[0]).toMatchObject({ work: 0, travel: 45 });
  });
});
