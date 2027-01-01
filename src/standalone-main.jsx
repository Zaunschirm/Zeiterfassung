import React, { lazy, Suspense } from "react";
import ReactDOM from "react-dom/client";
import { HashRouter } from "react-router-dom";
import { getStandaloneModule } from "./lib/standaloneModules";
import "./styles.css";

const App = lazy(() => import("./App.jsx"));
const moduleKey = document.documentElement.dataset.standaloneModule;
const config = getStandaloneModule(moduleKey);

// A separate scope keeps the time app's push subscription and launch URL
// independent. Do not cache authentication responses, APIs or inventory data.
if (config && import.meta.env.PROD && "serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register(config.base + "sw.js", { scope: config.base }).catch(() => {});
  });
}

ReactDOM.createRoot(document.getElementById("root")).render(
  <React.StrictMode>
    {config ? <Suspense fallback={<div className="app-root" role="status">{config.label} wird geladen…</div>}>
      <HashRouter><App standaloneModule={moduleKey} /></HashRouter>
    </Suspense> : <div role="alert">App konnte nicht geöffnet werden.</div>}
  </React.StrictMode>
);
