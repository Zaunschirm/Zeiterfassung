import { isEmployedOn } from "../utils/employment";
import React, { useEffect, useMemo, useRef, useState } from "react";
import { supabase } from "../lib/supabase";
import { getSession } from "../lib/session";
import { filterVisibleEmployeesForRole } from "../utils/employeeVisibility";
import { hasPermission } from "../lib/permissions";
import { getBuakWeekType, getBuakCalendarDay, isEmployeeBuakFreeDay, getHolidayName, getEmployeeWorkDay, hmToMinutes } from "../utils/time";
import { ensureMonthUnlocked } from "../utils/monthLock";
import { createTimeEntries, deleteTimeEntry } from "../lib/timeEntries";
import { getTimeEntryAbsenceType } from "../utils/timeEntryAbsences";

function formatLocalDate(date) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function startOfWeek(dateStr) {
  const d = new Date(`${dateStr}T12:00:00`);
  const day = d.getDay();
  const diff = day === 0 ? -6 : 1 - day;
  d.setDate(d.getDate() + diff);
  d.setHours(12, 0, 0, 0);
  return d;
}

function getWeekDates(dateStr) {
  const start = startOfWeek(dateStr);
  return Array.from({ length: 5 }, (_, i) => {
    const d = new Date(start);
    d.setDate(start.getDate() + i);
    d.setHours(12, 0, 0, 0);
    return d;
  });
}

function getDatesBetweenInclusive(from, to) {
  if (!from || !to) return [];
  const start = new Date(`${from}T12:00:00`);
  const end = new Date(`${to}T12:00:00`);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) return [];

  const first = start <= end ? start : end;
  const last = start <= end ? end : start;
  const out = [];
  const d = new Date(first);
  while (d <= last) {
    out.push(formatLocalDate(d));
    d.setDate(d.getDate() + 1);
    d.setHours(12, 0, 0, 0);
  }
  return out;
}

function getWeekNumber(dateStr) {
  const d = new Date(`${dateStr}T12:00:00`);
  const dayNum = (d.getDay() + 6) % 7;
  d.setDate(d.getDate() - dayNum + 3);
  const firstThursday = new Date(d.getFullYear(), 0, 4, 12, 0, 0, 0);
  const firstDayNum = (firstThursday.getDay() + 6) % 7;
  firstThursday.setDate(firstThursday.getDate() - firstDayNum + 3);
  return 1 + Math.round((d - firstThursday) / (7 * 24 * 60 * 60 * 1000));
}

function dayShort(dateStr) {
  const label = new Date(`${dateStr}T12:00:00`).toLocaleDateString("de-AT", {
    weekday: "short",
  });
  return label.replace(".", "");
}

function dayLabel(dateStr) {
  return new Date(`${dateStr}T12:00:00`).toLocaleDateString("de-AT", {
    day: "2-digit",
    month: "2-digit",
  });
}


function getDayStatus(dateStr) {
  const holidayName = getHolidayName(dateStr);
  const weekType = getBuakWeekType(dateStr);
  const calendarDay = getBuakCalendarDay(dateStr);

  return {
    holidayName,
    isHoliday: !!holidayName,
    weekType,
    buakFree: calendarDay.isFree,
    replacementDay: calendarDay.isReplacementDay,
    pairedDate: calendarDay.pairedDate,
  };
}


function getTimeOffKind(row) {
  return row?.planning_only ? "nicht_da" : getTimeEntryAbsenceType(row);
}

function isRelevantTimeOff(row) {
  const kind = getTimeOffKind(row);
  return kind === "buak_frei" || kind === "nicht_da" || kind === "krank" || kind === "urlaub" || kind === "za" || kind === "schule";
}

function timeOffLabel(kind) {
  if (kind === "buak_frei") return "BUAK frei";
  if (kind === "nicht_da") return "Nicht da";
  if (kind === "krank") return "Krank";
  if (kind === "urlaub") return "Urlaub";
  if (kind === "za") return "ZA";
  if (kind === "schule") return "Schule";
  return "Abwesend";
}

function timeOffStyle(kind) {
  if (kind === "buak_frei") return { "--project-bg": "#f8eee5", "--project-border": "#CA9D7E", "--project-text": "#7F5427" };
  if (kind === "krank") return { "--project-bg": "#fff7d8", "--project-border": "#d7b84d", "--project-text": "#66500a" };
  if (kind === "urlaub") return { "--project-bg": "#e6f2fb", "--project-border": "#78aed2", "--project-text": "#1d526f" };
  if (kind === "za") return { "--project-bg": "#f1ecff", "--project-border": "#aa95df", "--project-text": "#49327a" };
  if (kind === "schule") return { "--project-bg": "#e8f7f0", "--project-border": "#6dbb90", "--project-text": "#245b3b" };
  return { "--project-bg": "#f3f0eb", "--project-border": "#c8bbad", "--project-text": "#5f564d" };
}

function projectLabel(project) {
  if (!project) return "—";
  if (project.cost_center) return `${project.cost_center} · ${project.name}`;
  return project.name || "—";
}

function normalizeRole(role) {
  return String(role || "").trim().toLowerCase();
}

const ACTIVE_PROJECT_COLORS = [
  { bg: "#e8f1ff", border: "#8fb2e8", text: "#173f70" },
  { bg: "#e9f7ee", border: "#83c99a", text: "#1f5b32" },
  { bg: "#fff0df", border: "#e4a15b", text: "#74400d" },
  { bg: "#ffeceb", border: "#df8b84", text: "#7a2822" },
  { bg: "#e7f7f5", border: "#7ac8c0", text: "#155d59" },
  { bg: "#f1ecff", border: "#aa95df", text: "#49327a" },
  { bg: "#eef7df", border: "#a9c86b", text: "#465d18" },
  { bg: "#fdebf4", border: "#d58db2", text: "#783255" },
  { bg: "#fff7d8", border: "#d7b84d", text: "#66500a" },
  { bg: "#e6f2fb", border: "#78aed2", text: "#1d526f" },
  { bg: "#f0eee9", border: "#b7a995", text: "#4d4033" },
  { bg: "#eaf4e8", border: "#8dbb84", text: "#2d5b26" },
];

function employeeDefaultSort(a, b) {
  const roleA = normalizeRole(a.role);
  const roleB = normalizeRole(b.role);

  const aIsTeamleiter = roleA === "teamleiter";
  const bIsTeamleiter = roleB === "teamleiter";

  if (aIsTeamleiter && !bIsTeamleiter) return -1;
  if (!aIsTeamleiter && bIsTeamleiter) return 1;

  return String(a.name || "").localeCompare(String(b.name || ""), "de", {
    sensitivity: "base",
  });
}

export default function WorkAssignments() {
  const session = getSession()?.user || null;
  const [currentUser, setCurrentUser] = useState(session);
  const [contractorLoadFailed, setContractorLoadFailed] = useState(false);
  const canViewAssignments =
    hasPermission(currentUser || session, "viewAssignments") || hasPermission(currentUser || session, "manageAssignments");
  const canManageAssignments = hasPermission(currentUser || session, "manageAssignments");
  const canEditAssignments = canManageAssignments && !contractorLoadFailed;
  const absenceSaveInFlight = useRef(false);

  const [weekAnchor, setWeekAnchor] = useState(() => formatLocalDate(new Date()));
  const [employees, setEmployees] = useState([]);
  const [projects, setProjects] = useState([]);
  const [projectSearch, setProjectSearch] = useState("");
  const [selectedProjectId, setSelectedProjectId] = useState("");
  const [selectedPlanMode, setSelectedPlanMode] = useState("project"); // "project" | "krank" | "urlaub" | "schule" | "za"
  const [schoolBlockEmployeeId, setSchoolBlockEmployeeId] = useState("");
  const [schoolBlockFrom, setSchoolBlockFrom] = useState("");
  const [schoolBlockTo, setSchoolBlockTo] = useState("");
  const [schoolBlockReplaceProjects, setSchoolBlockReplaceProjects] = useState(true);
  const [schoolBlockMessage, setSchoolBlockMessage] = useState("");
  const [assignments, setAssignments] = useState([]);
  const [timeOffRows, setTimeOffRows] = useState([]);
  const [contractorRows, setContractorRows] = useState([]);
  const [contractorIds, setContractorIds] = useState([]);
  const [employeeOrder, setEmployeeOrder] = useState([]);
  const [loading, setLoading] = useState(false);
  const [busyKey, setBusyKey] = useState("");
  const [error, setError] = useState("");
  const [dragEmployeeId, setDragEmployeeId] = useState(null);
  const [dragProjectId, setDragProjectId] = useState("");
  const [hoverRow, setHoverRow] = useState("");
  const [hoverCell, setHoverCell] = useState("");
  const projectRef = useRef(null);

  useEffect(() => {
    let cancelled = false;

    async function hydrateCurrentUser() {
      if (!session?.code && !session?.id) return;

      try {
        let query = supabase
          .from("employees")
          .select("id, code, name, role, active, disabled, is_test_employee, permissions")
          .limit(1);

        if (session?.code) query = query.eq("code", session.code);
        else if (session?.id) query = query.eq("id", session.id);

        const { data, error } = await query.maybeSingle();
        if (error) throw error;
        if (!cancelled && data) setCurrentUser((prev) => ({ ...(prev || {}), ...data }));
      } catch (e) {
        console.error("[WorkAssignments] current user load error:", e);
      }
    }

    hydrateCurrentUser();

    return () => {
      cancelled = true;
    };
  }, [session?.code, session?.id]);

  const weekDates = useMemo(() => getWeekDates(weekAnchor), [weekAnchor]);
  const weekDateStrings = useMemo(() => weekDates.map(formatLocalDate), [weekDates]);

  const weekLabel = useMemo(() => {
    const first = weekDates[0];
    const last = weekDates[4];
    return `KW ${getWeekNumber(weekAnchor)} · ${first.toLocaleDateString(
      "de-AT"
    )} – ${last.toLocaleDateString("de-AT")}`;
  }, [weekAnchor, weekDates]);

  const weekType = useMemo(() => getBuakWeekType(weekDateStrings[0]), [weekDateStrings]);
  const weekTypeLabel = weekType === "kurz" ? "Kurzwoche" : weekType === "lang" ? "Langwoche" : "";

  const dayStatusMap = useMemo(() => {
    const map = new Map();
    weekDateStrings.forEach((dateStr) => map.set(dateStr, getDayStatus(dateStr)));
    return map;
  }, [weekDateStrings]);

  const activeProjects = useMemo(
    () => projects.filter((project) => project.active !== false),
    [projects]
  );

  const projectMap = useMemo(() => {
    const map = new Map();
    for (const project of projects) {
      map.set(String(project.id), project);
    }
    return map;
  }, [projects]);

  const projectColorMap = useMemo(() => {
    const map = new Map();
    activeProjects.forEach((project, index) => {
      map.set(String(project.id), ACTIVE_PROJECT_COLORS[index % ACTIVE_PROJECT_COLORS.length]);
    });
    return map;
  }, [activeProjects]);

  const filteredProjects = useMemo(() => {
    const q = projectSearch.trim().toLowerCase();
    if (!q) return activeProjects;
    return activeProjects.filter((project) => {
      const haystack = `${project.cost_center || ""} ${project.name || ""}`.toLowerCase();
      return haystack.includes(q);
    });
  }, [activeProjects, projectSearch]);

  function getProjectColorStyle(projectId) {
    const color = projectColorMap.get(String(projectId));

    // Nur aktive Projekte bekommen Farben. Falls ein altes/deaktiviertes Projekt
    // noch in einer bestehenden Einteilung vorkommt, bleibt es neutral/grau.
    if (!color) {
      return {
        "--project-bg": "#f3f0eb",
        "--project-border": "#c8bbad",
        "--project-text": "#5f564d",
      };
    }

    return {
      "--project-bg": color.bg,
      "--project-border": color.border,
      "--project-text": color.text,
    };
  }

  const cellMap = useMemo(() => {
    const map = new Map();

    for (const row of assignments) {
      const key = `${row.employee_id}__${row.assignment_date}`;
      if (!map.has(key)) map.set(key, []);
      map.get(key).push(row);
    }

    for (const [key, rows] of map.entries()) {
      rows.sort((a, b) => a.id - b.id);
      map.set(key, rows);
    }

    return map;
  }, [assignments]);


  const timeOffMap = useMemo(() => {
    const map = new Map();

    for (const row of [...timeOffRows, ...contractorRows]) {
      const dateStr = String(row.work_date || "").slice(0, 10);
      if (!dateStr) continue;
      const key = `${row.employee_id}__${dateStr}`;
      if (!map.has(key)) map.set(key, []);
      map.get(key).push(row);
    }

    return map;
  }, [timeOffRows, contractorRows]);

  const weekSortMap = useMemo(() => {
    const map = new Map();

    for (const row of assignments) {
      const empId = String(row.employee_id);
      const current = map.get(empId);

      if (current == null || Number(row.sort_order || 0) < current) {
        map.set(empId, Number(row.sort_order || 0));
      }
    }

    return map;
  }, [assignments]);

  const orderedEmployees = useMemo(() => {
    const byId = new Map(employees.map((emp) => [String(emp.id), emp]));

    if (employeeOrder.length) {
      const ordered = employeeOrder.map((id) => byId.get(String(id))).filter(Boolean);
      const missing = employees
        .filter((emp) => !employeeOrder.includes(String(emp.id)))
        .sort(employeeDefaultSort);

      return [...ordered, ...missing];
    }

    return [...employees].sort((a, b) => {
      const sortA = weekSortMap.get(String(a.id));
      const sortB = weekSortMap.get(String(b.id));

      if (sortA != null && sortB != null && sortA !== sortB) return sortA - sortB;
      if (sortA != null && sortB == null) return -1;
      if (sortA == null && sortB != null) return 1;

      return employeeDefaultSort(a, b);
    });
  }, [employees, employeeOrder, weekSortMap]);

  const visibleAssignmentEmployees = useMemo(() => {
    if (canManageAssignments) return orderedEmployees;

    const currentEmployeeId = currentUser?.id || session?.id;
    if (!currentEmployeeId) return [];

    return orderedEmployees.filter(
      (employee) => String(employee.id) === String(currentEmployeeId)
    );
  }, [canManageAssignments, orderedEmployees, currentUser?.id, session?.id]);

  useEffect(() => {
    async function fetchEmployeesForAssignments() {
      const selectVariants = [
        "id, name, role, active, disabled, is_test_employee, vacation_entitlement_days, employment_periods, work_time_model, work_time_settings",
        "id, name, role, active, disabled, is_test_employee, urlaub_anspruch_tage",
        "id, name, role, active, disabled, is_test_employee, vacation_days",
        "id, name, role, active, disabled, is_test_employee",
        "id, name, role, active",
        "id, name, role",
      ];

      let lastError = null;

      for (const selectText of selectVariants) {
        try {
          const { data, error } = await supabase
            .from("employees")
            .select(selectText)
            .order("name", { ascending: true });

          if (error) throw error;

          return filterVisibleEmployeesForRole(data || [], currentUser?.role || session?.role).filter((employee) => {
            const role = normalizeRole(employee.role);
            const isOffice = role === "buchhaltung" || role === "verwaltung" || role === "buchhaltung/verwaltung";
            const isActive = employee.active !== false;
            const isEnabled = employee.disabled !== true;
            return !isOffice && isActive && isEnabled;
          });
        } catch (e) {
          lastError = e;
          console.warn("[WorkAssignments] employee select fallback:", selectText, e);
        }
      }

      throw lastError || new Error("Mitarbeiter konnten nicht geladen werden.");
    }

    async function fetchProjectsForAssignments() {
      const selectVariants = [
        "id, name, cost_center, active",
        "id, name, cost_center",
        "id, name, active",
        "id, name",
      ];

      let lastError = null;

      for (const selectText of selectVariants) {
        try {
          const { data, error } = await supabase
            .from("projects")
            .select(selectText)
            .order("name", { ascending: true });

          if (error) throw error;

          return data || [];
        } catch (e) {
          lastError = e;
          console.warn("[WorkAssignments] project select fallback:", selectText, e);
        }
      }

      throw lastError || new Error("Projekte konnten nicht geladen werden.");
    }

    async function bootstrap() {
      setError("");

      try {
        const [employeeData, projectData] = await Promise.all([
          fetchEmployeesForAssignments(),
          fetchProjectsForAssignments(),
        ]);

        setEmployees(employeeData);
        setProjects(projectData);
        setEmployeeOrder(
          employeeData.slice().sort(employeeDefaultSort).map((emp) => String(emp.id))
        );
      } catch (e) {
        console.error("[WorkAssignments] bootstrap error:", e);
        setError(e?.message || "Mitarbeiter oder Projekte konnten nicht geladen werden.");
      }
    }

    bootstrap();
  }, []);

  async function contractorRequest(url, options = {}) {
    const response = await fetch(url, {
      ...options, headers: { "Content-Type": "application/json", Authorization: `Bearer ${session?.gateToken || ""}` },
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || "Planungsstatus konnte nicht geladen werden.");
    return data;
  }

  function loadContractorAvailability(from, to) {
    return contractorRequest(`/api/contractor-availability?from=${from}&to=${to}`);
  }

  async function loadAssignments() {
    setLoading(true);
    setError("");

    try {
      const [assignmentsRes, timeOffRes, contractorRes] = await Promise.all([
        supabase
          .from("work_assignments")
          .select(`
            id,
            assignment_date,
            employee_id,
            project_id,
            sort_order
          `)
          .in("assignment_date", weekDateStrings)
          .order("assignment_date", { ascending: true })
          .order("sort_order", { ascending: true })
          .order("id", { ascending: true }),
        (async () => {
          const selectVariants = [
            "id, employee_id, work_date, note, za_hours, absence_type",
            "id, employee_id, work_date, note, za_hours",
            "id, employee_id, work_date, note",
          ];

          let lastError = null;
          for (const selectText of selectVariants) {
            try {
              const { data, error } = await supabase
                .from("time_entries")
                .select(selectText)
                .in("work_date", weekDateStrings)
                .order("work_date", { ascending: true });
              if (error) throw error;
              return { data, error: null };
            } catch (e) {
              lastError = e;
              console.warn("[WorkAssignments] time_entries select fallback:", selectText, e);
            }
          }
          return { data: [], error: lastError };
        })(),
        loadContractorAvailability(weekDateStrings[0], weekDateStrings[weekDateStrings.length - 1])
          .catch((error) => ({ error })),
      ]);

      setContractorLoadFailed(!!contractorRes.error);
      if (contractorRes.error) setError(`Status „Nicht da“ konnte nicht geladen werden. ${contractorRes.error.message} Die Planung ist bis dahin schreibgeschützt.`);
      setContractorIds((contractorRes.contractors || []).map((row) => String(row.employee_id)));
      setContractorRows((contractorRes.rows || []).map((row) => ({
        id: `contractor-${row.employee_id}-${row.unavailable_date}`, employee_id: row.employee_id,
        work_date: row.unavailable_date, planning_only: true,
      })));
      if (assignmentsRes.error) throw assignmentsRes.error;
      if (timeOffRes.error) throw timeOffRes.error;

      setAssignments(assignmentsRes.data || []);
      setTimeOffRows((timeOffRes.data || []).filter(isRelevantTimeOff));
    } catch (e) {
      console.error("[WorkAssignments] load error:", e);
      setAssignments([]);
      setTimeOffRows([]);
      setContractorRows([]);
      setError("Arbeitseinteilung konnte nicht geladen werden.");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadAssignments();
  }, [weekAnchor]);

  function shiftWeek(direction) {
    const start = startOfWeek(weekAnchor);
    start.setDate(start.getDate() + direction * 7);
    start.setHours(12, 0, 0, 0);
    setWeekAnchor(formatLocalDate(start));
  }


  useEffect(() => {
    function handlePrevWeek() {
      shiftWeek(-1);
    }

    function handleNextWeek() {
      shiftWeek(1);
    }

    window.addEventListener("hbz-prev-week", handlePrevWeek);
    window.addEventListener("hbz-next-week", handleNextWeek);

    return () => {
      window.removeEventListener("hbz-prev-week", handlePrevWeek);
      window.removeEventListener("hbz-next-week", handleNextWeek);
    };
  }, [weekAnchor]);

  function getCellRows(employeeId, dateStr) {
    return cellMap.get(`${employeeId}__${dateStr}`) || [];
  }

  function getTimeOffRows(employeeId, dateStr) {
    return timeOffMap.get(`${employeeId}__${dateStr}`) || [];
  }

  function getNextSortOrderForEmployee(employeeId) {
    const position = orderedEmployees.findIndex(
      (emp) => String(emp.id) === String(employeeId)
    );
    return position >= 0 ? position + 1 : orderedEmployees.length + 1;
  }

  async function persistEmployeeOrder(nextOrder) {
    try {
      setBusyKey("persist-employee-order");

      const positionMap = new Map(
        nextOrder.map((employeeId, index) => [String(employeeId), index + 1])
      );

      for (const employeeId of nextOrder) {
        const employeeRows = assignments
          .filter((row) => String(row.employee_id) === String(employeeId))
          .map((row) => row.id);

        if (!employeeRows.length) continue;

        const { error } = await supabase
          .from("work_assignments")
          .update({ sort_order: positionMap.get(String(employeeId)) || 0 })
          .in("id", employeeRows);

        if (error) throw error;
      }

      await loadAssignments();
    } catch (e) {
      console.error("[WorkAssignments] persist employee order error:", e);
      alert(
        e?.message ||
          e?.details ||
          e?.hint ||
          JSON.stringify(e) ||
          "Mitarbeiter-Reihenfolge konnte nicht gespeichert werden."
      );
    } finally {
      setBusyKey("");
    }
  }


  async function markAssignmentChanged(employeeId, dateStr) {
    if (!employeeId || !dateStr) return;

    try {
      const { error } = await supabase
        .from("work_assignment_push_pending")
        .upsert(
          {
            employee_id: Number(employeeId),
            assignment_date: dateStr,
            changed_at: new Date().toISOString(),
          },
          { onConflict: "employee_id,assignment_date" }
        );

      if (error) {
        console.warn("[WorkAssignments] push pending not saved:", error);
      }
    } catch (e) {
      console.warn("[WorkAssignments] push pending error:", e);
    }
  }

  async function addProjectToCell(employeeId, dateStr, projectId) {
    if (!canEditAssignments || !projectId) return;
    if (!isEmployedOn(employees.find(e=>String(e.id)===String(employeeId)), dateStr)) { alert("Außerhalb des Beschäftigungszeitraums. Bitte Eintritt/Austritt prüfen."); return; }

    const status = dayStatusMap.get(dateStr) || getDayStatus(dateStr);
    if (status.isHoliday) {
      alert(`Dieser Tag ist ein Feiertag (${status.holidayName}) und kann in der Arbeitseinteilung nicht überschrieben werden.`);
      return;
    }

    const existingTimeOff = getTimeOffRows(employeeId, dateStr);
    if (existingTimeOff.some(isRelevantTimeOff)) {
      alert("An diesem Tag ist bereits eine Abwesenheit oder „Nicht da“ eingetragen. Die Einteilung wird nicht überschrieben.");
      return;
    }

    const projectIdValue = String(projectId).trim();
    if (!projectIdValue) {
      alert("Fehler: Projekt-ID fehlt oder ist ungültig.");
      return;
    }

    const existing = getCellRows(employeeId, dateStr).some(
      (row) => String(row.project_id) === projectIdValue
    );

    if (existing) return;

    try {
      setBusyKey(`add-${employeeId}-${dateStr}-${projectIdValue}`);

      const payload = {
        employee_id: Number(employeeId),
        assignment_date: dateStr,
        project_id: projectIdValue,
        sort_order: getNextSortOrderForEmployee(employeeId),
      };

      const { error } = await supabase.from("work_assignments").insert(payload);

      if (error) {
        console.error("[WorkAssignments] insert payload:", payload);
        throw error;
      }

      await markAssignmentChanged(employeeId, dateStr);
      await loadAssignments();
    } catch (e) {
      console.error("[WorkAssignments] add project error:", e);
      alert(
        e?.message ||
          e?.details ||
          e?.hint ||
          JSON.stringify(e) ||
          "Projekt konnte nicht hinzugefügt werden."
      );
    } finally {
      setBusyKey("");
    }
  }

  async function removeProject(rowId) {
    if (!canEditAssignments) return;
    const rowToRemove = assignments.find((row) => String(row.id) === String(rowId));
    if (!window.confirm("Projekt aus der Arbeitseinteilung entfernen?")) return;

    try {
      setBusyKey(`remove-${rowId}`);

      const { error } = await supabase
        .from("work_assignments")
        .delete()
        .eq("id", rowId);

      if (error) throw error;

      if (rowToRemove) {
        await markAssignmentChanged(rowToRemove.employee_id, rowToRemove.assignment_date);
      }
      await loadAssignments();
    } catch (e) {
      console.error("[WorkAssignments] remove project error:", e);
      alert(
        e?.message ||
          e?.details ||
          e?.hint ||
          JSON.stringify(e) ||
          "Projekt konnte nicht gelöscht werden."
      );
    } finally {
      setBusyKey("");
    }
  }

  async function onCellClick(employeeId, dateStr) {
    if (!canEditAssignments) return;
    if (!isEmployedOn(employees.find(e=>String(e.id)===String(employeeId)), dateStr)) { alert("Außerhalb des Beschäftigungszeitraums. Bitte Eintritt/Austritt prüfen."); return; }

    if (selectedPlanMode === "nicht_da") {
      await setContractorUnavailable(employeeId, dateStr, true);
      return;
    }
    if (selectedPlanMode === "buak_frei" || selectedPlanMode === "krank" || selectedPlanMode === "urlaub" || selectedPlanMode === "schule" || selectedPlanMode === "za") {
      await addAbsenceToCell(employeeId, dateStr, selectedPlanMode);
      return;
    }

    const projectIdValue = selectedProjectId || projectRef.current?.value?.trim();

    if (!projectIdValue) {
      alert("Bitte oben ein Projekt oder Abwesenheit auswählen und danach in die gewünschte Zelle klicken.");
      return;
    }

    await addProjectToCell(employeeId, dateStr, projectIdValue);
  }

  function selectProject(projectId) {
    const value = String(projectId || "").trim();
    setSelectedPlanMode("project");
    setSelectedProjectId(value);
    if (projectRef.current) projectRef.current.value = value;
  }

  function onPaletteProjectDragStart(e, projectId) {
    if (!canEditAssignments) return;

    const projectIdValue = String(projectId || "").trim();
    if (!projectIdValue) {
      e.preventDefault();
      return;
    }

    selectProject(projectIdValue);
    e.dataTransfer.clearData();
    e.dataTransfer.setData("projectId", projectIdValue);
    e.dataTransfer.setData("text/plain", projectIdValue);
    e.dataTransfer.effectAllowed = "copy";
    setDragProjectId(projectIdValue);
  }

  function onProjectDragStart(e) {
    if (!canEditAssignments) return;

    const projectIdValue = selectedProjectId || projectRef.current?.value?.trim();

    if (!projectIdValue) {
      e.preventDefault();
      alert("Bitte zuerst oben ein Projekt antippen oder direkt ziehen.");
      return;
    }

    e.dataTransfer.clearData();
    e.dataTransfer.setData("projectId", projectIdValue);
    e.dataTransfer.setData("text/plain", projectIdValue);
    e.dataTransfer.effectAllowed = "copy";
    setDragProjectId(projectIdValue);
  }

  function onProjectDragEnd() {
    setDragProjectId("");
  }

  async function onCellDrop(e, employeeId, dateStr) {
    e.preventDefault();
    if (!canEditAssignments) return;

    const droppedProjectId =
      e.dataTransfer.getData("projectId") ||
      e.dataTransfer.getData("text/plain") ||
      dragProjectId ||
      selectedProjectId ||
      projectRef.current?.value?.trim() ||
      "";

    if (!droppedProjectId) {
      alert("Fehler: Projekt-ID fehlt oder ist ungültig.");
      return;
    }

    await addProjectToCell(employeeId, dateStr, droppedProjectId);
    setHoverCell("");
    setDragProjectId("");
  }

  function onEmployeeDragStart(e, employeeId) {
    if (!canEditAssignments) return;
    e.dataTransfer.clearData();
    e.dataTransfer.setData("employeeId", String(employeeId));
    e.dataTransfer.effectAllowed = "move";
    setDragEmployeeId(String(employeeId));
  }

  function onEmployeeDragEnd() {
    setDragEmployeeId(null);
  }

  async function onRowDrop(e, targetEmployeeId) {
    e.preventDefault();
    if (!canEditAssignments) return;

    const droppedEmployeeId =
      e.dataTransfer.getData("employeeId") || dragEmployeeId || "";

    if (!droppedEmployeeId) return;
    if (String(droppedEmployeeId) === String(targetEmployeeId)) return;

    const currentOrder = orderedEmployees.map((emp) => String(emp.id));
    const fromIndex = currentOrder.findIndex(
      (id) => id === String(droppedEmployeeId)
    );
    const toIndex = currentOrder.findIndex(
      (id) => id === String(targetEmployeeId)
    );

    if (fromIndex < 0 || toIndex < 0) return;

    const nextOrder = [...currentOrder];
    const [moved] = nextOrder.splice(fromIndex, 1);
    nextOrder.splice(toIndex, 0, moved);

    setEmployeeOrder(nextOrder);
    setDragEmployeeId(null);
    setHoverRow("");

    await persistEmployeeOrder(nextOrder);
  }


  function roundVacationDays(value) {
    return Math.round((Number(value || 0) + Number.EPSILON) * 100) / 100;
  }

  function vacationEntitlementDays(emp) {
    return Number(emp?.vacation_entitlement_days ?? emp?.urlaub_anspruch_tage ?? emp?.vacation_days ?? 0) || 0;
  }

  async function changeVacationCurrentDays(employee, deltaDays, auditNote = "Urlaubskorrektur") {
    if (!employee?.id || !Number.isFinite(Number(deltaDays)) || Number(deltaDays) === 0) return;

    const before = vacationEntitlementDays(employee);
    const nextDays = roundVacationDays(before + Number(deltaDays));

    const vacationColumn = Object.prototype.hasOwnProperty.call(employee, "vacation_entitlement_days")
      ? "vacation_entitlement_days"
      : Object.prototype.hasOwnProperty.call(employee, "urlaub_anspruch_tage")
        ? "urlaub_anspruch_tage"
        : Object.prototype.hasOwnProperty.call(employee, "vacation_days")
          ? "vacation_days"
          : "vacation_entitlement_days";

    const { error: updateError } = await supabase
      .from("employees")
      .update({ [vacationColumn]: nextDays })
      .eq("id", employee.id);
    if (updateError) throw updateError;

    try {
      await supabase.from("vacation_adjustments").insert({
        employee_id: String(employee.id),
        adjustment_date: formatLocalDate(new Date()),
        days: Number(deltaDays),
        note: auditNote,
      });
    } catch (auditError) {
      console.warn("[WorkAssignments] vacation audit not saved:", auditError);
    }

    setEmployees((list) =>
      (list || []).map((emp) =>
        String(emp.id) === String(employee.id)
          ? { ...emp, vacation_entitlement_days: nextDays, urlaub_anspruch_tage: nextDays, vacation_days: nextDays }
          : emp
      )
    );
  }

  async function setContractorUnavailable(employeeId, dateStr, unavailable) {
    if (!canEditAssignments) return;
    if (unavailable && getDayStatus(dateStr).isHoliday) {
      alert("Dieser Tag ist bereits als Feiertag gekennzeichnet.");
      return;
    }
    if (!contractorIds.includes(String(employeeId))) {
      alert("Dieser Status ist für diese Person nicht freigeschaltet.");
      return;
    }
    if (!unavailable && !window.confirm("Nicht da aus der Arbeitseinteilung entfernen?")) return;
    try {
      setBusyKey(`delete-nicht_da-contractor-${employeeId}-${dateStr}`);
      await ensureMonthUnlocked(supabase, dateStr);
      await contractorRequest("/api/contractor-availability", {
        method: "POST", body: JSON.stringify({ employee_id: Number(employeeId), date: dateStr, unavailable }),
      });
      await markAssignmentChanged(employeeId, dateStr);
      await loadAssignments();
    } catch (error) {
      alert(error?.message || "Planungsstatus konnte nicht gespeichert werden.");
    } finally {
      setBusyKey("");
    }
  }

  async function addAbsenceToCell(employeeId, dateStr, kind) {
    if (!canEditAssignments || absenceSaveInFlight.current) return;

    const normalizedKind = kind === "buak_frei" ? "buak_frei" : kind === "za" ? "za" : kind === "urlaub" ? "urlaub" : kind === "schule" ? "schule" : "krank";
    const label = timeOffLabel(normalizedKind);
    const status = dayStatusMap.get(dateStr) || getDayStatus(dateStr);

    if (status.isHoliday) {
      alert(`Dieser Tag ist ein Feiertag (${status.holidayName}) und kann nicht als ${label} eingetragen werden.`);
      return;
    }

    const employee = employees.find((emp) => String(emp.id) === String(employeeId));
    if (normalizedKind === "buak_frei" && !isEmployeeBuakFreeDay(employee, dateStr)) {
      alert("BUAK frei ist nur an einem laut BUAK-Kalender freien Arbeitstag und für Mitarbeiter mit BUAK-Arbeitszeitmodell möglich.");
      return;
    }
    const existingTimeOff = getTimeOffRows(employeeId, dateStr);
    if (existingTimeOff.length > 0) {
      alert("An diesem Tag ist bereits eine Abwesenheit oder „Nicht da“ eingetragen.");
      return;
    }

    const existingAssignments = getCellRows(employeeId, dateStr);
    if (existingAssignments.length > 0) {
      const ok = window.confirm(`${label} eintragen und vorhandene Projekte für diesen Tag entfernen?`);
      if (!ok) return;
    }

    let start = 0;
    let end = 0;

    if (normalizedKind === "krank") {
      const workDay = getEmployeeWorkDay(employee || null, dateStr);
      start = workDay?.active ? hmToMinutes(workDay.start) : 7 * 60;
      const requiredMinutes = Number(workDay?.requiredMinutes || 0);

      if (requiredMinutes <= 0) {
        alert("Für diesen Tag gibt es laut Arbeitszeitmodell keine Sollzeit. Krank wird daher nicht eingetragen.");
        return;
      }

      end = start + requiredMinutes;
    }

    const zaHours = normalizedKind === "za"
      ? Number(getEmployeeWorkDay(employee || null, dateStr)?.requiredMinutes || 0) / 60
      : 0;
    if (normalizedKind === "za" && zaHours <= 0) {
      alert("Für diesen Tag gibt es laut Arbeitszeitmodell keine Sollzeit. ZA wird daher nicht eingetragen.");
      return;
    }

    const assignmentIds = existingAssignments.map((row) => row.id);
    const payload = {
      employee_id: Number(employeeId),
      work_date: dateStr,
      project_id: null,
      project: null,
      start_min: start,
      end_min: end,
      break_min: 0,
      travel_minutes: 0,
      travel_cost_center: "FAHRZEIT",
      crane_hours: 0,
      private_pkw_km: 0,
      absence_type: normalizedKind,
      za_hours: zaHours,
      bad_weather: false,
      bad_weather_minutes: 0,
      weather_auto: null,
      weather_manual: null,
      weather_final: null,
      note: normalizedKind === "buak_frei"
        ? "[BUAK frei] laut Arbeitszeitkalender, aus Arbeitseinteilung eingetragen"
        : normalizedKind === "za"
        ? "[Zeitausgleich] aus Arbeitseinteilung eingetragen"
        : normalizedKind === "urlaub"
        ? "[Urlaub] aus Arbeitseinteilung eingetragen"
        : normalizedKind === "schule"
          ? "[Schule] Berufsschule aus Arbeitseinteilung eingetragen"
        : "[Krank] aus Arbeitseinteilung eingetragen",
    };

    try {
      absenceSaveInFlight.current = true;
      await ensureMonthUnlocked(supabase, dateStr);
      setBusyKey(`${normalizedKind}-${employeeId}-${dateStr}`);
      if (normalizedKind === "za" || normalizedKind === "buak_frei") {
        const { data: existingEntries, error: entryError } = await supabase
          .from("time_entries").select("id")
          .eq("employee_id", employeeId).eq("work_date", dateStr).limit(1);
        if (entryError) throw entryError;
        if (existingEntries?.length) {
          alert(`An diesem Tag gibt es bereits eine Zeitbuchung. ${label} kann hier nicht zusätzlich eingetragen werden.`);
          return;
        }
      }

      // Preserve the existing plan if saving the new BUAK marker fails.
      const savedBuakRows = normalizedKind === "buak_frei" && assignmentIds.length > 0
        ? await createTimeEntries(supabase, payload) : [];
      if (assignmentIds.length > 0) {
        const { error: deleteAssignmentError } = await supabase
          .from("work_assignments")
          .delete()
          .in("id", assignmentIds);
        if (deleteAssignmentError) {
          for (const row of savedBuakRows) await deleteTimeEntry(supabase, row.id);
          throw deleteAssignmentError;
        }
      }

      if (savedBuakRows.length === 0) await createTimeEntries(supabase, payload);

      if (normalizedKind === "urlaub" && employee) {
        await changeVacationCurrentDays(employee, -1, `Urlaub aus Arbeitseinteilung eingetragen: ${dateStr}`);
      }

      await markAssignmentChanged(employeeId, dateStr);
      await loadAssignments();
    } catch (e) {
      console.error(`[WorkAssignments] ${normalizedKind} insert error:`, e);
      alert(e?.message || e?.details || e?.hint || JSON.stringify(e) || `${label} konnte nicht eingetragen werden.`);
    } finally {
      absenceSaveInFlight.current = false;
      setBusyKey("");
    }
  }

  async function addSchoolBlock() {
    if (!canEditAssignments) return;

    setSchoolBlockMessage("");

    const employeeId = String(schoolBlockEmployeeId || "").trim();
    if (!employeeId) {
      alert("Bitte zuerst den Lehrling/Mitarbeiter auswählen.");
      return;
    }

    const employee = employees.find((emp) => String(emp.id) === employeeId);
    if (!employee) {
      alert("Mitarbeiter wurde nicht gefunden.");
      return;
    }

    const allDates = getDatesBetweenInclusive(schoolBlockFrom, schoolBlockTo);
    if (!allDates.length) {
      alert("Bitte Von- und Bis-Datum für die Berufsschule eintragen.");
      return;
    }

    const schoolDates = allDates.filter((dateStr) => {
      const status = getDayStatus(dateStr);
      const workDay = getEmployeeWorkDay(employee || null, dateStr);
      const requiredMinutes = Number(workDay?.requiredMinutes || 0);
      return !status.isHoliday && requiredMinutes > 0;
    });

    if (!schoolDates.length) {
      alert("In diesem Zeitraum gibt es laut Arbeitszeitmodell keine Schultage zum Eintragen.");
      return;
    }

    const ok = window.confirm(
      `Schule/Berufsschule für ${employee.name || employee.code || "Mitarbeiter"} eintragen?\n\n` +
      `Zeitraum: ${schoolDates[0]} bis ${schoolDates[schoolDates.length - 1]}\n` +
      `Arbeitstage: ${schoolDates.length}\n\n` +
      "Schule zählt neutral: keine Fehlstunden, keine Plusstunden, kein Taggeld und keine Projektstunden."
    );
    if (!ok) return;

    try {
      await Promise.all(schoolDates.map((dateStr) => ensureMonthUnlocked(supabase, dateStr)));
      setBusyKey("school-block");

      const [existingAbsenceRes, existingAssignmentRes] = await Promise.all([
        supabase
          .from("time_entries")
          .select("id, employee_id, work_date, note, za_hours, absence_type")
          .eq("employee_id", Number(employeeId))
          .gte("work_date", schoolDates[0])
          .lte("work_date", schoolDates[schoolDates.length - 1]),
        supabase
          .from("work_assignments")
          .select("id, employee_id, assignment_date")
          .eq("employee_id", Number(employeeId))
          .gte("assignment_date", schoolDates[0])
          .lte("assignment_date", schoolDates[schoolDates.length - 1]),
      ]);

      if (existingAbsenceRes.error) throw existingAbsenceRes.error;
      if (existingAssignmentRes.error) throw existingAssignmentRes.error;

      const schoolDateSet = new Set(schoolDates);
      const occupiedDates = new Set(
        (existingAbsenceRes.data || [])
          .filter((row) => schoolDateSet.has(String(row.work_date || "").slice(0, 10)))
          .filter(isRelevantTimeOff)
          .map((row) => String(row.work_date || "").slice(0, 10))
      );

      const contractorAvailability = await loadContractorAvailability(schoolDates[0], schoolDates[schoolDates.length - 1]);
      for (const row of contractorAvailability.rows || []) {
        if (String(row.employee_id) === String(employeeId)) occupiedDates.add(row.unavailable_date);
      }
      const datesToInsert = schoolDates.filter((dateStr) => !occupiedDates.has(dateStr));

      if (schoolBlockReplaceProjects) {
        const assignmentIds = (existingAssignmentRes.data || [])
          .filter((row) => schoolDateSet.has(String(row.assignment_date || "").slice(0, 10)))
          .map((row) => row.id)
          .filter(Boolean);

        if (assignmentIds.length > 0) {
          const { error: deleteAssignmentError } = await supabase
            .from("work_assignments")
            .delete()
            .in("id", assignmentIds);
          if (deleteAssignmentError) throw deleteAssignmentError;
        }
      }

      if (datesToInsert.length > 0) {
        await createTimeEntries(
          supabase,
          datesToInsert.map((dateStr) => ({
            employee_id: Number(employeeId),
            work_date: dateStr,
            project_id: null,
            project: null,
            start_min: 0,
            end_min: 0,
            break_min: 0,
            travel_minutes: 0,
            travel_cost_center: "FAHRZEIT",
            crane_hours: 0,
            private_pkw_km: 0,
            absence_type: "schule",
            za_hours: 0,
            bad_weather: false,
            bad_weather_minutes: 0,
            weather_auto: null,
            weather_manual: null,
            weather_final: null,
            note: "[Schule] Berufsschule aus Arbeitseinteilung eingetragen",
          }))
        );
      }

      await Promise.all(schoolDates.map((dateStr) => markAssignmentChanged(employeeId, dateStr)));
      await loadAssignments();

      const skipped = schoolDates.length - datesToInsert.length;
      setSchoolBlockMessage(
        `Schule eingetragen: ${datesToInsert.length} Tag${datesToInsert.length === 1 ? "" : "e"}.` +
        (skipped > 0 ? ` ${skipped} Tag${skipped === 1 ? "" : "e"} waren bereits mit Urlaub/Krank/ZA/Schule belegt und wurden übersprungen.` : "")
      );
      setSelectedPlanMode("schule");
      setSelectedProjectId("");
      if (projectRef.current) projectRef.current.value = "";
    } catch (e) {
      console.error("[WorkAssignments] school block insert error:", e);
      alert(e?.message || e?.details || e?.hint || JSON.stringify(e) || "Schulblock konnte nicht eingetragen werden.");
    } finally {
      setBusyKey("");
    }
  }

  async function deleteAbsenceEntry(row) {
    if (!canEditAssignments || !row?.id) return;

    if (row.planning_only) {
      await setContractorUnavailable(row.employee_id, row.work_date, false);
      return;
    }
    const kind = getTimeOffKind(row);
    if (!isRelevantTimeOff(row)) return;

    const label = timeOffLabel(kind);
    const dateStr = String(row.work_date || "").slice(0, 10);
    if (!window.confirm(`${label} aus der Arbeitseinteilung löschen?`)) return;

    try {
      await ensureMonthUnlocked(supabase, dateStr);
      setBusyKey(`delete-${kind}-${row.id}`);
      await deleteTimeEntry(supabase, row.id, { entry: row });

      await markAssignmentChanged(row.employee_id, dateStr);
      await loadAssignments();
    } catch (e) {
      console.error(`[WorkAssignments] ${kind} delete error:`, e);
      alert(e?.message || e?.details || e?.hint || JSON.stringify(e) || `${label} konnte nicht gelöscht werden.`);
    } finally {
      setBusyKey("");
    }
  }

  const compactRowsByDate = useMemo(() => {
    return weekDateStrings.map((dateStr) => {
      const dayRows = visibleAssignmentEmployees
        .map((employee) => ({
          employee,
          rows: getCellRows(employee.id, dateStr),
          timeOff: getTimeOffRows(employee.id, dateStr),
        }))
        .filter((entry) => entry.rows.length > 0 || entry.timeOff.length > 0 || isEmployeeBuakFreeDay(entry.employee, dateStr));

      return { dateStr, rows: dayRows };
    });
  }, [weekDateStrings, visibleAssignmentEmployees, cellMap, timeOffMap]);

  return (
    <div className="workassign-dispo-page">
      <div className="workassign-dispo-head hbz-card">
        <div className="workassign-dispo-head-top">
          <div>
            <div className="workassign-dispo-kicker">Planung</div>
            <h2 className="workassign-dispo-title">Arbeitseinteilung</h2>
            <div className="workassign-dispo-subtitle">{weekLabel} {weekTypeLabel ? <span className={`workassign-week-badge ${weekType === "kurz" ? "short" : "long"}`}>{weekTypeLabel}</span> : null}</div>
          </div>

          <div className="workassign-dispo-actions">
            <button className="hbz-btn" type="button" onClick={() => shiftWeek(-1)}>
              ← KW zurück
            </button>
            <button
              className="hbz-btn"
              type="button"
              onClick={() => setWeekAnchor(formatLocalDate(new Date()))}
            >
              Diese KW
            </button>
            <button className="hbz-btn" type="button" onClick={() => shiftWeek(1)}>
              KW vor →
            </button>
          </div>
        </div>

        <div className="workassign-dispo-toolbar">
            <div className="help">
            {canEditAssignments
              ? "Projekt oder Abwesenheit auswählen und danach in die gewünschte Zelle klicken. BUAK-freie Tage werden laut Arbeitszeitmodell angezeigt."
              : "Hier siehst du die Arbeitseinteilung der Woche. Änderungen sind mit deinem Benutzer nicht erlaubt."}
          </div>

          <div className="field-inline workassign-dispo-datefield">
            <label className="hbz-label">Woche auswählen</label>
            <input
              type="date"
              className="hbz-input"
              value={weekAnchor}
              onChange={(e) => setWeekAnchor(e.target.value)}
            />
          </div>
        </div>

        <div className="workassign-legend">
          <span><i className="legend-dot legend-green" /> eingeteilt</span>
          <span><i className="legend-dot legend-yellow" /> offen</span>
          <span><i className="legend-dot legend-red" /> keine Einteilung</span>
          <span><i className="legend-dot legend-holiday" /> Feiertag gesperrt</span>
          <span><i className="legend-dot legend-short" /> BUAK frei laut Kalender / überschreibbar</span>
        </div>

        {error ? <div className="year-error-box">{error}</div> : null}
      </div>

      {canEditAssignments ? (
      <div className="hbz-card workassign-absence-card" style={{ marginBottom: 12 }}>
        <div className="workassign-project-palette-head">
          <div>
            <div className="month-card-title">Abwesenheit</div>
            <div className="help">Abwesenheit auswählen und danach unten in die gewünschte Zelle klicken.</div>
          </div>
          {selectedPlanMode !== "project" ? <span className="badge">{`${timeOffLabel(selectedPlanMode)} aktiv`}</span> : null}
        </div>

        <div className="workassign-absence-tools" style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 8 }}>
          <button
            type="button"
            className={`hbz-chip ${selectedPlanMode === "buak_frei" ? "active" : ""}`}
            aria-pressed={selectedPlanMode === "buak_frei"}
            onClick={() => { setSelectedPlanMode("buak_frei"); setSelectedProjectId(""); if (projectRef.current) projectRef.current.value = ""; }}
            title="Laut BUAK-Kalender frei: keine Stunden, kein Urlaubs- oder ZA-Abzug, keine Diäten"
          >
            BUAK frei
          </button>
          <button
            type="button"
            className={`hbz-chip ${selectedPlanMode === "krank" ? "active" : ""}`}
            onClick={() => { setSelectedPlanMode("krank"); setSelectedProjectId(""); if (projectRef.current) projectRef.current.value = ""; }}
            title="Krank auswählen und danach unten in die Zelle klicken"
          >
            Krank
          </button>
          <button
            type="button"
            className={`hbz-chip ${selectedPlanMode === "urlaub" ? "active" : ""}`}
            onClick={() => { setSelectedPlanMode("urlaub"); setSelectedProjectId(""); if (projectRef.current) projectRef.current.value = ""; }}
            title="Urlaub auswählen und danach unten in die Zelle klicken"
          >
            Urlaub
          </button>
          <button
            type="button"
            className={`hbz-chip ${selectedPlanMode === "za" ? "active" : ""}`}
            aria-pressed={selectedPlanMode === "za"}
            onClick={() => { setSelectedPlanMode("za"); setSelectedProjectId(""); if (projectRef.current) projectRef.current.value = ""; }}
            title="Zeitausgleich für den ganzen Tag gemäß Sollstunden eintragen"
          >
            ZA
          </button>
          <button
            type="button"
            className={`hbz-chip ${selectedPlanMode === "schule" ? "active" : ""}`}
            onClick={() => { setSelectedPlanMode("schule"); setSelectedProjectId(""); if (projectRef.current) projectRef.current.value = ""; }}
            title="Schule/Berufsschule auswählen und danach unten in die Zelle klicken"
          >
            Schule
          </button>
          <button
            type="button"
            className={`hbz-chip ${selectedPlanMode === "nicht_da" ? "active" : ""}`}
            aria-pressed={selectedPlanMode === "nicht_da"}
            onClick={() => { setSelectedPlanMode("nicht_da"); setSelectedProjectId(""); if (projectRef.current) projectRef.current.value = ""; }}
            title="Nicht da auswählen und danach auf den gewünschten Tag klicken"
          >Nicht da</button>
          <button
            type="button"
            className="hbz-btn"
            onClick={() => { setSelectedPlanMode("project"); setSelectedProjectId(""); if (projectRef.current) projectRef.current.value = ""; }}
          >
            Abwesenheit aus
          </button>
        </div>

        <details className="workassign-school-block">
          <summary>
            <span>Berufsschulblock eintragen</span>
            <small>für längere Lehrlings-Schulzeiten</small>
          </summary>
          <div className="workassign-project-tools no-dropdown" style={{ marginTop: 8 }}>
            <div className="hbz-col">
              <label className="hbz-label">Mitarbeiter / Lehrling</label>
              <select className="hbz-input" value={schoolBlockEmployeeId} onChange={(e) => setSchoolBlockEmployeeId(e.target.value)}>
                <option value="">Bitte auswählen…</option>
                {orderedEmployees.map((employee) => (
                  <option key={employee.id} value={employee.id}>{employee.name || employee.code}</option>
                ))}
              </select>
            </div>
            <div className="hbz-col">
              <label className="hbz-label">Von</label>
              <input className="hbz-input" type="date" value={schoolBlockFrom} onChange={(e) => setSchoolBlockFrom(e.target.value)} />
            </div>
            <div className="hbz-col">
              <label className="hbz-label">Bis</label>
              <input className="hbz-input" type="date" value={schoolBlockTo} onChange={(e) => setSchoolBlockTo(e.target.value)} />
            </div>
            <div className="hbz-col-auto">
              <label className="hbz-label">&nbsp;</label>
              <button className="hbz-btn primary" type="button" onClick={addSchoolBlock} disabled={busyKey === "school-block"}>
                {busyKey === "school-block" ? "Trage ein…" : "Schulblock eintragen"}
              </button>
            </div>
          </div>
          <label className="help" style={{ display: "flex", alignItems: "center", gap: 8, marginTop: 8 }}>
            <input type="checkbox" checked={schoolBlockReplaceProjects} onChange={(e) => setSchoolBlockReplaceProjects(e.target.checked)} />
            Vorhandene Projekte im Zeitraum durch Schule ersetzen
          </label>
          <div className="help">Schule zählt neutral: keine Fehlstunden, keine Plusstunden, kein Taggeld und keine Projektstunden.</div>
          {schoolBlockMessage ? <div className="success-box" style={{ marginTop: 8 }}>{schoolBlockMessage}</div> : null}
        </details>
      </div>
      ) : null}

      {canEditAssignments ? (
      <div className="hbz-card workassign-project-palette-card">
        <div className="workassign-project-palette-head">
          <div>
            <div className="month-card-title">Aktive Projekte</div>
            <div className="help">Farben gelten nur für aktive Projekte in dieser Ansicht. Projekt antippen oder direkt in die Zelle ziehen.</div>
          </div>
          <span className="badge">{activeProjects.length} aktiv</span>
        </div>

        <div className="workassign-project-tools no-dropdown">
          <div className="hbz-col">
            <label className="hbz-label">Projekt suchen</label>
            <input
              className="hbz-input"
              value={projectSearch}
              onChange={(e) => setProjectSearch(e.target.value)}
              placeholder="Kostenstelle oder Projektname…"
            />
          </div>
          <div className="hbz-col-auto workassign-project-actions">
            <button
              type="button"
              className="hbz-btn"
              onClick={() => { setSelectedPlanMode("project"); selectProject(""); }}
            >
              Auswahl löschen
            </button>
          </div>
        </div>

        <div className="workassign-project-palette visible-project-list">
          {filteredProjects.length === 0 ? (
            <div className="workassign-project-empty">Kein aktives Projekt gefunden.</div>
          ) : (
            filteredProjects.map((project) => (
              <button
                key={project.id}
                type="button"
                className={`workassign-project-token color-token ${String(selectedProjectId) === String(project.id) ? "active" : ""}`}
                style={getProjectColorStyle(project.id)}
                draggable={canEditAssignments}
                onClick={() => selectProject(project.id)}
                onDragStart={(e) => onPaletteProjectDragStart(e, project.id)}
                onDragEnd={onProjectDragEnd}
                title="Projekt ziehen oder antippen"
              >
                <span className="project-color-dot" />
                <span>{projectLabel(project)}</span>
              </button>
            ))
          )}
        </div>
      </div>
      ) : null}

      <div className="hbz-card workassign-matrix-card">
        {!canViewAssignments ? (
          <div className="year-error-box">Du hast keine Berechtigung für die Arbeitseinteilung.</div>
        ) : loading ? (
          <div className="month-empty-state">Lade Arbeitseinteilung…</div>
        ) : !canEditAssignments ? (
          <div className="workassign-list-view">
            {compactRowsByDate.every((day) => day.rows.length === 0) ? (
              <div className="month-empty-state">Für diese Woche ist noch keine Arbeitseinteilung eingetragen.</div>
            ) : (
              compactRowsByDate.map((day) => {
                const projectsForDay = day.rows.flatMap((entry) => entry.rows);
                const timeOffForDay = day.rows.flatMap((entry) => entry.timeOff || []);
                const status = dayStatusMap.get(day.dateStr) || getDayStatus(day.dateStr);
                const buakFree = day.rows.some((entry) => isEmployeeBuakFreeDay(entry.employee, day.dateStr));
                const rowClass = status.isHoliday
                  ? "holiday"
                  : buakFree && projectsForDay.length === 0 && timeOffForDay.length === 0
                    ? "short-free"
                    : projectsForDay.length > 0
                      ? "assigned"
                      : timeOffForDay.length > 0
                        ? "assigned"
                        : "missing";

                return (
                  <div className={`workassign-compact-row ${rowClass}`} key={day.dateStr}>
                    <div className="workassign-compact-date">
                      <strong>{dayShort(day.dateStr)}</strong>
                      <span>{dayLabel(day.dateStr)}</span>
                    </div>

                    <div className="workassign-compact-projects">
                      {status.isHoliday ? (
                        <span className="workassign-day-note holiday">Feiertag: {status.holidayName}</span>
                      ) : buakFree && projectsForDay.length === 0 && timeOffForDay.length === 0 ? (
                        <span className="workassign-day-note short-free">BUAK frei laut Kalender</span>
                      ) : projectsForDay.length === 0 && timeOffForDay.length === 0 ? (
                        <span className="workassign-compact-empty">Noch keine Einteilung</span>
                      ) : (
                        <>
                          {timeOffForDay.map((row) => {
                            const kind = getTimeOffKind(row);
                            return (
                              <span
                                className="workassign-cell-chip color-token"
                                style={timeOffStyle(kind)}
                                key={`off-${row.id}`}
                              >
                                {timeOffLabel(kind)}
                              </span>
                            );
                          })}
                          {projectsForDay.map((row) => {
                            const project = projectMap.get(String(row.project_id));
                            return (
                              <span
                                className="workassign-cell-chip color-token"
                                style={getProjectColorStyle(row.project_id)}
                                key={row.id}
                              >
                                {projectLabel(project)}
                              </span>
                            );
                          })}
                        </>
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </div>
        ) : (
          <div className="workassign-matrix-wrap">
            <table className="workassign-matrix">
              <thead>
                <tr>
                  <th className="workassign-sticky-left workassign-employee-col">
                    Mitarbeiter
                  </th>
                  {weekDateStrings.map((dateStr) => {
                    const status = dayStatusMap.get(dateStr) || getDayStatus(dateStr);
                    return (
                      <th
                        key={dateStr}
                        className={`${status.isHoliday ? "workassign-day-holiday" : ""} ${status.buakFree ? "workassign-day-shortfree" : ""}`}
                      >
                        <div className="workassign-day-headline">
                          <div className="workassign-day-short">{dayShort(dateStr)}</div>
                          <div className="workassign-day-date">{dayLabel(dateStr)}</div>
                          {status.isHoliday ? <div className="workassign-day-tag holiday">{status.holidayName}</div> : null}
                          {!status.isHoliday && status.buakFree ? <div className="workassign-day-tag shortfree">BUAK frei{status.pairedDate ? <><br />Einarbeitung {dayLabel(status.pairedDate)}</> : null}</div> : null}
                          {status.replacementDay ? <div className="workassign-day-tag">BUAK Einarbeitung · 9 h</div> : null}
                        </div>
                      </th>
                    );
                  })}
                </tr>
              </thead>

              <tbody>
                {orderedEmployees.map((employee) => {
                  const rowKey = String(employee.id);

                  return (
                    <tr
                      key={employee.id}
                      className={hoverRow === rowKey ? "workassign-row-hover" : ""}
                    >
                      <td
                        className="workassign-sticky-left workassign-employee-cell"
                        draggable={canEditAssignments}
                        onDragStart={(e) => onEmployeeDragStart(e, employee.id)}
                        onDragEnd={onEmployeeDragEnd}
                        onDragOver={(e) => {
                          if (!canEditAssignments || !dragEmployeeId) return;
                          e.preventDefault();
                          setHoverRow(rowKey);
                        }}
                        onDragLeave={() => {
                          if (hoverRow === rowKey) setHoverRow("");
                        }}
                        onDrop={(e) => onRowDrop(e, employee.id)}
                      >
                        <div className="workassign-employee-cell-inner">
                          {canEditAssignments ? <span className="workassign-row-drag">↕</span> : null}
                          <span className="workassign-employee-name">
                            {employee.name}
                          </span>
                          {normalizeRole(employee.role) === "teamleiter" ? (
                            <span className="badge">Teamleiter</span>
                          ) : null}
                        </div>
                      </td>

                      {weekDateStrings.map((dateStr) => {
                        const cellRows = getCellRows(employee.id, dateStr);
                        const absenceRows = getTimeOffRows(employee.id, dateStr);
                        const cellKey = `${employee.id}__${dateStr}`;
                        const status = dayStatusMap.get(dateStr) || getDayStatus(dateStr);
                        const outsideEmployment = !isEmployedOn(employee, dateStr);
                        const buakFree = isEmployeeBuakFreeDay(employee, dateStr);
                        const isLocked = status.isHoliday || (outsideEmployment && cellRows.length === 0 && absenceRows.length === 0);
                        const isEmpty = cellRows.length === 0 && absenceRows.length === 0;
                        const cellStatusClass = isLocked
                          ? "workassign-cell-holiday"
                          : buakFree && isEmpty
                            ? "workassign-cell-shortfree"
                            : isEmpty
                              ? "workassign-cell-open"
                              : "workassign-cell-assigned";

                        return (
                          <td
                            key={cellKey}
                            className={`workassign-drop-cell ${cellStatusClass} ${
                              hoverCell === cellKey && !isLocked ? "workassign-drop-cell-hover" : ""
                            }`}
                            onClick={() => { if (!isLocked) onCellClick(employee.id, dateStr); }}
                            onDragOver={(e) => {
                              if (!canEditAssignments || isLocked) return;
                              e.preventDefault();
                              setHoverCell(cellKey);
                            }}
                            onDragLeave={() => {
                              if (hoverCell === cellKey) setHoverCell("");
                            }}
                            onDrop={(e) => {
                              if (isLocked) { e.preventDefault(); return; }
                              onCellDrop(e, employee.id, dateStr);
                            }}
                          >
                            <div className="workassign-cell-content">
                              {outsideEmployment && !isEmpty && <small>Buchung außerhalb der Beschäftigung – prüfen</small>}
                              {isLocked ? (
                                <div className="workassign-cell-locked">{outsideEmployment ? "Nicht beschäftigt" : <>Feiertag<br /><strong>{status.holidayName}</strong></>}</div>
                              ) : buakFree && cellRows.length === 0 && absenceRows.length === 0 ? (
                                <div className="workassign-cell-shortfree-note">BUAK frei<br /><small>laut Kalender · überschreibbar</small></div>
                              ) : cellRows.length === 0 && absenceRows.length === 0 ? (
                                <div className="workassign-cell-empty">—</div>
                              ) : (
                                <>
                                  {absenceRows.map((row) => {
                                    const kind = getTimeOffKind(row);
                                    return (
                                      <span
                                        className="workassign-cell-chip color-token"
                                        style={timeOffStyle(kind)}
                                        key={`off-${row.id}`}
                                        title={row.note || timeOffLabel(kind)}
                                      >
                                        {timeOffLabel(kind)}
                                        {canEditAssignments && isRelevantTimeOff(row) ? (
                                          <button
                                            type="button"
                                            className="workassign-cell-chip-remove"
                                            aria-label={`${timeOffLabel(kind)} löschen`}
                                            onClick={(ev) => {
                                              ev.stopPropagation();
                                              deleteAbsenceEntry(row);
                                            }}
                                            disabled={busyKey === `delete-${kind}-${row.id}`}
                                          >
                                            ×
                                          </button>
                                        ) : null}
                                      </span>
                                    );
                                  })}
                                  {cellRows.map((row) => {
                                    const project = projectMap.get(String(row.project_id));

                                    return (
                                      <span
                                        className="workassign-cell-chip color-token"
                                        style={getProjectColorStyle(row.project_id)}
                                        key={row.id}
                                      >
                                        {projectLabel(project)}
                                        {canEditAssignments ? (
                                          <button
                                            type="button"
                                            className="workassign-cell-chip-remove"
                                            onClick={(ev) => {
                                              ev.stopPropagation();
                                              removeProject(row.id);
                                            }}
                                            disabled={busyKey === `remove-${row.id}`}
                                          >
                                            ×
                                          </button>
                                        ) : null}
                                      </span>
                                    );
                                  })}
                                </>
                              )}
                            </div>
                          </td>
                        );
                      })}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
