import crypto from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import handler from "../../api/contractor-availability.js";

let actor, contractor, locked, occupied, calls;
beforeEach(() => {
  vi.stubEnv("APP_SESSION_SECRET", "test-only-signing-secret");
  vi.stubEnv("VITE_SUPABASE_URL", "https://test.invalid");
  vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "test-only-service-key");
  actor = { id: 2, role: "admin", active: true, disabled: false };
  contractor = true; locked = false; occupied = false; calls = [];
  vi.stubGlobal("fetch", vi.fn(async (url, options = {}) => {
    calls.push({ url, options });
    let data = [];
    if (url.includes("/employees?")) data = [actor];
    if (url.includes("/contractor_profiles?")) data = contractor ? [{ employee_id: 21 }] : [];
    if (url.includes("/month_locks?")) data = [{ locked }];
    if (url.includes("/work_assignments?") && occupied) data = [{ id: 1 }];
    return new Response(JSON.stringify(data), { status: 200 });
  }));
});
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

async function request({ token = true, method = "POST", unavailable = true } = {}) {
  const payload = Buffer.from(JSON.stringify({ id: 2, role: "admin", exp: Math.floor(Date.now() / 1000) + 60 })).toString("base64url");
  const signature = crypto.createHmac("sha256", "test-only-signing-secret").update(payload).digest("base64url");
  const req = { method, url: "/api/contractor-availability?from=2026-11-30&to=2026-12-04", headers: { authorization: token ? `Bearer ${payload}.${signature}` : "" }, body: { employee_id: 21, date: "2026-11-30", unavailable } };
  const res = { setHeader() {}, end(body) { this.body = JSON.parse(body); } };
  await handler(req, res);
  return res;
}
const writes = () => calls.filter(({ options }) => ["POST", "DELETE", "PATCH"].includes(options.method));
describe("contractor planning authorization and isolation", () => {
  it("requires a signed session", async () => { expect((await request({ token: false })).statusCode).toBe(401); expect(calls).toHaveLength(0); });
  it("checks current permissions instead of trusting the token role", async () => { actor.role = "mitarbeiter"; expect((await request()).statusCode).toBe(403); expect(writes()).toHaveLength(0); });
  it("rejects disabled non-admin accounts", async () => { actor.role = "teamleiter"; actor.disabled = true; expect((await request()).statusCode).toBe(403); });
  it("allows roster-excluded admins consistently with the existing login", async () => {
    actor.active = false; actor.disabled = true;
    expect((await request({ method: "GET" })).statusCode).toBe(200);
    expect((await request()).statusCode).toBe(200);
  });
  it("rejects employees who are not contractors", async () => { contractor = false; expect((await request()).statusCode).toBe(400); expect(writes()).toHaveLength(0); });
  it("preserves month locks", async () => { locked = true; expect((await request()).statusCode).toBe(409); expect(writes()).toHaveLength(0); });
  it("does not overwrite occupied days", async () => { occupied = true; expect((await request()).statusCode).toBe(409); expect(writes()).toHaveLength(0); });
  it("writes only the separate planning table", async () => {
    expect((await request()).statusCode).toBe(200);
    expect(writes()).toHaveLength(1);
    expect(writes()[0].url).toContain("/contractor_unavailability?");
    expect(JSON.parse(writes()[0].options.body)).toEqual({ employee_id: 21, unavailable_date: "2026-11-30", created_by: 2 });
  });
  it("removes only the selected planning mark", async () => {
    expect((await request({ unavailable: false })).statusCode).toBe(200);
    expect(writes()).toHaveLength(1);
    expect(writes()[0].url).toContain("employee_id=eq.21&unavailable_date=eq.2026-11-30");
    expect(writes()[0].options.method).toBe("DELETE");
  });
  it("restricts ordinary employee reads to their own rows", async () => {
    actor = { id: 21, role: "mitarbeiter", active: true };
    expect((await request({ method: "GET" })).statusCode).toBe(200);
    for (const call of calls.filter(c => c.url.includes("/contractor_"))) expect(call.url).toContain("employee_id=eq.21");
  });
});
