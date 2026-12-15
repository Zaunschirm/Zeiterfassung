import { isAbsenceEntry } from "./timeEntryAbsences";

// Baustellenzeiten werden unabhängig von der Teilnahme an der Lohnverrechnung erfasst.
export function buildSiteBilling(entries) {
  const sites = new Map();
  const people = new Set();
  const details = new Map();
  for (const entry of entries) {
    if (isAbsenceEntry(entry) || entry.bad_weather === true || entry.bad_weather === "true") continue;
    const start = Number(entry.start_min ?? entry.from_min ?? 0);
    const end = Number(entry.end_min ?? entry.to_min ?? 0);
    const work = Math.max(end - start - Number(entry.break_min || 0), 0);
    const travel = Number(entry.travel_minutes ?? entry.travel_min ?? 0) || 0;
    const km = Number.parseFloat(String(entry.private_pkw_km ?? "").replace(",", ".")) || 0;
    if (!work && !travel && !km) continue;

    const id = String(entry.project_id ?? `name:${entry.project_name || ""}`);
    const date = String(entry.work_date || "").slice(0, 10);
    const person = String(entry.employee_id ?? entry.employee_name ?? "").trim();
    if (!sites.has(id)) {
      sites.set(id, {
        id: entry.project_id, name: entry.project_name || "Ohne Projekt",
        work: 0, travel: 0, km: 0, entries: 0, people: new Set(), days: new Map(),
      });
    }
    const site = sites.get(id);
    site.entries++;
    site.work += work;
    site.travel += travel;
    site.km += km;
    if (work > 0) {
      if (person) {
        site.people.add(person);
        people.add(person);
      }
      if (date) {
        if (!site.days.has(date)) site.days.set(date, { people: new Set(), work: 0 });
        const day = site.days.get(date);
        day.work += work;
        if (person) day.people.add(person);
      }
    }

    const key = JSON.stringify([id, date, person]);
    if (!details.has(key)) details.set(key, { ...entry, _mins: 0, _travel: 0 });
    const detail = details.get(key);
    detail._mins += work + travel;
    detail._travel += travel;
  }
  return {
    sites: [...sites.values()].sort((a, b) => a.name.localeCompare(b.name, "de")),
    rows: [...details.values()].sort((a, b) =>
      (a.employee_name || "").localeCompare(b.employee_name || "", "de") ||
      String(a.work_date).localeCompare(String(b.work_date))),
    people,
  };
}
