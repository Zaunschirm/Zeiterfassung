import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import handler from '../api/app-session.js';
import { refreshAppActor } from './dataAuth.js';

const actor = { id: 99, code: 'TEST', name: 'Test', role: 'mitarbeiter', active: true, pin: 'MTIzNA==', pin_hash: 'private' };
const reply = (data, status = 200) => ({ ok: status < 400, status, json: async () => data });
function response() { return { headers: {}, setHeader(k,v) { this.headers[k] = v; }, end(text) { this.body = JSON.parse(text); } }; }
beforeEach(() => {
  vi.stubEnv('VITE_SUPABASE_URL', 'https://test.invalid');
  vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', 'test-service');
  vi.stubEnv('APP_SESSION_SECRET', 'test-secret');
});
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });
describe('Code/PIN server login', () => {
  it('allows a read-only employee to log in and returns current restrictions', async () => {
    const readonly = { ...actor, permissions: { readOnly: true, writeOwnTime: false }, employment_periods: [{ from: '2026-06-01', to: '2026-12-11' }] };
    vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(reply(true)).mockResolvedValueOnce(reply([readonly]))
      .mockResolvedValueOnce(reply({ user: { app_metadata: { application: 'hbz-time', employee_id: '99' } }, access_token: 'access', refresh_token: 'refresh' })));
    const res = response();
    await handler({ method: 'POST', headers: {}, body: { code: 'TEST', pin: '1234' } }, res);
    expect(res.statusCode).toBe(200);
    expect(res.body.user.permissions.readOnly).toBe(true);
    expect(res.body.user.employment_periods[0].to).toBe('2026-12-11');
  });
  it('rejects a wrong PIN before issuing a data session', async () => {
    const fetch = vi.fn().mockResolvedValueOnce(reply(true)).mockResolvedValueOnce(reply([actor]));
    vi.stubGlobal('fetch', fetch);
    const res = response();
    await handler({ method: 'POST', headers: {}, body: { code: 'TEST', pin: '9999' } }, res);
    expect(res.statusCode).toBe(401); expect(fetch).toHaveBeenCalledTimes(2);
  });
  it('returns authenticated tokens without exposing stored PIN data', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(reply(true)).mockResolvedValueOnce(reply([actor]))
      .mockResolvedValueOnce(reply({ user: { app_metadata: { application: 'hbz-time', employee_id: '99' } }, access_token: 'access', refresh_token: 'refresh' })));
    const res = response();
    await handler({ method: 'POST', headers: {}, body: { code: 'TEST', pin: '1234' } }, res);
    expect(res.statusCode).toBe(200); expect(res.body.user.pin).toBeUndefined(); expect(res.body.user.pin_hash).toBeUndefined();
    expect(res.body.dataSession.access_token).toBe('access'); expect(res.headers['Cache-Control']).toBe('no-store');
  });
  it('stops rate-limited login without reading employee data', async () => {
    const fetch = vi.fn().mockResolvedValueOnce(reply(false)); vi.stubGlobal('fetch', fetch);
    const res = response(); await handler({ method: 'POST', headers: {}, body: { code: 'TEST', pin: '1234' } }, res);
    expect(res.statusCode).toBe(429); expect(fetch).toHaveBeenCalledTimes(1);
  });
  it('uses the current role and revokes disabled employees on server endpoints', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(reply([actor])).mockResolvedValueOnce(reply([{ ...actor, disabled: true }])));
    expect((await refreshAppActor({ id: 99, role: 'admin' })).role).toBe('mitarbeiter');
    expect(await refreshAppActor({ id: 99 })).toBeNull();
  });
});
