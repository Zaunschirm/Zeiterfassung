begin;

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
  for select to authenticated using ((select hbz_private.actor_id()) is not null);
create policy inventory_tools_read on public.inventory_tools
  for select to authenticated using ((select hbz_private.actor_id()) is not null);
create policy inventory_tools_add on public.inventory_tools
  for insert to authenticated with check ((select hbz_private.team()));
create policy inventory_tools_move on public.inventory_tools
  for update to authenticated using ((select hbz_private.team())) with check ((select hbz_private.team()));

commit;
