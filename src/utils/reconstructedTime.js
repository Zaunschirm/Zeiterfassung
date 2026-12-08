import { payrollMonthlyAbsences } from "./payrollMonthlyAbsences.js";
import { isBuakFreeEntry } from "./timeEntryAbsences.js";

export const RECONSTRUCTED_TIME_PREFIX = "[Rechnerischer Nachtrag]";

export function isReconstructedTimeEntry(entry) {
  return String(entry?.note || "").startsWith(RECONSTRUCTED_TIME_PREFIX);
}

// Reconstructed contract hours do not establish an actual trip or allowance.
export function countsAsDietDay(entry) {
  return !isReconstructedTimeEntry(entry) && !isBuakFreeEntry(entry);
}
export function buildReconstructionWarnings({ entries = [], employees = [], from, to }) {
  const employeeMap = new Map(employees.map(e => [String(e.id), e]));
  const groups = new Map();
  for (const entry of entries) {
    const employee = employeeMap.get(String(entry.employee_id));
    const date = String(entry.work_date || "");
    if (!employee || !isReconstructedTimeEntry(entry) || !date || date < from || date > to) continue;
    const month = date.slice(0, 7), key = `${employee.id}|${month}`;
    if (!groups.has(key)) groups.set(key, { employee, month, dates: new Set() });
    groups.get(key).dates.add(date);
  }
  const warnings = [...groups.values()].map(({ employee, month, dates }) => ({
    type: "Rechnerischer Nachtrag", employee: employee.name || employee.code, date: month,
    text: `${dates.size} Tage nachträglich rechnerisch verteilt. Tatsächliche Arbeitszeiten und Pausen sind nicht durch zeitnahe Aufzeichnungen belegt; tägliche Anwesenheit bleibt ungeprüft.`,
  }));
  for (const employee of employees) {
    for (const record of payrollMonthlyAbsences(employee, from, to)) {
      warnings.push({
        type: "Urlaubsdaten offen", employee: employee.name || employee.code, date: record.month,
        text: `${record.vacation_hours.toLocaleString("de-AT")} h Urlaub laut Lohnzettel, aber ohne Tagesdaten. Überschneidungen mit Arbeitszeiten und die Anzahl der Urlaubstage sind nicht prüfbar.`,
      });
    }
  }
  return warnings;
}
