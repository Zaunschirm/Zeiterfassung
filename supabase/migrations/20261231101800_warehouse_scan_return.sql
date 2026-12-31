-- Production QR lookup / linked returns. Physical two-iPhone QA passed 31 December 2026.
-- Does not import any test codes, change stock, or grant writes.
-- Strict exact QR lookup: aliases must be verified and bound to the exact stock unit.
begin;
create table hbz_warehouse.scan_codes(
 code text primary key check(code=upper(btrim(code)) and length(code) between 1 and 200),
 item_id uuid not null references hbz_warehouse.items(id),
 stock_unit text not null,
 verified_source text not null check(length(btrim(verified_source))>0)
);
alter table hbz_warehouse.scan_codes enable row level security;
revoke all on hbz_warehouse.scan_codes from public,anon,authenticated;
create function hbz_warehouse.scan_lookup(p_code text) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare v_code text:=upper(btrim(p_code)); matches uuid[];
begin
 perform hbz_warehouse.require_actor(false);
 if v_code is null or length(v_code) not between 1 and 200 then return null; end if;
 select array_agg(distinct id) into matches from (
  select i.id from hbz_warehouse.items i where upper(btrim(i.sku))=v_code and i.active
  union
  select i.id from hbz_warehouse.scan_codes s join hbz_warehouse.items i on i.id=s.item_id
    where s.code=v_code and i.active and i.stock_unit=s.stock_unit
 ) q;
 if coalesce(cardinality(matches),0)<>1 then return null; end if;
 return jsonb_build_object('item_id',matches[1]);
end $$;
create function hbz_warehouse.return_candidates(p_item uuid) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare a text:=hbz_warehouse.require_actor(false); own boolean:=hbz_warehouse.is_owner();
begin
 return coalesce((select jsonb_agg(jsonb_build_object('id',m.id,'item_id',m.item_id,'item_name',m.item_name,'stock_unit',m.stock_unit,'center_id',m.center_id,'center_label',m.center_label,'remaining',m.remaining,'created_at',m.created_at) order by m.created_at desc,m.id) from hbz_warehouse.movements m where m.item_id=p_item and m.kind='issue' and m.remaining>0 and (own or m.actor_id=a)),'[]'::jsonb);
end $$;
create function public.hbz_wh_scan_lookup(p_code text) returns jsonb language sql stable security invoker set search_path='' as $$select hbz_warehouse.scan_lookup(p_code)$$;
create function public.hbz_wh_return_candidates(p_item uuid) returns jsonb language sql stable security invoker set search_path='' as $$select hbz_warehouse.return_candidates(p_item)$$;
revoke all on function hbz_warehouse.scan_lookup(text),hbz_warehouse.return_candidates(uuid),public.hbz_wh_scan_lookup(text),public.hbz_wh_return_candidates(uuid) from public,anon,authenticated;
grant execute on function hbz_warehouse.scan_lookup(text),hbz_warehouse.return_candidates(uuid),public.hbz_wh_scan_lookup(text),public.hbz_wh_return_candidates(uuid) to authenticated;
commit;
