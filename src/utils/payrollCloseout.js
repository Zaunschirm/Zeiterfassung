export function closeoutBlockers(check, pendingRequests = []) {
  const result = [];
  if (!check) result.push('Die Prüfung wurde noch nicht vollständig geladen.');
  if (check?.missingCount > 0) result.push(`${check.missingCount} fehlende Zeiteinträge ergänzen.`);
  if (pendingRequests.length) result.push(`${pendingRequests.length} offene Urlaub-/ZA-Anträge entscheiden.`);
  return result;
}
