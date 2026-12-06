export const RECONSTRUCTED_TIME_PREFIX = "[Rechnerischer Nachtrag]";

export function isReconstructedTimeEntry(entry) {
  return String(entry?.note || "").startsWith(RECONSTRUCTED_TIME_PREFIX);
}

// Reconstructed contract hours do not establish an actual trip or allowance.
export function countsAsDietDay(entry) {
  return !isReconstructedTimeEntry(entry);
}
