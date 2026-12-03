begin;

-- Keep access to this feature independent of global employee permissions.
create table hbz_private.vehicle_inventory_members (
  employee_id text primary key,
  granted_at timestamptz not null default now()
);
alter table hbz_private.vehicle_inventory_members enable row level security;
revoke all on hbz_private.vehicle_inventory_members from public, anon, authenticated;
grant select on hbz_private.vehicle_inventory_members to authenticated;

create policy vehicle_inventory_members_read_self on hbz_private.vehicle_inventory_members
  for select to authenticated using (employee_id = (select hbz_private.actor_id()));

-- Existing equipment-table policies call this function. Preserve the owner
-- branch and admit only individual accounts on the new private allowlist.
create or replace function public.can_use_vehicle_inventory() returns boolean
language sql stable security invoker set search_path = '' as $$
  select (
    (select hbz_private.admin()) and exists (
      select 1 from hbz_private.vehicle_inventory_owner o
      where o.employee_id = (select hbz_private.actor_id())
    )
  ) or exists (
    select 1 from hbz_private.vehicle_inventory_members m
    where m.employee_id = (select hbz_private.actor_id())
  )
$$;
revoke all on function public.can_use_vehicle_inventory() from public, anon, authenticated;
grant execute on function public.can_use_vehicle_inventory() to authenticated;

commit;
