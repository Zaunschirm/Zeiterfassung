-- Release only verified core warehouse movements, not the synthetic QA grant file.
-- Internal security-definer functions require server-validated actor; returns are issuer or owner only.
-- Existing counts, prices, cost centers, timesheets, and other role privileges remain unchanged.
begin;
revoke all on function hbz_warehouse.issue(uuid,text,jsonb),hbz_warehouse.return_items(uuid,jsonb),public.hbz_wh_issue(uuid,text,jsonb),public.hbz_wh_return(uuid,jsonb) from public,anon;
grant execute on function hbz_warehouse.issue(uuid,text,jsonb),hbz_warehouse.return_items(uuid,jsonb),public.hbz_wh_issue(uuid,text,jsonb),public.hbz_wh_return(uuid,jsonb) to authenticated;
commit;
