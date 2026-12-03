export const employmentPeriods = (employee) => Array.isArray(employee?.employment_periods) ? employee.employment_periods : [];

const validDate = (value) => /^\d{4}-\d{2}-\d{2}$/.test(value || '')
  && !Number.isNaN(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value;

export function validateEmploymentPeriods(periods) {
  if (!Array.isArray(periods)) return 'Beschäftigungszeiträume sind ungültig.';
  const sorted = [...periods].sort((a,b) => String(a.from).localeCompare(String(b.from)));
  for (let i=0; i<sorted.length; i++) {
    const p = sorted[i];
    if (!validDate(p.from)) return 'Bitte für jeden Zeitraum ein gültiges Eintrittsdatum eingeben.';
    if (p.to && (!validDate(p.to) || p.to < p.from)) return 'Der Austritt muss am oder nach dem Eintritt liegen.';
    if (i && (!sorted[i-1].to || p.from <= sorted[i-1].to)) return 'Beschäftigungszeiträume dürfen sich nicht überschneiden. Vor einem Wiedereintritt den vorherigen Austritt eintragen.';
  }
  return '';
}

export function isEmployedOn(employee, date) {
  const periods = employmentPeriods(employee);
  const day = String(date || '').slice(0,10);
  return !periods.length || periods.some(p => p.from <= day && (!p.to || p.to >= day));
}

export function hasEmploymentInRange(employee, from, to) {
  const periods = employmentPeriods(employee);
  return periods.length ? periods.some(p => p.from <= to && (!p.to || p.to >= from))
    : employee?.active !== false && employee?.disabled !== true;
}

const formatDate = value => String(value).split('-').reverse().join('.');
export function formatEmploymentPeriods(employee) {
  const periods = employmentPeriods(employee);
  return periods.length ? periods.map(p => `${formatDate(p.from)} – ${p.to ? formatDate(p.to) : 'laufend'}`).join('; ') : 'Noch nicht hinterlegt';
}
