import React, { useEffect, useMemo, useState } from "react";
import { Routes, Route, Navigate, useLocation, useNavigate } from "react-router-dom";

import LoginPanel from "./components/LoginPanel.jsx";
import MonthlyOverview from "./components/MonthlyOverview.jsx";
import ProjectPhotos from "./components/ProjectPhotos.jsx";
import EmployeeList from "./components/EmployeeList.jsx";
import NavBar from "./components/NavBar.jsx";
import DaySlider from "./components/DaySlider.jsx";
import ProjectAdmin from "./components/ProjectAdmin.jsx";
import YearOverview from "./components/YearOverview.jsx";
import WorkAssignments from "./components/WorkAssignments.jsx";
import VacationEntry from "./components/VacationEntry.jsx";
import RegieReports from "./components/RegieReports.jsx";
import DailySiteReports from "./components/DailySiteReports.jsx";
import AdminDashboard from "./components/AdminDashboard.jsx";
import ProjectBilling from "./components/ProjectBilling.jsx";
import InventoryLauncher from "./components/InventoryLauncher.jsx";
import VehicleInventory from "./components/VehicleInventory.jsx";
import AppUpdateNotice from "./components/AppUpdateNotice.jsx";
import StandaloneModuleShell from "./components/StandaloneModuleShell.jsx";
import { getStandaloneModule } from "./lib/standaloneModules";

import { getSession, setSession, clearSession } from "./lib/session";
import { APP_VERSION } from "./version";
import { hasPermission, isReadOnlyUser, READ_ONLY_PATHS } from "./lib/permissions";
import { supabase, ensureDataSession } from "./lib/supabase";
import "./styles.css";

function formatDateAT(dateValue) {
  const value = String(dateValue || "").slice(0, 10);
  const [year, month, day] = value.split("-").map(Number);
  if (!year || !month || !day) return value || "—";
  return new Date(year, month - 1, day, 12).toLocaleDateString("de-AT", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  });
}

function formatDateRangeAT(fromDate, toDate) {
  const from = formatDateAT(fromDate);
  const to = formatDateAT(toDate);
  return from === to ? from : `${from} – ${to}`;
}

function formatDateTimeAT(dateValue) {
  if (!dateValue) return "";
  const date = new Date(dateValue);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleString("de-AT", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function apiUrl(path) {
  const isLocalPreview = window.location.hostname === "127.0.0.1" || window.location.hostname === "localhost";
  return isLocalPreview ? `https://zeiterfassung-rho.vercel.app${path}` : path;
}

export default function App({ standaloneModule = null }) {
  const standalone = getStandaloneModule(standaloneModule);
  const [sessionLoading, setSessionLoading] = useState(true);
  const [loggedIn, setLoggedIn] = useState(false);
  const [currentUser, setCurrentUser] = useState(null);
  const [role, setRole] = useState(null);
  const [vehicleInventoryAccess, setVehicleInventoryAccess] = useState(null);
  const [pendingTimeOffRequestCount, setPendingTimeOffRequestCount] = useState(0);
  const [pendingTimeOffRequests, setPendingTimeOffRequests] = useState([]);
  const [appNotifications, setAppNotifications] = useState([]);
  const [appNotificationBusy, setAppNotificationBusy] = useState(false);

  const location = useLocation();
  const navigate = useNavigate();

  const canViewAssignments =
    hasPermission(currentUser, "viewAssignments") || hasPermission(currentUser, "manageAssignments");
  const canViewMonthlyOverview = hasPermission(currentUser, "viewMonthlyOverview");
  const canViewYearOverview = hasPermission(currentUser, "viewYearOverview");
  const canManageProjects = hasPermission(currentUser, "manageProjects");
  const canManageEmployees = hasPermission(currentUser, "manageEmployees");
  const readOnly = isReadOnlyUser(currentUser);
  const isAdmin = String(role || currentUser?.role || "").toLowerCase() === "admin";
  useEffect(() => {
    if (standalone) return undefined;
    let current = true;
    setVehicleInventoryAccess(null);
    if (loggedIn && currentUser?.id != null) {
      const employeeId = String(currentUser.id);
      (async () => {
        try {
          const { data, error } = await supabase.rpc("can_use_vehicle_inventory");
          if (current) setVehicleInventoryAccess({ employeeId, allowed: !error && data === true });
        } catch {
          if (current) setVehicleInventoryAccess({ employeeId, allowed: false });
        }
      })();
    }
    return () => { current = false; };
  }, [loggedIn, currentUser?.id, standalone]);

  const hasInventoryDecision = vehicleInventoryAccess?.employeeId === String(currentUser?.id);
  const canUseVehicleInventory = hasInventoryDecision && vehicleInventoryAccess.allowed;
  const pendingTimeOffSummary = useMemo(() => {
    return pendingTimeOffRequests.reduce(
      (summary, request) => {
        if (request.entry_type === "za") summary.za += 1;
        else if (request.entry_type === "sonderurlaub") summary.special += 1;
        else summary.vacation += 1;
        return summary;
      },
      { vacation: 0, special: 0, za: 0 }
    );
  }, [pendingTimeOffRequests]);

  useEffect(() => {
    let mounted = true;

    async function bootstrap() {
      try {
        const stored = getSession();
        const user = stored?.user || null;
        if (!user) return;
        await ensureDataSession(user);

        let nextUser = user;

        try {
          let query = supabase
            .from("employees")
            .select("id,code,name,role,active,disabled,created_at,updated_at,user_id,permissions,show_in_daily_check,work_time_model,work_time_settings,za_start_date,employment_periods,include_in_za_account,vacation_entitlement_days,is_test_employee,include_in_payroll_export")
            .limit(1);

          if (user?.code) query = query.eq("code", user.code);
          else if (user?.id) query = query.eq("id", user.id);

          const { data, error } = await query.maybeSingle();
          if (error) throw error;
          if (!data) throw new Error('Anmeldung nicht mehr gültig.');
          nextUser = { ...user, ...data };
        } catch (e) {
          console.error("[App] User hydrate error:", e);
          throw e;
        }

        if (!mounted) return;
        // Child pages also read the saved session. Refresh revoked permissions
        // there before mounting them, preserving the user's login persistence.
        setSession({ ...stored, user: nextUser }, localStorage.getItem("hbz_session_v1") !== null);
        setCurrentUser(nextUser);
        setRole(nextUser?.role || "mitarbeiter");
        setLoggedIn(true);
      } catch (e) {
        console.error("[App] Session load error:", e);
        clearSession();
      } finally {
        if (mounted) setSessionLoading(false);
      }
    }

    bootstrap();
    return () => {
      mounted = false;
    };
  }, []);

  useEffect(() => {
    if (!standalone && loggedIn && (location.pathname === "/" || location.pathname === "/login")) {
      navigate(isAdmin ? "/dashboard" : "/zeiterfassung", { replace: true });
    }
  }, [loggedIn, location.pathname, navigate, isAdmin, standalone]);

  useEffect(() => {
    if (standalone) return undefined;
    let cancelled = false;

    async function loadAppNotifications() {
      if (!loggedIn || !currentUser?.gateToken) {
        setAppNotifications([]);
        return;
      }

      try {
        const response = await fetch(apiUrl("/api/app-notifications"), {
          method: "GET",
          headers: {
            Authorization: `Bearer ${currentUser.gateToken}`,
          },
        });
        const result = await response.json().catch(() => ({}));
        if (!response.ok || !result?.ok) throw new Error(result?.error || "Nachrichten konnten nicht geladen werden.");
        if (!cancelled) setAppNotifications(Array.isArray(result.notifications) ? result.notifications : []);
      } catch (e) {
        console.warn("[App] App-Nachrichten konnten nicht geladen werden:", e?.message || e);
        if (!cancelled) setAppNotifications([]);
      }
    }

    loadAppNotifications();
    window.addEventListener("focus", loadAppNotifications);
    window.addEventListener("hbz-app-notifications-changed", loadAppNotifications);
    return () => {
      cancelled = true;
      window.removeEventListener("focus", loadAppNotifications);
      window.removeEventListener("hbz-app-notifications-changed", loadAppNotifications);
    };
  }, [loggedIn, currentUser?.gateToken, standalone]);

  async function markAppNotificationsRead(ids) {
    const selectedIds = (Array.isArray(ids) ? ids : []).map((id) => String(id)).filter(Boolean);
    if (!selectedIds.length || !currentUser?.gateToken) return;

    setAppNotificationBusy(true);
    try {
      const response = await fetch(apiUrl("/api/app-notifications"), {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${currentUser.gateToken}`,
        },
        body: JSON.stringify({ ids: selectedIds }),
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok || !result?.ok) throw new Error(result?.error || "Nachricht konnte nicht bestätigt werden.");
      setAppNotifications((items) => items.filter((item) => !selectedIds.includes(String(item.id))));
    } catch (e) {
      console.warn("[App] App-Nachricht konnte nicht bestätigt werden:", e?.message || e);
    } finally {
      setAppNotificationBusy(false);
    }
  }

  useEffect(() => {
    if (standalone) return undefined;
    let cancelled = false;

    async function loadPendingTimeOffRequests() {
      if (!loggedIn || !isAdmin) {
        setPendingTimeOffRequestCount(0);
        setPendingTimeOffRequests([]);
        return;
      }

      try {
        const { data, count, error } = await supabase
          .from("time_off_requests")
          .select("id, employee_id, entry_type, from_date, to_date, days, note, created_at", { count: "exact" })
          .eq("status", "pending")
          .order("created_at", { ascending: true });

        if (error) throw error;

        const employeeIds = [
          ...new Set((data || []).map((request) => String(request.employee_id || "")).filter(Boolean)),
        ];
        let employeeById = new Map();

        if (employeeIds.length > 0) {
          const { data: employees, error: employeeError } = await supabase
            .from("employees")
            .select("id, name, code")
            .in("id", employeeIds);
          if (employeeError) throw employeeError;
          employeeById = new Map((employees || []).map((employee) => [String(employee.id), employee]));
        }

        if (!cancelled) {
          setPendingTimeOffRequestCount(Number(count ?? data?.length ?? 0));
          setPendingTimeOffRequests(
            (data || []).map((request) => ({
              ...request,
              employee: employeeById.get(String(request.employee_id)) || null,
              daysCount: Array.isArray(request.days) ? request.days.length : 0,
            }))
          );
        }
      } catch (e) {
        // Nicht blockierend: Falls die Migration noch nicht ausgeführt wurde,
        // bleibt die App normal nutzbar.
        console.warn("[App] Offene Urlaub/ZA-Anträge konnten nicht geladen werden:", e?.message || e);
        if (!cancelled) {
          setPendingTimeOffRequestCount(0);
          setPendingTimeOffRequests([]);
        }
      }
    }

    loadPendingTimeOffRequests();
    window.addEventListener("hbz-time-off-requests-changed", loadPendingTimeOffRequests);
    return () => {
      cancelled = true;
      window.removeEventListener("hbz-time-off-requests-changed", loadPendingTimeOffRequests);
    };
  }, [loggedIn, isAdmin, standalone]);

  const handleLogin = async (user, persistent = false) => {
    if (!user) return;

    let nextUser = user;

    try {
      let query = supabase
        .from("employees")
        .select("id,code,name,role,active,disabled,created_at,updated_at,user_id,permissions,show_in_daily_check,work_time_model,work_time_settings,za_start_date,employment_periods,include_in_za_account,vacation_entitlement_days,is_test_employee,include_in_payroll_export")
        .limit(1);

      if (user?.code) query = query.eq("code", user.code);
      else if (user?.id) query = query.eq("id", user.id);

      const { data, error } = await query.maybeSingle();
      if (error) throw error;
      if (!data) throw new Error('Anmeldung nicht mehr gültig.');
      nextUser = { ...user, ...data };
    } catch (e) {
      console.error("[App] Login hydrate error:", e);
      throw e;
    }

    setLoggedIn(true);
    setCurrentUser(nextUser);
    setRole(nextUser?.role || "mitarbeiter");

    try {
      setSession({ user: nextUser }, persistent);
    } catch (e) {
      console.error("[App] Session save error:", e);
    }

    if (standalone) return;
    if (location.pathname === "/bus-inventar" && new URLSearchParams(location.search).has("w")) {
      navigate({ pathname: "/bus-inventar", search: location.search }, { replace: true });
    } else {
      navigate("/zeiterfassung", { replace: true });
    }
  };

  const handleLogout = () => {
    void fetch('/api/app-session', { method: 'DELETE' });
    void supabase.auth.signOut(standalone ? { scope: "local" } : undefined);
    setLoggedIn(false);
    setCurrentUser(null);
    setRole(null);

    try {
      clearSession();
    } catch (e) {
      console.error("[App] Session clear error:", e);
    }

    navigate("/", { replace: true });
  };

  useEffect(() => {
    if (standalone) return undefined;
    function isTyping(target) {
      if (!target) return false;
      const tag = target.tagName?.toLowerCase();
      return (
        tag === "input" ||
        tag === "textarea" ||
        tag === "select" ||
        target.isContentEditable
      );
    }

    function handleKeyDown(e) {
      if (isTyping(e.target)) return;

      if (location.pathname === "/zeiterfassung") {
        if (e.key === "ArrowLeft") {
          e.preventDefault();
          window.dispatchEvent(new CustomEvent("hbz-prev-day"));
        }

        if (e.key === "ArrowRight") {
          e.preventDefault();
          window.dispatchEvent(new CustomEvent("hbz-next-day"));
        }
      }

      if (location.pathname === "/arbeitseinteilung") {
        if (e.key === "ArrowLeft") {
          e.preventDefault();
          window.dispatchEvent(new CustomEvent("hbz-prev-week"));
        }

        if (e.key === "ArrowRight") {
          e.preventDefault();
          window.dispatchEvent(new CustomEvent("hbz-next-week"));
        }
      }
    }

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [location.pathname, standalone]);

  if (sessionLoading) return <div className="app-root" role="status">Anmeldung wird geprüft…</div>;

  if (standalone) {
    return loggedIn
      ? <StandaloneModuleShell moduleKey={standaloneModule} currentUser={currentUser} role={role} onLogout={handleLogout} />
      : <div className="app-root"><LoginPanel onLogin={handleLogin} appLabel={standalone.label} /></div>;
  }

  return (
    <div className="app-root">
      {loggedIn ? (
        <>
          <div className="app-shell">
            <NavBar
              onLogout={handleLogout}
              role={role}
              currentUser={currentUser}
              canUseVehicleInventory={canUseVehicleInventory}
            />

            <div className="app-page">
              {readOnly && <div className="hbz-card" role="status" style={{ marginBottom: 16 }}>Nur Lesezugriff: Du kannst deine Stunden und die freigegebenen Übersichten ansehen. Eintragen, Ändern und Löschen ist gesperrt.</div>}
              {appNotifications.length > 0 && (
                <section className="app-message-notice" aria-label="Neue Mitarbeiter-Nachricht">
                  <div>
                    <div className="app-message-eyebrow">Neue Nachricht</div>
                    <h2>{appNotifications[0].title || "Nachricht"}</h2>
                    <p>{appNotifications[0].body}</p>
                    <small>
                      {[appNotifications[0].sender_name, formatDateTimeAT(appNotifications[0].created_at)]
                        .filter(Boolean)
                        .join(" · ")}
                    </small>
                    {appNotifications.length > 1 && (
                      <small>+ {appNotifications.length - 1} weitere ungelesene Nachricht{appNotifications.length - 1 === 1 ? "" : "en"}</small>
                    )}
                  </div>
                  <div className="app-message-actions">
                    <button
                      type="button"
                      className="hbz-btn"
                      onClick={() => markAppNotificationsRead([appNotifications[0].id])}
                      disabled={appNotificationBusy}
                    >
                      Gelesen
                    </button>
                    {appNotifications.length > 1 && (
                      <button
                        type="button"
                        className="hbz-btn hbz-btn-primary"
                        onClick={() => markAppNotificationsRead(appNotifications.map((item) => item.id))}
                        disabled={appNotificationBusy}
                      >
                        Alle gelesen
                      </button>
                    )}
                  </div>
                </section>
              )}
              {isAdmin && location.pathname !== "/dashboard" && (pendingTimeOffRequestCount > 0 || pendingTimeOffRequests.length > 0) && (
                <section className="admin-approval-card" aria-label="Offene Urlaub und ZA Freigaben">
                  <div className="admin-approval-head">
                    <div>
                      <div className="admin-approval-eyebrow">Admin-Freigaben</div>
                      <h2>{pendingTimeOffRequestCount} offene Prüfung{pendingTimeOffRequestCount === 1 ? "" : "en"}</h2>
                      <p>Urlaub und ZA werden erst nach deiner Freigabe in die Zeiterfassung übernommen.</p>
                    </div>
                    <div className="admin-approval-summary" aria-label="Freigabe-Zähler">
                      <span className="admin-approval-count all">{pendingTimeOffRequestCount}</span>
                      <span className="admin-approval-count vac">{pendingTimeOffSummary.vacation} Urlaub</span>
                      <span className="admin-approval-count vac">{pendingTimeOffSummary.special} Sonderurlaub</span>
                      <span className="admin-approval-count za">{pendingTimeOffSummary.za} ZA</span>
                    </div>
                  </div>

                  {pendingTimeOffRequests.length > 0 && (
                    <div className="admin-approval-list">
                      {pendingTimeOffRequests.slice(0, 3).map((request) => {
                        const requestTypeLabel = request.entry_type === "za" ? "ZA" : request.entry_type === "sonderurlaub" ? "Sonderurlaub" : "Urlaub";
                        const employeeLabel = request.employee
                          ? [request.employee.name, request.employee.code ? `(${request.employee.code})` : ""].filter(Boolean).join(" ")
                          : `MA ${request.employee_id}`;

                        return (
                          <div key={request.id} className="admin-approval-row">
                            <span className={`admin-approval-type ${request.entry_type === "za" ? "za" : "vac"}`}>{requestTypeLabel}</span>
                            <div>
                              <b>{employeeLabel}</b>
                              <small>{formatDateRangeAT(request.from_date, request.to_date)} · {request.daysCount} Tag{request.daysCount === 1 ? "" : "e"}</small>
                            </div>
                          </div>
                        );
                      })}
                      {pendingTimeOffRequestCount > pendingTimeOffRequests.slice(0, 3).length && (
                        <div className="admin-approval-more">
                          +{pendingTimeOffRequestCount - pendingTimeOffRequests.slice(0, 3).length} weitere Anträge
                        </div>
                      )}
                    </div>
                  )}

                  <button
                    type="button"
                    className="admin-approval-action"
                    onClick={() => navigate("/urlaub")}
                  >
                    Jetzt prüfen
                  </button>
                </section>
              )}
              {readOnly && !READ_ONLY_PATHS.includes(location.pathname) ? <Navigate to="/zeiterfassung" replace /> : <Routes>
                <Route path="/dashboard" element={isAdmin ? <AdminDashboard currentUser={currentUser} /> : <Navigate to="/zeiterfassung" replace />} />
                <Route path="/zeiterfassung" element={<DaySlider />} />
                <Route path="/projekte" element={canManageProjects ? <ProjectAdmin /> : <Navigate to="/zeiterfassung" replace />} />
                <Route path="/abrechnung" element={isAdmin ? <ProjectBilling /> : <Navigate to="/zeiterfassung" replace />} />
                <Route path="/arbeitseinteilung" element={canViewAssignments ? <WorkAssignments /> : <Navigate to="/zeiterfassung" replace />} />
                <Route path="/jahresuebersicht" element={canViewYearOverview ? <YearOverview /> : <Navigate to="/zeiterfassung" replace />} />
                <Route path="/monatsuebersicht" element={canViewMonthlyOverview ? <MonthlyOverview /> : <Navigate to="/zeiterfassung" replace />} />
                <Route path="/projektfotos" element={<ProjectPhotos />} />
                <Route path="/regieberichte" element={<RegieReports />} />
                <Route path="/bautagesberichte" element={<DailySiteReports />} />
                <Route path="/lagerverwaltung" element={<InventoryLauncher currentUser={currentUser} role={role} />} />
                <Route path="/bus-inventar" element={canUseVehicleInventory ? <VehicleInventory /> :
                  !hasInventoryDecision ? <p role="status">Inventar-Zugriff wird geprüft …</p> :
                  <Navigate to="/zeiterfassung" replace />} />
                <Route path="/urlaub" element={<VacationEntry currentUser={currentUser} />} />
                <Route path="/mitarbeiter" element={canManageEmployees ? <EmployeeList /> : <Navigate to="/zeiterfassung" replace />} />
                <Route path="/" element={<Navigate to={isAdmin ? "/dashboard" : "/zeiterfassung"} replace />} />
                <Route path="*" element={<Navigate to="/zeiterfassung" replace />} />
              </Routes>}
            </div>
          </div>

          <footer className="app-footer">
            <div>Holzbau Zaunschirm · Zeiterfassung</div>
            <div>Version: {APP_VERSION}</div>
          </footer>
          <AppUpdateNotice />
        </>
      ) : (
        <Routes>
          <Route path="/" element={<LoginPanel onLogin={handleLogin} />} />
          <Route path="/login" element={<LoginPanel onLogin={handleLogin} />} />
          <Route path="/bus-inventar" element={<LoginPanel onLogin={handleLogin} />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      )}
    </div>
  );
}
