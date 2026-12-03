alter table public.employees add column employment_periods jsonb not null default '[]'::jsonb;

create function hbz_private.valid_employment_periods(periods jsonb) returns boolean
language plpgsql immutable set search_path='' as $$
declare p jsonb; start_day date; end_day date; previous_end date; first_row boolean:=true;
begin
  if jsonb_typeof(periods) != 'array' or jsonb_array_length(periods)>100 then return false; end if;
  for p in select value from jsonb_array_elements(periods) order by value->>'from' loop
    if jsonb_typeof(p) != 'object' or coalesce(p->>'from','') !~ '^\d{4}-\d{2}-\d{2}$' then return false; end if;
    start_day:=(p->>'from')::date;
    if to_char(start_day,'YYYY-MM-DD') != p->>'from' then return false; end if;
    if nullif(p->>'to','') is not null then
      if p->>'to' !~ '^\d{4}-\d{2}-\d{2}$' then return false; end if;
      end_day:=(p->>'to')::date;
      if to_char(end_day,'YYYY-MM-DD') != p->>'to' or end_day<start_day then return false; end if;
    else end_day:=null; end if;
    if not first_row and (previous_end is null or start_day<=previous_end) then return false; end if;
    previous_end:=end_day; first_row:=false;
  end loop;
  return true;
exception when others then return false;
end $$;
revoke all on function hbz_private.valid_employment_periods(jsonb) from public,anon;
grant execute on function hbz_private.valid_employment_periods(jsonb) to authenticated,service_role;
alter table public.employees add constraint valid_employment_periods check (hbz_private.valid_employment_periods(employment_periods));
grant select(employment_periods) on public.employees to authenticated;

create table public.employee_employment_audit (
  id bigint generated always as identity primary key,
  employee_id bigint not null,
  changed_at timestamptz not null default now(),
  changed_by text,
  previous_periods jsonb not null,
  new_periods jsonb not null
);
alter table public.employee_employment_audit enable row level security;
revoke all on public.employee_employment_audit from public,anon,authenticated;
grant select on public.employee_employment_audit to authenticated;
grant all on public.employee_employment_audit to service_role;
create policy employment_audit_read on public.employee_employment_audit for select to authenticated using (hbz_private.permission('manageEmployees'));
create function hbz_private.audit_employment_periods() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  if (tg_op='INSERT' and new.employment_periods!='[]'::jsonb) or
     (tg_op='UPDATE' and new.employment_periods is distinct from old.employment_periods) then
    insert into public.employee_employment_audit(employee_id,changed_by,previous_periods,new_periods)
    values(new.id,hbz_private.actor_id(),case when tg_op='INSERT' then '[]'::jsonb else old.employment_periods end,new.employment_periods);
  end if;
  return new;
end $$;
revoke all on function hbz_private.audit_employment_periods() from public,anon,authenticated;
create trigger audit_employment_periods after insert or update on public.employees
for each row execute function hbz_private.audit_employment_periods();
notify pgrst,'reload schema';

-- Keep the existing monthly accrual amount; skip months entirely outside employment.
-- Existing booked entitlements are never reversed automatically.
CREATE OR REPLACE FUNCTION public.apply_monthly_vacation_accruals(p_as_of date DEFAULT CURRENT_DATE)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_first_earned_month constant date := date '2026-04-01';
  v_effective_as_of date := least(coalesce(p_as_of, current_date), current_date);
  v_latest_earned_month date := (date_trunc('month', v_effective_as_of)::date - interval '1 month')::date;
  v_employee record;
  v_missing_months date[];
  v_missing_count integer;
  v_delta numeric;
  v_booked_count integer := 0;
begin
  if hbz_private.actor_id() is null and coalesce(auth.role(),'') != 'service_role' then raise exception 'Anmeldung erforderlich' using errcode='42501'; end if;

  if v_latest_earned_month < v_first_earned_month then
    return 0;
  end if;

  perform pg_advisory_xact_lock(hashtext('apply_monthly_vacation_accruals'));

  for v_employee in
    select id, employment_periods
    from public.employees
    where (coalesce(active, true) = true and coalesce(disabled, false) = false)
      or employment_periods != '[]'::jsonb
    order by id
  loop
    select
      array_agg(month_value::date order by month_value),
      count(*)::integer
    into v_missing_months, v_missing_count
    from generate_series(
      v_first_earned_month,
      v_latest_earned_month,
      interval '1 month'
    ) as months(month_value)
    where (v_employee.employment_periods = '[]'::jsonb or exists (
      select 1 from jsonb_array_elements(v_employee.employment_periods) p
      where (p->>'from')::date < (month_value + interval '1 month')::date
        and (nullif(p->>'to','') is null or (p->>'to')::date >= month_value::date)
    )) and not exists (
      select 1
      from public.vacation_monthly_accruals accrual
      where accrual.employee_id = v_employee.id
        and accrual.accrual_month::date = month_value::date
    );

    if coalesce(v_missing_count, 0) = 0 then
      continue;
    end if;

    v_delta := round((25::numeric / 12) * v_missing_count, 2);

    update public.employees
    set vacation_entitlement_days = round(
      coalesce(vacation_entitlement_days, 0)::numeric + v_delta,
      2
    )
    where id = v_employee.id;

    insert into public.vacation_monthly_accruals (
      employee_id,
      accrual_month,
      days,
      note
    )
    select
      v_employee.id,
      earned_month,
      25::numeric / 12,
      'Automatischer Monatsanspruch Urlaub für ' || to_char(earned_month, 'YYYY-MM') ||
        '; Gutschrift am 01. des Folgemonats'
    from unnest(v_missing_months) as months(earned_month);

    v_booked_count := v_booked_count + v_missing_count;
  end loop;

  return v_booked_count;
end;
$function$
;
