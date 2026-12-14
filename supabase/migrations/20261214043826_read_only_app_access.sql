begin;

-- Read the current employee record, never stale or user-editable JWT permissions.
create or replace function hbz_private.read_only() returns boolean
language sql stable security invoker set search_path = '' as $$
  select coalesce(hbz_private.actor()->'permissions'->'readOnly' = 'true'::jsonb, false)
$$;
revoke all on function hbz_private.read_only() from public, anon;
grant execute on function hbz_private.read_only() to authenticated, service_role;

-- Also guard privileged maintenance functions invoked by a read-only app actor.
-- Such functions can bypass RLS, but retain the originating request identity.
create or replace function hbz_private.guard_read_only_write() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  if hbz_private.read_only() then
    raise exception 'Nur Lesezugriff: Änderungen sind gesperrt.' using errcode = '42501';
  end if;
  if TG_OP = 'DELETE' then return OLD; end if;
  return NEW;
end
$$;
revoke all on function hbz_private.guard_read_only_write() from public, anon;

do $$
declare target text;
begin
  -- Login/session and notification-delivery metadata remain operational.
  foreach target in array array[
    'public.employees', 'public.projects', 'public.time_entries',
    'public.work_assignments', 'public.time_off_requests',
    'public.overtime_adjustments', 'public.vacation_adjustments',
    'public.vacation_monthly_accruals', 'public.month_locks',
    'public.project_photos', 'public.regie_reports', 'public.regie_material_templates',
    'public.daily_site_reports', 'public.project_billing_records',
    'public.project_billing_audit_log', 'public.time_entry_audit_log',
    'public.regie_report_audit_log', 'public.daily_site_report_audit_log',
    'public.employee_employment_audit', 'public.special_leave_types',
    'public.contractor_profiles', 'public.contractor_unavailability',
    'public.inventory_vehicles', 'public.inventory_tools', 'public.app_state',
    'storage.objects'
  ] loop
    execute format('create policy hbz_read_only_insert on %s as restrictive for insert to authenticated with check (not hbz_private.read_only())', target);
    execute format('create policy hbz_read_only_update on %s as restrictive for update to authenticated using (not hbz_private.read_only()) with check (not hbz_private.read_only())', target);
    execute format('create policy hbz_read_only_delete on %s as restrictive for delete to authenticated using (not hbz_private.read_only())', target);
    execute format('create trigger hbz_read_only_write before insert or update or delete on %s for each row execute function hbz_private.guard_read_only_write()', target);
  end loop;
end
$$;

commit;
