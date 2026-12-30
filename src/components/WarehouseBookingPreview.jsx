import React, {useEffect, useState} from 'react';
import {ensureDataSession, supabase} from '../lib/supabase';
import source from './WarehousePreview.html?raw';

const CENTER_OPTIONS_MARKER = '<!-- HBZ_WAREHOUSE_CENTER_OPTIONS -->';
const ESCAPE = {'&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'};
const escapeHtml = value => String(value).replace(/[&<>"']/g, char => ESCAPE[char]);

// Only the two fields returned by the authenticated cost-center RPC reach the sandbox.
// IDs are stable (P:<project uuid> or I:<internal id>); labels are display only.
export function normalizeWarehouseCenters(data) {
  if (!Array.isArray(data)) throw new Error('Ungültige Kostenstellendaten.');
  const ids = new Set();
  return data.map(row => {
    if (!row || typeof row.id !== 'string' || typeof row.label !== 'string' ||
      !/^(?:P:[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}|I:[A-Za-z0-9_-]+)$/i.test(row.id) ||
      !row.label.trim() || ids.has(row.id)) throw new Error('Ungültige Kostenstellendaten.');
    ids.add(row.id);
    return {id:row.id, label:row.label};
  });
}

export function buildWarehouseBookingPreview(centers) {
  const normalized = normalizeWarehouseCenters(centers);
  const group = (prefix, name) => {
    const rows = normalized.filter(row => row.id.startsWith(prefix));
    if (!rows.length) return '';
    return `<optgroup label="${name}">${rows.map(row => `<option value="${escapeHtml(row.id)}">${escapeHtml(row.label)}</option>`).join('')}</optgroup>`;
  };
  if (source.split(CENTER_OPTIONS_MARKER).length !== 2) throw new Error('Kostenstellen-Auswahl in Testansicht nicht gefunden.');
  return source.replace(CENTER_OPTIONS_MARKER, () => group('P:', 'Aktive Baustellen') + group('I:', 'Interne Kostenstellen'));
}

export async function fetchWarehouseCenters(currentUser) {
  if (!currentUser?.id) throw new Error('Bitte anmelden.');
  await ensureDataSession(currentUser);
  const {data,error} = await supabase.rpc('hbz_wh_centers');
  if (error) throw error;
  return normalizeWarehouseCenters(data);
}

export default function WarehouseBookingPreview({currentUser}) {
  const [reload,setReload] = useState(0), [state,setState] = useState({srcDoc:null,error:''});
  useEffect(() => {
    let cancelled = false;
    setState({srcDoc:null,error:''});
    async function load() {
      try {
        const centers = await fetchWarehouseCenters(currentUser);
        const srcDoc = buildWarehouseBookingPreview(centers);
        if (!cancelled) setState({srcDoc,error:''});
      } catch (error) {
        if (!cancelled) setState({srcDoc:null,error:error?.message || 'Unbekannter Fehler'});
      }
    }
    void load();
    return () => { cancelled = true; };
  },[currentUser?.id,reload]);
  if (state.error) return <div className="hbz-card" style={{padding:16}} role="alert">
    Kostenstellen konnten nicht geladen werden: {state.error}. Keine Beispieldaten als Ersatz.
    <button className="hbz-btn" onClick={()=>setReload(n=>n+1)}>Erneut laden</button>
  </div>;
  if (!state.srcDoc) return <p role="status">Aktive Baustellen und Kostenstellen werden geladen …</p>;
  return <section className="inventory-launcher-frame hbz-card">
    <iframe title="Neue Lagerverwaltung – Testversion" sandbox="allow-scripts allow-downloads allow-modals" srcDoc={state.srcDoc}/>
  </section>;
}
