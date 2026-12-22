-- Allow Product and SKU registration without creating physical stock.
-- Master-only items create no receipt, inventory unit, or ledger movement.
create or replace function private.save_stock_input(p_payload jsonb)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
 v_user_id uuid := auth.uid();
 v_received_at timestamptz;
 v_receipt_id uuid;
 v_product_id uuid;
 v_variant_id uuid;
 v_product jsonb;
 v_variant jsonb;
 v_item jsonb;
 v_unit jsonb;
 v_units integer := 0;
 v_master_items integer := 0;
 v_name text; v_brand text; v_category text; v_condition text;
 v_network text; v_ram text; v_rom text; v_color text; v_warranty text;
 v_identifier text; v_identifier_type text; v_unit_cost numeric;
 v_source_type text; v_source_name text; v_receipt_number text;
begin
 if v_user_id is null then raise exception 'Authentication required'; end if;
 if jsonb_typeof(p_payload)<>'object' then raise exception 'Payload penerimaan tidak valid'; end if;
 v_source_type:=p_payload->>'source_type';
 v_source_name:=upper(trim(coalesce(p_payload->>'source_name','')));
 v_receipt_number:=trim(coalesce(p_payload->>'receipt_number',''));
 v_received_at:=(p_payload->>'received_at')::timestamptz;
 if v_source_type not in ('SUPPLIER','CUSTOMER_BUYBACK','OTHER') then raise exception 'Jenis sumber barang tidak valid'; end if;
 if length(v_receipt_number) not between 1 and 40 then raise exception 'Nomor penerimaan tidak valid'; end if;
 if jsonb_typeof(p_payload->'items')<>'array' or jsonb_array_length(p_payload->'items')=0 then raise exception 'Minimal satu item Product wajib diisi'; end if;
 for v_item in select value from jsonb_array_elements(p_payload->'items') loop
  if jsonb_typeof(v_item->'units')<>'array' then raise exception 'Data unit tidak valid'; end if;
  if jsonb_array_length(v_item->'units')=0 and not coalesce((v_item->>'create_product')::boolean,false) and not coalesce((v_item->>'create_variant')::boolean,false) then raise exception 'Tanpa unit fisik, item harus mendaftarkan Product atau SKU baru'; end if;
  if coalesce((v_item->>'create_product')::boolean,false) then
   v_product:=v_item->'product'; v_name:=upper(trim(coalesce(v_product->>'name',''))); v_brand:=upper(trim(coalesce(v_product->>'brand',''))); v_category:=trim(coalesce(v_product->>'category','')); v_condition:=v_product->>'condition';
   if length(v_name) not between 2 and 160 or length(v_brand) not between 1 and 100 or length(v_category) not between 1 and 100 or v_condition not in ('NEW','SECOND') then raise exception 'Identitas Product baru tidak lengkap atau tidak valid'; end if;
   insert into public.products(name,brand,category,condition,created_by) values(v_name,v_brand,v_category,v_condition,v_user_id) on conflict (lower(name),lower(brand),condition) do nothing;
   select id,category into v_product_id,v_category from public.products where lower(name)=lower(v_name) and lower(brand)=lower(v_brand) and condition=v_condition limit 1;
   if v_product_id is null then raise exception 'Product gagal dibuat'; end if;
   if v_category is distinct from trim(v_product->>'category') then raise exception 'Product sudah terdaftar dengan kategori berbeda'; end if;
  else
   v_product_id:=nullif(v_item->>'product_id','')::uuid; if v_product_id is null or not exists(select 1 from public.products where id=v_product_id) then raise exception 'Product terdaftar tidak ditemukan'; end if;
  end if;
  if coalesce((v_item->>'create_variant')::boolean,false) then
   v_variant:=v_item->'variant'; v_network:=nullif(trim(coalesce(v_variant->>'network','')),''); v_ram:=nullif(upper(trim(coalesce(v_variant->>'ram',''))),''); v_rom:=nullif(upper(trim(coalesce(v_variant->>'rom',''))),''); v_color:=nullif(upper(trim(coalesce(v_variant->>'color',''))),''); v_warranty:=nullif(trim(coalesce(v_variant->>'warranty_type','')),'');
   if v_ram is null and v_rom is null and v_color is null then raise exception 'Spesifikasi SKU wajib diisi'; end if;
   perform pg_advisory_xact_lock(hashtextextended(v_product_id::text||'|'||coalesce(v_network,'')||'|'||coalesce(v_ram,'')||'|'||coalesce(v_rom,'')||'|'||coalesce(v_color,'')||'|'||coalesce(v_warranty,''),0));
   select id into v_variant_id from public.product_variants where product_id=v_product_id and network is not distinct from v_network and ram is not distinct from v_ram and rom is not distinct from v_rom and color is not distinct from v_color and warranty_type is not distinct from v_warranty limit 1;
   if v_variant_id is null then insert into public.product_variants(product_id,network,ram,rom,color,warranty_type,created_by) values(v_product_id,v_network,v_ram,v_rom,v_color,v_warranty,v_user_id) returning id into v_variant_id; end if;
  else
   v_variant_id:=nullif(v_item->>'variant_id','')::uuid; if v_variant_id is null or not exists(select 1 from public.product_variants where id=v_variant_id and product_id=v_product_id) then raise exception 'SKU tidak ditemukan atau tidak sesuai dengan Product'; end if;
  end if;
  if jsonb_array_length(v_item->'units')=0 then v_master_items:=v_master_items+1; continue; end if;
  if length(v_source_name) not between 1 and 160 then raise exception 'Nama sumber barang wajib diisi untuk penerimaan unit fisik'; end if;
  if v_receipt_id is null then insert into public.stock_receipts(receipt_number,source_type,source_name,received_at,created_by) values(v_receipt_number,v_source_type,v_source_name,v_received_at,v_user_id) returning id into v_receipt_id; end if;
  for v_unit in select value from jsonb_array_elements(v_item->'units') loop
   v_identifier_type:=v_unit->>'identifier_type'; v_identifier:=upper(trim(coalesce(v_unit->>'identifier',''))); v_unit_cost:=(v_unit->>'unit_cost')::numeric;
   if v_identifier_type not in ('IMEI','SN') then raise exception 'Jenis identitas unit harus IMEI atau SN'; end if;
   if length(v_identifier) not between 3 and 100 then raise exception 'IMEI/SN harus berisi 3 sampai 100 karakter'; end if;
   if v_unit_cost is null or v_unit_cost<0 then raise exception 'Harga modal unit tidak valid'; end if;
   insert into public.stock_receipt_items(receipt_id,product_id,variant_id,identifier_type,identifier,unit_cost) values(v_receipt_id,v_product_id,v_variant_id,v_identifier_type,v_identifier,v_unit_cost);
   insert into public.inventory_units(product_id,variant_id,identifier_type,identifier,acquisition_cost,source_receipt_id,received_at) values(v_product_id,v_variant_id,v_identifier_type,v_identifier,v_unit_cost,v_receipt_id,v_received_at);
   insert into public.stock_ledger(inventory_unit_id,product_id,variant_id,movement_type,direction,quantity,unit_cost,source_type,source_id,occurred_at,created_by) select id,v_product_id,v_variant_id,'STOCK_INPUT',1,1,v_unit_cost,'STOCK_RECEIPT',v_receipt_id,v_received_at,v_user_id from public.inventory_units where source_receipt_id=v_receipt_id and upper(identifier)=v_identifier;
   v_units:=v_units+1;
  end loop;
 end loop;
 return jsonb_build_object('receipt_id',v_receipt_id,'receipt_number',case when v_receipt_id is null then null else v_receipt_number end,'units_saved',v_units,'master_items_saved',v_master_items,'status',case when v_units=0 then 'MASTER_SAVED' else 'SAVED' end);
end;
$$;
revoke all on function private.save_stock_input(jsonb) from public,anon,authenticated;
grant usage on schema private to authenticated;
grant execute on function private.save_stock_input(jsonb) to authenticated;
create or replace function public.save_stock_input(p_payload jsonb) returns jsonb language sql security invoker set search_path = '' as $$ select private.save_stock_input(p_payload); $$;
revoke all on function public.save_stock_input(jsonb) from public,anon;
grant execute on function public.save_stock_input(jsonb) to authenticated;