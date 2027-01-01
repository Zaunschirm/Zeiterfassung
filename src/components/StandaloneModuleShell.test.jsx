import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import fs from "node:fs";
import StandaloneModuleShell from "./StandaloneModuleShell.jsx";
import LoginPanel from "./LoginPanel.jsx";
import { getStandaloneModule, STANDALONE_MODULES } from "../lib/standaloneModules";
vi.mock("./RegieReports.jsx", () => ({default: () => <div data-testid="shared-regie">Regiebericht Oberfläche</div>}));
const member = {id: 42, role: "mitarbeiter", name: "Test Mitarbeiter"};
const owner = {id: 43, role: "admin", name: "Stefan Zaunschirm", permissions: {}};
const render = (moduleKey, currentUser = member) => renderToStaticMarkup(<StandaloneModuleShell moduleKey={moduleKey} currentUser={currentUser} role={currentUser.role} onLogout={() => {}} />);
describe("optional dedicated app entries", () => {
  it("uses the identical warehouse employee controls without timekeeping navigation", () => {
    const markup = render("lager");
    expect(markup).toContain("<b>Entnahme</b>");
    expect(markup).toContain("<b>Rückgabe</b>");
    expect(markup).not.toContain("Admin · Verwaltung");
    expect(markup).not.toContain("QR-Etiketten drucken");
    expect(markup).not.toContain("app-nav-center");
    expect(markup).not.toContain("Regiebericht Oberfläche");
    expect(markup).toContain("Abmelden");
  });
  it("preserves owner-only stock, prices and QR printing", () => {
    const markup = render("lager", owner);
    for(const text of ["Lagerbestand","Buchungen","QR-Etiketten drucken","Einkaufs- und Verkaufspreise"]) expect(markup).toContain(text);
    expect(markup).not.toContain("app-nav-center");
  });
  it("renders the existing report module, never the warehouse controls", () => {
    const markup = render("regie");
    expect(markup).toContain("shared-regie");
    expect(markup).not.toContain("Entnahme");
    expect(markup).not.toContain("app-nav-center");
  });
  it("does not grant read-only employees access via a second app entry", () => {
    for(const key of ["lager","regie"]){
      const markup = render(key, {...member,permissions:{readOnly:true}});
      expect(markup).toContain("nicht freigegeben");
      expect(markup).not.toContain("Entnahme");
      expect(markup).not.toContain("shared-regie");
    }
    expect(getStandaloneModule("constructor")).toBeNull();
    expect(getStandaloneModule("zeiterfassung")).toBeNull();
  });
  it("keeps the normal login label and accepts the same login form in both apps", () => {
    const normal=renderToStaticMarkup(<LoginPanel />);
    expect(normal).toContain("Zeiterfassung");
    for(const label of ["Lagerverwaltung","Regieberichte"]){
      const markup=renderToStaticMarkup(<LoginPanel appLabel={label}/>);
      expect(markup).toContain(label);
      expect(markup).toContain("Mitarbeiter-Code");
      expect(markup).toContain("PIN");
      expect(markup).not.toContain("Zeiterfassung");
    }
  });
  it("defines unique install identities and leaves the original manifest unchanged", () => {
    const time = JSON.parse(fs.readFileSync("public/manifest.webmanifest","utf8"));
    expect(time.start_url).toBe("/");
    const ids = new Set([time.id || time.start_url]);
    for(const [key, config] of Object.entries(STANDALONE_MODULES)){
      const manifest=JSON.parse(fs.readFileSync("public"+config.base+"manifest.webmanifest","utf8"));
      expect(ids.has(manifest.id)).toBe(false); ids.add(manifest.id);
      expect(manifest.start_url).toBe(config.base); expect(manifest.scope).toBe(config.base);
      expect(manifest.display).toBe("standalone");
      for(const icon of manifest.icons) expect(fs.existsSync("public"+icon.src)).toBe(true);
      expect(fs.readFileSync(config.base.slice(1)+"index.html","utf8")).toContain('data-standalone-module="'+key+'"');
    }
  });
});
