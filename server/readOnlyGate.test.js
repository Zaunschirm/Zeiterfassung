import { afterEach, describe, expect, it, vi } from 'vitest';
import crypto from 'node:crypto';
import handler from '../api/shelly-gate.js';
import broadcast from '../api/push-broadcast.js';
import pushTest from '../api/push-test.js';

afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });
describe('read-only gate access', () => {
  it.each([['gate', handler], ['broadcast', broadcast], ['push test', pushTest]])('blocks %s with a stale session before external side effects', async (_name, endpoint) => {
    vi.stubEnv('VITE_SUPABASE_URL', 'https://test.invalid');
    vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', 'test-service');
    vi.stubEnv('APP_SESSION_SECRET', 'test-secret');
    vi.stubEnv('SHELLY_CLOUD_HOST', 'https://shelly.invalid');
    vi.stubEnv('SHELLY_CLOUD_AUTH_KEY', 'test-key');
    const payload = Buffer.from(JSON.stringify({ id: 15, role: 'mitarbeiter', exp: Date.now() / 1000 + 300 })).toString('base64url');
    const token = payload + '.' + crypto.createHmac('sha256', 'test-secret').update(payload).digest('base64url');
    const fetch = vi.fn().mockResolvedValue({ ok: true, json: async () => [{ id: 15, active: true, role: 'mitarbeiter', permissions: { readOnly: true } }] });
    vi.stubGlobal('fetch', fetch);
    const res = { setHeader() {}, end(text) { this.body = JSON.parse(text); } };
    await endpoint({ method: 'POST', headers: { authorization: 'Bearer ' + token } }, res);
    expect(res.statusCode).toBe(403);
    expect(res.body.error).toContain('Lesezugriff');
    expect(fetch).toHaveBeenCalledTimes(1);
  });
});
