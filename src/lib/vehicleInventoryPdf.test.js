import { describe, expect, it } from "vitest";
import { createInventoryPdf } from "./vehicleInventoryPdf";

describe("bus inventory printout", () => {
  it("writes a numbered test item next to an empty drawn check box", () => {
    const doc = createInventoryPdf([{ name: "Bus 2", tools: [{ name: "Mafell K65" }] }], { now: new Date("2026-12-03T19:00:00Z") });
    expect(doc.getNumberOfPages()).toBe(1);
    const raw = doc.output();
    expect(raw).toContain("(Vorhanden)");
    expect(raw).toContain("(Mafell K65)");
    expect(raw).toContain("(Bus 2)");
    expect((raw.match(/ re\nS/g) ?? []).length).toBe(1);
  });

  it("repeats check-box headers after a page break and starts each bus on a new page", () => {
    const doc = createInventoryPdf([
      { name: "Bus 1", tools: Array.from({ length: 41 }, (_, i) => ({ name: `Werkzeug ${i + 1}` })) },
      { name: "Bus 4", tools: [] },
    ]);
    const raw = doc.output();
    expect(doc.getNumberOfPages()).toBe(4);
    expect((raw.match(/\(Vorhanden\)/g) ?? []).length).toBe(4);
    expect((raw.match(/ re\nS/g) ?? []).length).toBe(41);
    expect(raw).toContain("(Keine Werkzeuge eingetragen.)");
  });
});
