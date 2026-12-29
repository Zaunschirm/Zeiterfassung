import React, {useMemo, useState} from 'react';
import qrcode from 'qrcode-generator';

const SCHEMA = 'hbz-inventur-vorschau-v1';
const KEYS = ['id','group','name','quantity','packs','loose','other','status','note','qr','label','historicalPack'];
export function parsePhotoInventory(input) {
  const data = typeof input === 'string' ? JSON.parse(input) : input;
  if (data?.schema !== SCHEMA || !Array.isArray(data.rows) || data.rows.length < 1 || data.rows.length > 2000) throw new Error('Nicht unterstützte Inventurliste.');
  const ids = new Set(), codes = new Set();
  const rows = data.rows.map(row => {
    if (!row || typeof row !== 'object') throw new Error('Ungültiger Eintrag.');
    const clean = Object.fromEntries(KEYS.map(k => {
      const val = row[k] ?? '';
      if (typeof val !== 'string' || val.length > 500) throw new Error('Ungültiges Feld in der Inventurliste.');
      return [k, val.trim()];
    }));
    if (!/^INV-[0-9]{3,8}$/.test(clean.id) || !clean.name || !clean.group || ids.has(clean.id)) throw new Error('Artikel fehlt oder ist doppelt.');
    if (clean.qr && (!/^(WIM|HZ):[A-Za-z0-9_./-]{1,100}$/.test(clean.qr) || !clean.label || codes.has(clean.qr))) throw new Error('Ungültiger oder doppelter QR-Kandidat.');
    ids.add(clean.id); if(clean.qr) codes.add(clean.qr);
    return clean;
  });
  return {schema: SCHEMA, rows};
}
function qrImage(code){const qr=qrcode(0,'M');qr.addData(code);qr.make();return qr.createDataURL(5,20);}
const normalize = s => String(s).toLowerCase().replace(/\s*[x×]\s*/g,'x').replace(/\s+/g,' ');
export default function WarehousePhotoInventory({data, onImport, onClear}){
 const [error,setError]=useState(''),[search,setSearch]=useState(''),[group,setGroup]=useState(''),[selected,setSelected]=useState(null),[scan,setScan]=useState(''),[scanMsg,setScanMsg]=useState('');
 const rows=data?.rows||[];
 const groups=useMemo(()=>[...new Set(rows.map(r=>r.group))].sort((a,b)=>a.localeCompare(b,'de')), [rows]);
 const filtered=rows.filter(r=>(!group||r.group===group)&&normalize([r.name,r.id,r.qr,r.label].join(' ')).includes(normalize(search.trim())));
 const current=rows.find(r=>r.id===selected);
 async function importFile(e){
  const f=e.target.files?.[0]; e.target.value=''; if(!f)return;
  try {if(f.size>1500000)throw new Error('Die Datei ist zu groß.');onImport(parsePhotoInventory(await f.text()));setError('');setSearch('');setGroup('');setSelected(null);setScanMsg('');} catch(err){setError(err.message||'Die Inventurliste konnte nicht gelesen werden.');}
 }
 function checkScan(e){e.preventDefault();const match=rows.find(r=>r.qr&&r.qr===scan.trim());if(match){setSelected(match.id);setGroup('');setSearch(match.id);setScanMsg('QR-Kandidat gefunden: '+match.name+' – noch kein Lagerabgang.')}else setScanMsg('Kein eindeutiger QR-Kandidat in der geladenen Inventur.');}
 return <section className="hbz-card photo-inventory" aria-label="Inventurliste aus Fotos">
  <div className="photo-inventory-head"><div><h2>Inventurliste aus Fotos</h2><p>Nur Prüfstand · handschriftlich erfasste Artikel, keine bestätigten Anfangsbestände.</p></div><div><label className="hbz-btn hbz-btn-primary photo-load">{rows.length?'Prüfliste ersetzen':'Prüfliste laden'}<input type="file" accept=".json,application/json" onChange={importFile}/></label>{rows.length>0&&<button type="button" className="hbz-btn" onClick={()=>{onClear();setSelected(null);setScanMsg('');}}>Prüfliste entfernen</button>}</div></div>
  {error&&<p role="alert" className="photo-error">{error}</p>}
  {!rows.length?<p>Die private Inventur-Prüfdatei hier laden. Sie bleibt nur in diesem Browser; es wird nichts gebucht oder an andere Benutzer gesendet.</p>:<>
   <div className="photo-summary"><b>{rows.length} Inventurpositionen</b><span>{rows.filter(r=>r.qr).length} QR-Zuordnungskandidaten</span><span>{rows.filter(r=>r.status==='Prüfen').length} Angaben prüfen</span></div>
   <form onSubmit={checkScan} className="photo-search"><label>QR prüfen / Scanner-Eingabe<input value={scan} onChange={e=>setScan(e.target.value)} placeholder="QR-Code scannen oder eingeben"/></label><button className="hbz-btn" type="submit">Zuordnung prüfen</button></form>{scanMsg&&<p role="status">{scanMsg}</p>}
   <div className="photo-search"><label>Artikel suchen<input value={search} onChange={e=>setSearch(e.target.value)} placeholder="Bezeichnung, Maß oder QR"/></label><label>Gruppe<select value={group} onChange={e=>setGroup(e.target.value)}><option value="">Alle Gruppen</option>{groups.map(g=><option key={g}>{g}</option>)}</select></label><span>{filtered.length} Treffer</span></div>
   {current?.qr&&<div className="photo-qr"><img width="112" height="112" src={qrImage(current.qr)} alt="QR-Code zur Probe"/><div><b>{current.label}</b><p>{current.qr}</p><small>Vorhandene Artikelkennung aus der QR-Liste. Mit dem Originalkarton abgleichen; kein neuer QR und keine Buchung.</small></div></div>}
   <div className="photo-scroll"><table><thead><tr><th>Artikel</th><th>Inventurangabe</th><th>Packungsinhalt</th><th>QR-Zuordnung</th></tr></thead><tbody>{filtered.map(r=><tr key={r.id}><td><b>{r.name}</b><small>{r.id} · {r.status}{r.note?' · '+r.note:''}</small></td><td>{r.quantity||'Offen'}{r.loose&&<small>Lose: {r.loose} Stück</small>}{r.other&&<small>{r.other}</small>}</td><td>{r.historicalPack?`${r.historicalPack} Stück historisch – prüfen`:'Noch prüfen'}</td><td>{r.qr?<button type="button" className="hbz-btn" onClick={()=>setSelected(r.id)}>QR prüfen</button>:<span>Zuordnung offen</span>}</td></tr>)}</tbody></table></div>
  </>}
  <style>{`.photo-inventory{padding:16px;display:grid;gap:12px}.photo-inventory-head{display:flex;justify-content:space-between;align-items:flex-start;gap:15px;flex-wrap:wrap}.photo-inventory h2,.photo-inventory p{margin:0}.photo-inventory-head>div:last-child{display:flex;gap:8px;align-items:center;flex-wrap:wrap}.photo-load{cursor:pointer;position:relative;overflow:hidden}.photo-load input{position:absolute;inset:0;opacity:0;width:100%;cursor:pointer}.photo-summary{display:flex;gap:16px;flex-wrap:wrap;padding:10px;background:#fff7e9;border-radius:8px}.photo-search{display:flex;align-items:end;gap:10px;flex-wrap:wrap}.photo-search label{display:grid;gap:4px;flex:1;min-width:180px}.photo-search input,.photo-search select{padding:10px;border:1px solid #d5b78d;border-radius:8px;color:#33251b;background:white;font:inherit;width:100%}.photo-scroll{max-height:65vh;overflow:auto}.photo-scroll table{border-collapse:collapse;width:100%;min-width:600px}.photo-scroll th,.photo-scroll td{padding:10px;border-bottom:1px solid #e6dbcf;text-align:left;vertical-align:top}.photo-scroll th{position:sticky;top:0;background:#f2e5d4}.photo-scroll small{display:block;color:#71645b;margin-top:3px}.photo-qr{display:flex;align-items:center;gap:12px;background:#f8f2e9;padding:12px;border-radius:8px}.photo-qr img{image-rendering:pixelated}.photo-error{color:#a61e24}`}</style>
 </section>;
}
