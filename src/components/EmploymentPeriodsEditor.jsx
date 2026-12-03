import React from 'react';

export default function EmploymentPeriodsEditor({ periods, onChange }) {
  const update = (index, key, value) => onChange(periods.map((p,i) => i === index ? {...p,[key]:value || null} : p));
  return <fieldset className="employment-editor">
    <legend>Beschäftigungszeiträume</legend>
    <p className="help">Eintritt und Austritt zählen mit. Austritt leer lassen, solange die Beschäftigung läuft. Für einen Wiedereintritt einen weiteren Zeitraum anlegen. Diese Angaben dokumentieren die Beschäftigung in der App.</p>
    {!periods.length && <p>Noch nicht hinterlegt – die bisherige Stundenberechnung bleibt bis zur Eingabe unverändert.</p>}
    {periods.map((p,index) => <div className="employment-period-row" key={index}>
      <label>Eintritt / Anmeldung<input className="hbz-input" type="date" required aria-label={`Eintritt Zeitraum ${index+1}`} value={p.from || ''} onChange={e=>update(index,'from',e.target.value)} /></label>
      <label>Austritt / Abmeldung<input className="hbz-input" type="date" min={p.from || undefined} aria-label={`Austritt Zeitraum ${index+1}`} value={p.to || ''} onChange={e=>update(index,'to',e.target.value)} /></label>
      <button type="button" className="hbz-btn" onClick={()=>onChange(periods.filter((_,i)=>i!==index))}>Zeitraum entfernen</button>
    </div>)}
    <button type="button" className="hbz-btn" onClick={()=>onChange([...periods,{from:'',to:null}])}>+ {periods.length ? 'Wiedereintritt / Zeitraum' : 'Beschäftigungszeitraum'}</button>
    <p className="help">Außerhalb dieser Zeiträume entstehen keine Sollstunden oder fehlenden Tage. Änderungen wirken auch auf historische Auswertungen. Vorhandene Buchungen bleiben sichtbar und werden bei Abweichungen zur Prüfung markiert.</p>
  </fieldset>;
}
