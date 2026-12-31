import React, {useEffect,useMemo,useState} from "react";
import {supabase,ensureDataSession} from "../lib/supabase";
import {WarehousePriceTable,mergePriceRows,priceFor} from "./WarehousePrices";
const unitLabels={piece:"Stk",roll:"Rolle",cartridge:"Kartusche",pack:"Pkg",lfm:"lfm",m2:"m²",m3:"m³",kg:"kg",bucket:"Eimer"};
const number=new Intl.NumberFormat("de-AT",{maximumFractionDigits:6});
export function CentralStockLabel({item}) {
  if(item.stock===null || item.stock===undefined) return <strong style={{color:"#9a650f"}}>Offen</strong>;
  return <strong>{number.format(item.stock)} {item.stock_label||unitLabels[item.stock_unit]||item.stock_unit}</strong>;
}
export default function WarehouseCentralCatalog({currentUser}) {
  const [rows,setRows]=useState(null), [error,setError]=useState(""), [query,setQuery]=useState(""), [filter,setFilter]=useState(""), [category,setCategory]=useState(""), [reload,setReload]=useState(0), [updated,setUpdated]=useState(null);
  const [privateCatalog,setPrivateCatalog]=useState(null), [privateError,setPrivateError]=useState(""), [tab,setTab]=useState("stock"), [priceFilter,setPriceFilter]=useState("");
  const ownerId=String(currentUser?.id??"");
  const mayAskOwner=!!ownerId&&currentUser?.role==="admin"&&currentUser?.permissions?.readOnly!==true;
  const verifiedOwner=mayAskOwner&&privateCatalog?.actorId===ownerId;
  const effectiveTab=verifiedOwner?tab:"stock";
  useEffect(()=>{
    let cancelled=false,busy=false;
    setRows(null);setError("");setUpdated(null);setPrivateCatalog(null);setPrivateError("");
    async function fetchRows(){
      if(busy)return;busy=true;
      try{
        if(!currentUser?.id)throw new Error("Bitte anmelden.");
        await ensureDataSession(currentUser);
        const {data,error:err}=await supabase.rpc("hbz_wh_catalog");
        if(err)throw err;
        if(!Array.isArray(data))throw new Error("Ungültige Lagerdaten");
        if(!cancelled){setRows(data);setUpdated(new Date());setError("");}
        if(mayAskOwner){
          try{
            const allowed=await supabase.rpc("hbz_wh_is_owner");
            if(allowed.error)throw allowed.error;
            if(allowed.data===true){
              const result=await supabase.rpc("hbz_wh_owner_catalog");
              if(result.error)throw result.error;
              if(!Array.isArray(result.data))throw new Error("Ungültige Admin-Preisdaten");
              if(!cancelled){setPrivateCatalog({actorId:ownerId,rows:result.data});setPrivateError("");}
            }else if(!cancelled)setPrivateCatalog(null);
          }catch(e){if(!cancelled){setPrivateCatalog(null);setPrivateError(e.message||"Admin-Preise konnten nicht geladen werden.");}}
        }
      }catch(e){if(!cancelled){setError(e.message||"Zentraler Bestand konnte nicht geladen werden.");setPrivateCatalog(null);}}
      finally{busy=false;}
    }
    void fetchRows();const timer=setInterval(fetchRows,20000);
    return()=>{cancelled=true;clearInterval(timer);};
  },[ownerId,mayAskOwner,reload]);
  const categories=useMemo(()=>[...new Set((rows||[]).map(r=>r.category))].sort(),[rows]);
  const shown=useMemo(()=>(rows||[]).filter(r=>{
    const q=query.toLowerCase().trim().replace(/\s*[x×]\s*/g,"x");
    const text=[r.sku,r.name,r.category,r.dimensions].join(" ").toLowerCase().replace(/\s*[x×]\s*/g,"x");
    return (!q||q.split(/\s+/).every(t=>text.includes(t)))&&(!category||r.category===category)&&(!filter||(filter==="open"?r.stock==null:filter==="zero"?r.stock===0:r.stock>0));
  }),[rows,query,category,filter]);
  const priceRows=useMemo(()=>verifiedOwner?mergePriceRows(rows||[],privateCatalog.rows):[],[verifiedOwner,privateCatalog,rows]);
  const priceShown=useMemo(()=>{const ids=new Set(shown.map(x=>x.id));return priceRows.filter(x=>ids.has(x.id)&&(!priceFilter||(priceFilter==="open"?priceFor(x)===null:priceFor(x)!==null)));},[shown,priceRows,priceFilter]);
  return <section className="hbz-card" style={{padding:16}}>
    <div style={{display:"flex",gap:12,alignItems:"center",flexWrap:"wrap",justifyContent:"space-between"}}>
      <div><h2 style={{margin:0}}>Zentraler Lagerbestand</h2><p style={{margin:"4px 0",color:"#6f6259"}}>Gemeinsamer Bestand · Inventur 29.12.2026 · Entnahme und Rückgabe zentral</p></div>
      <button className="hbz-btn" onClick={()=>setReload(n=>n+1)}>Aktualisieren</button>
    </div>
    {mayAskOwner&&privateError&&<p role="alert" style={{color:"#a12d25"}}>Admin-Preise: {privateError}</p>}
    {verifiedOwner&&<nav aria-label="Lageransicht" style={{display:"flex",flexWrap:"wrap",gap:8,margin:"10px 0"}}>{[["stock","Lagerbestand"],["purchase","Einkaufspreise"],["sale","Verkaufspreise (+30 %)"]].map(([key,label])=><button type="button" className={`hbz-btn ${effectiveTab===key?"hbz-btn-primary":""}`} key={key} aria-pressed={effectiveTab===key} onClick={()=>setTab(key)}>{label}</button>)}</nav>}
    {error&&<p role="alert" style={{color:"#a12d25"}}>Nicht aktuell: {error}. {rows?"Zuletzt geladene Werte werden angezeigt.":"Bitte erneut anmelden oder aktualisieren."}</p>}
    {rows===null&&!error&&<p role="status">Zentraler Lagerbestand wird geladen …</p>}
    {rows!==null&&<>
      <p role="status" style={{fontWeight:600}}>{rows.length} Artikel · {rows.filter(r=>r.stock!=null).length} bestätigt · {rows.filter(r=>r.stock==null).length} offen {updated&&<small> · Stand {updated.toLocaleTimeString("de-AT",{hour:"2-digit",minute:"2-digit"})}</small>}</p>
      <div style={{display:"flex",gap:8,flexWrap:"wrap",marginBottom:12}}>
        <input autoCorrect="off" autoCapitalize="none" spellCheck={false} aria-label="Artikel suchen" placeholder="Artikel oder Maße suchen" value={query} onChange={e=>setQuery(e.target.value)} style={{flex:"1 1 200px",padding:10,border:"1px solid #d5ccc3",borderRadius:8,minWidth:0}}/>
        <select aria-label="Kategorie" value={category} onChange={e=>setCategory(e.target.value)} style={{maxWidth:"100%",padding:8,borderRadius:8}}><option value="">Alle Kategorien</option>{categories.map(c=><option key={c}>{c}</option>)}</select>
        <select aria-label="Bestandsfilter" value={filter} onChange={e=>setFilter(e.target.value)} style={{padding:8,borderRadius:8}}><option value="">Alle Bestände</option><option value="positive">Auf Lager</option><option value="zero">Bestand 0</option><option value="open">Noch offen</option></select>
      {effectiveTab!=="stock"&&<select aria-label="Preisfilter" value={priceFilter} onChange={e=>setPriceFilter(e.target.value)} style={{padding:8,borderRadius:8}}><option value="">Alle Preise</option><option value="open">Preis offen</option><option value="priced">Preis vorhanden</option></select>}
      </div>
      {effectiveTab!=="stock"?<WarehousePriceTable rows={priceShown} allRows={priceRows} kind={effectiveTab}/>:<div style={{display:"grid",gap:6}}>
        {shown.map(r=><article key={r.id} style={{padding:"10px 0",borderTop:"1px solid #e8e1da",display:"flex",alignItems:"center",justifyContent:"space-between",gap:12}}><div style={{minWidth:0}}><div style={{fontSize:12,color:"#6f6259"}}>{r.sku} · {r.category}</div><div style={{fontWeight:600,overflowWrap:"anywhere"}}>{r.name}</div>{r.pack_label&&<small style={{color:"#6f6259"}}>Gebinde: {r.pack_label}</small>}</div><div style={{textAlign:"right",minWidth:90}}><CentralStockLabel item={r}/></div></article>)}
        {!shown.length&&<p>Keine passenden Artikel gefunden.</p>}
      </div>}
    </>}
  </section>;
}
