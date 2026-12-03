import React, { lazy, Suspense } from "react";
import ReactDOM from "react-dom/client";
import { HashRouter } from "react-router-dom";
import DesktopViewShell, { canChooseDesktopView, isDisplayFrame } from "./components/DesktopViewShell.jsx";
import DisplayFrameBridge from "./components/DisplayFrameBridge.jsx";
import "./styles.css";

const App = lazy(() => import('./App.jsx'));
const framed = isDisplayFrame();
const desktop = canChooseDesktopView();

// SW NUR in Production registrieren (verhindert leere Seite im Dev)
if (import.meta.env.PROD && !framed && "serviceWorker" in navigator) {
  import("./pwa-register.ts")
    .then((m) => m?.registerPWA && m.registerPWA())
    .catch(() => {});
}

ReactDOM.createRoot(document.getElementById("root")).render(
  <React.StrictMode>
    {desktop ? <DesktopViewShell /> : <Suspense fallback={<div className="app-root" role="status">Zeiterfassung wird geladen…</div>}>
      <HashRouter>
        {framed && <DisplayFrameBridge />}
        <App />
      </HashRouter>
    </Suspense>}
  </React.StrictMode>
);
