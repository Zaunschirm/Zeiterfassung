create table public.contractor_profiles (
 employee_id bigint primary key references public.employees(id) on delete cascade
);
create table public.contractor_unavailability (
 employee_id bigint not null references public.contractor_profiles(employee_id) on delete cascade,
 unavailable_date date not null,
 created_by bigint not null references public.employees(id),
 created_at timestamptz not null default now(),
 primary key (employee_id, unavailable_date)
);
alter table public.contractor_profiles enable row level security;
alter table public.contractor_unavailability enable row level security;
revoke all on public.contractor_profiles, public.contractor_unavailability from public, anon, authenticated;
grant select, insert, update, delete on public.contractor_profiles, public.contractor_unavailability to service_role;
comment on table public.contractor_unavailability is 'Planning only; accessed via signed app-session API with current employee permissions. No payroll, leave or ZA effect.';
