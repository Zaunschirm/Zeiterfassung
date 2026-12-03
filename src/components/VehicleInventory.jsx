import React, { useEffect, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import VehicleLabel from "./VehicleLabel.jsx";
import { parseVehicleToolList, vehicleCsv } from "../lib/vehicleCsv.js";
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
  const [bulkOpen, setBulkOpen] = useState(false);
  const [bulkText, setBulkText] = useState("");
  const [bulkBus, setBulkBus] = useState("");
  const [inventory, setInventory] = useState(null);
  const [selected, setSelected] = useState(null);
  const [destination, setDestination] = useState("");
  const [name, setName] = useState("");
  const [editing, setEditing] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const request = useRef(0);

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
    load();
    window.addEventListener("focus", load);
    return () => {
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

  function showBulk() {
    setBulkBus(selected == null ? "" : String(selected));
    setBulkOpen((open) => !open);
  }

  async function saveBulk(event) {
    event.preventDefault();
    if (busy) return;
    const van = vans.find((entry) => String(entry.id) === bulkBus);
    if (!van) return;
    setError("");
    setNotice("");
    let rows;
    try {
      rows = parseVehicleToolList(bulkText).map((name) => ({ name, vehicle_id: van.id }));
    } catch (e) {
      setError(e.message);
      return;
    }
    setBusy(true);
    try {
      const { error: saveError } = await supabase.from("inventory_tools").insert(rows);
      if (saveError) throw saveError;
      setBulkText("");
      setBulkOpen(false);
      cancelEdit();
      setDestination(String(van.id));
      setSelected(van.id);
      setNotice(`${rows.length} ${rows.length === 1 ? "Werkzeug" : "Werkzeuge"} in ${van.name} gespeichert.`);
      await load();
    } catch {
      setError("Die Liste konnte nicht gespeichert werden. Bitte aktualisieren und die Bus-Liste prüfen, bevor du es erneut versuchst.");
    } finally {
      setBusy(false);
    }
  }

  async function exportCsv(selectedOnly) {
    try {
      const rows = selectedOnly ? currentTools : tools;
      if (!rows.length) return;
      const name = selectedOnly ? `Werkzeuge-Bus-${selected}.csv` : "Werkzeuge-Alle-Busse.csv";
      const file = new File([vehicleCsv(rows, vans)], name, { type: "text/csv" });
      if (navigator.share && navigator.canShare?.({ files: [file] })) {
        try {
          await navigator.share({ files: [file] });
          return;
        } catch (e) {
          if (e.name === "AbortError") return;
        }
      }
      const url = URL.createObjectURL(file);
      const link = document.createElement("a");
      link.href = url;
      link.download = name;
      document.body.append(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 30000);
    } catch {
      setError("CSV konnte nicht erstellt werden. Bitte aktualisieren.");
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
        <div className="hbz-card vehicle-inventory-list-head">
          <button type="button" className="hbz-btn" aria-expanded={bulkOpen} onClick={showBulk} disabled={busy}>Mehrere Werkzeuge erfassen</button>
          <div className="vehicle-label-actions">
            <button type="button" className="hbz-btn" onClick={() => exportCsv(true)} disabled={busy || loading || !currentTools.length}>Diesen Bus als CSV</button>
            <button type="button" className="hbz-btn hbz-btn-primary" onClick={() => exportCsv(false)} disabled={busy || loading || !tools.length}>Alle Busse als CSV</button>
          </div>
          <small>Für Brother iPrint&amp;Label: CSV in „Dateien“ sichern und in der Etikettenvorlage „Datenbank verbinden“ wählen.</small>
        </div>
      )}
      {bulkOpen && (
        <form className="hbz-card vehicle-inventory-form" aria-label="Werkzeugliste für einen Bus" onSubmit={saveBulk}>
          <h2>Werkzeugliste für einen Bus</h2>
          <label>Bus für die Liste
            <select required value={bulkBus} onChange={(event) => setBulkBus(event.target.value)} disabled={busy}>
              <option value="" disabled>Bus auswählen</option>
              {vans.map((van) => <option key={van.id} value={String(van.id)}>{van.name}</option>)}
            </select>
          </label>
          <label>Ein Werkzeug pro Zeile
            <textarea rows={5} value={bulkText} onChange={(event) => setBulkText(event.target.value)}
              placeholder={"Akkuschrauber\nHandkreissäge"} maxLength={30250} required disabled={busy} />
          </label>
          <button type="submit" className="hbz-btn hbz-btn-primary" disabled={busy || !bulkBus || !bulkText.trim()}>Liste speichern</button>
        </form>
      )}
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
          <button type="button" className="hbz-btn" onClick={load} disabled={loading}>{loading ? "Lädt …" : "Aktualisieren"}</button>
        </div>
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
