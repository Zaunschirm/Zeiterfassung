import React,{useEffect,useMemo,useRef,useState} from "react";
import {supabase,ensureDataSession} from "../lib/supabase";
import {warehouseLabelGroups,labelGroup,printableWarehouseItems,filterWarehouseLabels,drawWarehouseLabel,canvasBlob,warehouseLabelFilename,warehouseLabelCsv,downloadLabelFile,makeLabelZip,makeLabelPdf} from "../lib/warehouseLabels";

export default function WarehouseLabelPanel({currentUser}){
  const [rows,setRows]=useState(null),[error,setError]=useState(""),[revision,setRevision]=useState(0);
  const actorId=String(currentUser?.id??"");
  useEffect(()=>{
    let cancelled=false;
    setRows(null);setError("");
    async function read(){
      if(!actorId||currentUser?.role!=="admin"||currentUser?.permissions?.readOnly===true)throw new Error("Keine Berechtigung.");
      await ensureDataSession(currentUser);
      const owner=await supabase.rpc("hbz_wh_is_owner");
      if(owner.error)throw owner.error;
      if(owner.data!==true)throw new Error("Nur der Lager-Admin darf Etiketten erstellen.");
      const result=await supabase.rpc("hbz_wh_catalog");
      if(result.error)throw result.error;
      if(!Array.isArray(result.data))throw new Error("Ungültige Lagerdaten.");
      if(!cancelled)setRows(result.data);
    }
    read().catch(e=>{if(!cancelled)setError(e.message||"Lagerliste konnte nicht geladen werden.");});
    return()=>{cancelled=true;};
  },[actorId,revision,currentUser?.role,currentUser?.permissions?.readOnly]);
  return <section className="hbz-card wh-label-panel" style={{padding:16}}>
    <h2 style={{marginTop:0}}>QR-Etiketten drucken</h2>
    {!rows?<><p role={error?"alert":"status"}>{error||"Zentralen Artikelstamm laden …"}</p>{error&&<button className="hbz-btn" onClick={()=>setRevision(n=>n+1)}>Erneut laden</button>}</>:<WarehouseLabelSelection key={revision} rows={rows} onReload={()=>setRevision(n=>n+1)}/>}
  </section>;
}
export function WarehouseLabelSelection({rows,onReload}){
 const items=useMemo(()=>printableWarehouseItems(rows),[rows]);
 const [query,setQuery]=useState(""),[group,setGroup]=useState(""),[category,setCategory]=useState(""),[picked,setPicked]=useState(()=>new Set()),[file,setFile]=useState(null),[error,setError]=useState(""),[busy,setBusy]=useState(false);
 const preview=useRef(null);
 const filtered=useMemo(()=>filterWarehouseLabels(items,{query,group,category}),[items,query,group,category]);
 const categories=useMemo(()=>[...new Set(items.filter(i=>!group||labelGroup(i)===group).map(i=>i.category))].sort((a,b)=>a.localeCompare(b,"de")),[items,group]);
 const chosen=useMemo(()=>items.filter(i=>picked.has(i.id)),[items,picked]);
 const first=chosen[0];
 useEffect(()=>{
    let current=true;setFile(null);setError("");
    if(first&&preview.current){
      try{drawWarehouseLabel(preview.current,first);canvasBlob(preview.current).then(blob=>{if(current)setFile(new File([blob],warehouseLabelFilename(first),{type:"image/png"}));}).catch(e=>{if(current)setError(e.message);});}
      catch(e){setError(e.message);}
    }
    return()=>{current=false;};
 },[first]);
 function toggle(id){setPicked(prev=>{const next=new Set(prev);if(next.has(id))next.delete(id);else next.add(id);return next;});}
 function toggleFiltered(){setPicked(prev=>{const next=new Set(prev),all=filtered.every(i=>next.has(i.id));for(const i of filtered)all?next.delete(i.id):next.add(i.id);return next;});}
 async function share(){
   if(!file||chosen.length!==1)return;
   if(navigator.share&&navigator.canShare?.({files:[file]})){
      try{await navigator.share({files:[file]});return;}catch(e){if(e.name==="AbortError")return;}
   }
   downloadLabelFile(file,file.name);
 }
 async function exportMany(kind){
   if(busy||!chosen.length)return;
   setBusy(true);setError("");
   try{
     if(kind==="pdf")downloadLabelFile(await makeLabelPdf(chosen),"Lager-QR-Etiketten-A4.pdf");
     else if(kind==="zip")downloadLabelFile(await makeLabelZip(chosen),"Lager-QR-Etiketten-PNG.zip");
     else downloadLabelFile(new Blob([warehouseLabelCsv(chosen)],{type:"text/csv;charset=utf-8"}),"Lager-QR-Etiketten-Brother.csv");
   }catch(e){setError(e.message||"Export fehlgeschlagen.");}
   finally{setBusy(false);}
 }
 return <div className="wh-labels">
   <p>Wähle die Artikel aus. Jeder QR-Code enthält nur die zentrale Artikelnummer und funktioniert bei Entnahme und Rückgabe. Es wird nichts gebucht.</p>
   <div className="wh-labels-info"><strong>Brother P-touch CUBE Plus · 24 mm</strong><small>Einzeletikett als Bild teilen/speichern und in Brother iPrint&amp;Label als Bild auf einem 24-mm-Band einfügen. Am PC mehrere Artikel per CSV in P-touch Editor importieren; alternativ A4-PDF drucken.</small></div>
   <div className="wh-labels-filters">
      <label>Artikel suchen<input type="search" autoCorrect="off" autoCapitalize="none" spellCheck={false} value={query} onChange={e=>setQuery(e.target.value)} placeholder="z. B. 6x140 oder INV-034"/></label>
      <label>Warengruppe<select value={group} onChange={e=>{setGroup(e.target.value);setCategory("");}}><option value="">Alle Materialien</option>{warehouseLabelGroups.map(g=><option key={g}>{g}</option>)}</select></label>
      <label>Kategorie<select value={category} onChange={e=>setCategory(e.target.value)}><option value="">Alle Kategorien</option>{categories.map(c=><option key={c}>{c}</option>)}</select></label>
   </div>
   <div className="wh-labels-summary"><b>{chosen.length} ausgewählt · {filtered.length} Treffer / {items.length} Artikel</b><div className="wh-labels-actions"><button type="button" className="hbz-btn" disabled={!filtered.length||busy} onClick={toggleFiltered}>{filtered.length&&filtered.every(i=>picked.has(i.id))?"Treffer abwählen":"Alle Treffer auswählen"}</button><button type="button" className="hbz-btn" disabled={!chosen.length||busy} onClick={()=>setPicked(new Set())}>Auswahl löschen</button><button type="button" className="hbz-btn" disabled={busy} onClick={onReload}>Aktualisieren</button></div></div>
   {items.length<rows.filter(i=>i.active!==false).length&&<p role="alert">Artikel mit ungültiger oder doppelter Artikelnummer werden nicht zum Druck angeboten.</p>}
   {chosen.length>0&&<div className="wh-labels-preview">
     <b>Vorschau: {first.name}</b>
     <canvas ref={preview} aria-label="Etikett-Vorschau" />
     <small>{chosen.length===1?"1 Etikett":chosen.length+" Etiketten (erstes angezeigt)"}. Erst ein Etikett drucken und mit dem QR-Scan testen.</small>
     <div className="wh-labels-actions">{chosen.length===1?<button type="button" className="hbz-btn hbz-btn-primary" disabled={!file||busy} onClick={share}>Etikett teilen / speichern</button>:<button type="button" className="hbz-btn hbz-btn-primary" disabled={busy} onClick={()=>exportMany("zip")}>PNG-Etiketten als ZIP</button>}<button type="button" className="hbz-btn" disabled={busy} onClick={()=>exportMany("pdf")}>A4-PDF erstellen</button><button type="button" className="hbz-btn" disabled={busy} onClick={()=>exportMany("csv")}>Brother-CSV (PC)</button></div>
     {busy&&<p role="status">Etiketten werden erstellt …</p>}
   </div>}
   {error&&<p role="alert" style={{color:"#a12d25"}}>{error}</p>}
   <div role="group" aria-label="Artikel für Etiketten" className="wh-labels-list">
   {filtered.map(i=><label key={i.id} className={picked.has(i.id)?"wh-labels-row selected":"wh-labels-row"}><input type="checkbox" checked={picked.has(i.id)} disabled={busy} onChange={()=>toggle(i.id)}/><span><b>{i.name}</b><small>{i.sku} · {i.category}{i.dimensions?" · "+i.dimensions:""}</small></span></label>)}
   {!filtered.length&&<p>Keine passenden Artikel gefunden.</p>}
   </div>
   <style>{`.wh-labels{display:grid;gap:12px}.wh-labels p{margin:0}.wh-labels-info,.wh-labels-preview,.wh-labels-summary{display:grid;gap:7px;padding:12px;background:#f7f1e7;border-radius:10px}.wh-labels small{display:block;color:#71645b}.wh-labels-filters{display:flex;flex-wrap:wrap;gap:8px}.wh-labels-filters label{display:grid;gap:4px;flex:1 1 190px;min-width:0}.wh-labels-filters input,.wh-labels-filters select{min-width:0;width:100%;padding:10px;border:1px solid #d5ccc3;border-radius:8px;background:white;font:inherit;color:#33251b}.wh-labels-actions{display:flex;flex-wrap:wrap;gap:8px}.wh-labels-preview canvas{width:min(100%,520px);height:auto;image-rendering:pixelated;background:#fff;border:1px solid #d5ccc3}.wh-labels-list{display:grid;gap:5px;max-height:58vh;overflow:auto}.wh-labels-row{display:flex;gap:12px;align-items:center;padding:11px 8px;border:1px solid #e8e1da;border-radius:8px;background:#fff;text-align:left;cursor:pointer}.wh-labels-row.selected{background:#f4e7d4;border-color:#ad854f}.wh-labels-row input{width:22px;height:22px;accent-color:#795333;flex:none}.wh-labels-row span{min-width:0;overflow-wrap:anywhere}.wh-labels-row b{display:block}`}</style>
 </div>;
}
