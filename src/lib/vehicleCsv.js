import { vehicleToolUrl } from "./vehicleLabel.js";

export const maxVehicleBulkRows = 250;

export function parseVehicleToolList(text) {
  const names = String(text).split(/\r\n|\n|\r/).map((line) => line.trim()).filter(Boolean);
  if (!names.length) throw new Error("Bitte mindestens einen Werkzeugnamen eintragen.");
  if (names.length > maxVehicleBulkRows) throw new Error(`Bitte höchstens ${maxVehicleBulkRows} Werkzeuge auf einmal erfassen.`);
  const long = names.findIndex((name) => [...name].length > 120);
  if (long !== -1) throw new Error(`Werkzeug ${long + 1} hat mehr als 120 Zeichen.`);
  return names;
}

function csvCell(value) {
  const text = String(value).replace(/[\r\n\t]/g, " ");
  // Keep data beginning with Excel formula characters as literal text.
  const safe = /^\s*[=+\-@]/u.test(text) ? `'${text}` : text;
  return `"${safe.replaceAll('"', '""')}"`;
}

export function vehicleCsv(tools, vans) {
  const byId = new Map(vans.map((van) => [van.id, van.name]));
  const rows = tools.map((tool) => {
    const vanName = byId.get(tool.vehicle_id);
    if (!vanName) throw new Error("Zu einem Werkzeug fehlt die Bus-Zuordnung.");
    return [tool.name, vanName, vehicleToolUrl(tool.id)].map(csvCell).join(",");
  });
  return "\uFEFFWerkzeug,Bus,QR-Link\r\n" + rows.join("\r\n") + (rows.length ? "\r\n" : "");
}
