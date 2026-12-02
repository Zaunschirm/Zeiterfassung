// src/lib/supabase.js
import { createClient } from '@supabase/supabase-js';

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL;
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY;
const missingSupabaseConfig = !supabaseUrl || !supabaseAnonKey;

const missingConfigMessage =
  '[supabase] Missing VITE_SUPABASE_URL or VITE_SUPABASE_ANON_KEY';

function createMissingConfigClient() {
  return new Proxy({}, {
    get() {
      throw new Error(missingConfigMessage);
    },
  });
}

if (missingSupabaseConfig) {
  console.warn(missingConfigMessage);
}

export const supabase = missingSupabaseConfig
  ? createMissingConfigClient()
  : createClient(supabaseUrl, supabaseAnonKey, { auth: { storage: {
      getItem: (key) => (localStorage.getItem('hbz_session_v1') ? localStorage : sessionStorage).getItem(key),
      setItem: (key, value) => (localStorage.getItem('hbz_session_v1') ? localStorage : sessionStorage).setItem(key, value),
      removeItem: (key) => { localStorage.removeItem(key); sessionStorage.removeItem(key); },
    } } });

export async function ensureDataSession(user) {
  const { data } = await supabase.auth.getSession();
  if (data?.session?.user?.app_metadata?.application === 'hbz-time'
    && String(data.session.user.app_metadata.employee_id) === String(user.id)) return;
  if (!user?.gateToken) throw new Error('Bitte erneut anmelden.');
  const response = await fetch('/api/app-session', { method: 'POST', headers: {
    'Content-Type': 'application/json', Authorization: `Bearer ${user.gateToken}`,
  }, body: '{}' });
  const result = await response.json();
  if (!response.ok || !result.dataSession) throw new Error(result.error || 'Bitte erneut anmelden.');
  const { error } = await supabase.auth.setSession(result.dataSession);
  if (error) throw error;
}

export default supabase;

// Existing image/PDF components receive an authenticated same-origin URL.
// The server issues a short-lived URL only after checking the current employee.
if (!missingSupabaseConfig) {
  const from = supabase.storage.from.bind(supabase.storage);
  supabase.storage.from = (bucket) => {
    const client = from(bucket);
    if (bucket === 'project-photos') client.getPublicUrl = (path) => ({ data: { publicUrl: `/api/media?path=${encodeURIComponent(path)}` } });
    return client;
  };
}
