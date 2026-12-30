import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import TimeEntryNote, { ReconstructedTimeBadge } from "./TimeEntryNote.jsx";
import { countsAsDietDay, isReconstructedTimeEntry } from "../utils/reconstructedTime";

describe("time entry note display", () => {
  it("empties the visible note cell but keeps provenance and payroll classification", () => {
    const note = "[Rechnerischer Nachtrag] Buchhaltung: 30 Wochenstunden; keine zeitnah erfasste Anwesenheit.";
    const entry = Object.freeze({ note });
    expect(renderToStaticMarkup(<TimeEntryNote entry={entry} />)).toBe("");
    const badge = renderToStaticMarkup(<ReconstructedTimeBadge entry={entry} />);
    expect(badge).toContain("Nachtrag");
    expect(badge).toContain(note);
    expect(entry.note).toBe(note);
    expect(isReconstructedTimeEntry(entry)).toBe(true);
    expect(countsAsDietDay(entry)).toBe(false);
  });
  it("keeps ordinary notes, cleaned absence notes and empty notes unchanged", () => {
    expect(renderToStaticMarkup(<TimeEntryNote entry={{ note: "Montage" }} />)).toBe("Montage");
    expect(renderToStaticMarkup(<ReconstructedTimeBadge entry={{ note: "Montage" }} />)).toBe("");
    expect(renderToStaticMarkup(<TimeEntryNote entry={{ note: "[urlaub] Info" }} note="Info" />)).toBe("Info");
    expect(renderToStaticMarkup(<TimeEntryNote entry={{ note: null }} />)).toBe("");
  });
});
