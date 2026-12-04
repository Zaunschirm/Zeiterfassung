import React, { useEffect, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import VehicleLabel from "./VehicleLabel.jsx";
import { parseVehicleToolId } from "../lib/vehicleLabel.js";
import { supabase } from "../lib/supabase";
import "./VehicleInventory.css";

async function fetchInventoryTools() {
  const pageSize = 500;
  const items = [];
  for (let offset = 0; ; offset += pageSize) {
    const { data, error } = await supabase.from("inventory_tools").select("id,name,vehicle_id")
      .order("name").order("id").range(offset, offset + pageSize - 1);
    if (error) throw error;
    items.push(...data);
    if (data.length < pageSize) return items;
  }
}

export default function VehicleInventory() {
  const [params, setParams] = useSearchParams();
  const scanId = parseVehicleToolId(params.get("w"));
  const [labelId, setLabelId] = useState(null);
  const [inventory, setInventory] = useState(null);
  const [selected, setSelected] = useState(null);
  const [destination, setDestination] = useState("");
  const [name, setName] = useState("");
  const [editing, setEditing] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [download, setDownload] = useState(null);
  const exportBusy = useRef(false);
  const mounted = useRef(false);
  const downloadUrl = useRef(null);
  const request = useRef(0);
  const pdfModule = useRef(null);

  async function load() {
    const id = ++request.current;
    setLoading(true);
    setError("");
    try {
      const [vans, tools] = await Promise.all([
        supabase.from("inventory_vehicles").select("id,name").order("id").limit(100),
        fetchInventoryTools(),
      ]);
      if (vans.error) throw vans.error;
      if (id !== request.current) return;
      setInventory({ vans: vans.data, tools });
      setSelected((value) => value ?? vans.data[0]?.id ?? null);
    } catch {
      if (id === request.current) setError("Der Bus-Inhalt konnte nicht geladen werden. Bitte aktualisieren.");
    } finally {
      if (id === request.current) setLoading(false);
    }
  }

  useEffect(() => {
    mounted.current = true;
    load();
    import("../lib/vehicleInventoryPdf.js").then((module) => { pdfModule.current = module; }).catch(() => {});
    window.addEventListener("focus", load);
    return () => {
      mounted.current = false;
      if (downloadUrl.current) URL.revokeObjectURL(downloadUrl.current);
      request.current += 1;
      window.removeEventListener("focus", load);
    };
  }, []);

  const vans = inventory?.vans ?? [];
  const tools = inventory?.tools ?? [];
  const scannedTool = scanId ? tools.find((tool) => tool.id === scanId) : null;
  const scannedVan = vans.find((van) => van.id === scannedTool?.vehicle_id);
  const labelTool = tools.find((tool) => tool.id === labelId);
  const labelVan = vans.find((van) => van.id === labelTool?.vehicle_id);
  const selectedVan = vans.find((van) => van.id === selected);
  const currentTools = tools.filter((item) => item.vehicle_id === selected);
  const targetVan = vans.find((van) => String(van.id) === (destination || String(selected ?? "")));

  function chooseVan(van) {
    setLabelId(null);
    setSelected(van.id);
    if (!editing) setDestination(String(van.id));
  }

  function cancelEdit() {
    setEditing(null);
    setName("");
    setDestination(selected == null ? "" : String(selected));
  }

  async function save(event) {
    event.preventDefault();
    if (busy || !targetVan || !name.trim()) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const payload = { name: name.trim(), vehicle_id: targetVan.id };
      const query = supabase.from("inventory_tools");
      const { data, error: saveError } = await (
        editing ? query.update(payload).eq("id", editing) : query.insert(payload)
      ).select("id,name,vehicle_id").single();
      if (saveError || !data) throw saveError || new Error("Missing row");
      setInventory((value) => value && ({
        ...value,
        tools: [...value.tools.filter((tool) => tool.id !== data.id), data]
          .sort((a, b) => a.name.localeCompare(b.name, "de-AT") || a.id.localeCompare(b.id)),
      }));
      setSelected(data.vehicle_id);
      setName("");
      setEditing(null);
      setNotice(`${data.name} ist jetzt in ${targetVan.name} eingetragen.`);
      await load();
    } catch {
      setError("Das Werkzeug konnte nicht gespeichert werden. Bitte erneut versuchen.");
    } finally {
      setBusy(false);
    }
  }

  async function exportInventory(singleVan) {
    if (!inventory || loading || exportBusy.current || (singleVan && !selectedVan)) return;
    exportBusy.current = true;
    setExporting(true);
    setError("");
    try {
      const groups = (singleVan ? [selectedVan] : vans).map((van) => ({
        name: van.name,
        tools: tools.filter((item) => item.vehicle_id === van.id),
      }));
      const { printInventoryFile } = pdfModule.current ?? await import("../lib/vehicleInventoryPdf.js");
      if (!mounted.current) return;
      const file = printInventoryFile(groups, singleVan ? `Inventurliste-Bus-${selected}.pdf` : "Inventurliste-Alle-Busse.pdf");
      const url = URL.createObjectURL(file);
      if (downloadUrl.current) URL.revokeObjectURL(downloadUrl.current);
      downloadUrl.current = url;
      setDownload({url, name: file.name});
      // These controls promise a download, not the operating system's share sheet.
      // Keep a visible link available if automatic downloads are blocked.
      const link = document.createElement("a");
      link.href = url;
      link.download = file.name;
      document.body.append(link);
      link.click();
      link.remove();
    } catch {
      if (mounted.current) setError("Die Inventurliste konnte nicht als PDF erstellt werden. Bitte erneut versuchen.");
    } finally {
      exportBusy.current = false;
      if (mounted.current) setExporting(false);
    }
  }

  return (
    <main className="hbz-container vehicle-inventory">
      <header className="hbz-card">
        <h1>Bus-Inventar</h1>
        <p>Werkzeuge zuordnen und nachsehen, was in welchem Bus ist.</p>
      </header>
      {error && <p role="alert">{error}</p>}
      {notice && <p role="status">{notice}</p>}
      {scanId && inventory && !scannedTool && <p role="status">Dieses Werkzeug wurde nicht gefunden.</p>}
      {scannedTool && scannedVan && <section className="hbz-card" aria-label="Gescanntes Werkzeug">
        <h2>{scannedTool.name}</h2>
        <p>Aktueller Bus: <strong>{scannedVan.name}</strong></p>
        <button type="button" className="hbz-btn" onClick={() => { chooseVan(scannedVan); setParams({}, { replace: true }); }}>In diesem Bus ansehen</button>
      </section>}
      {labelTool && labelVan && <VehicleLabel tool={labelTool} busName={labelVan.name} onClose={() => setLabelId(null)} />}
      {vans.length > 0 && (
        <form className="hbz-card vehicle-inventory-form" aria-label="Werkzeug zuordnen" onSubmit={save}>
          <h2>{editing ? "Werkzeug bearbeiten" : "Werkzeug hinzufügen"}</h2>
          <label>Werkzeugname
            <input id="vehicle-tool-name" required maxLength={120} value={name} onChange={(event) => setName(event.target.value)} />
          </label>
          <label>Bus
            <select required value={destination || (selected == null ? "" : String(selected))} onChange={(event) => setDestination(event.target.value)}>
              <option value="" disabled>Bus auswählen</option>
              {vans.map((van) => <option key={van.id} value={String(van.id)}>{van.name}</option>)}
            </select>
          </label>
          <button type="submit" className="hbz-btn hbz-btn-primary" disabled={busy || !name.trim()}>{busy ? "Speichert …" : "Zuordnung speichern"}</button>
          {editing && <button type="button" className="hbz-btn" onClick={cancelEdit} disabled={busy}>Abbrechen</button>}
        </form>
      )}
      <section className="hbz-card" aria-label="Bus-Inhalt ansehen">
        <div className="vehicle-inventory-list-head">
          <h2>Bus-Inhalt ansehen</h2>
          <div className="vehicle-label-actions">
            <button type="button" className="hbz-btn" onClick={load} disabled={loading}>{loading ? "Lädt …" : "Aktualisieren"}</button>
            <button type="button" className="hbz-btn hbz-btn-primary" onClick={() => exportInventory(true)} disabled={loading || exporting || !selectedVan}>Inventurliste (PDF)</button>
            <button type="button" className="hbz-btn" onClick={() => exportInventory(false)} disabled={loading || exporting || !vans.length}>Alle Busse (PDF)</button>
          </div>
        </div>
        {exporting && <p role="status">Inventurliste wird erstellt …</p>}
        {download && <div className="vehicle-inventory-download" role="status">
          <div><strong>PDF bereit: {download.name}</strong><p>Falls der Download nicht startet, hier erneut herunterladen.</p></div>
          <a className="hbz-btn" href={download.url} download={download.name}>PDF erneut herunterladen</a>
        </div>}
        <div className="vehicle-inventory-vans" role="group" aria-label="Bus auswählen">
          {vans.map((van) => (
            <button type="button" className="hbz-btn" key={van.id} aria-pressed={selected === van.id} onClick={() => chooseVan(van)}>
              {van.name}<small>{tools.filter((item) => item.vehicle_id === van.id).length} Werkzeuge</small>
            </button>
          ))}
        </div>
        {selectedVan && <h3>{selectedVan.name}</h3>}
        {selectedVan && !currentTools.length && <p>Noch keine Werkzeuge eingetragen.</p>}
        {!!currentTools.length && (
          <ul className="vehicle-inventory-tools">
            {currentTools.map((item) => <li key={item.id}>
              <span>{item.name}</span>
              <div className="vehicle-label-actions">
              <button type="button" className="hbz-btn" onClick={() => setLabelId(item.id)} aria-label={`Etikett für ${item.name} erstellen`}>Etikett erstellen</button>
              <button type="button" className="hbz-btn" onClick={() => {
                setName(item.name); setDestination(String(item.vehicle_id)); setEditing(item.id);
                setNotice("");
                document.getElementById("vehicle-tool-name")?.focus();
              }} disabled={busy} aria-label={`${item.name} bearbeiten oder verschieben`}>Bearbeiten</button>
              </div>
            </li>)}
          </ul>
        )}
      </section>
    </main>
  );
}
