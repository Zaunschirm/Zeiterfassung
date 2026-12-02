import crypto from 'node:crypto';

export function verifyAppToken(token, secret) {
  if (!secret || typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const signature = crypto.createHmac('sha256', secret).update(parts[0]).digest('base64url');
  if (Buffer.byteLength(parts[1]) !== Buffer.byteLength(signature) || !crypto.timingSafeEqual(Buffer.from(parts[1]), Buffer.from(signature))) return null;
  try { const data = JSON.parse(Buffer.from(parts[0], 'base64url').toString());
    return data.id && data.exp > Date.now() / 1000 ? data : null;
  } catch { return null; }
}

export async function refreshAppActor(session) {
  if (!session?.id) return null;
  const url = process.env.VITE_SUPABASE_URL, key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return null;
  try {
    const response = await fetch(`${url}/rest/v1/employees?id=eq.${encodeURIComponent(session.id)}&select=id,code,name,role,permissions,active,disabled&limit=1`, {
      headers: { apikey: key, Authorization: `Bearer ${key}` },
    });
    if (!response.ok) return null;
    const [actor] = await response.json();
    if (!actor || (actor.role !== 'admin' && (actor.active === false || actor.disabled === true))) return null;
    return { ...session, ...actor };
  } catch { return null; }
}

export async function issueDataSession(employee, { url, key, secret, fetchImpl = fetch }) {
  // Separate, unguessable service-managed identities; never send an email or expose the password.
  const digest = crypto.createHmac('sha256', secret).update(`data-auth:${employee.id}`).digest('hex');
  const email = `hbz-${digest.slice(0, 40)}@auth.hbz.invalid`;
  const password = `${digest}Aa1!`;
  const headers = { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' };
  const signIn = () => fetchImpl(`${url}/auth/v1/token?grant_type=password`, { method: 'POST', headers, body: JSON.stringify({ email, password }) });
  let response = await signIn();
  if (!response.ok) {
    const created = await fetchImpl(`${url}/auth/v1/admin/users`, { method: 'POST', headers,
      body: JSON.stringify({ email, password, email_confirm: true, app_metadata: { application: 'hbz-time', employee_id: String(employee.id) } }) });
    if (!created.ok) throw new Error('Datenanmeldung konnte nicht eingerichtet werden.');
    response = await signIn();
  }
  if (!response.ok) throw new Error('Datenanmeldung fehlgeschlagen.');
  const session = await response.json();
  if (session.user?.app_metadata?.application !== 'hbz-time' || String(session.user?.app_metadata?.employee_id) !== String(employee.id)) throw new Error('Ungültige Datenidentität.');
  return { access_token: session.access_token, refresh_token: session.refresh_token };
}
