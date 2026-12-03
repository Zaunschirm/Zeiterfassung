import { jsPDF } from "jspdf";

const canvasWidth = 210;
const margin = 15;
const contentWidth = canvasWidth - 2 * margin;
const tickCenter = 174;
const lastRowY = 270;

export function createInventoryPdf(groups, { now = new Date() } = {}) {
  const doc = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4" });
  const date = new Intl.DateTimeFormat("de-AT", { timeZone: "Europe/Vienna", dateStyle: "medium" }).format(now);
  doc.setProperties({ title: "Inventurliste | Holzbau Zaunschirm", subject: "Werkzeuge im Bus abhaken" });
  let first = true;
  let y;

  function beginPage(group, continued) {
    if (!first) doc.addPage();
    first = false;
    doc.setTextColor(25);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(9);
    doc.text("HOLZBAU ZAUNSCHIRM", margin, 17);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(22);
    doc.text("Inventurliste", margin, 30);
    doc.setFontSize(13);
    doc.text(continued ? `${group.name} (Fortsetzung)` : group.name, margin, 40);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(9);
    doc.text(`Stand: ${date}`, canvasWidth - margin, 39, { align: "right" });
    doc.text("Geprüft von: ________________________________", margin, 49);
    doc.text("Inventurdatum: __________________", canvasWidth - margin, 49, { align: "right" });
    doc.setFillColor(232);
    doc.rect(margin, 56, contentWidth, 9, "F");
    doc.setFont("helvetica", "bold");
    doc.setFontSize(10);
    doc.text("Nr.", margin + 2, 62);
    doc.text("Werkzeug", margin + 13, 62);
    doc.text("Vorhanden", tickCenter, 62, { align: "center" });
    doc.setFont("helvetica", "normal");
    doc.setFontSize(10);
    y = 65;
  }

  for (const group of groups.length ? groups : [{ name: "Bus-Inventar", tools: [] }]) {
    beginPage(group, false);
    if (!group.tools.length) {
      doc.text("Keine Werkzeuge eingetragen.", margin + 13, y + 8);
      continue;
    }
    group.tools.forEach((tool, i) => {
      const name = String(tool.name).replace(/[\r\n\t]/g, " ").trim();
      const lines = doc.splitTextToSize(name, 119);
      const height = Math.max(10, lines.length * 4.2 + 5);
      if (y + height > lastRowY) beginPage(group, true);
      doc.setTextColor(25);
      doc.text(String(i + 1), margin + 2, y + 6.1);
      doc.text(lines, margin + 13, y + 6.1, { lineHeightFactor: 1.18 });
      doc.setDrawColor(45);
      doc.setLineWidth(0.35);
      doc.rect(tickCenter - 2.4, y + (height - 4.8) / 2, 4.8, 4.8, "S");
      doc.setDrawColor(195);
      doc.setLineWidth(0.2);
      doc.line(margin, y + height, canvasWidth - margin, y + height);
      y += height;
    });
  }

  const total = doc.getNumberOfPages();
  for (let page = 1; page <= total; page += 1) {
    doc.setPage(page);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(8);
    doc.setTextColor(75);
    doc.text("Vorhandene Werkzeuge abhaken. Fehlende Werkzeuge nicht ankreuzen.", margin, 283);
    doc.text(`Seite ${page} / ${total}`, canvasWidth - margin, 283, { align: "right" });
  }
  return doc;
}

export function printInventoryFile(groups, name) {
  const doc = createInventoryPdf(groups);
  const file = new File([doc.output("blob")], name, { type: "application/pdf" });
  return file;
}
