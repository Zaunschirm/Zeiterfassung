import { describe, expect, it } from "vitest";
import { countsAsDietDay, isReconstructedTimeEntry } from "./reconstructedTime.js";

describe("reconstructed contract hours", () => {
  it("does not create diet days from a calculated backfill", () => {
    const entry = { note: "[Rechnerischer Nachtrag] 30 Wochenstunden; Verteilung nach Vorgabe." };
    expect(isReconstructedTimeEntry(entry)).toBe(true);
    expect(countsAsDietDay(entry)).toBe(false);
    expect(countsAsDietDay({ note: "Montage" })).toBe(true);
    expect(countsAsDietDay({ note: null })).toBe(true);
  });
});
