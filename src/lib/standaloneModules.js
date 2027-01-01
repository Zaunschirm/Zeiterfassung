// Alternate home-screen entries; the normal Zeiterfassung routes remain unchanged.
export const STANDALONE_MODULES = Object.freeze({
  lager: Object.freeze({ label: "Lagerverwaltung", shortName: "HZ Lager", route: "/lagerverwaltung", base: "/lager-app/" }),
  regie: Object.freeze({ label: "Regieberichte", shortName: "HZ Regie", route: "/regieberichte", base: "/regie-app/" }),
});

export function getStandaloneModule(key) {
  return Object.prototype.hasOwnProperty.call(STANDALONE_MODULES, key) ? STANDALONE_MODULES[key] : null;
}
