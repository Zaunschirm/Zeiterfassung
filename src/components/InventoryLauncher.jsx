import React, { useState } from "react";
import WarehouseCentral from "./WarehouseCentral.jsx";
import WarehouseCentralCatalog from "./WarehouseCentralCatalog.jsx";
import WarehousePhotoInventory, {parsePhotoInventory} from "./WarehousePhotoInventory.jsx";
import WarehouseBookingPreview from "./WarehouseBookingPreview.jsx";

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
  const [bookingOpen, setBookingOpen] = useState(false);
  const canBook = Boolean(currentUser?.id != null && currentUser?.permissions?.readOnly !== true && (["mitarbeiter","teamleiter"].includes(normalizeRole(role)) || canSeeWarehousePreview(currentUser,role)));
  const canPreview = canSeeWarehousePreview(currentUser, role);
  const showPreview = canPreview && previewOpen;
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
          <p>Materialien, Befestigungsmittel, QR-/Barcode und Buchungen als eigener Bereich.</p>
        </div>
        <div className="inventory-launcher-actions">
          {canPreview && <button type="button" className="hbz-btn hbz-btn-primary" onClick={() => setPreviewOpen(open => !open)}>{showPreview ? "Zum zentralen Lager" : "Private Prüf- und Testansicht"}</button>}
          {canPreview && <button className="hbz-btn" onClick={downloadLegacyBackup}>Lokale Altdaten sichern</button>}
        </div>
      </header>
      {!showPreview && canBook && <div className="inventory-launcher-actions" style={{marginBottom:12}}><button type="button" className={`hbz-btn ${!bookingOpen?"hbz-btn-primary":""}`} onClick={()=>setBookingOpen(false)}>Lagerbestand / Preise</button><button type="button" className={`hbz-btn ${bookingOpen?"hbz-btn-primary":""}`} onClick={()=>setBookingOpen(true)}>Entnahme / Rückgabe buchen</button></div>}
      {showPreview && <aside className="hbz-card inventory-preview-notice" role="status">
        <strong>Vorschau · keine echten Buchungen</strong>
        <span>Echte Kostenstellen, simulierte Bestände und Buchungen. Die Simulation wird beim Verlassen zurückgesetzt. Die private Inventur-Prüfliste bleibt auf diesem Gerät. Die bisherigen lokalen Lagerdaten bleiben unangetastet und können gesichert werden.</span>
        <a href="https://lagerverwaltung-testansicht-zaunschirm.wtdw4mv5y4.chatgpt.site" target="_blank" rel="noopener noreferrer">Lieferschein-Fototest in separater privater Ansicht öffnen</a>
      </aside>}
      {showPreview && <div className="inventory-launcher-actions" style={{marginBottom:12}}><button type="button" className={`hbz-btn ${catalogMode?'hbz-btn-primary':''}`} onClick={()=>setCatalogMode(true)}>Inventurliste aus Fotos{inventory?` (${inventory.rows.length})`:''}</button><button type="button" className={`hbz-btn ${!catalogMode?'hbz-btn-primary':''}`} onClick={()=>setCatalogMode(false)}>Buchungs-Testansicht</button></div>}
      {!showPreview ? (canBook&&bookingOpen?<WarehouseCentral key={String(currentUser.id)} currentUser={currentUser} coreOnly/>:<WarehouseCentralCatalog currentUser={currentUser}/>) : catalogMode ? <WarehousePhotoInventory data={inventory} onImport={updateInventory} onClear={()=>updateInventory(null)} /> : <WarehouseBookingPreview key={String(currentUser.id)} currentUser={currentUser}/>}
      <style>{`
        .inventory-launcher-head {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 16px;
        }
        .inventory-launcher-actions {display:flex;gap:8px;align-items:center;flex-wrap:wrap;}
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
