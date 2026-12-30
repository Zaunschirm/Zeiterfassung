import React from "react";
import { isReconstructedTimeEntry } from "../utils/reconstructedTime";

// Display-only: keep provenance in the stored note and exports.
export default function TimeEntryNote({ entry, note = entry?.note }) {
  return isReconstructedTimeEntry(entry) ? null : (note || "");
}

export function ReconstructedTimeBadge({ entry }) {
  if (!isReconstructedTimeEntry(entry)) return null;
  return (
    <span className="help" style={{ marginLeft: 6, whiteSpace: "nowrap" }} title={entry.note} aria-label="Rechnerischer Nachtrag">
      Nachtrag
    </span>
  );
}
