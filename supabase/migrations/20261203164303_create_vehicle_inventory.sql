begin;

create table hbz_private.vehicle_inventory_owner (
  singleton boolean primary key default true check (singleton),
  employee_id text not null unique
);

do $$
begin
  if (select count(*) from public.employees
      where role = 'admin' and lower(btrim(name)) = 'stefan zaunschirm') <> 1 then
    raise exception 'Expected one verified owner admin for vehicle inventory';
  end if;
  insert into hbz_private.vehicle_inventory_owner (employee_id)
  select id::text from public.employees
  where role = 'admin' and lower(btrim(name)) = 'stefan zaunschirm';
end $$;

alter table hbz_private.vehicle_inventory_owner enable row level security;
revoke all on hbz_private.vehicle_inventory_owner from public, anon, authenticated;
grant select on hbz_private.vehicle_inventory_owner to authenticated;
create policy vehicle_inventory_owner_read on hbz_private.vehicle_inventory_owner
  for select to authenticated using (employee_id = (select hbz_private.actor_id()));

-- Invoker rights: this cannot look up other employees' access or bypass row security.
create function public.can_use_vehicle_inventory() returns boolean
language sql stable security invoker set search_path = '' as $$
  select (select hbz_private.admin()) and exists (
    select 1 from hbz_private.vehicle_inventory_owner o
    where o.employee_id = (select hbz_private.actor_id())
  )
$$;
revoke all on function public.can_use_vehicle_inventory() from public, anon, authenticated;
grant execute on function public.can_use_vehicle_inventory() to authenticated;

create table public.inventory_vehicles (
  id integer generated always as identity primary key,
  name text not null unique check (char_length(btrim(name)) between 1 and 80)
);

create table public.inventory_tools (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(btrim(name)) between 1 and 120),
  vehicle_id integer not null references public.inventory_vehicles(id) on delete restrict
);

create index inventory_tools_vehicle_idx on public.inventory_tools (vehicle_id, name, id);
insert into public.inventory_vehicles (name) values ('Bus 1'), ('Bus 2'), ('Bus 3'), ('Bus 4');

alter table public.inventory_vehicles enable row level security;
alter table public.inventory_tools enable row level security;

revoke all on public.inventory_vehicles, public.inventory_tools from public, anon, authenticated;
grant select on public.inventory_vehicles, public.inventory_tools to authenticated;
grant insert (name, vehicle_id), update (name, vehicle_id) on public.inventory_tools to authenticated;

create policy inventory_vehicles_read on public.inventory_vehicles
  for select to authenticated using ((select public.can_use_vehicle_inventory()));
create policy inventory_tools_read on public.inventory_tools
  for select to authenticated using ((select public.can_use_vehicle_inventory()));
create policy inventory_tools_add on public.inventory_tools
  for insert to authenticated with check ((select public.can_use_vehicle_inventory()));
create policy inventory_tools_move on public.inventory_tools
  for update to authenticated using ((select public.can_use_vehicle_inventory()))
  with check ((select public.can_use_vehicle_inventory()));

commit;
