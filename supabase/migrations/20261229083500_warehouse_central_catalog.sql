-- Central warehouse: catalog access enabled; all application write RPCs remain revoked until cutover validation.
begin;
create schema hbz_warehouse;
revoke all on schema hbz_warehouse from public, anon, authenticated;
grant usage on schema hbz_warehouse to authenticated, service_role;
create table hbz_warehouse.owner(singleton boolean primary key default true check(singleton), employee_id text not null unique);
do $$
begin
  if (select count(*) from public.employees where lower(btrim(name))='stefan zaunschirm' and role='admin')<>1 then
    raise exception 'Warehouse owner must be uniquely verified';
  end if;
  insert into hbz_warehouse.owner(employee_id)
  select id::text from public.employees where lower(btrim(name))='stefan zaunschirm' and role='admin';
end $$;

create table hbz_warehouse.items(
  id uuid primary key default gen_random_uuid(),
  sku text not null unique check(length(btrim(sku)) between 1 and 100),
  name text not null check(length(btrim(name)) between 1 and 250),
  category text not null check(length(btrim(category)) between 1 and 100),
  dimensions text,
  stock_unit text not null check(stock_unit in ('pack','piece','roll','cartridge','lfm','m2','m3','kg','bucket')),
  charge_unit text not null check(charge_unit in ('pack','piece','roll','cartridge','lfm','m2','m3','kg','bucket')),
  charge_factor numeric(18,9) not null check(charge_factor>0),
  quantity_step numeric(18,6) not null check(quantity_step>0),
  pack_size numeric(18,6) check(pack_size>0),
  length_m numeric(12,6) check(length_m>0),
  minimum_stock numeric(18,6) not null default 0 check(minimum_stock>=0),
  stock numeric(18,6) not null default 0 check(stock>=0),
  active boolean not null default true,
  price_basis numeric(18,6) not null default 1 check(price_basis>0 and price_basis::text not in ('NaN','Infinity','-Infinity')),
  current_rate numeric(18,8) check(current_rate>=0),
  rate_source text,
  rate_updated_at timestamptz,
  created_at timestamptz not null default now(),
  opening_confirmed_at timestamptz,
  stock_label text,
  count_status text,
  count_note text,
  source_ref text,
  source_qty numeric,
  pack_label text,
  check(stock_unit not in ('pack','piece','roll','cartridge','bucket') or quantity_step=1)
);
create table hbz_warehouse.supplier_articles(
  supplier_id text not null,
  supplier_sku text not null,
  item_id uuid not null references hbz_warehouse.items(id),
  purchase_unit text,
  source_reference text,
  primary key(supplier_id,supplier_sku,item_id)
);
create table hbz_warehouse.internal_centers(id text primary key, label text not null, active boolean not null default true);
insert into hbz_warehouse.internal_centers(id,label) values
 ('WERK','Werkstatt'),('LAGER','Lager / Eigenbedarf'),('BUS1','Bus 1'),('BUS2','Bus 2'),('BUS3','Bus 3'),('BUS4','Bus 4');
create table hbz_warehouse.batches(
  id uuid primary key default gen_random_uuid(),
  actor_id text not null,
  request_id uuid not null,
  kind text not null check(kind in ('issue','return','opening','receipt','direct','invoice')),
  payload jsonb not null,
  created_at timestamptz not null default now(),
  unique(actor_id,request_id)
);
create table hbz_warehouse.movements(
  id uuid primary key default gen_random_uuid(),
  batch_id uuid not null references hbz_warehouse.batches(id),
  item_id uuid not null references hbz_warehouse.items(id),
  actor_id text not null,
  kind text not null check(kind in ('issue','return','opening','receipt','direct')),
  item_sku text not null,
  item_name text not null,
  quantity numeric(18,6) not null check(quantity>0),
  stock_unit text not null,
  stock_delta numeric(18,6) not null,
  stock_after numeric(18,6) not null check(stock_after>=0),
  charge_unit text not null,
  charge_factor numeric(18,9) not null check(charge_factor>0),
  charge_quantity numeric(27,12) not null check(charge_quantity>0),
  charge_rate numeric(18,8) check(charge_rate>=0),
  center_id text,
  center_label text,
  source_movement_id uuid references hbz_warehouse.movements(id),
  remaining numeric(18,6) not null default 0 check(remaining>=0 and remaining<=quantity),
  supplier text,
  delivery_ref text,
  delivery_line text,
  delivery_date date,
  created_at timestamptz not null default now(),
  check((kind='issue' and stock_delta=-quantity and center_id is not null) or
        (kind='return' and stock_delta=quantity and center_id is not null and source_movement_id is not null) or
        (kind in ('opening','receipt') and stock_delta=quantity and center_id is null) or
        (kind='direct' and stock_delta=0 and center_id is not null)),
  check(kind not in ('receipt','direct') or (supplier is not null and delivery_ref is not null and delivery_line is not null))
);
create unique index wh_opening_once on hbz_warehouse.movements(item_id) where kind='opening';
create unique index wh_delivery_once on hbz_warehouse.movements(supplier,delivery_ref,delivery_line) where kind in ('receipt','direct');
create index wh_moves_actor_time on hbz_warehouse.movements(actor_id,created_at desc,id);
create index wh_moves_center_time on hbz_warehouse.movements(center_id,created_at desc) where center_id is not null;
create index wh_moves_item_time on hbz_warehouse.movements(item_id,created_at desc);
create index wh_moves_batch on hbz_warehouse.movements(batch_id);
create table hbz_warehouse.invoice_matches(
  id uuid primary key default gen_random_uuid(),
  batch_id uuid not null unique references hbz_warehouse.batches(id),
  movement_id uuid not null unique references hbz_warehouse.movements(id),
  supplier text not null,
  invoice_ref text not null,
  invoice_line text not null,
  invoice_date date not null,
  invoice_quantity numeric(18,6) not null check(invoice_quantity>0),
  native_invoice_unit text not null,
  native_invoice_quantity numeric(18,6) not null check(native_invoice_quantity>0),
  net_amount numeric(18,2) not null check(net_amount>=0),
  normalized_rate numeric(18,8) not null check(normalized_rate>=0),
  update_future_rate boolean not null,
  actor_id text not null,
  created_at timestamptz not null default now(),
  unique(supplier,invoice_ref,invoice_line)
);

-- No client table privileges. All operations go through carefully checked functions.
alter table hbz_warehouse.owner enable row level security;
alter table hbz_warehouse.items enable row level security;
alter table hbz_warehouse.supplier_articles enable row level security;
alter table hbz_warehouse.internal_centers enable row level security;
alter table hbz_warehouse.batches enable row level security;
alter table hbz_warehouse.movements enable row level security;
alter table hbz_warehouse.invoice_matches enable row level security;
revoke all on all tables in schema hbz_warehouse from public, anon, authenticated;

create function hbz_warehouse.require_actor(p_owner boolean default false) returns text
language plpgsql stable security definer set search_path='' as $$
declare a jsonb:=hbz_private.actor(); actor text:=a->>'id'; r text:=a->>'role'; is_owner boolean;
begin
  if actor is null then raise exception using errcode='42501',message='Warehouse authentication required'; end if;
  select exists(select 1 from hbz_warehouse.owner o where o.employee_id=actor and r='admin') into is_owner;
  if p_owner and not is_owner then raise exception using errcode='42501',message='Warehouse owner only'; end if;
  if coalesce(a->'permissions'->>'readOnly','false')='true' then raise exception using errcode='42501',message='Warehouse read-only actor: access denied'; end if;
  if not p_owner and not is_owner and coalesce(r,'') not in ('mitarbeiter','teamleiter') then raise exception using errcode='42501',message='Warehouse access denied'; end if;
  return actor;
end $$;
create function hbz_warehouse.is_owner() returns boolean language plpgsql stable security definer set search_path='' as $$
declare actor text:=hbz_warehouse.require_actor(false);
begin return exists(select 1 from hbz_warehouse.owner o where o.employee_id=actor and hbz_private.admin()); end $$;

create function hbz_warehouse.resolve_center(p_center text) returns text
language plpgsql stable security definer set search_path='' as $$
declare label text;
begin
 if left(p_center,2)='P:' then
   select concat_ws(' · ',nullif(p.code,''),p.name) into label from public.projects p
   where p.id::text=substring(p_center from 3) and p.active is distinct from false;
 elsif left(p_center,2)='I:' then
   select c.label into label from hbz_warehouse.internal_centers c where c.id=substring(p_center from 3) and c.active;
 end if;
 if label is null then raise exception using errcode='22023',message='Unknown or inactive cost center'; end if;
 return label;
end $$;
create function hbz_warehouse.start_batch(p_actor text,p_request uuid,p_kind text,p_payload jsonb,out batch_id uuid,out replay boolean)
language plpgsql security definer set search_path='' as $$
declare b hbz_warehouse.batches%rowtype;
begin
 if p_request is null then raise exception using errcode='22023',message='Request identifier required'; end if;
 insert into hbz_warehouse.batches(actor_id,request_id,kind,payload) values(p_actor,p_request,p_kind,p_payload)
 on conflict (actor_id,request_id) do nothing returning * into b;
 if found then batch_id:=b.id; replay:=false; return; end if;
 select * into b from hbz_warehouse.batches where actor_id=p_actor and request_id=p_request;
 if b.kind is distinct from p_kind or b.payload is distinct from p_payload then
   raise exception using errcode='22023',message='Request identifier reused with different data';
 end if;
 batch_id:=b.id; replay:=true;
end $$;
create function hbz_warehouse.assert_qty(p_qty numeric,p_step numeric) returns void
language plpgsql immutable set search_path='' as $$
begin
 if p_qty is null or p_qty::text in ('NaN','Infinity','-Infinity') or p_qty<=0 or p_qty>1000000000 or mod(p_qty,p_step)<>0 then
    raise exception using errcode='22023',message='Invalid quantity for stock unit';
 end if;
end $$;
create function hbz_warehouse.catalog() returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
 perform hbz_warehouse.require_actor(false);
 return coalesce((select jsonb_agg(jsonb_build_object('id',i.id,'sku',i.sku,'name',i.name,'category',i.category,'dimensions',i.dimensions,'stock_unit',i.stock_unit,'stock',case when i.opening_confirmed_at is not null then i.stock else null end,'stock_label',i.stock_label,'pack_label',i.pack_label,'count_status',case when i.opening_confirmed_at is not null then 'confirmed' else 'open' end,'quantity_step',i.quantity_step,'charge_unit',i.charge_unit,'charge_factor',i.charge_factor,'length_m',i.length_m) order by i.category,i.name,i.id) from hbz_warehouse.items i where active),'[]'::jsonb);
end $$;
create function hbz_warehouse.owner_catalog() returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
 perform hbz_warehouse.require_actor(true);
 return coalesce((select jsonb_agg(to_jsonb(i) || jsonb_build_object('supplier_articles',coalesce((select jsonb_agg(to_jsonb(sa) order by sa.supplier_id,sa.supplier_sku) from hbz_warehouse.supplier_articles sa where sa.item_id=i.id),'[]'::jsonb)) order by i.category,i.name,i.id) from hbz_warehouse.items i),'[]'::jsonb);
end $$;
create function hbz_warehouse.centers() returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
 perform hbz_warehouse.require_actor(false);
 return coalesce((select jsonb_agg(to_jsonb(c) order by c.label) from
 (select 'P:'||p.id::text as id,concat_ws(' · ',nullif(p.code,''),p.name) label from public.projects p where p.active is distinct from false
 union all select 'I:'||i.id,i.label from hbz_warehouse.internal_centers i where i.active)c),'[]'::jsonb);
end $$;
create function hbz_warehouse.issue(p_request uuid,p_center text,p_lines jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare a text:=hbz_warehouse.require_actor(false); b record; line record; i hbz_warehouse.items%rowtype; label text; n int;
begin
 if jsonb_typeof(p_lines) is distinct from 'array' then raise exception using errcode='22023',message='Lines must be an array'; end if;
 n:=jsonb_array_length(p_lines); if n<1 or n>100 then raise exception using errcode='22023',message='Expected 1–100 lines'; end if;
 if (select count(distinct x.item_id) from jsonb_to_recordset(p_lines) x(item_id uuid,qty numeric))<>n then raise exception using errcode='22023',message='Each item must occur once'; end if;
 select * into b from hbz_warehouse.start_batch(a,p_request,'issue',jsonb_build_object('center',p_center,'lines',p_lines));
 if b.replay then return jsonb_build_object('batch_id',b.batch_id,'replayed',true); end if;
 label:=hbz_warehouse.resolve_center(p_center);
 for line in select * from jsonb_to_recordset(p_lines) x(item_id uuid,qty numeric) order by item_id loop
  select * into i from hbz_warehouse.items where id=line.item_id and active for update;
  if not found then raise exception using errcode='22023',message='Article unavailable'; end if;
  if i.opening_confirmed_at is null then raise exception using errcode='23514',message='Opening count not confirmed'; end if;
  perform hbz_warehouse.assert_qty(line.qty,i.quantity_step);
  if i.stock<line.qty then raise exception using errcode='23514',message='Insufficient stock'; end if;
  update hbz_warehouse.items set stock=stock-line.qty where id=i.id;
  insert into hbz_warehouse.movements(batch_id,item_id,actor_id,kind,item_sku,item_name,quantity,stock_unit,stock_delta,stock_after,charge_unit,charge_factor,charge_quantity,charge_rate,center_id,center_label,remaining)
  values(b.batch_id,i.id,a,'issue',i.sku,i.name,line.qty,i.stock_unit,-line.qty,i.stock-line.qty,i.charge_unit,i.charge_factor,line.qty*i.charge_factor,i.current_rate,p_center,label,line.qty);
 end loop;
 return jsonb_build_object('batch_id',b.batch_id,'replayed',false,'line_count',n);
end $$;
create function hbz_warehouse.return_items(p_request uuid,p_lines jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare a text:=hbz_warehouse.require_actor(false); own boolean:=hbz_warehouse.is_owner(); b record; l record; m hbz_warehouse.movements%rowtype; i hbz_warehouse.items%rowtype; bal numeric; n int;
begin
 if jsonb_typeof(p_lines) is distinct from 'array' then raise exception using errcode='22023',message='Lines must be an array'; end if;
 n:=jsonb_array_length(p_lines);
 if n<1 or n>100 or (select count(distinct x.movement_id) from jsonb_to_recordset(p_lines)x(movement_id uuid,qty numeric))<>n then raise exception using errcode='22023',message='Invalid return list'; end if;
 select * into b from hbz_warehouse.start_batch(a,p_request,'return',p_lines);
 if b.replay then return jsonb_build_object('batch_id',b.batch_id,'replayed',true); end if;
 -- Lock every affected item in deterministic order before locking source movements.
 perform 1 from hbz_warehouse.items x where x.id in (select m0.item_id from hbz_warehouse.movements m0 where m0.id in(select y.movement_id from jsonb_to_recordset(p_lines)y(movement_id uuid,qty numeric))) order by x.id for update;
 for l in select * from jsonb_to_recordset(p_lines)x(movement_id uuid,qty numeric) order by movement_id loop
  select * into m from hbz_warehouse.movements where id=l.movement_id and kind='issue' for update;
  if not found or (not own and m.actor_id<>a) then raise exception using errcode='42501',message='Return not permitted'; end if;
  select * into i from hbz_warehouse.items where id=m.item_id;
  perform hbz_warehouse.assert_qty(l.qty,i.quantity_step);
  if l.qty>m.remaining then raise exception using errcode='23514',message='Return exceeds original remaining quantity'; end if;
  update hbz_warehouse.movements set remaining=remaining-l.qty where id=m.id;
  update hbz_warehouse.items set stock=stock+l.qty where id=i.id returning stock into bal;
  insert into hbz_warehouse.movements(batch_id,item_id,actor_id,kind,item_sku,item_name,quantity,stock_unit,stock_delta,stock_after,charge_unit,charge_factor,charge_quantity,charge_rate,center_id,center_label,source_movement_id)
  values(b.batch_id,i.id,a,'return',m.item_sku,m.item_name,l.qty,m.stock_unit,l.qty,bal,m.charge_unit,m.charge_factor,l.qty*m.charge_factor,m.charge_rate,m.center_id,m.center_label,m.id);
 end loop;
 return jsonb_build_object('batch_id',b.batch_id,'replayed',false,'line_count',n);
end $$;

-- Admin receipt: physical quantity only, separate from invoice cost; direct delivery never increases warehouse stock.
create function hbz_warehouse.receive(p_request uuid,p_supplier text,p_delivery text,p_line text,p_delivery_date date,p_item uuid,p_qty numeric,p_direct_center text default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare a text:=hbz_warehouse.require_actor(true); b record; i hbz_warehouse.items%rowtype; kind text:=case when p_direct_center is null then 'receipt' else 'direct' end; label text; bal numeric; mid uuid; s text:=lower(btrim(p_supplier)); d text:=upper(btrim(p_delivery)); l text:=btrim(p_line);
begin
 if s is null or s='' or d is null or d='' or l is null or l='' or p_delivery_date is null then raise exception using errcode='22023',message='Confirmed delivery reference required'; end if;
 select * into b from hbz_warehouse.start_batch(a,p_request,kind,jsonb_build_object('supplier',s,'delivery',d,'line',l,'date',p_delivery_date,'item',p_item,'qty',p_qty,'center',p_direct_center));
 if b.replay then return jsonb_build_object('batch_id',b.batch_id,'replayed',true); end if;
 if p_direct_center is not null then label:=hbz_warehouse.resolve_center(p_direct_center); end if;
 select * into i from hbz_warehouse.items where id=p_item and active for update;
 if not found then raise exception using errcode='22023',message='Article unavailable'; end if;
 perform hbz_warehouse.assert_qty(p_qty,i.quantity_step);
 if kind='receipt' and i.opening_confirmed_at is null then raise exception using errcode='23514',message='Opening count not confirmed'; end if;
 bal:=i.stock;
 if kind='receipt' then update hbz_warehouse.items set stock=stock+p_qty where id=i.id returning stock into bal; end if;
 insert into hbz_warehouse.movements(batch_id,item_id,actor_id,kind,item_sku,item_name,quantity,stock_unit,stock_delta,stock_after,charge_unit,charge_factor,charge_quantity,center_id,center_label,supplier,delivery_ref,delivery_line,delivery_date)
 values(b.batch_id,i.id,a,kind,i.sku,i.name,p_qty,i.stock_unit,case when kind='receipt' then p_qty else 0 end,bal,i.charge_unit,i.charge_factor,p_qty*i.charge_factor,p_direct_center,label,s,d,l,p_delivery_date) returning id into mid;
 return jsonb_build_object('batch_id',b.batch_id,'movement_id',mid,'replayed',false);
end $$;
create function hbz_warehouse.match_invoice(p_request uuid,p_movement uuid,p_supplier text,p_invoice text,p_line text,p_invoice_date date,p_confirmed_stock_qty numeric,p_native_unit text,p_native_qty numeric,p_net numeric,p_update_rate boolean default false)
returns jsonb language plpgsql security definer set search_path='' as $$
declare a text:=hbz_warehouse.require_actor(true); b record; m hbz_warehouse.movements%rowtype; rate numeric; expected_native numeric; item_row hbz_warehouse.items%rowtype; s text:=lower(btrim(p_supplier)); inv text:=upper(btrim(p_invoice)); l text:=btrim(p_line);
begin
 if s is null or s='' or inv is null or inv='' or l is null or l='' or p_invoice_date is null or p_native_unit is null or btrim(p_native_unit)='' or p_native_qty is null or p_native_qty::text in ('NaN','Infinity','-Infinity') or p_native_qty<=0 or p_net is null or p_net::text in ('NaN','Infinity','-Infinity') or p_net<0 or round(p_net,2)<>p_net then raise exception using errcode='22023',message='Invalid invoice data'; end if;
 select * into b from hbz_warehouse.start_batch(a,p_request,'invoice',jsonb_build_object('movement',p_movement,'supplier',s,'invoice',inv,'line',l,'date',p_invoice_date,'qty',p_confirmed_stock_qty,'native_unit',p_native_unit,'native_qty',p_native_qty,'net',p_net,'update',p_update_rate));
 if b.replay then return jsonb_build_object('batch_id',b.batch_id,'replayed',true); end if;
 select * into m from hbz_warehouse.movements where id=p_movement and kind in ('receipt','direct') for update;
 if not found or m.supplier<>s or m.quantity is distinct from p_confirmed_stock_qty then raise exception using errcode='22023',message='Delivery and invoice mismatch; manual review required'; end if;
 -- Native quantity must reconcile to the confirmed physical receipt. Unknown factors stay a review case.
 select * into item_row from hbz_warehouse.items where id=m.item_id;
 if p_native_unit=m.stock_unit then expected_native:=m.quantity;
 elsif p_native_unit=m.charge_unit then expected_native:=m.charge_quantity;
 elsif p_native_unit='lfm' and item_row.length_m is not null and m.stock_unit='piece' then expected_native:=m.quantity*item_row.length_m;
 elsif p_native_unit='piece' and m.stock_unit='pack' and item_row.pack_size is not null then expected_native:=m.quantity*item_row.pack_size;
 end if;
 if expected_native is null or (p_native_qty<>expected_native and not (p_native_unit='m3' and p_native_qty=round(expected_native,3))) then
   raise exception using errcode='22023',message='Native invoice quantity cannot be reconciled; manual review required';
 end if;
 rate:=p_net/m.charge_quantity;
 insert into hbz_warehouse.invoice_matches(batch_id,movement_id,supplier,invoice_ref,invoice_line,invoice_date,invoice_quantity,native_invoice_unit,native_invoice_quantity,net_amount,normalized_rate,update_future_rate,actor_id)
 values(b.batch_id,m.id,s,inv,l,p_invoice_date,p_confirmed_stock_qty,btrim(p_native_unit),p_native_qty,p_net,rate,coalesce(p_update_rate,false),a);
 if p_update_rate then update hbz_warehouse.items set current_rate=rate,rate_source=s||':'||inv||':'||l,rate_updated_at=now() where id=m.item_id; end if;
 return jsonb_build_object('batch_id',b.batch_id,'replayed',false);
end $$;

create function hbz_warehouse.opening(p_request uuid,p_item uuid,p_qty numeric) returns jsonb
language plpgsql security definer set search_path='' as $$
declare a text:=hbz_warehouse.require_actor(true); b record; i hbz_warehouse.items%rowtype;
begin
 select * into b from hbz_warehouse.start_batch(a,p_request,'opening',jsonb_build_object('item',p_item,'qty',p_qty));
 if b.replay then return jsonb_build_object('batch_id',b.batch_id,'replayed',true); end if;
 select * into i from hbz_warehouse.items where id=p_item and active for update;
 if not found then raise exception using errcode='22023',message='Article unavailable'; end if;
 if p_qty is null then raise exception using errcode='22023',message='Opening quantity required'; end if;
 if p_qty<>0 then perform hbz_warehouse.assert_qty(p_qty,i.quantity_step); end if;
 if exists(select 1 from hbz_warehouse.movements where item_id=i.id) or i.stock<>0 or i.opening_confirmed_at is not null then raise exception using errcode='23514',message='Opening balance must precede all movements'; end if;
 update hbz_warehouse.items set stock=p_qty,opening_confirmed_at=now() where id=i.id;
 if p_qty>0 then insert into hbz_warehouse.movements(batch_id,item_id,actor_id,kind,item_sku,item_name,quantity,stock_unit,stock_delta,stock_after,charge_unit,charge_factor,charge_quantity,charge_rate)
 values(b.batch_id,i.id,a,'opening',i.sku,i.name,p_qty,i.stock_unit,p_qty,p_qty,i.charge_unit,i.charge_factor,p_qty*i.charge_factor,i.current_rate); end if;
 return jsonb_build_object('batch_id',b.batch_id,'replayed',false);
end $$;

create function hbz_warehouse.history(p_limit int default 100) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare a text:=hbz_warehouse.require_actor(false); own boolean:=hbz_warehouse.is_owner();
begin
 return coalesce((select jsonb_agg(x.row_data order by x.created_at desc,x.id desc) from
 (select m.id,m.created_at,case when own then to_jsonb(m) else jsonb_build_object('id',m.id,'batch_id',m.batch_id,'item_id',m.item_id,'item_name',m.item_name,'kind',m.kind,'quantity',m.quantity,'stock_unit',m.stock_unit,'center_id',m.center_id,'center_label',m.center_label,'remaining',m.remaining,'created_at',m.created_at) end row_data
 from hbz_warehouse.movements m where own or (m.actor_id=a and m.kind in('issue','return')) order by m.created_at desc,m.id desc limit greatest(1,least(coalesce(p_limit,100),500))) x),'[]'::jsonb);
end $$;
create function hbz_warehouse.costs(p_from date default null,p_to date default null) returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
 perform hbz_warehouse.require_actor(true);
 return coalesce((select jsonb_agg(to_jsonb(q) order by q.center_label) from
 (select m.center_id,max(m.center_label) center_label,
   sum(case when m.kind='direct' then coalesce(v.net_amount,0)
            when m.kind='issue' then coalesce(m.charge_quantity*m.charge_rate,0)
            when m.kind='return' then -coalesce(m.charge_quantity*m.charge_rate,0) else 0 end) material_net_known,
   count(*) filter(where (m.kind='direct' and v.id is null) or (m.kind in('issue','return') and m.charge_rate is null)) pending_price_lines
 from hbz_warehouse.movements m left join hbz_warehouse.invoice_matches v on v.movement_id=m.id
 where m.center_id is not null and (p_from is null or coalesce(m.delivery_date,(m.created_at at time zone 'Europe/Vienna')::date)>=p_from) and (p_to is null or coalesce(m.delivery_date,(m.created_at at time zone 'Europe/Vienna')::date)<=p_to) group by m.center_id) q),'[]'::jsonb);
end $$;
create function hbz_warehouse.pending_deliveries() returns jsonb language plpgsql stable security definer set search_path='' as $$
begin perform hbz_warehouse.require_actor(true);
 return coalesce((select jsonb_agg(to_jsonb(m) order by created_at desc) from hbz_warehouse.movements m where m.kind in ('receipt','direct') and not exists(select 1 from hbz_warehouse.invoice_matches v where v.movement_id=m.id)),'[]'::jsonb);
end $$;

create function hbz_warehouse.create_item(p_data jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare item_id uuid; rate numeric:=(p_data->>'current_rate')::numeric; src text:=nullif(btrim(p_data->>'rate_source'),''); sku text:=upper(btrim(p_data->>'sku')); factor numeric:=(p_data->>'charge_factor')::numeric; step numeric:=(p_data->>'quantity_step')::numeric;
begin
 perform hbz_warehouse.require_actor(true);
 if sku is null or sku='' or factor is null or factor::text in ('NaN','Infinity','-Infinity') or factor<=0 or step is null or step::text in ('NaN','Infinity','-Infinity') or step<=0 or (rate is not null and (rate::text in ('NaN','Infinity','-Infinity') or src is null or rate<0)) then raise exception using errcode='22023',message='Valid article units and a source for any price required'; end if;
 insert into hbz_warehouse.items(sku,name,category,dimensions,stock_unit,charge_unit,charge_factor,quantity_step,pack_size,length_m,minimum_stock,price_basis,current_rate,rate_source,rate_updated_at)
 values(sku,btrim(p_data->>'name'),btrim(p_data->>'category'),nullif(btrim(p_data->>'dimensions'),''),p_data->>'stock_unit',p_data->>'charge_unit',factor,step,(p_data->>'pack_size')::numeric,(p_data->>'length_m')::numeric,coalesce((p_data->>'minimum_stock')::numeric,0),coalesce((p_data->>'price_basis')::numeric,1),rate,src,case when rate is not null then now() end) returning id into item_id;
 return jsonb_build_object('id',item_id);
end $$;

-- RPC wrappers are invoker functions; privileged implementations live outside exposed public schema.
create function public.hbz_wh_create_item(p_data jsonb) returns jsonb language sql security invoker set search_path='' as $$select hbz_warehouse.create_item(p_data)$$;
create function public.hbz_wh_catalog() returns jsonb language sql stable security invoker set search_path='' as $$select hbz_warehouse.catalog()$$;
create function public.hbz_wh_owner_catalog() returns jsonb language sql stable security invoker set search_path='' as $$select hbz_warehouse.owner_catalog()$$;
create function public.hbz_wh_centers() returns jsonb language sql stable security invoker set search_path='' as $$select hbz_warehouse.centers()$$;
create function public.hbz_wh_is_owner() returns boolean language sql stable security invoker set search_path='' as $$select hbz_warehouse.is_owner()$$;
create function public.hbz_wh_issue(p_request uuid,p_center text,p_lines jsonb) returns jsonb language sql security invoker set search_path='' as $$select hbz_warehouse.issue(p_request,p_center,p_lines)$$;
create function public.hbz_wh_return(p_request uuid,p_lines jsonb) returns jsonb language sql security invoker set search_path='' as $$select hbz_warehouse.return_items(p_request,p_lines)$$;
create function public.hbz_wh_receive(p_request uuid,p_supplier text,p_delivery text,p_line text,p_delivery_date date,p_item uuid,p_qty numeric,p_direct_center text default null) returns jsonb language sql security invoker set search_path='' as $$select hbz_warehouse.receive(p_request,p_supplier,p_delivery,p_line,p_delivery_date,p_item,p_qty,p_direct_center)$$;
create function public.hbz_wh_match_invoice(p_request uuid,p_movement uuid,p_supplier text,p_invoice text,p_line text,p_invoice_date date,p_confirmed_stock_qty numeric,p_native_unit text,p_native_qty numeric,p_net numeric,p_update_rate boolean default false) returns jsonb language sql security invoker set search_path='' as $$select hbz_warehouse.match_invoice(p_request,p_movement,p_supplier,p_invoice,p_line,p_invoice_date,p_confirmed_stock_qty,p_native_unit,p_native_qty,p_net,p_update_rate)$$;
create function public.hbz_wh_opening(p_request uuid,p_item uuid,p_qty numeric) returns jsonb language sql security invoker set search_path='' as $$select hbz_warehouse.opening(p_request,p_item,p_qty)$$;
create function public.hbz_wh_history(p_limit int default 100) returns jsonb language sql stable security invoker set search_path='' as $$select hbz_warehouse.history(p_limit)$$;
create function public.hbz_wh_costs(p_from date default null,p_to date default null) returns jsonb language sql stable security invoker set search_path='' as $$select hbz_warehouse.costs(p_from,p_to)$$;
create function public.hbz_wh_pending_deliveries() returns jsonb language sql stable security invoker set search_path='' as $$select hbz_warehouse.pending_deliveries()$$;

revoke all on all functions in schema hbz_warehouse from public,anon,authenticated;
grant execute on function hbz_warehouse.catalog(),hbz_warehouse.owner_catalog(),hbz_warehouse.centers(),hbz_warehouse.is_owner(),hbz_warehouse.history(int),hbz_warehouse.costs(date,date),hbz_warehouse.pending_deliveries() to authenticated;
do $$declare f record; begin
 for f in select p.oid::regprocedure sig,p.proname from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname like 'hbz_wh_%' loop
  execute format('revoke all on function %s from public,anon,authenticated',f.sig);
  if f.proname in ('hbz_wh_catalog','hbz_wh_owner_catalog','hbz_wh_centers','hbz_wh_is_owner','hbz_wh_history','hbz_wh_costs','hbz_wh_pending_deliveries') then execute format('grant execute on function %s to authenticated',f.sig); end if;
 end loop;
end$$;
commit;
