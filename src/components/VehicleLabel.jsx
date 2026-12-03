import React, { useEffect, useRef, useState } from "react";
import { drawVehicleLabel } from "../lib/vehicleLabel.js";

export default function VehicleLabel({ tool, busName, onClose }) {
  const [printBus, setPrintBus] = useState(true);
  const [file, setFile] = useState(null);
  const [error, setError] = useState("");
  const ref = useRef(null);
  const section = useRef(null);

  useEffect(() => {
    section.current?.scrollIntoView({ block: "nearest" });
    section.current?.focus({ preventScroll: true });
  }, [tool.id]);

  useEffect(() => {
    let current = true;
    setError("");
    setFile(null);
    try {
      drawVehicleLabel(ref.current, { id: tool.id, name: tool.name, busName, printBus }).toBlob((blob) => {
        if (!current) return;
        if (!blob) { setError("Etikett konnte nicht als Bild erstellt werden."); return; }
        setFile(new File([blob], `Etikett-${tool.id.slice(0, 8)}.png`, { type: "image/png" }));
      }, "image/png");
    } catch (e) {
      setError(e.message);
    }
    return () => { current = false; };
  }, [tool.id, tool.name, busName, printBus]);

  async function share() {
    if (!file) return;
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
    link.download = file.name;
    document.body.append(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 30000);
  }

  return <section ref={section} tabIndex={-1} className="hbz-card vehicle-label" aria-label="Etikett-Vorschau">
    <h2>Etikett für {tool.name}</h2>
    <p>Aktueller Bus: <strong>{busName}</strong></p>
    <label><input type="checkbox" checked={printBus} onChange={(e) => setPrintBus(e.target.checked)} /> Bus mitdrucken</label>
    <canvas ref={ref} aria-label="Druckvorschau mit Werkzeugname und QR-Code" />
    {error && <p role="alert">{error}</p>}
    <p>Das Bild speichern oder teilen und in Brother iPrint&amp;Label als Bild auf einem 24-mm-Etikett einfügen. Der QR-Code öffnet das Werkzeug mit seinem aktuellen Bus nach der Anmeldung.</p>
    <div className="vehicle-label-actions">
      <button type="button" className="hbz-btn hbz-btn-primary" onClick={share} disabled={!file}>Etikett teilen / speichern</button>
      <button type="button" className="hbz-btn" onClick={onClose}>Schließen</button>
    </div>
  </section>;
}
