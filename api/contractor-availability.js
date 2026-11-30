import { hasPermission } from "../src/lib/permissions.js";
import crypto from "node:crypto";

export default async function handler(req, res) {
  if (req.method === "OPTIONS") { setCors(req, res); res.statusCode = 204; return res.end(); }
  if (!["GET", "POST"].includes(req.method)) return json(req, res, 405, { error: "Methode nicht erlaubt." });
  const session = verifySessionToken(req);
  if (!session?.id) return json(req, res, 401, { error: "Bitte neu einloggen." });
  try {
    const users = await supabaseFetch(`employees?id=eq.${encodeURIComponent(session.id)}&select=id,role,permissions,active,disabled`);
    const actor = users?.[0];
    // Match app-session: admin accounts can be excluded from the employee roster.
    // Use the freshly loaded database role, never the role supplied by the client.
    if (!actor || (actor.role !== "admin" && (actor.active === false || actor.disabled === true))) return json(req, res, 403, { error: "Kein Zugriff." });
    const canManage = hasPermission(actor, "manageAssignments");
    const ownFilter = canManage || hasPermission(actor, "viewAssignments") ? "" : `&employee_id=eq.${encodeURIComponent(actor.id)}`;
    if (req.method === "GET") {
      const url = new URL(req.url, "https://zeiterfassung-rho.vercel.app");
      const from = url.searchParams.get("from"), to = url.searchParams.get("to");
      if (!/^\d{4}-\d{2}-\d{2}$/.test(from || "") || !/^\d{4}-\d{2}-\d{2}$/.test(to || "") || from > to) return json(req, res, 400, { error: "Ungültiger Zeitraum." });
      const [contractors, rows] = await Promise.all([
        supabaseFetch(`contractor_profiles?select=employee_id${ownFilter}`),
        supabaseFetch(`contractor_unavailability?select=employee_id,unavailable_date&unavailable_date=gte.${from}&unavailable_date=lte.${to}${ownFilter}`),
      ]);
      return json(req, res, 200, { contractors, rows });
    }
    if (!canManage) return json(req, res, 403, { error: "Keine Bearbeitungsberechtigung." });
    const body = req.body && typeof req.body === "object" ? req.body : await readBody(req);
    const id = Number(body.employee_id), date = body.date;
    if (!Number.isSafeInteger(id) || id <= 0 || !/^\d{4}-\d{2}-\d{2}$/.test(date || "") || typeof body.unavailable !== "boolean") return json(req, res, 400, { error: "Ungültige Eingabe." });
    const [contractors, locks] = await Promise.all([
      supabaseFetch(`contractor_profiles?employee_id=eq.${id}&select=employee_id`),
      supabaseFetch(`month_locks?year_month=eq.${date.slice(0,7)}&select=locked`),
    ]);
    if (!contractors?.length) return json(req, res, 400, { error: "Dieser Status ist für diese Person nicht freigeschaltet." });
    if (locks?.some(row => row.locked)) return json(req, res, 409, { error: "Dieser Monat ist gesperrt." });
    if (body.unavailable) {
      const [assignments, times] = await Promise.all([
        supabaseFetch(`work_assignments?employee_id=eq.${id}&assignment_date=eq.${date}&select=id&limit=1`),
        supabaseFetch(`time_entries?employee_id=eq.${id}&work_date=eq.${date}&select=id&limit=1`),
      ]);
      if (assignments?.length || times?.length) return json(req, res, 409, { error: "An diesem Tag bestehen bereits Einteilungen oder Zeitbuchungen. Bitte zuerst prüfen und entfernen." });
      await supabaseFetch("contractor_unavailability?on_conflict=employee_id,unavailable_date", {
        method: "POST", headers: { "Content-Type": "application/json", Prefer: "resolution=ignore-duplicates" },
        body: JSON.stringify({ employee_id: id, unavailable_date: date, created_by: actor.id }),
      });
    } else {
      await supabaseFetch(`contractor_unavailability?employee_id=eq.${id}&unavailable_date=eq.${date}`, { method: "DELETE" });
    }
    return json(req, res, 200, { ok: true });
  } catch (error) {
    console.error("Contractor planning failed", error?.message);
    return json(req, res, 500, { error: "Planungsstatus konnte nicht verarbeitet werden." });
  }
}

const ALLOWED_ORIGINS = new Set([
  "https://zeiterfassung-rho.vercel.app",
  "http://127.0.0.1:5180",
  "http://localhost:5180",
]);

function setCors(req, res) {
  const origin = String(req.headers.origin || "");
  if (ALLOWED_ORIGINS.has(origin)) {
    res.setHeader("Access-Control-Allow-Origin", origin);
    res.setHeader("Vary", "Origin");
  }
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Authorization, Content-Type");
}

function json(req, res, statusCode, payload) {
  res.setHeader("Cache-Control", "no-store");
  res.statusCode = statusCode;
  setCors(req, res);
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.end(JSON.stringify(payload));
}

function getSessionSecret() {
  return process.env.APP_SESSION_SECRET || process.env.SHELLY_CLOUD_AUTH_KEY || "";
}

function verifySessionToken(req) {
  const header = String(req.headers.authorization || "");
  const token = header.startsWith("Bearer ") ? header.slice(7).trim() : "";
  const secret = getSessionSecret();
  if (!token || !secret || !token.includes(".")) return null;

  const [encodedPayload, signature] = token.split(".");
  const expected = crypto.createHmac("sha256", secret).update(encodedPayload).digest("base64url");
  if (signature.length !== expected.length) return null;

  const valid = crypto.timingSafeEqual(Buffer.from(signature), Buffer.from(expected));
  if (!valid) return null;

  try {
    const payload = JSON.parse(Buffer.from(encodedPayload, "base64url").toString("utf-8"));
    if (!payload?.exp || payload.exp < Math.floor(Date.now() / 1000)) return null;
    return payload;
  } catch {
    return null;
  }
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let raw = "";
    req.on("data", (chunk) => {
      raw += chunk;
      if (raw.length > 10000) {
        reject(new Error("Anfrage ist zu groß."));
        req.destroy();
      }
    });
    req.on("end", () => {
      if (!raw) return resolve({});
      try {
        resolve(JSON.parse(raw));
      } catch {
        reject(new Error("Ungültige Anfrage."));
      }
    });
    req.on("error", reject);
  });
}

function getSupabaseConfig() {
  return {
    url: process.env.VITE_SUPABASE_URL,
    key: process.env.SUPABASE_SERVICE_ROLE_KEY,
  };
}

async function supabaseFetch(path, options = {}) {
  const { url, key } = getSupabaseConfig();
  if (!url || !key) throw new Error("Supabase Server-Konfiguration fehlt.");

  const response = await fetch(`${url}/rest/v1/${path}`, {
    ...options,
    headers: {
      apikey: key,
      Authorization: `Bearer ${key}`,
      ...(options.headers || {}),
    },
  });

  const text = await response.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = text;
  }

  if (!response.ok) {
    throw new Error(typeof data === "string" ? data : data?.message || "Supabase-Abfrage fehlgeschlagen.");
  }

  return data;
}

