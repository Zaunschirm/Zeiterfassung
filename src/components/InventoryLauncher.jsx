import React, { useState, useEffect } from "react";
import WarehouseCentral from "./WarehouseCentral.jsx";
import WarehouseCentralCatalog from "./WarehouseCentralCatalog.jsx";
import WarehousePhotoInventory, {parsePhotoInventory} from "./WarehousePhotoInventory.jsx";
import WarehouseBookingPreview from "./WarehouseBookingPreview.jsx";
import WarehouseLabelPanel from "./WarehouseLabelPanel.jsx";

export function canSeeWarehousePreview(user, role) {
  // The existing server permits administrator sign-in even when the owner is excluded from active employee lists.
  // The owner preview uses authenticated App identity; it contains no live data.
  return Boolean(user?.id != null && user?.permissions?.readOnly !== true &&
    normalizeRole(role || user?.role) === "admin" && normalizeRole(user?.role) === "admin" &&
    String(user?.name || "").trim().toLowerCase() === "stefan zaunschirm");
}

function normalizeRole(role) {
  return String(role || "mitarbeiter").trim().toLowerCase();
}

export default function InventoryLauncher({ currentUser = null, role = "mitarbeiter" }) {
  const [previewOpen, setPreviewOpen] = useState(false);
  const [view,setView] = useState("home");
  const [bookingCenter,setBookingCenter] = useState("");
  useEffect(()=>{setView("home");setBookingCenter("");setPreviewOpen(false)},[currentUser?.id]);
  const canBook = Boolean(currentUser?.id != null && currentUser?.permissions?.readOnly !== true && (["mitarbeiter","teamleiter"].includes(normalizeRole(role)) || canSeeWarehousePreview(currentUser,role)));
  const canPreview = canSeeWarehousePreview(currentUser, role);
  const showPreview = canPreview && previewOpen;
  const sections=[{id:"take",label:"Entnahme",symbol:"−",note:"Material auf Baustelle buchen"},{id:"return",label:"Rückgabe",symbol:"↩",note:"Material zurück ins Lager"},{id:"stock",label:"Lagerbestand",symbol:"▦",note:"Artikel und Mengen ansehen"},{id:"history",label:"Buchungen",symbol:"≡",note:"Letzte Buchungen ansehen"}].filter(s=>canPreview||s.id==="take"||s.id==="return");
  const bookingView=canBook&&["take","return","history"].includes(view);
  const storageKey = canPreview ? `hbz-photo-inventory-v1:${String(currentUser.id)}` : null;
  const [inventoryByOwner, setInventoryByOwner] = useState(() => {
    try {const saved=storageKey && localStorage.getItem(storageKey);return saved ? {[storageKey]:parsePhotoInventory(saved)} : {};} catch {return {};}
  });
  const inventory = canPreview ? inventoryByOwner[storageKey] || null : null;
  const [catalogMode, setCatalogMode] = useState(Boolean(inventory));
  function updateInventory(data){
    if(!canPreview || !storageKey)return;
    if(data){localStorage.setItem(storageKey,JSON.stringify(data));setInventoryByOwner(prev=>({...prev,[storageKey]:data}));}
    else{localStorage.removeItem(storageKey);setInventoryByOwner(prev=>({...prev,[storageKey]:null}));}
  }
  function downloadLegacyBackup(){
    const keys=["lagererfassung-items-v1","lagererfassung-history-v1","lagererfassung-wood-v1"];
    const values=Object.fromEntries(keys.map(key=>[key,localStorage.getItem(key)]));
    const blob=new Blob([JSON.stringify({format:"hbz-local-warehouse-backup",date:new Date().toISOString(),values},null,2)],{type:"application/json"});
    const url=URL.createObjectURL(blob),a=document.createElement("a");
    a.href=url;a.download="Lager-Altdaten-Sicherung.json";a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
  }

  return (
    <main className="hbz-container inventory-launcher">
      <header className="inventory-launcher-head hbz-card">
        <div>
          <div className="eyebrow">Lager</div>
          <h1>Lagerverwaltung</h1>
          <p>Gemeinsamer Lagerbestand</p>
        </div>
        {showPreview&&<button type="button" className="hbz-btn hbz-btn-primary" onClick={()=>setPreviewOpen(false)}>Zum echten Lager</button>}
      </header>
      {!showPreview&&canBook&&<nav aria-label="Lagerbereiche" className={`inventory-shortcuts ${!canPreview?"inventory-worker-shortcuts":""} ${view==="home"?"inventory-shortcuts-home":"inventory-shortcuts-compact"}`}>
        {sections.map(s=><button type="button" key={s.id} aria-pressed={view===s.id} className={`inventory-shortcut ${s.id===view?"is-selected":""}`} onClick={()=>setView(s.id)}><span aria-hidden="true" className="inventory-shortcut-icon">{s.symbol}</span><b>{s.label}</b>{view==="home"&&<small>{s.note}</small>}</button>)}
      </nav>}
      {!showPreview&&canPreview&&view!=="home"&&<button type="button" className="inventory-home-link" onClick={()=>setView("home")}>‹ Lagerübersicht</button>}
      {!showPreview&&canPreview&&view==="home"&&<details className="hbz-card inventory-admin-tools"><summary>Admin · Verwaltung</summary><div className="inventory-launcher-actions"><button type="button" className="hbz-btn" onClick={()=>setView("stock")}>Einkaufs- und Verkaufspreise</button><button type="button" className="hbz-btn" onClick={()=>setView("labels")}>QR-Etiketten drucken</button><button type="button" className="hbz-btn" onClick={()=>setPreviewOpen(true)}>Private Prüf- und Testansicht</button><button type="button" className="hbz-btn" onClick={downloadLegacyBackup}>Lokale Altdaten sichern</button></div><small>Testansicht verändert keine echten Bestände.</small></details>}
      {!showPreview&&canBook&&view==="home"&&<p className="inventory-home-note">QR-Code scannen oder Artikel suchen. Gebucht wird erst nach Bestätigung von Menge und Kostenstelle.</p>}
      {showPreview && <aside className="hbz-card inventory-preview-notice" role="status">
        <strong>Vorschau · keine echten Buchungen</strong>
        <span>Echte Kostenstellen, simulierte Bestände und Buchungen. Die Simulation wird beim Verlassen zurückgesetzt. Die private Inventur-Prüfliste bleibt auf diesem Gerät. Die bisherigen lokalen Lagerdaten bleiben unangetastet und können gesichert werden.</span>
        <a href="https://lagerverwaltung-testansicht-zaunschirm.wtdw4mv5y4.chatgpt.site" target="_blank" rel="noopener noreferrer">Lieferschein-Fototest in separater privater Ansicht öffnen</a>
      </aside>}
      {showPreview && <div className="inventory-launcher-actions" style={{marginBottom:12}}><button type="button" className={`hbz-btn ${catalogMode?'hbz-btn-primary':''}`} onClick={()=>setCatalogMode(true)}>Inventurliste aus Fotos{inventory?` (${inventory.rows.length})`:''}</button><button type="button" className={`hbz-btn ${!catalogMode?'hbz-btn-primary':''}`} onClick={()=>setCatalogMode(false)}>Buchungs-Testansicht</button></div>}
      {!showPreview ? (canPreview&&view==="labels"?<WarehouseLabelPanel key={String(currentUser.id)} currentUser={currentUser}/>:bookingView?<WarehouseCentral key={String(currentUser.id)} currentUser={currentUser} coreOnly compact activeTab={view} sharedCenter={bookingCenter} onCenterChange={setBookingCenter}/>:(!canBook||view==="stock")?<WarehouseCentralCatalog currentUser={currentUser}/>:null) : catalogMode ? <WarehousePhotoInventory data={inventory} onImport={updateInventory} onClear={()=>updateInventory(null)} /> : <WarehouseBookingPreview key={String(currentUser.id)} currentUser={currentUser}/>}
      <style>{`
        .inventory-launcher-head {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 16px;
        }
        .inventory-launcher-actions {display:flex;gap:8px;align-items:center;flex-wrap:wrap;}
        .inventory-shortcuts {display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:10px;margin:12px 0;}
        .inventory-shortcut {min-height:64px;display:grid;gap:2px;justify-items:center;align-content:center;border:1px solid #dac9b7;border-radius:14px;background:#fffaf4;color:#513521;padding:12px 5px;text-align:center;cursor:pointer;font:inherit;}
        .inventory-shortcuts-home .inventory-shortcut {min-height:106px;}
        .inventory-shortcuts.inventory-worker-shortcuts {grid-template-columns:repeat(2,minmax(0,1fr));}
        .inventory-worker-shortcuts.inventory-shortcuts-home .inventory-shortcut {min-height:126px;}
        .inventory-shortcut.is-selected {background:#795035;color:white;border-color:#795035;}
        .inventory-shortcut-icon {font-size:23px;font-weight:750;line-height:1;}
        .inventory-shortcut small {font-size:.77rem;line-height:1.15;color:#776859;padding:1px 5px;}
        .inventory-shortcut b {font-size:.97rem;overflow-wrap:anywhere;}
        .inventory-home-link {border:0;background:transparent;color:#795035;font-weight:650;font-size:.95rem;min-height:36px;margin:0 0 6px;cursor:pointer;}
        .inventory-admin-tools {padding:12px 14px;margin:12px 0;}
        .inventory-admin-tools summary {font-weight:650;cursor:pointer;}
        .inventory-admin-tools div {margin:12px 0 5px;}
        .inventory-home-note {color:#776859;font-size:.9rem;padding:4px 8px;}
        @media(max-width:650px){.inventory-shortcuts-home {grid-template-columns:repeat(2,minmax(0,1fr));gap:8px}.inventory-shortcuts-compact {grid-template-columns:repeat(2,minmax(0,1fr));gap:5px}.inventory-shortcuts-compact .inventory-shortcut{min-height:47px;padding:5px;font-size:.83rem}.inventory-shortcuts-compact .inventory-shortcut-icon{display:none}.inventory-shortcuts-compact .inventory-shortcut b{font-size:.85rem}.inventory-worker-shortcuts.inventory-shortcuts-home .inventory-shortcut{min-height:118px}}
        .inventory-preview-notice {display:grid;gap:5px;padding:12px 16px;border:1px solid #d5b78d;background:#fff7e9; margin-bottom:12px;}
        .inventory-preview-notice span {color:#6f6259;font-size:0.9rem;}
        .inventory-preview-notice a {font-size:0.9rem;}
        .inventory-launcher-head h1 {
          margin: 3px 0;
        }
        .inventory-launcher-head p {
          color: #6f6259;
          margin: 0;
        }
        .inventory-launcher-frame {
          padding: 0;
          overflow: hidden;
        }
        .inventory-launcher-frame iframe {
          border: 0;
          display: block;
          height: min(78vh, 900px);
          min-height: 620px;
          width: 100%;
        }
        @media (max-width: 700px) {
          .inventory-launcher-head {
            align-items: stretch;
            flex-direction: column;
          }
          .inventory-launcher-frame iframe {
            min-height: 720px;
          }
        }
      `}</style>
    </main>
  );
}
