-- Activate only after the authenticated client is deployed.
create schema if not exists hbz_private;
revoke all on schema hbz_private from public,anon;
grant usage on schema hbz_private to authenticated,service_role;
create or replace function hbz_private.actor() returns jsonb language sql stable security definer set search_path='' as $$
 select jsonb_build_object('id',e.id,'role',e.role,'permissions',coalesce(e.permissions,'{}'::jsonb))
 from public.employees e
 where auth.uid() is not null and auth.jwt()->'app_metadata'->>'application'='hbz-time'
 and e.id::text=auth.jwt()->'app_metadata'->>'employee_id'
 and (e.role='admin' or (e.active is distinct from false and e.disabled is distinct from true)) limit 1
$$;
create or replace function hbz_private.actor_id() returns text language sql stable set search_path='' as $$select hbz_private.actor()->>'id'$$;
create or replace function hbz_private.admin() returns boolean language sql stable set search_path='' as $$select coalesce(hbz_private.actor()->>'role'='admin',false)$$;
create or replace function hbz_private.team() returns boolean language sql stable set search_path='' as $$select coalesce(hbz_private.actor()->>'role' in ('admin','teamleiter'),false)$$;
create or replace function hbz_private.permission(p text) returns boolean language plpgsql stable set search_path='' as $$
declare a jsonb:=hbz_private.actor(); r text:=a->>'role'; begin
 if a is null then return false; end if;
 if a->'permissions' ? p then return coalesce(a->'permissions'->p='true'::jsonb,false); end if;
 if r='admin' then return true; end if;
 if r='teamleiter' then return p=any(array['writeOwnTime','writeAllTime','editOwnTime','editAllTime','deleteOwnTime','deleteAllTime','viewAssignments','manageAssignments','viewMonthlyOverview']); end if;
 if r='buchhaltung' then return p=any(array['viewAssignments','viewMonthlyOverview','viewYearOverview']); end if;
 return p=any(array['writeOwnTime','editOwnTime']);
end $$;
create or replace function hbz_private.team_data() returns boolean language sql stable set search_path='' as $$
select hbz_private.team() or hbz_private.permission('writeAllTime') or hbz_private.permission('editAllTime') or hbz_private.permission('manageEmployees') or hbz_private.permission('manageAssignments')
$$;
create or replace function hbz_private.month_open(d date) returns boolean language sql stable set search_path='' as $$
select not exists(select 1 from public.month_locks where year_month=to_char(d,'YYYY-MM') and locked)
$$;
revoke all on all functions in schema hbz_private from public,anon;
grant execute on all functions in schema hbz_private to authenticated,service_role;
revoke all on all tables in schema public from public,anon,authenticated;
revoke all on all sequences in schema public from public,anon,authenticated;
revoke execute on all functions in schema public from public,anon,authenticated;
grant execute on all functions in schema public to service_role;
grant usage,select on all sequences in schema public to authenticated;
do $$ declare r record; begin
 for r in select tablename,policyname from pg_policies where schemaname='public' loop
 execute format('drop policy %I on public.%I',r.policyname,r.tablename); end loop;
 for r in select tablename from pg_tables where schemaname='public' loop
 execute format('alter table public.%I enable row level security',r.tablename); end loop;
 for r in select viewname from pg_views where schemaname='public' loop
 execute format('alter view public.%I set (security_invoker=true)',r.viewname);
 execute format('grant select on public.%I to authenticated',r.viewname); end loop;
end $$;
grant select (id,code,name,role,active,disabled,created_at,updated_at,user_id,permissions,show_in_daily_check,work_time_model,work_time_settings,za_start_date,include_in_za_account,vacation_entitlement_days,is_test_employee,include_in_payroll_export) on public.employees to authenticated;
grant insert,update,delete on public.employees to authenticated;
create policy hbz_select on public.employees for SELECT to authenticated using (id::text=hbz_private.actor_id() or hbz_private.team_data() or hbz_private.permission('viewAssignments'));
create policy hbz_insert on public.employees for INSERT to authenticated with check (hbz_private.permission('manageEmployees'));
create policy hbz_delete on public.employees for DELETE to authenticated using (hbz_private.permission('manageEmployees'));
create policy hbz_update on public.employees for UPDATE to authenticated using (hbz_private.permission('manageEmployees') or hbz_private.permission('manageAssignments')) with check (hbz_private.permission('manageEmployees') or hbz_private.permission('manageAssignments'));
create policy hbz_select on public.projects for SELECT to authenticated using (hbz_private.actor_id() is not null);
grant SELECT on public.projects to authenticated;
create policy hbz_insert on public.projects for INSERT to authenticated with check (hbz_private.permission('manageProjects'));
grant INSERT on public.projects to authenticated;
create policy hbz_update on public.projects for UPDATE to authenticated using (hbz_private.permission('manageProjects')) with check (hbz_private.permission('manageProjects'));
grant UPDATE on public.projects to authenticated;
create policy hbz_delete on public.projects for DELETE to authenticated using (hbz_private.permission('manageProjects'));
grant DELETE on public.projects to authenticated;
create policy hbz_select on public.month_locks for SELECT to authenticated using (hbz_private.actor_id() is not null);
grant SELECT on public.month_locks to authenticated;
create policy hbz_insert on public.month_locks for INSERT to authenticated with check (hbz_private.admin());
grant INSERT on public.month_locks to authenticated;
create policy hbz_update on public.month_locks for UPDATE to authenticated using (hbz_private.admin()) with check (hbz_private.admin());
grant UPDATE on public.month_locks to authenticated;
create policy hbz_delete on public.month_locks for DELETE to authenticated using (hbz_private.admin());
grant DELETE on public.month_locks to authenticated;
create policy hbz_select on public.time_entries for SELECT to authenticated using (employee_id::text=hbz_private.actor_id() or hbz_private.team_data());
grant SELECT on public.time_entries to authenticated;
create policy hbz_insert on public.time_entries for INSERT to authenticated with check ((hbz_private.permission('writeAllTime') or (employee_id::text=hbz_private.actor_id() and hbz_private.permission('writeOwnTime'))) and hbz_private.month_open(work_date));
grant INSERT on public.time_entries to authenticated;
create policy hbz_update on public.time_entries for UPDATE to authenticated using ((hbz_private.permission('editAllTime') or (employee_id::text=hbz_private.actor_id() and hbz_private.permission('editOwnTime'))) and hbz_private.month_open(work_date)) with check ((hbz_private.permission('editAllTime') or (employee_id::text=hbz_private.actor_id() and hbz_private.permission('editOwnTime'))) and hbz_private.month_open(work_date));
grant UPDATE on public.time_entries to authenticated;
create policy hbz_delete on public.time_entries for DELETE to authenticated using ((hbz_private.permission('deleteAllTime') or (employee_id::text=hbz_private.actor_id() and hbz_private.permission('deleteOwnTime'))) and hbz_private.month_open(work_date));
grant DELETE on public.time_entries to authenticated;
create policy hbz_select on public.work_assignments for SELECT to authenticated using (employee_id::text=hbz_private.actor_id() or hbz_private.permission('viewAssignments') or hbz_private.permission('manageAssignments'));
grant SELECT on public.work_assignments to authenticated;
create policy hbz_insert on public.work_assignments for INSERT to authenticated with check (hbz_private.permission('manageAssignments') and hbz_private.month_open(assignment_date));
grant INSERT on public.work_assignments to authenticated;
create policy hbz_update on public.work_assignments for UPDATE to authenticated using (hbz_private.permission('manageAssignments') and hbz_private.month_open(assignment_date)) with check (hbz_private.permission('manageAssignments') and hbz_private.month_open(assignment_date));
grant UPDATE on public.work_assignments to authenticated;
create policy hbz_delete on public.work_assignments for DELETE to authenticated using (hbz_private.permission('manageAssignments') and hbz_private.month_open(assignment_date));
grant DELETE on public.work_assignments to authenticated;
create policy hbz_select on public.overtime_adjustments for SELECT to authenticated using (employee_id::text=hbz_private.actor_id() or hbz_private.team());
grant SELECT on public.overtime_adjustments to authenticated;
create policy hbz_insert on public.overtime_adjustments for INSERT to authenticated with check (hbz_private.admin());
grant INSERT on public.overtime_adjustments to authenticated;
create policy hbz_update on public.overtime_adjustments for UPDATE to authenticated using (hbz_private.admin()) with check (hbz_private.admin());
grant UPDATE on public.overtime_adjustments to authenticated;
create policy hbz_delete on public.overtime_adjustments for DELETE to authenticated using (hbz_private.admin());
grant DELETE on public.overtime_adjustments to authenticated;
create policy hbz_select on public.vacation_adjustments for SELECT to authenticated using (employee_id::text=hbz_private.actor_id() or hbz_private.team());
grant SELECT on public.vacation_adjustments to authenticated;
create policy hbz_insert on public.vacation_adjustments for INSERT to authenticated with check (hbz_private.admin() or hbz_private.permission('manageAssignments'));
grant INSERT on public.vacation_adjustments to authenticated;
create policy hbz_update on public.vacation_adjustments for UPDATE to authenticated using (hbz_private.admin() or hbz_private.permission('manageAssignments')) with check (hbz_private.admin() or hbz_private.permission('manageAssignments'));
grant UPDATE on public.vacation_adjustments to authenticated;
create policy hbz_delete on public.vacation_adjustments for DELETE to authenticated using (hbz_private.admin() or hbz_private.permission('manageAssignments'));
grant DELETE on public.vacation_adjustments to authenticated;
create policy hbz_select on public.vacation_monthly_accruals for SELECT to authenticated using (employee_id::text=hbz_private.actor_id() or hbz_private.team());
grant SELECT on public.vacation_monthly_accruals to authenticated;
create policy hbz_insert on public.vacation_monthly_accruals for INSERT to authenticated with check (hbz_private.admin());
grant INSERT on public.vacation_monthly_accruals to authenticated;
create policy hbz_update on public.vacation_monthly_accruals for UPDATE to authenticated using (hbz_private.admin()) with check (hbz_private.admin());
grant UPDATE on public.vacation_monthly_accruals to authenticated;
create policy hbz_delete on public.vacation_monthly_accruals for DELETE to authenticated using (hbz_private.admin());
grant DELETE on public.vacation_monthly_accruals to authenticated;
create policy hbz_select on public.time_off_requests for SELECT to authenticated using (employee_id::text=hbz_private.actor_id() or hbz_private.team());
grant SELECT on public.time_off_requests to authenticated;
create policy hbz_insert on public.time_off_requests for INSERT to authenticated with check (hbz_private.admin() or (employee_id::text=hbz_private.actor_id() and requested_by::text=hbz_private.actor_id() and status='pending' and decided_by is null and decided_at is null));
grant INSERT on public.time_off_requests to authenticated;
create policy hbz_update on public.time_off_requests for UPDATE to authenticated using (hbz_private.admin()) with check (hbz_private.admin());
grant UPDATE on public.time_off_requests to authenticated;
create policy hbz_delete on public.time_off_requests for DELETE to authenticated using (hbz_private.admin());
grant DELETE on public.time_off_requests to authenticated;
create policy hbz_select on public.project_billing_records for SELECT to authenticated using (hbz_private.admin());
grant SELECT on public.project_billing_records to authenticated;
create policy hbz_insert on public.project_billing_records for INSERT to authenticated with check (hbz_private.admin());
grant INSERT on public.project_billing_records to authenticated;
create policy hbz_update on public.project_billing_records for UPDATE to authenticated using (hbz_private.admin()) with check (hbz_private.admin());
grant UPDATE on public.project_billing_records to authenticated;
create policy hbz_delete on public.project_billing_records for DELETE to authenticated using (hbz_private.admin());
grant DELETE on public.project_billing_records to authenticated;
create policy hbz_select on public.project_billing_audit_log for SELECT to authenticated using (hbz_private.admin());
grant SELECT on public.project_billing_audit_log to authenticated;
create policy hbz_insert on public.project_billing_audit_log for INSERT to authenticated with check (hbz_private.admin());
grant INSERT on public.project_billing_audit_log to authenticated;
create policy hbz_select on public.employee_push_settings for SELECT to authenticated using (hbz_private.admin() or employee_id::text=hbz_private.actor_id());
grant SELECT on public.employee_push_settings to authenticated;
create policy hbz_insert on public.employee_push_settings for INSERT to authenticated with check (hbz_private.admin() or (employee_id::text=hbz_private.actor_id() and not coalesce(weekly_admin_push,false) and not coalesce(monthly_admin_push,false)));
grant INSERT on public.employee_push_settings to authenticated;
create policy hbz_update on public.employee_push_settings for UPDATE to authenticated using (hbz_private.admin() or employee_id::text=hbz_private.actor_id()) with check (hbz_private.admin() or (employee_id::text=hbz_private.actor_id() and not coalesce(weekly_admin_push,false) and not coalesce(monthly_admin_push,false)));
grant UPDATE on public.employee_push_settings to authenticated;
create policy hbz_delete on public.employee_push_settings for DELETE to authenticated using (hbz_private.admin() or employee_id::text=hbz_private.actor_id());
grant DELETE on public.employee_push_settings to authenticated;
create policy hbz_select on public.push_subscriptions for SELECT to authenticated using (hbz_private.admin() or employee_id::text=hbz_private.actor_id());
grant SELECT on public.push_subscriptions to authenticated;
create policy hbz_insert on public.push_subscriptions for INSERT to authenticated with check (hbz_private.admin() or employee_id::text=hbz_private.actor_id());
grant INSERT on public.push_subscriptions to authenticated;
create policy hbz_update on public.push_subscriptions for UPDATE to authenticated using (hbz_private.admin() or employee_id::text=hbz_private.actor_id()) with check (hbz_private.admin() or employee_id::text=hbz_private.actor_id());
grant UPDATE on public.push_subscriptions to authenticated;
create policy hbz_delete on public.push_subscriptions for DELETE to authenticated using (hbz_private.admin() or employee_id::text=hbz_private.actor_id());
grant DELETE on public.push_subscriptions to authenticated;
create policy hbz_select on public.special_leave_types for SELECT to authenticated using (hbz_private.actor_id() is not null);
grant SELECT on public.special_leave_types to authenticated;
create policy hbz_insert on public.special_leave_types for INSERT to authenticated with check (hbz_private.admin());
grant INSERT on public.special_leave_types to authenticated;
create policy hbz_update on public.special_leave_types for UPDATE to authenticated using (hbz_private.admin()) with check (hbz_private.admin());
grant UPDATE on public.special_leave_types to authenticated;
create policy hbz_delete on public.special_leave_types for DELETE to authenticated using (hbz_private.admin());
grant DELETE on public.special_leave_types to authenticated;
create policy hbz_select on public.regie_material_templates for SELECT to authenticated using (hbz_private.actor_id() is not null);
grant SELECT on public.regie_material_templates to authenticated;
create policy hbz_insert on public.regie_material_templates for INSERT to authenticated with check (hbz_private.team());
grant INSERT on public.regie_material_templates to authenticated;
create policy hbz_update on public.regie_material_templates for UPDATE to authenticated using (hbz_private.team()) with check (hbz_private.team());
grant UPDATE on public.regie_material_templates to authenticated;
create policy hbz_delete on public.regie_material_templates for DELETE to authenticated using (hbz_private.team());
grant DELETE on public.regie_material_templates to authenticated;
create policy hbz_select on public.project_photos for SELECT to authenticated using (hbz_private.actor_id() is not null);
grant SELECT on public.project_photos to authenticated;
create policy hbz_insert on public.project_photos for INSERT to authenticated with check (employee_id::text=hbz_private.actor_id() or hbz_private.team());
grant INSERT on public.project_photos to authenticated;
create policy hbz_update on public.project_photos for UPDATE to authenticated using (employee_id::text=hbz_private.actor_id() or hbz_private.team()) with check (employee_id::text=hbz_private.actor_id() or hbz_private.team());
grant UPDATE on public.project_photos to authenticated;
create policy hbz_delete on public.project_photos for DELETE to authenticated using (employee_id::text=hbz_private.actor_id() or hbz_private.team());
grant DELETE on public.project_photos to authenticated;
create policy hbz_select on public.regie_reports for SELECT to authenticated using (hbz_private.team() or (coalesce(assigned_employee_ids,'[]'::jsonb) @> jsonb_build_array(hbz_private.actor_id()) and status!='draft' and not coalesce(is_archived,false)));
grant SELECT on public.regie_reports to authenticated;
create policy hbz_insert on public.regie_reports for INSERT to authenticated with check (hbz_private.team());
grant INSERT on public.regie_reports to authenticated;
create policy hbz_update on public.regie_reports for UPDATE to authenticated using (hbz_private.team() or (coalesce(assigned_employee_ids,'[]'::jsonb) @> jsonb_build_array(hbz_private.actor_id()) and status in ('prepared','signed') and not coalesce(is_archived,false))) with check (hbz_private.team() or (coalesce(assigned_employee_ids,'[]'::jsonb) @> jsonb_build_array(hbz_private.actor_id()) and status in ('prepared','signed') and not coalesce(is_archived,false)));
grant UPDATE on public.regie_reports to authenticated;
create policy hbz_delete on public.regie_reports for DELETE to authenticated using (hbz_private.team());
grant DELETE on public.regie_reports to authenticated;
create policy hbz_select on public.daily_site_reports for SELECT to authenticated using (hbz_private.team() or created_by=hbz_private.actor_id());
grant SELECT on public.daily_site_reports to authenticated;
create policy hbz_insert on public.daily_site_reports for INSERT to authenticated with check (hbz_private.team() or created_by=hbz_private.actor_id());
grant INSERT on public.daily_site_reports to authenticated;
create policy hbz_update on public.daily_site_reports for UPDATE to authenticated using (hbz_private.team() or (created_by=hbz_private.actor_id() and status='draft')) with check (hbz_private.team() or created_by=hbz_private.actor_id());
grant UPDATE on public.daily_site_reports to authenticated;
create policy hbz_delete on public.daily_site_reports for DELETE to authenticated using (hbz_private.team());
grant DELETE on public.daily_site_reports to authenticated;
create policy hbz_select on public.time_entry_audit_log for SELECT to authenticated using (hbz_private.team_data() or employee_id::text=hbz_private.actor_id());
grant SELECT on public.time_entry_audit_log to authenticated;
create policy hbz_insert on public.time_entry_audit_log for INSERT to authenticated with check (hbz_private.team_data() or employee_id::text=hbz_private.actor_id());
grant INSERT on public.time_entry_audit_log to authenticated;
create policy hbz_select on public.regie_report_audit_log for SELECT to authenticated using (exists(select 1 from public.regie_reports r where r.id=report_id));
grant SELECT on public.regie_report_audit_log to authenticated;
create policy hbz_insert on public.regie_report_audit_log for INSERT to authenticated with check (exists(select 1 from public.regie_reports r where r.id=report_id));
grant INSERT on public.regie_report_audit_log to authenticated;
create policy hbz_select on public.daily_site_report_audit_log for SELECT to authenticated using (exists(select 1 from public.daily_site_reports r where r.id=report_id));
grant SELECT on public.daily_site_report_audit_log to authenticated;
create policy hbz_insert on public.daily_site_report_audit_log for INSERT to authenticated with check (exists(select 1 from public.daily_site_reports r where r.id=report_id));
grant INSERT on public.daily_site_report_audit_log to authenticated;

-- Column changes must not turn planning permissions into employee administration.
create or replace function hbz_private.guard_employee_update() returns trigger language plpgsql set search_path='' as $$
begin
 if current_user in ('postgres','service_role','supabase_admin') then return new; end if;
 if not hbz_private.permission('manageEmployees') and
  (to_jsonb(new)-array['vacation_entitlement_days','updated_at']) is distinct from (to_jsonb(old)-array['vacation_entitlement_days','updated_at']) then
 raise exception 'Mitarbeiterverwaltung nicht erlaubt' using errcode='42501'; end if;
 return new;
end $$;
drop trigger if exists hbz_employee_guard on public.employees;
create trigger hbz_employee_guard before update on public.employees for each row execute function hbz_private.guard_employee_update();
create or replace function hbz_private.guard_regie_update() returns trigger language plpgsql set search_path='' as $$
begin
 if current_user in ('postgres','service_role','supabase_admin') or hbz_private.team() then return new; end if;
 if old.status='signed' and (to_jsonb(new)-array['pdf_path','pdf_saved_at','pdf_saved_by','updated_at']) is distinct from (to_jsonb(old)-array['pdf_path','pdf_saved_at','pdf_saved_by','updated_at']) then
 raise exception 'Unterschriebener Bericht ist gesperrt' using errcode='42501';end if;
 if new.assigned_employee_ids is distinct from old.assigned_employee_ids or new.created_by is distinct from old.created_by or new.project_id is distinct from old.project_id then
 raise exception 'Zuordnung darf nicht verändert werden' using errcode='42501'; end if;
 return new;
end $$;
drop trigger if exists hbz_regie_guard on public.regie_reports;
create trigger hbz_regie_guard before update on public.regie_reports for each row execute function hbz_private.guard_regie_update();
create or replace function public.current_employee_id() returns bigint language sql stable set search_path='' as $$select hbz_private.actor_id()::bigint$$;
create or replace function public.is_admin_or_teamleiter() returns boolean language sql stable set search_path='' as $$select hbz_private.team()$$;
grant execute on function public.current_employee_id(),public.is_admin_or_teamleiter() to authenticated;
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
    select id
    from public.employees
    where coalesce(active, true) = true
      and coalesce(disabled, false) = false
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
    where not exists (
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
grant execute on function public.apply_monthly_vacation_accruals(date) to authenticated;

-- Private storage: signed-in users share project photos, report PDFs follow report assignments.
create or replace function hbz_private.can_read_file(p text) returns boolean language sql stable set search_path='' as $$
 select hbz_private.actor_id() is not null and (p !~* '\.pdf$' or hbz_private.team() or exists(select 1 from public.regie_reports r where r.pdf_path=p))
$$;
revoke all on function hbz_private.can_read_file(text) from public,anon;
grant execute on function hbz_private.can_read_file(text) to authenticated;
do $$ declare r record; begin for r in select policyname from pg_policies where schemaname='storage' and tablename='objects' loop
execute format('drop policy %I on storage.objects',r.policyname);end loop;end $$;
create policy hbz_photo_read on storage.objects for select to authenticated using (bucket_id='project-photos' and hbz_private.can_read_file(name));
create policy hbz_photo_insert on storage.objects for insert to authenticated with check (bucket_id='project-photos' and hbz_private.actor_id() is not null);
create policy hbz_photo_update on storage.objects for update to authenticated using (bucket_id='project-photos' and (hbz_private.team() or owner_id=auth.uid()::text)) with check (bucket_id='project-photos' and (hbz_private.team() or owner_id=auth.uid()::text));
create policy hbz_photo_delete on storage.objects for delete to authenticated using (bucket_id='project-photos' and (hbz_private.team() or owner_id=auth.uid()::text or exists(select 1 from public.project_photos p where p.file_path=name and p.employee_id::text=hbz_private.actor_id())));
update storage.buckets set public=false where id='project-photos';
revoke all on all functions in schema hbz_private from public,anon;
grant execute on all functions in schema hbz_private to authenticated,service_role;
notify pgrst,'reload schema';

