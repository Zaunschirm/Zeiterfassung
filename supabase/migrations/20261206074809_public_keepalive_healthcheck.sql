-- Check API/database reachability without exposing or querying business data.
create or replace function public.hbz_keepalive()
returns boolean
language sql
stable
security invoker
set search_path = ''
as $$
  select true;
$$;

revoke all on function public.hbz_keepalive() from public;
grant execute on function public.hbz_keepalive() to anon, authenticated, service_role;
