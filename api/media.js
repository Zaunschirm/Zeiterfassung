import { verifyAppToken } from '../server/dataAuth.js';

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'private, no-store');
  if (req.method !== 'GET') { res.statusCode=405; return res.end(); }
  const token = String(req.headers.cookie || '').split(';').map(s=>s.trim()).find(s=>s.startsWith('hbz_media='))?.slice(10);
  const session = verifyAppToken(token, process.env.APP_SESSION_SECRET || process.env.SHELLY_CLOUD_AUTH_KEY);
  if (!session) { res.statusCode=401; return res.end('Bitte anmelden.'); }
  const path = new URL(req.url, 'https://app.local').searchParams.get('path') || '';
  if (!path || path.length>1500 || path.split('/').some(s=>s==='..'||s==='.') || path.startsWith('/')) {res.statusCode=400;return res.end();}
  const url=process.env.VITE_SUPABASE_URL, key=process.env.SUPABASE_SERVICE_ROLE_KEY;
  const headers={apikey:key,Authorization:`Bearer ${key}`,'Content-Type':'application/json'};
  try {
    const response=await fetch(`${url}/rest/v1/employees?id=eq.${encodeURIComponent(session.id)}&select=id,role,active,disabled`,{headers});
    const [actor]=await response.json();
    if(!response.ok||!actor||(actor.role!=='admin'&&(actor.active===false||actor.disabled===true))){res.statusCode=403;return res.end();}
    if (/\.pdf$/i.test(path) && !['admin','teamleiter'].includes(actor.role)) {
      const reports=await fetch(`${url}/rest/v1/regie_reports?pdf_path=eq.${encodeURIComponent(path)}&select=assigned_employee_ids,status,is_archived`,{headers});
      const rows=await reports.json();
      if(!reports.ok||!Array.isArray(rows)||!rows.some(r=>r.status!=='draft'&&!r.is_archived&&(r.assigned_employee_ids||[]).map(String).includes(String(actor.id)))){res.statusCode=403;return res.end();}
    }
    const signed=await fetch(`${url}/storage/v1/object/sign/project-photos/${path.split('/').map(encodeURIComponent).join('/')}`,{method:'POST',headers,body:JSON.stringify({expiresIn:60})});
    const result=await signed.json();
    if(!signed.ok||!result.signedURL){res.statusCode=404;return res.end();}
    res.setHeader('Location',`${url}/storage/v1${result.signedURL}`);res.statusCode=302;res.end();
  } catch {res.statusCode=503;res.end('Datei vorübergehend nicht verfügbar.');}
}
