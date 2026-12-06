-- Source-backed monthly vacation totals where the payslip supplies no day dates.
-- Keep this separate from dated absence entries and the vacation day balance.
alter table public.employees
  add column payroll_monthly_absences jsonb not null default '[]'::jsonb
  constraint employees_payroll_monthly_absences_array
  check (jsonb_typeof(payroll_monthly_absences) = 'array');
comment on column public.employees.payroll_monthly_absences is
  'Payroll month totals: [{month: YYYY-MM, vacation_hours: number, source: text}]. Authoritative paid vacation hours for that month; no inferred dates or vacation days.';
-- Existing employee RLS and guard_employee_update continue to apply.
grant select (payroll_monthly_absences) on public.employees to authenticated;
notify pgrst, 'reload schema';
