import React from "react";
import InventoryLauncher from "./InventoryLauncher.jsx";
import RegieReports from "./RegieReports.jsx";
import AppUpdateNotice from "./AppUpdateNotice.jsx";
import { APP_VERSION } from "../version";
import { isReadOnlyUser } from "../lib/permissions";
import { getStandaloneModule } from "../lib/standaloneModules";

export default function StandaloneModuleShell({ moduleKey, currentUser, role, onLogout }) {
  const config = getStandaloneModule(moduleKey);
  if (!config) return null;
  const readOnly = isReadOnlyUser(currentUser);
  return (
    <div className="app-root standalone-module">
      <div className="app-shell">
        <header className="standalone-module-header" aria-label="App-Kopf">
          <div className="standalone-module-brand">
            <img src={config.base + "icon-192.png"} alt="" width="50" height="50" />
            <div className="app-title">
              <strong className="app-title-main">Holzbau Zaunschirm</strong>
              <span className="app-title-sub">{config.label}</span>
            </div>
          </div>
          <div className="standalone-module-account">
            <span>{currentUser?.name || "Mitarbeiter"}</span>
            <button type="button" className="hbz-btn" onClick={onLogout}>Abmelden</button>
          </div>
        </header>
        <div className="app-page">
          {readOnly ? <div className="hbz-card" role="status">Für dieses Konto ist {config.label} nicht freigegeben.</div> :
           moduleKey === "lager" ? <InventoryLauncher currentUser={currentUser} role={role} /> :
           moduleKey === "regie" ? <RegieReports /> : null}
        </div>
      </div>
      <footer className="app-footer">
        <div>Holzbau Zaunschirm · {config.label}</div>
        <div>Version: {APP_VERSION}</div>
      </footer>
      <AppUpdateNotice />
    </div>
  );
}
