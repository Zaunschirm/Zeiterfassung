alter table public.overtime_adjustments add column if not exists kind text not null default 'correction' check (kind in ('correction','payout'));
update public.overtime_adjustments set kind='payout' where id in (47,48,49,50) and note like '%Referenz ZA-OCT2026-20261201%';
create schema if not exists hbz_private;
revoke all on schema hbz_private from public, anon, authenticated;
create table if not exists hbz_private.login_attempts (key text primary key, window_start timestamptz not null, attempts integer not null);
grant usage on schema hbz_private to service_role;
grant all on hbz_private.login_attempts to service_role;
create or replace function public.hbz_login_allowed(p_key text) returns boolean language plpgsql security invoker set search_path='' as $$
declare n integer;
begin
  insert into hbz_private.login_attempts as a values (p_key, now(), 1)
  on conflict (key) do update set attempts=case when a.window_start < now()-interval '10 minutes' then 1 else a.attempts+1 end,
    window_start=case when a.window_start < now()-interval '10 minutes' then now() else a.window_start end
  returning attempts into n;
  return n <= 10;
end $$;
revoke all on function public.hbz_login_allowed(text) from public,anon,authenticated;
grant execute on function public.hbz_login_allowed(text) to service_role;
