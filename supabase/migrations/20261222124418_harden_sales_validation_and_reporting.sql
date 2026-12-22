-- Sales hardening: server-side payment uniqueness, active invoice creator, and accurate date-range summary.
create unique index if not exists sales_payment_lines_transaction_method_uidx
  on public.sales_payment_lines(transaction_id, method);

create or replace function private.create_sales_transaction(p_payload jsonb)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid(); v_customer text; v_note text; v_item jsonb; v_payment jsonb;
  v_unit record; v_unit_id uuid; v_sale_price numeric(14,2); v_total numeric(14,2):=0;
  v_cost_total numeric(14,2):=0; v_payment_total numeric(14,2):=0; v_transaction_id uuid;
  v_transaction_number text; v_item_count integer:=0; v_method text; v_amount numeric(14,2);
  v_variant_label text;
begin
  if v_user_id is null then raise exception 'Authentication required'; end if;
  if not exists(select 1 from public.user_profiles up where up.user_id=v_user_id and up.is_active=true) then
    raise exception 'Akun tidak aktif atau profil pengguna tidak ditemukan';
  end if;
  if jsonb_typeof(p_payload) is distinct from 'object' then raise exception 'Payload transaksi tidak valid'; end if;
  v_customer:=nullif(trim(coalesce(p_payload->>'customer_name','')),'');
  v_note:=nullif(trim(coalesce(p_payload->>'note','')),'');
  if jsonb_typeof(p_payload->'items') is distinct from 'array' then raise exception 'Daftar unit penjualan tidak valid'; end if;
  if jsonb_array_length(p_payload->'items')=0 then raise exception 'Pilih minimal satu unit untuk dijual'; end if;
  if jsonb_typeof(p_payload->'payments') is distinct from 'array' then raise exception 'Daftar pembayaran tidak valid'; end if;
  if jsonb_array_length(p_payload->'payments')=0 then raise exception 'Metode pembayaran wajib diisi'; end if;
  if exists(select 1 from jsonb_array_elements(p_payload->'items') x group by x->>'unit_id' having count(*)>1) then
    raise exception 'Unit yang sama tidak boleh dipilih lebih dari sekali';
  end if;
  if exists(select 1 from jsonb_array_elements(p_payload->'payments') x group by upper(trim(coalesce(x->>'method',''))) having count(*)>1) then
    raise exception 'Metode pembayaran yang sama hanya boleh dicantumkan satu kali';
  end if;
  for v_item in select value from jsonb_array_elements(p_payload->'items') loop
    begin
      v_unit_id:=nullif(v_item->>'unit_id','')::uuid;
      v_sale_price:=nullif(v_item->>'sale_price','')::numeric;
    exception when others then raise exception 'Unit atau harga jual tidak valid'; end;
    if v_unit_id is null or v_sale_price is null or v_sale_price<=0 then raise exception 'Unit dan harga jual wajib valid'; end if;
    select iu.id,iu.product_id,iu.variant_id,iu.identifier_type,iu.identifier,iu.acquisition_cost,iu.status
      into v_unit from public.inventory_units iu where iu.id=v_unit_id for update;
    if not found then raise exception 'Unit tidak ditemukan: %',v_unit_id; end if;
    if v_unit.status<>'AVAILABLE' then raise exception 'Unit % tidak lagi tersedia',v_unit.identifier; end if;
    v_total:=v_total+v_sale_price; v_cost_total:=v_cost_total+v_unit.acquisition_cost; v_item_count:=v_item_count+1;
  end loop;
  for v_payment in select value from jsonb_array_elements(p_payload->'payments') loop
    v_method:=upper(trim(coalesce(v_payment->>'method','')));
    begin v_amount:=nullif(v_payment->>'amount','')::numeric;
    exception when others then raise exception 'Nominal pembayaran tidak valid'; end;
    if v_method not in ('CASH','TRANSFER','PAYLATER') or v_amount is null or v_amount<=0 then
      raise exception 'Rincian metode pembayaran tidak valid';
    end if;
    v_payment_total:=v_payment_total+v_amount;
  end loop;
  if v_payment_total<>v_total then raise exception 'Total pembayaran (%) harus sama dengan total transaksi (%)',v_payment_total,v_total; end if;
  v_transaction_number:='SAL-'||to_char(now(),'YYYYMMDD')||'-'||lpad(nextval('public.sales_transaction_number_seq')::text,6,'0');
  insert into public.sales_transactions(transaction_number,customer_name,total_amount,total_cost,gross_profit,note,created_by)
    values(v_transaction_number,v_customer,v_total,v_cost_total,v_total-v_cost_total,v_note,v_user_id) returning id into v_transaction_id;
  for v_item in select value from jsonb_array_elements(p_payload->'items') loop
    v_unit_id:=(v_item->>'unit_id')::uuid; v_sale_price:=(v_item->>'sale_price')::numeric;
    select iu.id,iu.product_id,iu.variant_id,iu.identifier_type,iu.identifier,iu.acquisition_cost,
      p.name as product_name,p.brand,pv.sku,pv.network,pv.ram,pv.rom,pv.color,pv.warranty_type
      into v_unit from public.inventory_units iu
      join public.products p on p.id=iu.product_id
      join public.product_variants pv on pv.id=iu.variant_id where iu.id=v_unit_id;
    v_variant_label:=concat_ws(' / ',v_unit.network,v_unit.ram,v_unit.rom,v_unit.color,v_unit.warranty_type);
    insert into public.sales_transaction_items(transaction_id,inventory_unit_id,product_id,variant_id,product_name,brand,sku,variant_label,identifier_type,identifier,unit_cost,sale_price,gross_profit)
      values(v_transaction_id,v_unit.id,v_unit.product_id,v_unit.variant_id,v_unit.product_name,v_unit.brand,v_unit.sku,nullif(v_variant_label,''),v_unit.identifier_type,v_unit.identifier,v_unit.acquisition_cost,v_sale_price,v_sale_price-v_unit.acquisition_cost);
    update public.inventory_units set status='SOLD' where id=v_unit.id and status='AVAILABLE';
    if not found then raise exception 'Stok unit % berubah saat validasi transaksi',v_unit.identifier; end if;
    insert into public.stock_ledger(inventory_unit_id,product_id,variant_id,movement_type,direction,quantity,unit_cost,source_type,source_id,occurred_at,created_by)
      values(v_unit.id,v_unit.product_id,v_unit.variant_id,'SALE',-1,1,v_unit.acquisition_cost,'SALES_TRANSACTION',v_transaction_id,now(),v_user_id);
  end loop;
  for v_payment in select value from jsonb_array_elements(p_payload->'payments') loop
    insert into public.sales_payment_lines(transaction_id,method,amount) values(v_transaction_id,upper(trim(v_payment->>'method')),(v_payment->>'amount')::numeric);
  end loop;
  return jsonb_build_object('transaction_id',v_transaction_id,'transaction_number',v_transaction_number,'item_count',v_item_count,'total_amount',v_total,'total_cost',v_cost_total,'gross_profit',v_total-v_cost_total,'status','COMPLETED');
end;
$$;

create or replace function private.create_sales_invoice(p_transaction_id uuid)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare v_user_id uuid:=auth.uid(); v_invoice_id uuid; v_invoice_number text;
begin
  if v_user_id is null then raise exception 'Authentication required'; end if;
  if not exists(select 1 from public.user_profiles up where up.user_id=v_user_id and up.is_active=true) then
    raise exception 'Akun tidak aktif atau profil pengguna tidak ditemukan';
  end if;
  if p_transaction_id is null or not exists(select 1 from public.sales_transactions where id=p_transaction_id) then
    raise exception 'Transaksi tidak ditemukan';
  end if;
  v_invoice_number:='INV-'||to_char(now(),'YYYYMMDD')||'-'||lpad(nextval('public.sales_invoice_number_seq')::text,6,'0');
  insert into public.sales_invoices(invoice_number,transaction_id,created_by)
    values(v_invoice_number,p_transaction_id,v_user_id) on conflict(transaction_id) do nothing
    returning id,invoice_number into v_invoice_id,v_invoice_number;
  if v_invoice_id is null then
    select id,invoice_number into v_invoice_id,v_invoice_number from public.sales_invoices where transaction_id=p_transaction_id;
  end if;
  return jsonb_build_object('invoice_id',v_invoice_id,'invoice_number',v_invoice_number);
end;
$$;

create or replace function public.get_sales_daily_summary(p_start timestamptz,p_end timestamptz)
returns jsonb language sql security invoker set search_path = ''
as $$
  with tx as (
    select id,total_amount,total_cost,gross_profit from public.sales_transactions
    where created_at>=p_start and created_at<p_end
  ),
  payment as (
    select p.method,sum(p.amount) as amount from public.sales_payment_lines p
    join tx on tx.id=p.transaction_id group by p.method
  ),
  units as (
    select count(*)::bigint as total from public.sales_transaction_items i join tx on tx.id=i.transaction_id
  )
  select jsonb_build_object(
    'transaction_count',(select count(*) from tx),'unit_count',(select total from units),
    'revenue',(select coalesce(sum(total_amount),0) from tx),
    'cost',(select coalesce(sum(total_cost),0) from tx),
    'profit',(select coalesce(sum(gross_profit),0) from tx),
    'cash',(select coalesce(amount,0) from payment where method='CASH'),
    'transfer',(select coalesce(amount,0) from payment where method='TRANSFER'),
    'paylater',(select coalesce(amount,0) from payment where method='PAYLATER')
  );
$$;
revoke all on function public.get_sales_daily_summary(timestamptz,timestamptz) from public,anon;
grant execute on function public.get_sales_daily_summary(timestamptz,timestamptz) to authenticated;
