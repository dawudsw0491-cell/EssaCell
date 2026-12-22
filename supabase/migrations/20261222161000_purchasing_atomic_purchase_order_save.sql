create or replace function public.save_purchase_order(p_payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
 v_user_id uuid := auth.uid();
 v_po_id uuid;
 v_po_number text;
 v_supplier_id uuid;
 v_ordered_at date;
 v_due_date date;
 v_item jsonb;
 v_product_id uuid;
 v_variant_id uuid;
 v_qty integer;
 v_price numeric(18,2);
 v_count integer := 0;
 v_total numeric(18,2) := 0;
begin
 if v_user_id is null then raise exception 'Authentication required'; end if;
 if jsonb_typeof(p_payload) <> 'object' then raise exception 'Payload PO tidak valid'; end if;
 v_supplier_id := nullif(p_payload->>'supplier_id','')::uuid;
 v_ordered_at := coalesce(nullif(p_payload->>'ordered_at','')::date,current_date);
 v_due_date := nullif(p_payload->>'due_date','')::date;
 if not exists(select 1 from public.suppliers where id=v_supplier_id and is_active) then
  raise exception 'Supplier tidak ditemukan atau tidak aktif';
 end if;
 if v_due_date is not null and v_due_date < v_ordered_at then raise exception 'Jatuh tempo tidak boleh sebelum tanggal PO'; end if;
 if jsonb_typeof(p_payload->'items') <> 'array' or jsonb_array_length(p_payload->'items')=0 then
  raise exception 'PO harus memiliki minimal satu SKU';
 end if;
 v_po_number := 'PO-' || to_char(clock_timestamp(),'YYMMDD') || '-' || upper(substr(replace(gen_random_uuid()::text,'-',''),1,6));
 insert into public.purchase_orders(po_number,supplier_id,ordered_at,due_date,notes,created_by)
 values(v_po_number,v_supplier_id,v_ordered_at,v_due_date,nullif(trim(p_payload->>'notes'),''),v_user_id)
 returning id into v_po_id;
 for v_item in select value from jsonb_array_elements(p_payload->'items') loop
  v_product_id := nullif(v_item->>'product_id','')::uuid;
  v_variant_id := nullif(v_item->>'variant_id','')::uuid;
  v_qty := (v_item->>'quantity_ordered')::integer;
  v_price := (v_item->>'unit_price')::numeric(18,2);
  if v_qty is null or v_qty <= 0 or v_price is null or v_price < 0 then
   raise exception 'Qty dan harga satuan harus valid';
  end if;
  if not exists(select 1 from public.product_variants where id=v_variant_id and product_id=v_product_id) then
   raise exception 'SKU tidak sesuai dengan Product';
  end if;
  insert into public.purchase_order_items(purchase_order_id,product_id,variant_id,quantity_ordered,unit_price)
  values(v_po_id,v_product_id,v_variant_id,v_qty,v_price);
  v_count := v_count + 1;
  v_total := v_total + (v_qty * v_price);
 end loop;
 return jsonb_build_object('purchase_order_id',v_po_id,'po_number',v_po_number,'item_count',v_count,'total',v_total,'status','OPEN');
end;
$$;
revoke all on function public.save_purchase_order(jsonb) from public, anon;
grant execute on function public.save_purchase_order(jsonb) to authenticated;