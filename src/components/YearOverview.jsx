import { payrollMonthlyAbsences, payrollVacationHours, payrollVacationLabel } from "../utils/payrollMonthlyAbsences";
import { formatEmploymentPeriods, isEmployedOn } from "../utils/employment";
import React, { useEffect, useMemo, useState } from "react";
import { isReconstructedTimeEntry, buildReconstructionWarnings } from "../utils/reconstructedTime";
import { supabase } from "../lib/supabase";
import { getSession } from "../lib/session";
import { filterVisibleEmployeesForRole } from "../utils/employeeVisibility";
import {
  calcBuakSollHoursForYear,
  calcBuakSollHoursForMonth,
  getHolidayName,
  getBuakSollHoursForDay,
  getEmployeeSollHoursForDay,
  calcEmployeeSollHoursForRange,
} from "../utils/time";
import {
  isSchoolEntry,
  isSpecialLeaveEntry,
  isSickEntry,
  isTimeCompEntry,
  isVacationEntry,
} from "../utils/timeEntryAbsences";
import { collectSupabaseRows } from "../utils/pagination";
import { absenceDateRanges, payrollAbsenceCell } from "../utils/absenceDateRanges";

async function loadPdfLibs() {
  const [{ jsPDF }, autoTableModule] = await Promise.all([
    import("jspdf"),
    import("jspdf-autotable"),
  ]);

  return { jsPDF, autoTable: autoTableModule.default };
}

// ---- Helpers ----
const h2 = (m) => Math.round((m / 60) * 100) / 100;
const isPayrollExportEmployee = (employee) => employee?.include_in_payroll_export !== false;

const parsePrivatePkwKm = (value) => {
  const normalized = String(value ?? "")
    .replace(",", ".")
    .replace(/[^0-9.]/g, "");
  const parsed = Number.parseFloat(normalized);
  if (!Number.isFinite(parsed) || parsed < 0) return 0;
  return Math.round(parsed * 10) / 10;
};

const parseZaHours = (value) => {
  const normalized = String(value ?? "")
    .replace(",", ".")
    .replace(/[^0-9.-]/g, "");
  const parsed = Number.parseFloat(normalized);
  if (!Number.isFinite(parsed) || parsed < 0) return 0;
  return Math.round(parsed * 100) / 100;
};

function splitMinutes(r) {
  let work = r.work_minutes;
  let travel = r.travel_minutes ?? r.travel_min ?? r.travel ?? 0;

  if (work == null) {
    const start = r.start_min ?? r.from_min ?? 0;
    const end = r.end_min ?? r.to_min ?? 0;
    const pause = r.break_min ?? 0;
    work = Math.max(end - start - pause, 0);
  }

  const total =
    r.total_minutes != null ? r.total_minutes : work + (travel || 0);

  return { work, travel, total };
}

function isBadWeatherRow(r) {
  return r?.bad_weather === true || r?.bad_weather === "true";
}

function rowWorkMinutes(r) {
  const start = r.start_min ?? r.from_min ?? 0;
  const end = r.end_min ?? r.to_min ?? 0;
  const pause = r.break_min ?? 0;
  return Math.max(end - start - pause, 0);
}

function getProjectAddress(r, projects = []) {
  const prj = projects.find((p) => String(p.id) === String(r.project_id));
  return r.project_address || r.address || r.project_address_text || prj?.address || prj?.adresse || prj?.site_address || "—";
}

function getMonthRange(ym) {
  if (!ym || !/^\d{4}-\d{2}$/.test(ym)) return null;
  const [y, m] = ym.split("-").map((x) => parseInt(x, 10));
  const lastDay = new Date(y, m, 0).getDate();
  return {
    year: y,
    month: m,
    from: `${y}-${ym.slice(5)}-01`,
    to: `${y}-${ym.slice(5)}-${String(lastDay).padStart(2, "0")}`,
  };
}

function compareMonthStrings(a, b) {
  if (!a || !b) return 0;
  return a.localeCompare(b);
}

function getMonthListBetween(fromYm, toYm) {
  if (!fromYm || !toYm) return [];

  const [fromY, fromM] = fromYm.split("-").map(Number);
  const [toY, toM] = toYm.split("-").map(Number);

  const out = [];
  let y = fromY;
  let m = fromM;

  while (y < toY || (y === toY && m <= toM)) {
    out.push(`${y}-${String(m).padStart(2, "0")}`);
    m += 1;
    if (m > 12) {
      m = 1;
      y += 1;
    }
  }

  return out;
}

function calcBuakSollForMonthList(monthList) {
  return (monthList || []).reduce(
    (sum, ym) => sum + (calcBuakSollHoursForMonth(ym) || 0),
    0
  );
}

function uniq(arr) {
  return Array.from(new Set(arr));
}

function isVacationRow(r) {
  return isVacationEntry(r);
}

function isSpecialLeaveRow(r) {
  return isSpecialLeaveEntry(r);
}

function isSickRow(r) {
  return isSickEntry(r);
}

function isTimeCompRow(r) {
  return isTimeCompEntry(r);
}

function isAbsenceRow(r) {
  return isVacationRow(r) || isSpecialLeaveRow(r) || isSickRow(r) || isTimeCompRow(r) || isSchoolEntry(r);
}

function formatDateAT(value) {
  if (!value) return "";
  const parts = String(value).split("-");
  if (parts.length !== 3) return String(value);
  return `${parts[2]}.${parts[1]}.${parts[0]}`;
}

function eachDateBetween(from, to) {
  const out = [];
  if (!from || !to) return out;
  const start = new Date(`${from}T12:00:00`);
  const end = new Date(`${to}T12:00:00`);
  if (isNaN(start.getTime()) || isNaN(end.getTime())) return out;
  const d = new Date(start);
  while (d <= end) {
    out.push(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`);
    d.setDate(d.getDate() + 1);
  }
  return out;
}

export function buildPayrollMonthlySummary(sourceRows, monthList, selectedEmployees = []) {
  const employeeMonthMap = new Map();
  const employeeById = new Map(selectedEmployees.map((employee) => [String(employee.id), employee]));
  const findEmployee = (item) => employeeById.get(String(item.employeeId)) || {};

  for (const ym of monthList || []) {
    for (const employeeInfo of selectedEmployees || []) {
      const employee = employeeInfo.name || employeeInfo.code || "—";
      const key = `${employeeInfo.id ?? employee}||${ym}`;
      if (!employeeMonthMap.has(key)) {
        employeeMonthMap.set(key, { key, employeeId: employeeInfo.id, employee, month: ym, totalMinutes: 0, recordedVacationMinutes: 0, workDays: new Set(), reconstructedDays: new Set(), entryDates: new Set(), vacationDates: [], specialLeaveDates: [], sickDates: [], timeCompDates: [], timeCompHours: 0, holidayRows: [], holidayExtraHours: 0 });
      }
    }

    for (const r of sourceRows || []) {
      const rowEmployeeId = String(r.employee_id ?? "");
      // A present ID is authoritative. Name fallback is only safe when unique.
      const nameMatches = selectedEmployees.filter((e) => (e.name || e.code || "—") === r.employee_name);
      const employeeInfo = rowEmployeeId ? employeeById.get(rowEmployeeId) : (nameMatches.length === 1 ? nameMatches[0] : null);
      if (selectedEmployees.length && !employeeInfo) continue;
      const employeeId = employeeInfo?.id ?? rowEmployeeId;
      const employee = employeeInfo?.name || employeeInfo?.code || r.employee_name || rowEmployeeId || "—";
      const date = r.work_date || "";
      if (!date || !String(date).startsWith(`${ym}-`)) continue;

      const key = `${employeeId || employee}||${ym}`;
      const current = employeeMonthMap.get(key) || { key, employeeId, employee, month: ym, totalMinutes: 0, recordedVacationMinutes: 0, workDays: new Set(), reconstructedDays: new Set(), entryDates: new Set(), vacationDates: [], specialLeaveDates: [], sickDates: [], timeCompDates: [], timeCompHours: 0, holidayRows: [], holidayExtraHours: 0 };

      const { total } = splitMinutes(r);
      current.totalMinutes += isTimeCompRow(r) ? 0 : total || 0;
      current.entryDates.add(date);

      if (isVacationRow(r)) { current.vacationDates.push(date); current.recordedVacationMinutes += total || 0; }
      else if (isSpecialLeaveRow(r)) current.specialLeaveDates.push(date);
      else if (isSickRow(r)) current.sickDates.push(date);
      else if (isTimeCompRow(r)) {
        current.timeCompDates.push(date);
        const empInfo = employeeInfo || {};
        current.timeCompHours += parseZaHours(r.za_hours) || (getEmployeeSollHoursForDay(empInfo, date) || 0);
      }
      else if ((total || 0) > 0) {
        current.workDays.add(date);
        if (isReconstructedTimeEntry(r)) current.reconstructedDays.add(date);
      }

      employeeMonthMap.set(key, current);
    }
  }

  for (const item of employeeMonthMap.values()) {
    const range = getMonthRange(item.month);
    if (!range) continue;
    eachDateBetween(range.from, range.to).forEach((date) => {
      const holidayName = getHolidayName(date);
      if (!holidayName) return;
      const empInfo = findEmployee(item);
      const sollHours = getEmployeeSollHoursForDay(empInfo, date) || 0;
      if (sollHours <= 0) return;
      const alreadyInWorkTime = item.entryDates.has(date);
      const extraHours = alreadyInWorkTime ? 0 : sollHours;
      item.holidayExtraHours += extraHours;
      item.holidayRows.push({ date, name: holidayName, sollHours, alreadyInWorkTime, extraHours });
    });
  }

  return Array.from(employeeMonthMap.values()).map((item) => {
    const totalHours = h2(item.totalMinutes);
    const range = getMonthRange(item.month);
    const empInfo = findEmployee(item);
    const sollHours = range ? calcEmployeeSollHoursForRange(empInfo, range.from, range.to, true) : 0;
    const timeCompHours = item.timeCompHours || 0;
    const monthlyAbsences = range ? payrollMonthlyAbsences(empInfo, range.from, range.to) : [];
    const monthlyVacationHours = payrollVacationHours(monthlyAbsences);
    // The payroll source is a month total, not extra hours on top of dated vacation.
    const vacationSupplement = Math.max(0, monthlyVacationHours - h2(item.recordedVacationMinutes || 0));
    const payrollHours = totalHours + (item.holidayExtraHours || 0) + timeCompHours + vacationSupplement;
    const overtime = payrollHours - sollHours - timeCompHours;
    return {
      key: item.key,
      employee: item.employee,
      employeeId: item.employeeId,
      month: item.month,
      totalHours,
      holidayExtraHours: item.holidayExtraHours || 0,
      payrollHours,
      monthlyAbsences,
      monthlyVacationHours,
      timeCompHours,
      workDays: item.workDays.size,
      reconstructedDays: item.reconstructedDays.size,
      sollHours,
      overtime,
      holidayRows: item.holidayRows || [],
      vacationDates: item.vacationDates,
      specialLeaveDates: item.specialLeaveDates.sort((a, b) => a.localeCompare(b)).map(formatDateAT),
      sickDates: item.sickDates,
      timeCompDates: item.timeCompDates.sort((a, b) => a.localeCompare(b)).map(formatDateAT),
    };
  }).sort((a, b) => a.employee.localeCompare(b.employee) || a.month.localeCompare(b.month));
}

function getRangeFromFilters(year, monthFilter, rangeFromMonth, rangeToMonth) {
  const fromRange = getMonthRange(rangeFromMonth);
  const toRange = getMonthRange(rangeToMonth);
  const singleMonth = getMonthRange(monthFilter);

  if (fromRange && toRange) {
    const isNormalOrder = compareMonthStrings(rangeFromMonth, rangeToMonth) <= 0;
    const useFrom = isNormalOrder ? fromRange : toRange;
    const useTo = isNormalOrder ? toRange : fromRange;
    const fromYm = isNormalOrder ? rangeFromMonth : rangeToMonth;
    const toYm = isNormalOrder ? rangeToMonth : rangeFromMonth;

    return {
      mode: "range",
      from: useFrom.from,
      to: useTo.to,
      label: `${fromYm} bis ${toYm}`,
      yearForBuak: null,
      monthList: getMonthListBetween(fromYm, toYm),
    };
  }

  if (singleMonth) {
    return {
      mode: "month",
      from: singleMonth.from,
      to: singleMonth.to,
      label: `Monat ${monthFilter}`,
      yearForBuak: singleMonth.year,
      monthList: [monthFilter],
    };
  }

  return {
    mode: "year",
    from: `${year}-01-01`,
    to: `${year}-12-31`,
    label: `Jahr ${year}`,
    yearForBuak: year,
    monthList: Array.from(
      { length: 12 },
      (_, i) => `${year}-${String(i + 1).padStart(2, "0")}`
    ),
  };
}

export default function YearOverview() {
  const session = getSession()?.user || null;
  const role = (session?.role || "mitarbeiter").toLowerCase();
  const isAdmin = role === "admin";
  const isManager = role === "admin" || role === "teamleiter";
  const isBuVwRole = (value) => {
    const normalized = String(value || "").trim().toLowerCase();
    return ["buchhaltung", "verwaltung", "bu/vw", "bu_vw", "buvw"].includes(normalized);
  };
  const filterEmployeesForCurrentUser = (list = []) => {
    const visibleWithoutTests = filterVisibleEmployeesForRole(list, role);
    if (isAdmin) return list;
    if (isBuVwRole(role)) {
      return visibleWithoutTests.filter((emp) =>
        (session?.id != null && String(emp.id) === String(session.id)) ||
        (session?.code && String(emp.code) === String(session.code))
      );
    }
    return visibleWithoutTests.filter((emp) => !isBuVwRole(emp?.role));
  };

  const now = new Date();
  const currentYear = now.getFullYear();
  const currentMonth = now.getMonth() + 1;
  const currentMonthStr = `${currentYear}-${String(currentMonth).padStart(
    2,
    "0"
  )}`;

  const [year, setYear] = useState(currentYear);
  const [monthFilter, setMonthFilter] = useState("");
  const [rangeFromMonth, setRangeFromMonth] = useState("");
  const [rangeToMonth, setRangeToMonth] = useState("");

  const [employees, setEmployees] = useState([]);
  const [projects, setProjects] = useState([]);
  const [selectedCodes, setSelectedCodes] = useState([]);
  const [selectedProjectId, setSelectedProjectId] = useState("");

  const [rows, setRows] = useState([]);
  const [absenceRows, setAbsenceRows] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const [showPdfDialog, setShowPdfDialog] = useState(false);
  const [pdfOptions, setPdfOptions] = useState({
    selectedEmployeeCodes: [],
    includeAbsences: true,
    includeProjects: true,
    includeSiteDailyReport: true,
    includeEmployees: true,
    includeEmployeeProjects: true,
    includeWorkHours: true,
    includeTotalHours: true,
    includeTravel: true,
    includeDays: true,
    includeBuak: true,
    includePayroll: true,
  });

  useEffect(() => {
    (async () => {
      try {
        const { data: e } = await supabase
          .from("employees")
          .select("id,code,name,role,active,disabled,created_at,updated_at,user_id,permissions,show_in_daily_check,work_time_model,work_time_settings,payroll_monthly_absences,za_start_date,employment_periods,include_in_za_account,vacation_entitlement_days,is_test_employee,include_in_payroll_export")
          .order("name");

        const visibleEmployees = filterEmployeesForCurrentUser(e || []);
        setEmployees(visibleEmployees);
        setSelectedCodes(visibleEmployees.map((x) => x.code));

        const { data: p } = await supabase
          .from("projects")
          .select("id, code, name, active")
          .order("name");

        setProjects((p || []).filter((x) => x?.active !== false));
      } catch (err) {
        console.error("Stammdaten Fehler:", err);
      }
    })();
  }, [role, session?.id, session?.code]);

  useEffect(() => {
    setPdfOptions((prev) => ({
      ...prev,
      selectedEmployeeCodes: [...selectedCodes],
    }));
  }, [selectedCodes]);

  useEffect(() => {
    loadData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    year,
    monthFilter,
    rangeFromMonth,
    rangeToMonth,
    selectedCodes,
    selectedProjectId,
    employees.length,
  ]);

  async function loadData() {
    setLoading(true);
    setError("");

    try {
      const range = getRangeFromFilters(
        year,
        monthFilter,
        rangeFromMonth,
        rangeToMonth
      );

      const ids = employees
        .filter((e) => selectedCodes.includes(e.code))
        .map((e) => e.id);

      if (!ids.length) {
        setAbsenceRows([]);
        setRows([]);
        setLoading(false);
        return;
      }

      const workQuery = () => {
        let query = supabase
          .from("v_time_entries_expanded")
          .select("*")
          .gte("work_date", range.from)
          .lte("work_date", range.to)
          .in("employee_id", ids);
        if (selectedProjectId) query = query.eq("project_id", selectedProjectId);
        return query
          .order("employee_name", { ascending: true })
          .order("work_date", { ascending: true })
          .order("id", { ascending: true });
      };
      const absenceQuery = () => supabase.from("time_entries")
        .select("employee_id,work_date,absence_type,note")
        .in("employee_id", ids)
        .gte("work_date", range.from)
        .lte("work_date", range.to)
        .or("absence_type.in.(urlaub,krank,krankenstand),note.ilike.*urlaub*,note.ilike.*krank*")
        .order("id");
      const [loadedRows, absences] = await Promise.all([
        collectSupabaseRows(workQuery),
        collectSupabaseRows(absenceQuery),
      ]);
      setRows(loadedRows);
      setAbsenceRows(absences);
    } catch (e) {
      console.error("YearOverview load error:", e);
      setAbsenceRows([]);
      setRows([]);
      setError(
        "Daten konnten nicht geladen werden. Bitte Konsole prüfen oder Filter anpassen."
      );
    } finally {
      setLoading(false);
    }
  }

  const activeRange = useMemo(
    () => getRangeFromFilters(year, monthFilter, rangeFromMonth, rangeToMonth),
    [year, monthFilter, rangeFromMonth, rangeToMonth]
  );

  const rangeLabel = useMemo(() => activeRange.label, [activeRange]);

  const absenceSummary = useMemo(() => {
    const byEmployee = new Map();
    for (const row of absenceRows) {
      const kind = isVacationRow(row) ? "urlaub" : isSickRow(row) ? "krank" : null;
      if (!kind || !row.work_date) continue;
      const id = String(row.employee_id);
      if (!byEmployee.has(id)) byEmployee.set(id, { urlaub: new Set(), krank: new Set() });
      byEmployee.get(id)[kind].add(row.work_date);
    }
    return employees.filter(employee => selectedCodes.includes(employee.code)).map(employee => {
      const days = byEmployee.get(String(employee.id));
      return { employee, monthlyAbsences: payrollMonthlyAbsences(employee, activeRange.from, activeRange.to), urlaub: [...(days?.urlaub || [])].sort(), krank: [...(days?.krank || [])].sort() };
    });
  }, [absenceRows, employees, selectedCodes, activeRange]);

  const byProject = useMemo(() => {
    const map = new Map();

    for (const r of rows) {
      const { work, travel, total } = splitMinutes(r);
      const name = r.project_name || r.project_code || r.project_id || "—";
      const code = r.project_code || "";
      const key = String(r.project_id || name);

      const e =
        map.get(key) || {
          id: r.project_id || key,
          name,
          code,
          work: 0,
          travel: 0,
          privatePkwKm: 0,
          zaHours: 0,
          total: 0,
          cnt: 0,
          _days: new Set(),
        };

      e.work += work;
      e.travel += travel;
      e.privatePkwKm += parsePrivatePkwKm(r.private_pkw_km);
      e.zaHours += isTimeCompRow(r) ? parseZaHours(r.za_hours) : 0;
      e.total += total;
      e.cnt += 1;
      if (r.work_date) e._days.add(r.work_date);

      map.set(key, e);
    }

    return Array.from(map.values())
      .map((e) => ({
        ...e,
        days: e._days ? e._days.size : 0,
      }))
      .sort((a, b) => (a.name || "").localeCompare(b.name || ""));
  }, [rows]);

  const byEmployee = useMemo(() => {
    const map = new Map();

    for (const r of rows) {
      const { work, travel, total } = splitMinutes(r);
      const key = String(r.employee_id ?? r.employee_name ?? "—");

      const e =
        map.get(key) || {
          name: r.employee_name || key,
          work: 0,
          travel: 0,
          privatePkwKm: 0,
          zaHours: 0,
          total: 0,
          cnt: 0,
          _days: new Set(),
        };

      e.work += work;
      e.travel += travel;
      e.privatePkwKm += parsePrivatePkwKm(r.private_pkw_km);
      e.zaHours += isTimeCompRow(r) ? parseZaHours(r.za_hours) : 0;
      e.total += total;
      e.cnt += 1;

      if (r.work_date) {
        e._days.add(r.work_date);
      }

      map.set(key, e);
    }

    return Array.from(map.values())
      .map((e) => ({
        ...e,
        days: e._days ? e._days.size : 0,
      }))
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [rows]);

  const byEmployeeProject = useMemo(() => {
    const map = new Map();

    for (const r of rows) {
      const { work, travel, total } = splitMinutes(r);
      const emp = r.employee_name || r.employee_id || "—";
      const prj = r.project_name || r.project_code || r.project_id || "—";
      const key = `${r.employee_id ?? emp}||${r.project_id ?? prj}`;

      const e =
        map.get(key) || {
          emp,
          prj,
          work: 0,
          travel: 0,
          privatePkwKm: 0,
          zaHours: 0,
          total: 0,
          cnt: 0,
          _days: new Set(),
        };

      e.work += work;
      e.travel += travel;
      e.privatePkwKm += parsePrivatePkwKm(r.private_pkw_km);
      e.zaHours += isTimeCompRow(r) ? parseZaHours(r.za_hours) : 0;
      e.total += total;
      e.cnt += 1;
      if (r.work_date) e._days.add(r.work_date);

      map.set(key, e);
    }

    return Array.from(map.values())
      .map((e) => ({
        ...e,
        days: e._days ? e._days.size : 0,
      }))
      .sort((a, b) => a.emp.localeCompare(b.emp) || a.prj.localeCompare(b.prj));
  }, [rows]);

  const totals = useMemo(() => {
    let work = 0,
      travel = 0,
      privatePkwKm = 0,
      zaHours = 0,
      total = 0;

    for (const r of rows) {
      const m = splitMinutes(r);
      work += m.work;
      travel += m.travel;
      privatePkwKm += parsePrivatePkwKm(r.private_pkw_km);
      zaHours += isTimeCompRow(r) ? parseZaHours(r.za_hours) : 0;
      total += m.total;
    }

    return { workH: h2(work), travelH: h2(travel), privatePkwKm: Math.round(privatePkwKm * 10) / 10, zaHours: Math.round(zaHours * 100) / 100, totalH: h2(total) };
  }, [rows]);

  const buakSoll = useMemo(() => {
    const selected = employees.filter((e) => selectedCodes.includes(e.code));
    return selected.reduce(
      (sum, emp) => sum + calcEmployeeSollHoursForRange(emp, activeRange.from, activeRange.to, true),
      0
    );
  }, [activeRange, employees, selectedCodes]);

  const buakDiff = useMemo(
    () => totals.totalH - buakSoll,
    [totals.totalH, buakSoll]
  );

  const hasData = rows.length > 0;

  function exportCSV() {
    const lines = [];
    lines.push(`Auswertung ${rangeLabel}`);
    lines.push("");

    lines.push("PROJEKTE");
    lines.push(
      [
        "Projekt",
        "Arbeitsstunden",
        "Fahrzeit (h)",
        "Privat-PKW (km)",
        "Zeitausgleich (h)",
        "Gesamt (h)",
        "Anzahl Tage",
        "Einträge",
      ].join(";")
    );

    for (const p of byProject) {
      const label = p.code ? `${p.code} · ${p.name}` : p.name;
      lines.push(
        [
          label,
          h2(p.work).toFixed(2),
          h2(p.travel).toFixed(2),
          (p.privatePkwKm || 0).toLocaleString("de-AT"),
          (p.zaHours || 0).toFixed(2),
          h2(p.total).toFixed(2),
          p.days ?? 0,
          p.cnt,
        ].join(";")
      );
    }

    lines.push("");
    lines.push("MITARBEITER");
    lines.push(
      [
        "Mitarbeiter",
        "Arbeitsstunden",
        "Fahrzeit (h)",
        "Privat-PKW (km)",
        "Zeitausgleich (h)",
        "Gesamt (h)",
        "Anzahl Tage",
        "Einträge",
      ].join(";")
    );

    for (const e of byEmployee) {
      lines.push(
        [
          e.name,
          h2(e.work).toFixed(2),
          h2(e.travel).toFixed(2),
          (e.privatePkwKm || 0).toLocaleString("de-AT"),
          (e.zaHours || 0).toFixed(2),
          h2(e.total).toFixed(2),
          e.days ?? 0,
          e.cnt,
        ].join(";")
      );
    }

    lines.push(
      [
        "GESAMT",
        totals.workH.toFixed(2),
        totals.travelH.toFixed(2),
        totals.privatePkwKm.toLocaleString("de-AT"),
        (totals.zaHours || 0).toFixed(2),
        totals.totalH.toFixed(2),
        "",
        "",
      ].join(";")
    );

    lines.push("");
    lines.push("MITARBEITER x PROJEKT");
    lines.push(
      [
        "Mitarbeiter",
        "Projekt",
        "Arbeitsstunden",
        "Fahrzeit (h)",
        "Privat-PKW (km)",
        "Zeitausgleich (h)",
        "Gesamt (h)",
        "Anzahl Tage",
        "Einträge",
      ].join(";")
    );

    for (const r of byEmployeeProject) {
      lines.push(
        [
          r.emp,
          r.prj,
          h2(r.work).toFixed(2),
          h2(r.travel).toFixed(2),
          (r.privatePkwKm || 0).toLocaleString("de-AT"),
          (r.zaHours || 0).toFixed(2),
          h2(r.total).toFixed(2),
          r.days ?? 0,
          r.cnt,
        ].join(";")
      );
    }

    const blob = new Blob([lines.join("\n")], {
      type: "text/csv;charset=utf-8",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `Auswertung_${rangeLabel.replace(/\s+/g, "_")}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  function openPdfDialog() {
    setPdfOptions((prev) => ({
      ...prev,
      selectedEmployeeCodes: selectedCodes.length
        ? [...selectedCodes]
        : employees.map((e) => e.code),
    }));
    setShowPdfDialog(true);
  }

  function buildSiteDailyBlocks(sourceRows) {
    const groupedBlocks = {};

    for (const r of sourceRows) {
      const date = r.work_date || "";
      const project = r.project_name || r.project_code || "—";
      const projectId = r.project_id || project;
      const employee = r.employee_name || r.employee_id || "—";
      const employeeKey = String(r.employee_id ?? employee);
      const key = `${date}||${projectId}`;

      const { work, travel, total } = splitMinutes(r);

      if (!groupedBlocks[key]) {
        groupedBlocks[key] = {
          date,
          project,
          projectId,
          rowsByEmployee: {},
          totalMinutes: 0,
        };
      }

      if (!groupedBlocks[key].rowsByEmployee[employeeKey]) {
        groupedBlocks[key].rowsByEmployee[employeeKey] = {
          employee,
          employeeKey,
          workMinutes: 0,
          travelMinutes: 0,
          totalMinutes: 0,
        };
      }

      groupedBlocks[key].rowsByEmployee[employeeKey].workMinutes += work || 0;
      groupedBlocks[key].rowsByEmployee[employeeKey].travelMinutes += travel || 0;
      groupedBlocks[key].rowsByEmployee[employeeKey].totalMinutes += total || 0;
      groupedBlocks[key].totalMinutes += total || 0;
    }

    return Object.values(groupedBlocks)
      .map((block) => ({
        ...block,
        employeeRows: Object.values(block.rowsByEmployee).sort((a, b) =>
          a.employee.localeCompare(b.employee)
        ),
      }))
      .sort((a, b) =>
        a.date.localeCompare(b.date) || String(a.project).localeCompare(String(b.project))
      );
  }

  async function exportPDF() {
    const { jsPDF, autoTable } = await loadPdfLibs();
    const selectedRows = rows.filter((r) => {
      const emp = employees.find((e) => String(e.id) === String(r.employee_id));
      return pdfOptions.selectedEmployeeCodes.includes(emp?.code);
    });

    const exportAbsences = pdfOptions.includeAbsences
      ? absenceSummary.filter(({ employee }) => pdfOptions.selectedEmployeeCodes.includes(employee.code))
      : [];
    if (!selectedRows.length && !exportAbsences.length) {
      alert("Keine Daten für den PDF Export ausgewählt.");
      return;
    }

    const selectedNames = employees
      .filter((e) => pdfOptions.selectedEmployeeCodes.includes(e.code))
      .map((e) => e.name || e.code);

    const exportByProject = (() => {
      const map = new Map();

      for (const r of selectedRows) {
        const { work, travel, total } = splitMinutes(r);
        const name = r.project_name || r.project_code || r.project_id || "—";
        const code = r.project_code || "";
        const key = String(r.project_id || name);

        const e =
          map.get(key) || {
            id: r.project_id || key,
            name,
            code,
            work: 0,
            travel: 0,
            total: 0,
            cnt: 0,
            _days: new Set(),
          };

        e.work += work;
        e.travel += travel;
        e.total += total;
        e.cnt += 1;
        if (r.work_date) e._days.add(r.work_date);

        map.set(key, e);
      }

      return Array.from(map.values())
        .map((e) => ({
          ...e,
          days: e._days ? e._days.size : 0,
        }))
        .sort((a, b) => (a.name || "").localeCompare(b.name || ""));
    })();

    const exportByEmployee = (() => {
      const map = new Map();

      for (const r of selectedRows) {
        const { work, travel, total } = splitMinutes(r);
        const key = String(r.employee_id ?? r.employee_name ?? "—");

        const e =
          map.get(key) || {
            name: r.employee_name || key,
            work: 0,
            travel: 0,
            total: 0,
            cnt: 0,
            _days: new Set(),
          };

        e.work += work;
        e.travel += travel;
        e.total += total;
        e.cnt += 1;

        if (r.work_date) {
          e._days.add(r.work_date);
        }

        map.set(key, e);
      }

      return Array.from(map.values())
        .map((e) => ({
          ...e,
          days: e._days ? e._days.size : 0,
        }))
        .sort((a, b) => a.name.localeCompare(b.name));
    })();

    const exportByEmployeeProject = (() => {
      const map = new Map();

      for (const r of selectedRows) {
        const { work, travel, total } = splitMinutes(r);
        const emp = r.employee_name || r.employee_id || "—";
        const prj = r.project_name || r.project_code || r.project_id || "—";
        const key = `${r.employee_id ?? emp}||${r.project_id ?? prj}`;

        const e =
          map.get(key) || {
            emp,
            prj,
            work: 0,
            travel: 0,
            total: 0,
            cnt: 0,
            _days: new Set(),
          };

        e.work += work;
        e.travel += travel;
        e.total += total;
        e.cnt += 1;
        if (r.work_date) e._days.add(r.work_date);

        map.set(key, e);
      }

      return Array.from(map.values())
        .map((e) => ({
          ...e,
          days: e._days ? e._days.size : 0,
        }))
        .sort(
          (a, b) => a.emp.localeCompare(b.emp) || a.prj.localeCompare(b.prj)
        );
    })();

    const exportTotals = (() => {
      let work = 0,
        travel = 0,
        total = 0;

      for (const r of selectedRows) {
        const m = splitMinutes(r);
        work += m.work;
        travel += m.travel;
        total += m.total;
      }

      return { workH: h2(work), travelH: h2(travel), totalH: h2(total) };
    })();

    const payrollSummary = buildPayrollMonthlySummary(
      selectedRows,
      activeRange.monthList,
      employees
        .filter(isPayrollExportEmployee)
        .filter((e) => pdfOptions.selectedEmployeeCodes.includes(e.code))
    );

    const selectedEmployeeCount = uniq(
      selectedRows.map((r) => String(r.employee_id ?? r.employee_name ?? "—"))
    ).length;

    const exportBuakSoll = employees
      .filter((e) => pdfOptions.selectedEmployeeCodes.includes(e.code))
      .reduce((sum, emp) => sum + calcEmployeeSollHoursForRange(emp, activeRange.from, activeRange.to, true), 0);
    const exportBuakDiff = exportTotals.totalH - exportBuakSoll;

    const doc = new jsPDF({
      orientation: "landscape",
      unit: "pt",
      format: "a4",
    });

    doc.setFontSize(16);
    doc.text(`Auswertung ${rangeLabel}`, 40, 40);

    doc.setFontSize(10);
    doc.text(
      `Mitarbeiter: ${selectedNames.length ? selectedNames.join(", ") : "—"}`,
      40,
      58
    );
    doc.text("Reihenfolge: zuerst Projekt-Gesamtsumme, danach Detailauswertung", 40, 72);

    doc.text(
      `Inhalt: ${
        [
          pdfOptions.includeProjects ? "Projekte" : null,
          pdfOptions.includeSiteDailyReport ? "Regiebericht / Tagesliste AG" : null,
          pdfOptions.includeEmployees ? "Mitarbeiter" : null,
          pdfOptions.includeEmployeeProjects ? "Mitarbeiter x Projekt" : null,
          pdfOptions.includeWorkHours ? "Arbeitsstunden" : null,
          pdfOptions.includeTotalHours ? "Gesamtstunden" : null,
          pdfOptions.includeTravel ? "Fahrzeit" : null,
          pdfOptions.includeDays ? "Anzahl Tage" : null,
          pdfOptions.includeBuak ? "BUAK Sollstunden" : null,
          pdfOptions.includePayroll ? "Lohnverrechnung" : null,
        ]
          .filter(Boolean)
          .join(", ") || "—"
      }`,
      40,
      88
    );

    let y = 106;
    let drewSomething = false;
    const evidenceWarnings = buildReconstructionWarnings({ entries: selectedRows,
      employees: employees.filter(e => pdfOptions.selectedEmployeeCodes.includes(e.code)), from: activeRange.from, to: activeRange.to });
    if (evidenceWarnings.length) {
      const notice = doc.splitTextToSize("PRÜFSTATUS OFFEN: Rechnerisch verteilte Stunden und Uhrzeiten belegen keine tatsächliche Anwesenheit. Belegte Monatswerte ersetzen keine täglichen Arbeitszeitaufzeichnungen. Offene Punkte siehe Prüfhinweise am Ende.", doc.internal.pageSize.getWidth() - 80);
      doc.setFontSize(9); doc.setTextColor(127, 84, 39); doc.text(notice, 40, y);
      doc.setTextColor(0); y += notice.length * 11 + 12;
    }

    if (pdfOptions.includeProjects) {
      doc.setFontSize(12);
      doc.text("Projekt-Zusammenfassung", 40, y);
      y += 8;

      autoTable(doc, {
        head: [[
          "Projekt",
          ...(pdfOptions.includeWorkHours ? ["Arbeitsstunden"] : []),
          ...(pdfOptions.includeTravel ? ["Fahrzeit (h)"] : []),
          ...(pdfOptions.includeTotalHours ? ["Gesamt (h)"] : []),
          ...(pdfOptions.includeDays ? ["Anzahl Tage"] : []),
          "Einträge",
        ]],
        body: exportByProject.map((p) => [
          p.code ? `${p.code} · ${p.name}` : p.name,
          ...(pdfOptions.includeWorkHours ? [h2(p.work).toFixed(2)] : []),
          ...(pdfOptions.includeTravel ? [h2(p.travel).toFixed(2)] : []),
          ...(pdfOptions.includeTotalHours ? [h2(p.total).toFixed(2)] : []),
          ...(pdfOptions.includeDays ? [p.days ?? 0] : []),
          p.cnt,
        ]),
        startY: y,
        styles: { fontSize: 9, cellPadding: 3 },
        headStyles: { fillColor: [127, 84, 39] },
        margin: { left: 40, right: 40 },
      });
      y = (doc.lastAutoTable?.finalY || y) + 18;
      drewSomething = true;
    }

    if (
      pdfOptions.includeBuak ||
      pdfOptions.includeTravel ||
      pdfOptions.includeWorkHours ||
      pdfOptions.includeTotalHours ||
      pdfOptions.includeDays
    ) {
      if (y > doc.internal.pageSize.getHeight() - 80) {
        doc.addPage();
        y = 40;
      }

      doc.setFontSize(11);

      const sumParts = [];
      if (pdfOptions.includeBuak)
        sumParts.push(`Soll (BUAK): ${exportBuakSoll.toFixed(2)} h`);
      if (pdfOptions.includeTotalHours)
        sumParts.push(`Ist: ${exportTotals.totalH.toFixed(2)} h`);
      if (pdfOptions.includeBuak)
        sumParts.push(`Abw.: ${exportBuakDiff.toFixed(2)} h`);
      if (pdfOptions.includeWorkHours)
        sumParts.push(`Arbeit: ${exportTotals.workH.toFixed(2)} h`);
      if (pdfOptions.includeTravel)
        sumParts.push(`Fahrzeit: ${exportTotals.travelH.toFixed(2)} h`);
      sumParts.push(`Zeitausgleich: ${(payrollSummary.reduce((s, r) => s + (r.timeCompHours || 0), 0)).toFixed(2)} h`);
      if (pdfOptions.includeDays) {
        const totalDays = new Set(
          selectedRows
            .map((r) => `${r.employee_id || r.employee_name}||${r.work_date}`)
            .filter(Boolean)
        ).size;
        sumParts.push(`Anzahl Tage: ${totalDays}`);
      }

      doc.text(`Summen – ${sumParts.join(" | ")}`, 40, y);
      y += 16;
      drewSomething = true;
    }

    if (pdfOptions.includeEmployees) {
      if (y > doc.internal.pageSize.getHeight() - 120) {
        doc.addPage();
        y = 40;
      }

      autoTable(doc, {
        head: [[
          "Mitarbeiter",
          ...(pdfOptions.includeWorkHours ? ["Arbeitsstunden"] : []),
          ...(pdfOptions.includeTravel ? ["Fahrzeit (h)"] : []),
          ...(pdfOptions.includeTotalHours ? ["Gesamt (h)"] : []),
          ...(pdfOptions.includeDays ? ["Anzahl Tage"] : []),
          "Einträge",
        ]],
        body: exportByEmployee.map((e) => [
          e.name,
          ...(pdfOptions.includeWorkHours ? [h2(e.work).toFixed(2)] : []),
          ...(pdfOptions.includeTravel ? [h2(e.travel).toFixed(2)] : []),
          ...(pdfOptions.includeTotalHours ? [h2(e.total).toFixed(2)] : []),
          ...(pdfOptions.includeDays ? [e.days ?? 0] : []),
          e.cnt,
        ]),
        startY: y,
        styles: { fontSize: 9, cellPadding: 3 },
        headStyles: { fillColor: [220, 220, 220], textColor: [30, 30, 30] },
        margin: { left: 40, right: 40 },
      });
      y = (doc.lastAutoTable?.finalY || y) + 20;
      drewSomething = true;
    }

    if (pdfOptions.includeEmployeeProjects) {
      if (y > doc.internal.pageSize.getHeight() - 120) {
        doc.addPage();
        y = 40;
      }

      autoTable(doc, {
        head: [[
          "Mitarbeiter",
          "Projekt",
          ...(pdfOptions.includeWorkHours ? ["Arbeitsstunden"] : []),
          ...(pdfOptions.includeTravel ? ["Fahrzeit (h)"] : []),
          ...(pdfOptions.includeTotalHours ? ["Gesamt (h)"] : []),
          ...(pdfOptions.includeDays ? ["Anzahl Tage"] : []),
          "Einträge",
        ]],
        body: exportByEmployeeProject.map((r) => [
          r.emp,
          r.prj,
          ...(pdfOptions.includeWorkHours ? [h2(r.work).toFixed(2)] : []),
          ...(pdfOptions.includeTravel ? [h2(r.travel).toFixed(2)] : []),
          ...(pdfOptions.includeTotalHours ? [h2(r.total).toFixed(2)] : []),
          ...(pdfOptions.includeDays ? [r.days ?? 0] : []),
          r.cnt,
        ]),
        startY: y,
        styles: { fontSize: 8, cellPadding: 2.5 },
        headStyles: { fillColor: [240, 240, 240], textColor: [30, 30, 30] },
        margin: { left: 40, right: 40 },
      });
      y = (doc.lastAutoTable?.finalY || y) + 20;
      drewSomething = true;
    }

    if (pdfOptions.includeSiteDailyReport) {
      const siteBlocks = buildSiteDailyBlocks(selectedRows);

      if (siteBlocks.length > 0) {
        if (y > doc.internal.pageSize.getHeight() - 140) {
          doc.addPage();
          y = 40;
        }

        doc.setFontSize(14);
        doc.text("Abrechnung – tägliche Aufstellung", 40, y);
        y += 8;

        siteBlocks.forEach((block, idx) => {
          if (y > doc.internal.pageSize.getHeight() - 140) {
            doc.addPage();
            y = 40;
          }

          doc.setFontSize(11);
          doc.text(
            `${block.date} – ${block.project || "Ohne Projekt"}`,
            40,
            y + 12
          );

          autoTable(doc, {
            head: [[
              "Mitarbeiter",
              "Arbeitszeit (h)",
              ...(pdfOptions.includeTravel ? ["Fahrzeit (h)"] : []),
              "Gesamtstunden (h)",
            ]],
            body: block.employeeRows.map((row) => [
              row.employee,
              h2(row.workMinutes).toFixed(2),
              ...(pdfOptions.includeTravel ? [h2(row.travelMinutes).toFixed(2)] : []),
              h2(row.totalMinutes).toFixed(2),
            ]),
            startY: y + 20,
            styles: { fontSize: 9, cellPadding: 3 },
            headStyles: { fillColor: [127, 84, 39] },
            margin: { left: 40, right: 40 },
          });

          y = (doc.lastAutoTable?.finalY || y) + 8;
          doc.setFontSize(10);
          doc.text(
            `Tagessumme ${block.date}: ${h2(block.totalMinutes).toFixed(2)} h`,
            40,
            y
          );
          y += 18;

          if (y > doc.internal.pageSize.getHeight() - 100 && idx < siteBlocks.length - 1) {
            doc.addPage();
            y = 40;
          }
        });

        const siteTotalsByEmployee = {};
        let grandTotalMinutes = 0;

        for (const block of siteBlocks) {
          grandTotalMinutes += block.totalMinutes;
          for (const row of block.employeeRows) {
            if (!siteTotalsByEmployee[row.employeeKey]) {
              siteTotalsByEmployee[row.employeeKey] = { employee: row.employee, minutes: 0 };
            }
            siteTotalsByEmployee[row.employeeKey].minutes += row.totalMinutes;
          }
        }

        if (y > doc.internal.pageSize.getHeight() - 140) {
          doc.addPage();
          y = 40;
        }

        doc.setFontSize(13);
        doc.text("Gesamtzusammenstellung", 40, y);
        autoTable(doc, {
          head: [["Mitarbeiter", "Gesamtstunden (h)"]],
          body: Object.values(siteTotalsByEmployee)
            .sort((a, b) => a.employee.localeCompare(b.employee))
            .map(({ employee, minutes }) => [employee, h2(minutes).toFixed(2)]),
          startY: y + 8,
          styles: { fontSize: 9, cellPadding: 3 },
          headStyles: { fillColor: [200, 200, 200], textColor: [30, 30, 30] },
          margin: { left: 40, right: 40 },
        });
        y = (doc.lastAutoTable?.finalY || y) + 10;
        doc.setFontSize(11);
        doc.text(
          `Gesamtsumme Abrechnung: ${h2(grandTotalMinutes).toFixed(2)} h`,
          40,
          y
        );
        y += 16;
        drewSomething = true;
      }
    }

    if (pdfOptions.includePayroll) {
      if (payrollSummary.length > 0) {
        doc.addPage();
        y = 40;

        doc.setFontSize(14);
        doc.text("Lohnverrechnung", 40, y);

        doc.setFontSize(10);
        const payrollNoteLines = doc.splitTextToSize(
          "Hinweis: Gesamtstunden inkl. Fahrzeit. Feiertage, die auf einen Arbeitstag laut Arbeitszeitmodell fallen, werden bezahlt. In der Spalte „Lohnstunden gesamt“ sind Feiertagsstunden und ZA-Stunden bereits inbegriffen. Datierte Urlaubseinträge bleiben unverändert. Belegte monatliche Urlaubsstunden aus Lohnzetteln werden ohne doppelte Anrechnung ergänzt; Tagesdaten und Urlaubstage werden daraus nicht abgeleitet. ZA zählt als bezahlte Ausfallzeit, nicht als geleistete Arbeitszeit. Beim Stundensaldo wird der ZA-Verbrauch einmal berücksichtigt. Krankenstandstage werden gemäß hinterlegter Sollzeit automatisch berücksichtigt." +
            (selectedRows.some(isReconstructedTimeEntry) ? " Enthält rechnerische Nachträge aus vereinbarten Wochenstunden; keine zeitnah erfassten Anwesenheiten." : ""),
          doc.internal.pageSize.getWidth() - 80
        );
        doc.text(payrollNoteLines, 40, 54);

        autoTable(doc, {
          head: [[
            "Monat",
            "Mitarbeiter",
            "Erfasste Gesamtstunden inkl. Fahrzeit",
            "Feiertagsstunden ergänzt",
            "Lohnstunden gesamt (inkl. bezahlter Abwesenheiten)",
            "Gebuchte Arbeitstage (davon rechnerisch)",
            "Sollstunden",
            "Zeitausgleich (h)",
            "Stundensaldo nach ZA",
            "Urlaub (Datum)",
            "Sonderurlaub (Datum)",
            "Zeitausgleich (Datum)",
            "Krankenstand (Datum)",
          ]],
          body: payrollSummary.map((row) => [
            row.month,
            row.employee,
            row.totalHours.toFixed(2),
            (row.holidayExtraHours || 0).toFixed(2),
            (row.payrollHours || row.totalHours).toFixed(2),
            row.reconstructedDays ? `${row.workDays} (${row.reconstructedDays} rechnerisch)` : row.workDays,
            row.sollHours.toFixed(2),
            (row.timeCompHours || 0).toFixed(2),
            row.overtime.toFixed(2),
            [row.vacationDates.length ? payrollAbsenceCell(row.vacationDates) : "", ...row.monthlyAbsences.map(payrollVacationLabel)].filter(Boolean).join("\n") || "—",
            row.specialLeaveDates.length ? row.specialLeaveDates.join(", ") : "—",
            row.timeCompDates.length ? row.timeCompDates.join(", ") : "—",
            payrollAbsenceCell(row.sickDates),
          ]),
          startY: Math.max(82, 54 + payrollNoteLines.length * 11.5 + 8),
          styles: { fontSize: 8.5, cellPadding: 3 },
          headStyles: { fillColor: [127, 84, 39] },
          margin: { left: 40, right: 40 },
        });

        y = (doc.lastAutoTable?.finalY || y) + 16;
        autoTable(doc, {
          head: [["Mitarbeiter", "Beschäftigungszeiträume (Eintritt bis Austritt)", "Buchungen außerhalb – prüfen"]],
          body: employees.filter(e => isPayrollExportEmployee(e) && pdfOptions.selectedEmployeeCodes.includes(e.code)).map(e => [e.name || e.code, formatEmploymentPeriods(e), [...new Set(selectedRows.filter(r=>String(r.employee_id)===String(e.id) && !isEmployedOn(e,r.work_date)).map(r=>formatDateAT(r.work_date)))].join(", ") || "—"]),
          startY: y, margin: { left: 40, right: 40 },
          styles: { fontSize: 9, cellPadding: 4 }, headStyles: { fillColor: [127, 84, 39] },
        });
        y = (doc.lastAutoTable?.finalY || y) + 16;
        const payrollHolidayRows = payrollSummary.flatMap((row) =>
          (row.holidayRows || []).map((h) => [
            row.month,
            row.employee,
            formatDateAT(h.date),
            h.name,
            Number(h.sollHours || 0).toFixed(2),
            h.alreadyInWorkTime ? "Ja" : "Nein",
            "Ja",
            h.alreadyInWorkTime
              ? "Bereits durch vorhandenen Zeiteintrag in den Lohnstunden gesamt enthalten."
              : "Automatisch als bezahlte Feiertagsstunden ergänzt; in Lohnstunden gesamt bereits inbegriffen.",
          ])
        );

        if (payrollHolidayRows.length) {
          if (y > doc.internal.pageSize.getHeight() - 120) {
            doc.addPage();
            y = 40;
          }

          doc.setFontSize(13);
          doc.text("Feiertage im Zeitraum", 40, y);
          doc.setFontSize(9.5);
          doc.text(
            "Wichtig: Die Feiertagsstunden sind in „Lohnstunden gesamt“ bereits inbegriffen. Die Spalte „In Arbeitszeit enthalten?“ zeigt nur, ob am Feiertag bereits ein Zeiteintrag vorhanden war.",
            40,
            y + 14,
            { maxWidth: 760 }
          );

          autoTable(doc, {
            head: [["Monat", "Mitarbeiter", "Datum", "Feiertag", "Sollstunden", "In Arbeitszeit enthalten?", "In Lohnstunden gesamt inbegriffen", "Hinweis"]],
            body: payrollHolidayRows,
            startY: y + 34,
            styles: { fontSize: 8.3, cellPadding: 3, overflow: "linebreak" },
            headStyles: { fillColor: [200, 200, 200], textColor: [30, 30, 30] },
            margin: { left: 40, right: 40 },
          });
        }

        y = (doc.lastAutoTable?.finalY || y) + 12;
        drewSomething = true;
      }
    }

    const exportBadWeatherRows = selectedRows
      .filter(isBadWeatherRow)
      .map((r) => {
        const start = r.start_min ?? r.from_min ?? 0;
        const end = r.end_min ?? r.to_min ?? 0;
        const mins = r.bad_weather_minutes || rowWorkMinutes(r);
        return [
          formatDateAT(r.work_date),
          `${toHM(start)}–${toHM(end)}`,
          r.employee_name || "",
          r.project_name || "—",
          getProjectAddress(r, projects),
          h2(mins).toFixed(2),
        ];
      });

    if (exportBadWeatherRows.length > 0) {
      if (y > doc.internal.pageSize.getHeight() - 130) {
        doc.addPage();
        y = 40;
      }
      doc.setFontSize(14);
      doc.text("Schlechtwetter", 40, y);
      autoTable(doc, {
        head: [["Datum", "Uhrzeit", "Mitarbeiter", "Projekt", "Adresse", "Stunden"]],
        body: exportBadWeatherRows,
        startY: y + 14,
        styles: { fontSize: 8.5, cellPadding: 3, overflow: "linebreak", valign: "top" },
        headStyles: { fillColor: [127, 84, 39], textColor: 255 },
        margin: { left: 40, right: 40 },
      });
      y = (doc.lastAutoTable?.finalY || y) + 14;
      drewSomething = true;
    }

    if (exportAbsences.length) {
      if (drewSomething) doc.addPage();
      doc.setFontSize(14);
      const headingY = drewSomething ? 42 : y;
      doc.text("Urlaub und Krankenstand", 40, headingY);
      doc.setFontSize(10);
      doc.text(rangeLabel + " · alle Projekte", 40, headingY + 17);
      autoTable(doc, {
        startY: headingY + 28,
        head: [["Mitarbeiter", "Abwesenheit", "Datum / Zeitraum / Quelle", "Summe"]],
        body: exportAbsences.flatMap(({ employee, urlaub, krank, monthlyAbsences }) => [
          [employee.name || employee.code, "Urlaub (datierte Einträge)", absenceDateRanges(urlaub), monthlyAbsences.length && !urlaub.length ? "Tage unbekannt" : urlaub.length + " Tage"],
          ...monthlyAbsences.map(record => [employee.name || employee.code, "Urlaub laut Lohnzettel", record.month + " – Tagesdaten nicht ausgewiesen\n" + (record.source || "Lohnzettel"), record.vacation_hours.toFixed(2) + " h"]),
          [employee.name || employee.code, "Krankenstand", absenceDateRanges(krank), krank.length + " Tage"],
        ]),
        styles: { fontSize: 9, overflow: "linebreak" },
        columnStyles: { 3: { halign: "right" } },
        headStyles: { fillColor: [127, 84, 39] },
        margin: { left: 40, right: 40 },
      });
      drewSomething = true;
    }

    if (!drewSomething) {
      doc.setFontSize(11);
      doc.text("Keine Inhalte für den PDF Export ausgewählt.", 40, y);
    }

    if (evidenceWarnings.length) {
      doc.addPage(); doc.setFontSize(14); doc.text("Offene Prüfhinweise", 40, 42);
      autoTable(doc, {
        head: [["Mitarbeiter", "Monat", "Prüfpunkt", "Hinweis"]],
        body: evidenceWarnings.map(w => [w.employee, w.date, w.type, w.text]),
        startY: 58, styles: { fontSize: 9, overflow: "linebreak" },
        headStyles: { fillColor: [127, 84, 39] }, margin: { left: 40, right: 40 },
      });
    }
    if (selectedRows.some(isReconstructedTimeEntry)) {
      for (let page = 1; page <= doc.internal.getNumberOfPages(); page++) {
        doc.setPage(page); doc.setFontSize(8); doc.setTextColor(127, 84, 39);
        doc.text("Enthält rechnerische Nachträge. Tägliche Anwesenheit nicht bestätigt.", 40, doc.internal.pageSize.getHeight() - 14);
      }
    }
    doc.save(`Auswertung_${rangeLabel.replace(/\s+/g, "_")}.pdf`);
  }

  const handleCurrentMonth = () => {
    setRangeFromMonth("");
    setRangeToMonth("");
    setMonthFilter(currentMonthStr);
    setYear(currentYear);
  };

  const handleLastMonth = () => {
    let y = currentYear;
    let m = currentMonth - 1;

    if (m === 0) {
      m = 12;
      y = currentYear - 1;
    }

    const val = `${y}-${String(m).padStart(2, "0")}`;
    setRangeFromMonth("");
    setRangeToMonth("");
    setMonthFilter(val);
    setYear(y);
  };

  const handleCurrentYear = () => {
    setYear(currentYear);
    setMonthFilter("");
    setRangeFromMonth("");
    setRangeToMonth("");
  };

  const handleMonthRange = () => {
    setMonthFilter("");
  };

  const badWeatherRows = useMemo(() => {
    return (rows || [])
      .filter(isBadWeatherRow)
      .map((r) => {
        const start = r.start_min ?? r.from_min ?? 0;
        const end = r.end_min ?? r.to_min ?? 0;
        const mins = r.bad_weather_minutes || rowWorkMinutes(r);
        return {
          ...r,
          _badWeatherStart: start,
          _badWeatherEnd: end,
          _badWeatherHours: h2(mins),
          _projectAddress: getProjectAddress(r, projects),
        };
      })
      .sort((a, b) => String(a.work_date).localeCompare(String(b.work_date)) || String(a.employee_name || "").localeCompare(String(b.employee_name || "")));
  }, [rows, projects]);

  if (!isAdmin) {
    return (
      <div className="hbz-container">
        <div className="hbz-card">
          <h2 className="page-title">Jahresübersicht</h2>
          <p className="text-sm">
            Diese Auswertung ist nur für <b>Admin</b> sichtbar.
          </p>
        </div>
      </div>
    );
  }

  const summaryCards = [
    {
      label: "Arbeitsstunden",
      value: `${totals.workH.toFixed(2)} h`,
      icon: "◷",
      accent: "work",
    },
    {
      label: "Fahrzeit",
      value: `${totals.travelH.toFixed(2)} h`,
      icon: "↗",
      accent: "travel",
    },
    {
      label: "Gesamtstunden",
      value: `${totals.totalH.toFixed(2)} h`,
      icon: "Σ",
      accent: "total",
    },
    {
      label: activeRange.mode === "year" ? "BUAK Soll" : "BUAK Soll Zeitraum",
      value: `${buakSoll.toFixed(2)} h`,
      icon: "◎",
      accent: "target",
    },
    {
      label: "Abweichung",
      value: `${buakDiff.toFixed(2)} h`,
      tone: buakDiff >= 0 ? "positive" : "negative",
      icon: buakDiff >= 0 ? "+" : "−",
      accent: "difference",
    },
  ];

  return (
    <div className="year-overview">
      <div className="year-overview-hero hbz-card">
        <div className="year-overview-hero__content">
          <div>
            <div className="year-overview-kicker">Auswertung</div>
            <h2 className="year-overview-title">Jahresübersicht</h2>
            <div className="year-overview-subtitle">
              Zeitraum: <b>{rangeLabel}</b>
            </div>
          </div>

          <div className="year-overview-hero-tools">
            <div className="year-overview-period" aria-label={`Ausgewählter Zeitraum: ${rangeLabel}`}>
              <span className="year-overview-period-icon" aria-hidden="true">▦</span>
              <span>
                <small>Ausgewählter Zeitraum</small>
                <strong>{rangeLabel}</strong>
              </span>
            </div>
            <div className="year-overview-actions">
              <button
                onClick={openPdfDialog}
                className="hbz-btn hbz-btn-primary"
                disabled={loading || (!hasData && !absenceSummary.some(row => row.urlaub.length || row.krank.length || row.monthlyAbsences.length))}
              >
                PDF export
              </button>
              <button
                onClick={exportCSV}
                className="hbz-btn"
                disabled={!hasData}
              >
                CSV export
              </button>
            </div>
          </div>
        </div>
      </div>

      <div className="year-overview-topgrid">
        <div className="hbz-card year-filter-card">
          <div className="year-section-heading">
            <span className="year-section-icon" aria-hidden="true">⌁</span>
            <div>
              <div className="year-card-title">Filter</div>
              <div className="year-main-subtitle">Projekt und Mitarbeiter für die Auswertung wählen</div>
            </div>
          </div>

          <div className="year-filter-grid">
            <div className="field-inline">
              <label className="hbz-label">Jahr</label>
              <select
                value={year}
                onChange={(e) => {
                  const y = parseInt(e.target.value, 10);
                  setYear(y);
                }}
                className="hbz-select"
              >
                {Array.from({ length: 8 }, (_, i) => currentYear - i).map((y) => (
                  <option key={y} value={y}>
                    {y}
                  </option>
                ))}
              </select>
            </div>

            <div className="field-inline">
              <label className="hbz-label">Projekt</label>
              <select
                value={selectedProjectId}
                onChange={(e) => setSelectedProjectId(e.target.value)}
                className="hbz-select"
              >
                <option value="">Alle</option>
                {projects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.code ? `${p.code} · ${p.name}` : p.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="year-employee-block">
            <div className="year-employee-head">
              <label className="hbz-label">Mitarbeiter</label>
              <span className="badge-soft">
                {selectedCodes.length} / {employees.length} gewählt
              </span>
            </div>

            <div className="year-chip-actions">
              <button
                type="button"
                className="hbz-btn btn-small"
                onClick={() => setSelectedCodes(employees.map((e) => e.code))}
              >
                Alle
              </button>
              <button
                type="button"
                className="hbz-btn btn-small"
                onClick={() => setSelectedCodes([])}
              >
                Keine
              </button>
            </div>

            <div className="year-chip-list">
              {employees.map((e) => {
                const active = selectedCodes.includes(e.code);
                return (
                  <button
                    key={e.id}
                    type="button"
                    className={`year-chip ${active ? "active" : ""}`}
                    onClick={() => {
                      setSelectedCodes((prev) =>
                        prev.includes(e.code)
                          ? prev.filter((c) => c !== e.code)
                          : [...prev, e.code]
                      );
                    }}
                  >
                    {e.name}
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        <div className="hbz-card year-range-card">
          <div className="year-section-heading">
            <span className="year-section-icon year-section-icon--calendar" aria-hidden="true">▦</span>
            <div>
              <div className="year-card-title">Zeitraum</div>
              <div className="year-main-subtitle">Monat, Jahr oder individuellen Bereich festlegen</div>
            </div>
          </div>

          <div className="year-range-quick">
            <button
              type="button"
              className="hbz-btn btn-small"
              onClick={handleCurrentMonth}
            >
              Aktueller Monat
            </button>

            <button
              type="button"
              className="hbz-btn btn-small"
              onClick={handleLastMonth}
            >
              Letzter Monat
            </button>

            <button
              type="button"
              className="hbz-btn btn-small"
              onClick={handleCurrentYear}
            >
              Aktuelles Jahr
            </button>
          </div>

          <div className="year-range-grid">
            <div className="field-inline">
              <label className="hbz-label">Einzelner Monat</label>
              <input
                type="month"
                className="hbz-input"
                value={monthFilter}
                onChange={(e) => {
                  const v = e.target.value;
                  setRangeFromMonth("");
                  setRangeToMonth("");
                  setMonthFilter(v);
                  const mr = getMonthRange(v);
                  if (mr) setYear(mr.year);
                }}
              />
            </div>

            <div className="field-inline">
              <label className="hbz-label">Von</label>
              <input
                type="month"
                className="hbz-input"
                value={rangeFromMonth}
                onChange={(e) => {
                  const v = e.target.value;
                  setRangeFromMonth(v);
                  handleMonthRange();
                  const mr = getMonthRange(v);
                  if (mr) setYear(mr.year);
                }}
              />
            </div>

            <div className="field-inline">
              <label className="hbz-label">Bis</label>
              <input
                type="month"
                className="hbz-input"
                value={rangeToMonth}
                onChange={(e) => {
                  const v = e.target.value;
                  setRangeToMonth(v);
                  handleMonthRange();
                }}
              />
            </div>
          </div>

          <div className="year-range-active">
            Aktuell ausgewählt: <b>{rangeLabel}</b>
          </div>
        </div>
      </div>

      {rows.some(isReconstructedTimeEntry) && (
        <div className="hbz-card" role="status" style={{ marginBottom: 16, color: "#7F5427" }}>
          <b>Prüfpunkt offen: Rechnerische Nachträge</b>
          <p>Stunden, Uhrzeiten und Pausen wurden nachträglich verteilt. Gebuchte Tage sind keine bestätigten Anwesenheitstage.</p>
        </div>
      )}
      <div className="year-summary-grid">
        {summaryCards.map((card) => (
          <div
            key={card.label}
            className={`year-summary-card year-summary-card--${card.accent} ${card.tone || ""}`}
          >
            <span className="year-summary-icon" aria-hidden="true">{card.icon}</span>
            <div>
              <div className="year-summary-label">{card.label}</div>
              <div className="year-summary-value">{card.value}</div>
            </div>
          </div>
        ))}
      </div>

      {byProject.length > 0 && (
        <div className="hbz-card year-project-card">
          <div className="year-main-header">
            <div>
              <div className="year-card-title">Abrechnung – Projekte</div>
              <div className="year-main-subtitle">Stunden, Fahrzeit und Einsatztage nach Projekt</div>
            </div>
            <span className="badge-soft">{byProject.length} Projekte</span>
          </div>
          <div className="year-project-list">
            {byProject.map((p) => (
              <div
                key={`project-summary-${p.id || p.name}`}
                className="year-project-row"
              >
                <div className="year-project-name">
                  {p.code ? `${p.code} · ${p.name}` : p.name}
                </div>
                <div className="year-project-metrics">
                  <span><small>Arbeitszeit</small><strong>{h2(p.work).toFixed(2)} h</strong></span>
                  <span><small>Fahrzeit</small><strong>{h2(p.travel).toFixed(2)} h</strong></span>
                  <span><small>Privat-PKW</small><strong>{(p.privatePkwKm || 0).toLocaleString("de-AT")} km</strong></span>
                  <span className="year-project-total"><small>Gesamt</small><strong>{h2(p.total).toFixed(2)} h</strong></span>
                  <span><small>Tage</small><strong>{p.days ?? 0}</strong></span>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {badWeatherRows.length > 0 && (
        <div className="hbz-card year-main-card" style={{ marginBottom: 16 }}>
          <div className="year-main-header">
            <div>
              <div className="year-card-title">Schlechtwetter</div>
              <div className="year-main-subtitle">Nur Buchungen mit Schlechtwetter im gewählten Zeitraum</div>
            </div>
          </div>
          <div className="year-table-wrap">
            <table className="year-table">
              <thead>
                <tr>
                  <th>Datum</th>
                  <th>Uhrzeit</th>
                  <th>Mitarbeiter</th>
                  <th>Projekt</th>
                  <th>Adresse</th>
                  <th className="num">Stunden</th>
                </tr>
              </thead>
              <tbody>
                {badWeatherRows.map((r) => (
                  <tr key={`year-bad-weather-${r.id}`}>
                    <td>{formatDateAT(r.work_date)}</td>
                    <td>{toHM(r._badWeatherStart)}–{toHM(r._badWeatherEnd)}</td>
                    <td>{r.employee_name || ""}</td>
                    <td>{r.project_name || "—"}</td>
                    <td>{r._projectAddress}</td>
                    <td className="num">{r._badWeatherHours.toFixed(2)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <div className="hbz-card year-main-card">
        <div className="year-main-header">
          <div>
            <div className="year-card-title">Auswertung</div>
            <div className="year-main-subtitle">
              {loading
                ? "Lade…"
                : `Arbeit: ${totals.workH.toFixed(2)} h · Fahrzeit: ${totals.travelH.toFixed(
                    2
                  )} h · Gesamt: ${totals.totalH.toFixed(2)} h`}
            </div>
          </div>
        </div>

        {error && (
          <div className="year-error-box">
            <b>Hinweis:</b> {error}
          </div>
        )}

        {!loading && !error && absenceSummary.length > 0 && (
          <section className="year-section">
            <div className="year-section-head"><h3>Urlaub und Krankenstand</h3></div>
            <p>Erfasste Tage im gewählten Zeitraum, über alle Projekte.</p>
            <div className="year-table-wrap">
              <table className="year-table">
                <thead><tr><th>Mitarbeiter</th><th>Urlaubstage</th><th>Krankenstandstage</th></tr></thead>
                <tbody>{absenceSummary.map(({ employee, urlaub, krank, monthlyAbsences }) => (
                  <tr key={employee.id}>
                    <td>{employee.name || employee.code}</td>
                    {[urlaub, krank].map((dates, index) => (
                      <td key={index}>{dates.length ? (
                        <details><summary>{dates.length} {dates.length === 1 ? "Tag" : "Tage"}</summary>
                          <div style={{ whiteSpace: "normal" }}>{dates.map(formatDateAT).join(", ")}</div>
                        </details>
                      ) : index === 0 && monthlyAbsences.length ? "Tage nicht ausgewiesen" : "0 Tage"}
                        {index === 0 && monthlyAbsences.map(record => <p key={record.month} style={{ whiteSpace: "normal" }}>{payrollVacationLabel(record)}<br /><small>{record.source}</small></p>)}
                      </td>
                    ))}
                  </tr>
                ))}</tbody>
              </table>
            </div>
          </section>
        )}

        {!hasData && !loading && (
          <div className="year-empty-state">
            Keine Einträge für diese Filter.
          </div>
        )}

        {hasData && (
          <div className="year-sections">
            <section className="year-section">
              <div className="year-section-head">
                <h3>Stunden je Projekt</h3>
                <span className="badge-soft">{byProject.length} Projekte</span>
              </div>

              <div className="year-table-wrap">
                <table className="year-table">
                  <thead>
                    <tr>
                      <th>Projekt</th>
                      <th className="num">Arbeitsstunden</th>
                      <th className="num">Fahrzeit (h)</th>
                      <th className="num">Privat-PKW (km)</th>
                      <th className="num">Gesamt (h)</th>
                      <th className="num">Anzahl Tage</th>
                      <th className="num">Einträge</th>
                    </tr>
                  </thead>
                  <tbody>
                    {byProject.map((p) => (
                      <tr key={p.id}>
                        <td>{p.code ? `${p.code} · ${p.name}` : p.name}</td>
                        <td className="num">{h2(p.work).toFixed(2)}</td>
                        <td className="num">{h2(p.travel).toFixed(2)}</td>
                        <td className="num">{(p.privatePkwKm || 0).toLocaleString("de-AT")}</td>
                        <td className="num">{h2(p.total).toFixed(2)}</td>
                        <td className="num">{p.days ?? 0}</td>
                        <td className="num">{p.cnt}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>

            <section className="year-section">
              <div className="year-section-head">
                <h3>Stunden je Mitarbeiter</h3>
                <span className="badge-soft">{byEmployee.length} Mitarbeiter</span>
              </div>

              <div className="year-table-wrap">
                <table className="year-table">
                  <thead>
                    <tr>
                      <th>Mitarbeiter</th>
                      <th className="num">Arbeitsstunden</th>
                      <th className="num">Fahrzeit (h)</th>
                      <th className="num">Privat-PKW (km)</th>
                      <th className="num">Gesamt (h)</th>
                      <th className="num">Anzahl Tage</th>
                      <th className="num">Einträge</th>
                    </tr>
                  </thead>
                  <tbody>
                    {byEmployee.map((e) => (
                      <tr key={e.name}>
                        <td>{e.name}</td>
                        <td className="num">{h2(e.work).toFixed(2)}</td>
                        <td className="num">{h2(e.travel).toFixed(2)}</td>
                        <td className="num">{(e.privatePkwKm || 0).toLocaleString("de-AT")}</td>
                        <td className="num">{h2(e.total).toFixed(2)}</td>
                        <td className="num">{e.days ?? 0}</td>
                        <td className="num">{e.cnt}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>

            <section className="year-section">
              <div className="year-section-head">
                <h3>Aufschlüsselung je Mitarbeiter und Projekt</h3>
                <span className="badge-soft">
                  {byEmployeeProject.length} Kombinationen
                </span>
              </div>

              <div className="year-table-wrap">
                <table className="year-table">
                  <thead>
                    <tr>
                      <th>Mitarbeiter</th>
                      <th>Projekt</th>
                      <th className="num">Arbeitsstunden</th>
                      <th className="num">Fahrzeit (h)</th>
                      <th className="num">Privat-PKW (km)</th>
                      <th className="num">Gesamt (h)</th>
                      <th className="num">Anzahl Tage</th>
                      <th className="num">Einträge</th>
                    </tr>
                  </thead>
                  <tbody>
                    {byEmployeeProject.map((r) => (
                      <tr key={`${r.emp}||${r.prj}`}>
                        <td>{r.emp}</td>
                        <td>{r.prj}</td>
                        <td className="num">{h2(r.work).toFixed(2)}</td>
                        <td className="num">{h2(r.travel).toFixed(2)}</td>
                        <td className="num">{(r.privatePkwKm || 0).toLocaleString("de-AT")}</td>
                        <td className="num">{h2(r.total).toFixed(2)}</td>
                        <td className="num">{r.days ?? 0}</td>
                        <td className="num">{r.cnt}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          </div>
        )}
      </div>

      {showPdfDialog && (
        <div className="year-modal-backdrop">
          <div className="year-modal">
            <div className="year-modal-head">
              <div>
                <div className="year-card-title">PDF Export auswählen</div>
                <div className="year-modal-subtitle">
                  Zeitraum: <b>{rangeLabel}</b>
                </div>
              </div>
              <button
                className="hbz-btn"
                onClick={() => setShowPdfDialog(false)}
              >
                Schließen
              </button>
            </div>

            <div className="year-modal-grid">
              <div className="year-modal-box">
                <div className="year-modal-box-title">Mitarbeiter</div>

                <div className="export-quick-actions">
                  <button
                    className="hbz-btn btn-small"
                    onClick={() =>
                      setPdfOptions((prev) => ({
                        ...prev,
                        selectedEmployeeCodes: employees.map((e) => e.code),
                      }))
                    }
                  >
                    Alle
                  </button>

                  <button
                    className="hbz-btn btn-small"
                    onClick={() =>
                      setPdfOptions((prev) => ({
                        ...prev,
                        selectedEmployeeCodes: [],
                      }))
                    }
                  >
                    Keine
                  </button>

                  <button
                    className="hbz-btn btn-small"
                    onClick={() =>
                      setPdfOptions((prev) => ({
                        ...prev,
                        selectedEmployeeCodes: [...selectedCodes],
                      }))
                    }
                  >
                    Aktuelle Auswahl
                  </button>
                </div>

                <div className="year-modal-checklist">
                  {employees.map((e) => (
                    <label key={e.id} className="export-option">
                      <input
                        type="checkbox"
                        checked={pdfOptions.selectedEmployeeCodes.includes(
                          e.code
                        )}
                        onChange={(ev) => {
                          const checked = ev.target.checked;
                          setPdfOptions((prev) => ({
                            ...prev,
                            selectedEmployeeCodes: checked
                              ? [...prev.selectedEmployeeCodes, e.code]
                              : prev.selectedEmployeeCodes.filter(
                                  (c) => c !== e.code
                                ),
                          }));
                        }}
                      />
                      <div className="export-option-body">
                        <span className="export-option-title">{e.name}</span>
                        <span className="export-option-example">
                          Beispiel: Jahresauswertung nur für diesen Mitarbeiter
                        </span>
                      </div>
                    </label>
                  ))}
                </div>
              </div>

              <div className="year-modal-box">
                <div className="year-modal-box-title">Exportinhalt</div>

                <div className="export-quick-actions">
                  <button
                    className="hbz-btn btn-small"
                    onClick={() =>
                      setPdfOptions((p) => ({
                        ...p,
                        includeAbsences: true,
                        includeProjects: true,
                        includeSiteDailyReport: true,
                        includeEmployees: true,
                        includeEmployeeProjects: true,
                        includeWorkHours: true,
                        includeTotalHours: true,
                        includeTravel: true,
                        includeDays: true,
                        includeBuak: true,
                        includePayroll: true,
                      }))
                    }
                  >
                    Alles
                  </button>

                  <button
                    className="hbz-btn btn-small"
                    onClick={() =>
                      setPdfOptions((p) => ({
                        ...p,
                        includeAbsences: false,
                        includeProjects: false,
                        includeSiteDailyReport: true,
                        includeEmployees: true,
                        includeEmployeeProjects: false,
                        includeWorkHours: true,
                        includeTotalHours: true,
                        includeTravel: true,
                        includeDays: true,
                        includeBuak: true,
                        includePayroll: true,
                      }))
                    }
                  >
                    AG kompakt
                  </button>

                  <button
                    className="hbz-btn btn-small"
                    onClick={() =>
                      setPdfOptions((p) => ({
                        ...p,
                        includeAbsences: true,
                        includeProjects: true,
                        includeSiteDailyReport: true,
                        includeEmployees: true,
                        includeEmployeeProjects: true,
                        includeWorkHours: true,
                        includeTotalHours: true,
                        includeTravel: true,
                        includeDays: true,
                        includeBuak: true,
                        includePayroll: true,
                      }))
                    }
                  >
                    Intern detailliert
                  </button>

                  <button
                    className="hbz-btn btn-small hbz-btn-primary"
                    onClick={() =>
                      setPdfOptions((p) => ({
                        ...p,
                        includeAbsences: true,
                        includeProjects: false,
                        includeSiteDailyReport: true,
                        includeEmployees: false,
                        includeEmployeeProjects: false,
                        includeWorkHours: false,
                        includeTotalHours: true,
                        includeTravel: false,
                        includeDays: true,
                        includeBuak: true,
                        includePayroll: true,
                      }))
                    }
                  >
                    Lohnverrechnung
                  </button>
                </div>

                <div className="export-card-grid">
                  <div className="export-section">
                    <div className="export-section-title">Auswertung</div>
                    <label className="export-option">
                      <input type="checkbox" checked={pdfOptions.includeAbsences}
                        onChange={e => setPdfOptions(p => ({ ...p, includeAbsences: e.target.checked }))} />
                      <span className="export-option-body">Urlaub und Krankenstand mit Datum und Tagessummen</span>
                    </label>

                    <label className="export-option">
                      <input
                        type="checkbox"
                        checked={pdfOptions.includeProjects}
                        onChange={(e) =>
                          setPdfOptions((p) => ({
                            ...p,
                            includeProjects: e.target.checked,
                          }))
                        }
                      />
                      <div className="export-option-body">
                        <span className="export-option-title">Projekte</span>
                        <span className="export-option-example">
                          Beispiel: Projekt A · 245,00 h · 18 Tage
                        </span>
                      </div>
                    </label>

                    <label className="export-option">
                      <input
                        type="checkbox"
                        checked={pdfOptions.includeSiteDailyReport}
                        onChange={(e) =>
                          setPdfOptions((p) => ({
                            ...p,
                            includeSiteDailyReport: e.target.checked,
                          }))
                        }
                      />
                      <div className="export-option-body">
                        <span className="export-option-title">
                          Regiebericht / Tagesliste AG
                        </span>
                        <span className="export-option-example">
                          Beispiel: 03.04.2026 · Stefan Zaunschirm · Arbeit 8,50 h · Fahrzeit 0,50 h · Gesamt 9,00 h
                        </span>
                      </div>
                    </label>

                    <label className="export-option">
                      <input
                        type="checkbox"
                        checked={pdfOptions.includeEmployees}
                        onChange={(e) =>
                          setPdfOptions((p) => ({
                            ...p,
                            includeEmployees: e.target.checked,
                          }))
                        }
                      />
                      <div className="export-option-body">
                        <span className="export-option-title">Mitarbeiter</span>
                        <span className="export-option-example">
                          Beispiel: Stefan Zaunschirm · 1.622,50 h im Jahr
                        </span>
                      </div>
                    </label>

                    <label className="export-option">
                      <input
                        type="checkbox"
                        checked={pdfOptions.includeEmployeeProjects}
                        onChange={(e) =>
                          setPdfOptions((p) => ({
                            ...p,
                            includeEmployeeProjects: e.target.checked,
                          }))
                        }
                      />
                      <div className="export-option-body">
                        <span className="export-option-title">
                          Mitarbeiter x Projekt
                        </span>
                        <span className="export-option-example">
                          Beispiel: Stefan Zaunschirm · Projekt A · 132,00 h
                        </span>
                      </div>
                    </label>
                  </div>

                  <div className="export-section">
                    <div className="export-section-title">Kennzahlen</div>

                    <label className="export-option">
                      <input
                        type="checkbox"
                        checked={pdfOptions.includeWorkHours}
                        onChange={(e) =>
                          setPdfOptions((p) => ({
                            ...p,
                            includeWorkHours: e.target.checked,
                          }))
                        }
                      />
                      <div className="export-option-body">
                        <span className="export-option-title">
                          Arbeitsstunden
                        </span>
                        <span className="export-option-example">
                          Beispiel: reine Arbeitszeit ohne Fahrzeit
                        </span>
                      </div>
                    </label>

                    <label className="export-option">
                      <input
                        type="checkbox"
                        checked={pdfOptions.includeTotalHours}
                        onChange={(e) =>
                          setPdfOptions((p) => ({
                            ...p,
                            includeTotalHours: e.target.checked,
                          }))
                        }
                      />
                      <div className="export-option-body">
                        <span className="export-option-title">
                          Gesamtstunden
                        </span>
                        <span className="export-option-example">
                          Beispiel: Arbeitszeit + Fahrzeit = 1.740,00 h
                        </span>
                      </div>
                    </label>

                    <label className="export-option">
                      <input
                        type="checkbox"
                        checked={pdfOptions.includeTravel}
                        onChange={(e) =>
                          setPdfOptions((p) => ({
                            ...p,
                            includeTravel: e.target.checked,
                          }))
                        }
                      />
                      <div className="export-option-body">
                        <span className="export-option-title">Fahrzeit</span>
                        <span className="export-option-example">
                          Beispiel: 96,50 h Fahrzeit im Zeitraum
                        </span>
                      </div>
                    </label>

                    <label className="export-option">
                      <input
                        type="checkbox"
                        checked={pdfOptions.includeDays}
                        onChange={(e) =>
                          setPdfOptions((p) => ({
                            ...p,
                            includeDays: e.target.checked,
                          }))
                        }
                      />
                      <div className="export-option-body">
                        <span className="export-option-title">Anzahl Tage</span>
                        <span className="export-option-example">
                          Beispiel: 204 Arbeitstage im Jahr
                        </span>
                      </div>
                    </label>

                    <label className="export-option">
                      <input
                        type="checkbox"
                        checked={pdfOptions.includeBuak}
                        onChange={(e) =>
                          setPdfOptions((p) => ({
                            ...p,
                            includeBuak: e.target.checked,
                          }))
                        }
                      />
                      <div className="export-option-body">
                        <span className="export-option-title">
                          BUAK Sollstunden
                        </span>
                        <span className="export-option-example">
                          Beispiel: Soll 1.704,00 h · Ist 1.740,00 h · Abweichung +36,00 h
                        </span>
                      </div>
                    </label>

                    <label className="export-option">
                      <input
                        type="checkbox"
                        checked={pdfOptions.includePayroll}
                        onChange={(e) =>
                          setPdfOptions((p) => ({
                            ...p,
                            includePayroll: e.target.checked,
                          }))
                        }
                      />
                      <div className="export-option-body">
                        <span className="export-option-title">
                          Lohnverrechnung
                        </span>
                        <span className="export-option-example">
                          Beispiel: Monat · Gesamtstunden inkl. Fahrzeit · Arbeitstage · Sollstunden · Überstunden · Urlaub/Krank/Zeitausgleich mit Datum
                        </span>
                      </div>
                    </label>
                  </div>
                </div>
              </div>
            </div>

            <div className="year-modal-actions">
              <button
                className="hbz-btn"
                onClick={() => setShowPdfDialog(false)}
              >
                Abbrechen
              </button>

              <button
                className="hbz-btn hbz-btn-primary"
                onClick={() => {
                  exportPDF();
                  setShowPdfDialog(false);
                }}
              >
                PDF exportieren
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
