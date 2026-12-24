alter table public.sales_tradeins add column if not exists payout_account text null;
alter table public.sales_tradeins drop constraint if exists sales_tradeins_payout_account_check;
alter table public.sales_tradeins add constraint sales_tradeins_payout_account_check check (payout_account is null or payout_account in ('1000','1010'));
alter table public.sales_payment_lines drop constraint if exists sales_payment_lines_method_check;
alter table public.sales_payment_lines add constraint sales_payment_lines_method_check check (method in ('CASH','TRANSFER'));

CREATE OR REPLACE FUNCTION private.create_sales_transaction(p_payload jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
 v_user_id uuid:=auth.uid(); v_customer text; v_note text; v_item jsonb; v_payment jsonb; v_trade jsonb:=p_payload->'trade_in';
 v_unit record; v_unit_id uuid; v_sale_price numeric(14,2); v_total numeric(14,2):=0; v_cost_total numeric(14,2):=0;
 v_payment_total numeric(14,2):=0; v_trade_value numeric(14,2):=0; v_due numeric(14,2):=0; v_payout numeric(14,2):=0; v_payout_account text;
 v_transaction_id uuid; v_transaction_number text; v_item_count integer:=0; v_method text; v_amount numeric(14,2); v_variant_label text;
 v_product_id uuid; v_variant_id uuid; v_receipt_id uuid; v_receipt_number text; v_product_name text; v_brand text; v_category text; v_condition text;
 v_network text; v_ram text; v_rom text; v_color text; v_warranty text; v_identifier_type text; v_identifier text;
begin
 if v_user_id is null then raise exception 'Authentication required'; end if;
 if not exists(select 1 from public.user_profiles up where up.user_id=v_user_id and up.is_active=true) then raise exception 'Akun tidak aktif atau profil pengguna tidak ditemukan'; end if;
 if jsonb_typeof(p_payload) is distinct from 'object' then raise exception 'Payload transaksi tidak valid'; end if;
 v_customer:=nullif(trim(coalesce(p_payload->>'customer_name','')),''); v_note:=nullif(trim(coalesce(p_payload->>'note','')),'');
 if jsonb_typeof(p_payload->'items') is distinct from 'array' or jsonb_array_length(p_payload->'items')=0 then raise exception 'Pilih minimal satu unit untuk dijual'; end if;
 if jsonb_typeof(p_payload->'payments') is distinct from 'array' then raise exception 'Daftar pembayaran tidak valid'; end if;
 if exists(select 1 from jsonb_array_elements(p_payload->'items') x group by x->>'unit_id' having count(*)>1) then raise exception 'Unit yang sama tidak boleh dipilih lebih dari sekali'; end if;
 if exists(select 1 from jsonb_array_elements(p_payload->'payments') x group by upper(trim(coalesce(x->>'method',''))) having count(*)>1) then raise exception 'Metode pembayaran yang sama hanya boleh dicantumkan satu kali'; end if;
 for v_item in select value from jsonb_array_elements(p_payload->'items') loop
  begin v_unit_id:=nullif(v_item->>'unit_id','')::uuid; v_sale_price:=nullif(v_item->>'sale_price','')::numeric; exception when others then raise exception 'Unit atau harga jual tidak valid'; end;
  if v_unit_id is null or v_sale_price is null or v_sale_price<=0 then raise exception 'Unit dan harga jual wajib valid'; end if;
  select iu.id,iu.product_id,iu.variant_id,iu.identifier_type,iu.identifier,iu.acquisition_cost,iu.status,iu.is_present into v_unit from public.inventory_units iu where iu.id=v_unit_id for update;
  if not found then raise exception 'Unit tidak ditemukan: %',v_unit_id; end if;
  if v_unit.status<>'AVAILABLE' then raise exception 'Unit % tidak lagi tersedia',v_unit.identifier; end if;
  if v_unit.is_present is not true then raise exception 'Unit % tidak ditemukan secara fisik dan tidak dapat dijual',v_unit.identifier; end if;
  v_total:=v_total+v_sale_price; v_cost_total:=v_cost_total+v_unit.acquisition_cost; v_item_count:=v_item_count+1;
 end loop;
 if v_trade is not null and v_trade<>'null'::jsonb then
  begin
   v_product_name:=upper(trim(coalesce(v_trade->'product'->>'name',''))); v_brand:=upper(trim(coalesce(v_trade->'product'->>'brand','')));
   v_category:=trim(coalesce(v_trade->'product'->>'category','')); v_condition:=upper(trim(coalesce(v_trade->'product'->>'condition','')));
   v_network:=nullif(trim(coalesce(v_trade->'variant'->>'network','')),''); v_ram:=nullif(upper(trim(coalesce(v_trade->'variant'->>'ram',''))),'');
   v_rom:=nullif(upper(trim(coalesce(v_trade->'variant'->>'rom',''))),''); v_color:=nullif(upper(trim(coalesce(v_trade->'variant'->>'color',''))),'');
   v_warranty:=nullif(trim(coalesce(v_trade->'variant'->>'warranty_type','')),''); v_identifier_type:=upper(trim(coalesce(v_trade->>'identifier_type','')));
   v_identifier:=upper(trim(coalesce(v_trade->>'identifier',''))); v_trade_value:=nullif(v_trade->>'valuation','')::numeric; v_payout_account:=upper(trim(coalesce(v_trade->>'payout_account','1000')));
  exception when others then raise exception 'Data trade-in tidak valid'; end;
  if length(v_product_name) not between 2 and 160 or length(v_brand) not between 1 and 100 or length(v_category) not between 1 and 100 or v_condition not in ('NEW','SECOND') then raise exception 'Identitas Product trade-in tidak lengkap'; end if;
  if v_ram is null and v_rom is null and v_color is null then raise exception 'Spesifikasi Variant trade-in wajib diisi'; end if;
  if v_identifier_type not in ('IMEI','SN') or v_trade_value is null or v_trade_value<=0 then raise exception 'Identitas dan nilai trade-in wajib valid'; end if;
  if v_identifier_type='IMEI' and v_identifier !~ '^[0-9]{15}$' then raise exception 'IMEI trade-in harus tepat 15 digit'; end if;
  if v_identifier_type='SN' and length(v_identifier) not between 3 and 100 then raise exception 'Serial Number trade-in harus 3 sampai 100 karakter'; end if;
  if v_payout_account not in ('1000','1010') then raise exception 'Sumber pembayaran selisih trade-in tidak valid'; end if;
  perform pg_advisory_xact_lock(hashtextextended('tradein-identifier|'||v_identifier_type||'|'||v_identifier,0));
  if exists(select 1 from public.inventory_units iu where iu.identifier_type=v_identifier_type and upper(iu.identifier)=v_identifier) then raise exception 'IMEI/SN trade-in sudah terdaftar pada inventory'; end if;
  perform pg_advisory_xact_lock(hashtextextended('product|'||lower(v_product_name)||'|'||lower(v_brand)||'|'||v_condition,0));
  select p.id,p.category into v_product_id,v_category from public.products p where lower(trim(p.name))=lower(v_product_name) and lower(trim(p.brand))=lower(v_brand) and upper(p.condition)=v_condition order by p.created_at limit 1 for update;
  if v_product_id is null then insert into public.products(name,brand,category,condition,created_by) values(v_product_name,v_brand,v_category,v_condition,v_user_id) returning id into v_product_id; end if;
  perform pg_advisory_xact_lock(hashtextextended(v_product_id::text||'|'||coalesce(v_network,'')||'|'||coalesce(v_ram,'')||'|'||coalesce(v_rom,'')||'|'||coalesce(v_color,'')||'|'||coalesce(v_warranty,''),0));
  select pv.id into v_variant_id from public.product_variants pv where pv.product_id=v_product_id and pv.network is not distinct from v_network and pv.ram is not distinct from v_ram and pv.rom is not distinct from v_rom and pv.color is not distinct from v_color and pv.warranty_type is not distinct from v_warranty limit 1 for update;
  if v_variant_id is null then insert into public.product_variants(product_id,network,ram,rom,color,warranty_type,created_by) values(v_product_id,v_network,v_ram,v_rom,v_color,v_warranty,v_user_id) returning id into v_variant_id; end if;
 end if;
 v_due:=greatest(v_total-v_trade_value,0); v_payout:=greatest(v_trade_value-v_total,0);
 for v_payment in select value from jsonb_array_elements(p_payload->'payments') loop
  v_method:=upper(trim(coalesce(v_payment->>'method','')));
  begin v_amount:=nullif(v_payment->>'amount','')::numeric; exception when others then raise exception 'Nominal pembayaran tidak valid'; end;
  if v_method not in ('CASH','TRANSFER') or v_amount is null or v_amount<=0 then raise exception 'Rincian metode pembayaran tidak valid'; end if;
  v_payment_total:=v_payment_total+v_amount;
 end loop;
 if v_payment_total<>v_due then raise exception 'Total pembayaran (%) harus sama dengan sisa tagihan setelah trade-in (%)',v_payment_total,v_due; end if;
 v_transaction_number:='SAL-'||to_char(now(),'YYYYMMDD')||'-'||lpad(nextval('public.sales_transaction_number_seq')::text,6,'0');
 insert into public.sales_transactions(transaction_number,customer_name,total_amount,total_cost,gross_profit,note,created_by) values(v_transaction_number,v_customer,v_total,v_cost_total,v_total-v_cost_total,v_note,v_user_id) returning id into v_transaction_id;
 for v_item in select value from jsonb_array_elements(p_payload->'items') loop
  v_unit_id:=(v_item->>'unit_id')::uuid; v_sale_price:=(v_item->>'sale_price')::numeric;
  select iu.id,iu.product_id,iu.variant_id,iu.identifier_type,iu.identifier,iu.acquisition_cost,p.name as product_name,p.brand,pv.sku,pv.network,pv.ram,pv.rom,pv.color,pv.warranty_type into v_unit
  from public.inventory_units iu join public.products p on p.id=iu.product_id join public.product_variants pv on pv.id=iu.variant_id where iu.id=v_unit_id;
  v_variant_label:=concat_ws(' / ',v_unit.network,v_unit.ram,v_unit.rom,v_unit.color,v_unit.warranty_type);
  insert into public.sales_transaction_items(transaction_id,inventory_unit_id,product_id,variant_id,product_name,brand,sku,variant_label,identifier_type,identifier,unit_cost,sale_price,gross_profit)
  values(v_transaction_id,v_unit.id,v_unit.product_id,v_unit.variant_id,v_unit.product_name,v_unit.brand,v_unit.sku,nullif(v_variant_label,''),v_unit.identifier_type,v_unit.identifier,v_unit.acquisition_cost,v_sale_price,v_sale_price-v_unit.acquisition_cost);
  update public.inventory_units set status='SOLD' where id=v_unit.id and status='AVAILABLE' and is_present=true;
  if not found then raise exception 'Stok unit % berubah atau tidak hadir saat validasi transaksi',v_unit.identifier; end if;
  insert into public.stock_ledger(inventory_unit_id,product_id,variant_id,movement_type,direction,quantity,unit_cost,source_type,source_id,occurred_at,created_by)
  values(v_unit.id,v_unit.product_id,v_unit.variant_id,'SALE',-1,1,v_unit.acquisition_cost,'SALES_TRANSACTION',v_transaction_id,now(),v_user_id);
 end loop;
 if v_trade is not null and v_trade<>'null'::jsonb then
  v_receipt_number:='TRI-'||to_char(now(),'YYYYMMDD')||'-'||upper(substr(replace(gen_random_uuid()::text,'-',''),1,8));
  insert into public.stock_receipts(receipt_number,source_type,source_name,received_at,notes,created_by) values(v_receipt_number,'CUSTOMER_BUYBACK',coalesce(v_customer,'CUSTOMER TRADE-IN'),now(),'Trade-in dari transaksi '||v_transaction_number,v_user_id) returning id into v_receipt_id;
  insert into public.stock_receipt_items(receipt_id,product_id,variant_id,identifier_type,identifier,unit_cost) values(v_receipt_id,v_product_id,v_variant_id,v_identifier_type,v_identifier,v_trade_value);
  insert into public.inventory_units(product_id,variant_id,identifier_type,identifier,acquisition_cost,status,source_receipt_id,received_at,is_present)
  values(v_product_id,v_variant_id,v_identifier_type,v_identifier,v_trade_value,'AVAILABLE',v_receipt_id,now(),true) returning id into v_unit_id;
  insert into public.stock_ledger(inventory_unit_id,product_id,variant_id,movement_type,direction,quantity,unit_cost,source_type,source_id,occurred_at,created_by)
  values(v_unit_id,v_product_id,v_variant_id,'TRADE_IN',1,1,v_trade_value,'SALES_TRANSACTION',v_transaction_id,now(),v_user_id);
  insert into public.sales_tradeins(transaction_id,inventory_unit_id,trade_in_value,payout_account,created_by) values(v_transaction_id,v_unit_id,v_trade_value,case when v_payout>0 then v_payout_account else null end,v_user_id);
 end if;
 for v_payment in select value from jsonb_array_elements(p_payload->'payments') loop
  insert into public.sales_payment_lines(transaction_id,method,amount) values(v_transaction_id,upper(trim(v_payment->>'method')),(v_payment->>'amount')::numeric);
 end loop;
 return jsonb_build_object('transaction_id',v_transaction_id,'transaction_number',v_transaction_number,'item_count',v_item_count,'total_amount',v_total,'trade_in_value',v_trade_value,'amount_due',v_due,'payout_amount',v_payout,'payout_account',case when v_payout>0 then v_payout_account else null end,'total_cost',v_cost_total,'gross_profit',v_total-v_cost_total,'status','COMPLETED');
end;
$function$
;

CREATE OR REPLACE FUNCTION private.create_sales_accounting_journal()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
 v_tx public.sales_transactions%rowtype;
 v_paid numeric(16,2);
 v_trade_value numeric(16,2);
 v_payout numeric(16,2);
 v_payout_account text;
 v_cash_num text;
 v_journal uuid;
 v_num text;
 v_payment record;
begin
 select * into v_tx from public.sales_transactions where id=new.transaction_id;
 if not found then raise exception 'Transaksi penjualan tidak ditemukan'; end if;
 select coalesce(sum(amount),0) into v_paid from public.sales_payment_lines where transaction_id=new.transaction_id;
 select coalesce(sum(trade_in_value),0) into v_trade_value from public.sales_tradeins where transaction_id=new.transaction_id;
 select max(payout_account) into v_payout_account from public.sales_tradeins where transaction_id=new.transaction_id;
 v_payout:=greatest(v_trade_value-v_tx.total_amount,0);
 if v_paid+least(v_trade_value,v_tx.total_amount)<>v_tx.total_amount then return new; end if;
 if exists(select 1 from public.accounting_journals where source_type='SALES' and source_id=new.transaction_id) then return new; end if;
 v_num:='JRN-'||to_char((v_tx.created_at at time zone 'Asia/Jakarta')::date,'YYYYMMDD')||'-'||lpad(nextval('public.accounting_journal_number_seq')::text,6,'0');
 insert into public.accounting_journals(journal_number,journal_date,description,source_type,source_id,created_by)
 values(v_num,(v_tx.created_at at time zone 'Asia/Jakarta')::date,'Penjualan '||v_tx.transaction_number,'SALES',v_tx.id,v_tx.created_by)
 returning id into v_journal;
 for v_payment in select method,sum(amount) amount from public.sales_payment_lines where transaction_id=new.transaction_id group by method loop
  insert into public.accounting_journal_lines(journal_id,account_code,debit,credit,memo)
  values(v_journal,case v_payment.method when 'TRANSFER' then '1010' else '1000' end,v_payment.amount,0,'Penerimaan metode '||v_payment.method);
 end loop;
 if v_trade_value>0 then
  insert into public.accounting_journal_lines(journal_id,account_code,debit,credit,memo)
  values(v_journal,'1100',v_trade_value,0,'Persediaan masuk dari trade-in');
 end if;
 insert into public.accounting_journal_lines(journal_id,account_code,debit,credit,memo)
 values(v_journal,'4000',0,v_tx.total_amount,'Pendapatan penjualan');
 if v_tx.total_cost>0 then
  insert into public.accounting_journal_lines(journal_id,account_code,debit,credit,memo)
  values(v_journal,'5000',v_tx.total_cost,0,'Harga pokok penjualan'),
        (v_journal,'1100',0,v_tx.total_cost,'Pengurangan nilai persediaan');
 end if;
 if v_payout>0 then
  if v_payout_account not in ('1000','1010') then raise exception 'Sumber pembayaran selisih trade-in tidak valid'; end if;
  insert into public.accounting_journal_lines(journal_id,account_code,debit,credit,memo)
  values(v_journal,v_payout_account,0,v_payout,'Uang pengambilan unit trade-in');
  v_cash_num:='CF-'||to_char((v_tx.created_at at time zone 'Asia/Jakarta')::date,'YYYYMMDD')||'-'||lpad(nextval('public.sales_invoice_number_seq')::text,6,'0');
  insert into public.cash_flow_transactions(transaction_number,transaction_date,transaction_type,from_account,to_account,amount,description,evidence_url,receipt_id,journal_id,created_by)
  values(v_cash_num,(v_tx.created_at at time zone 'Asia/Jakarta')::date,'OUTFLOW',v_payout_account,null,v_payout,'Uang pengambilan unit trade-in · '||v_tx.transaction_number,null,null,v_journal,v_tx.created_by);
 end if;
 return new;
end;
$function$
;

CREATE OR REPLACE FUNCTION public.get_sales_daily_summary(p_start timestamp with time zone, p_end timestamp with time zone)
 RETURNS jsonb
 LANGUAGE sql
 SET search_path TO ''
AS $function$
  with tx as (
    select id,total_amount,total_cost,gross_profit
    from public.sales_transactions
    where p_start is not null and p_end is not null and p_start<p_end
      and created_at>=p_start and created_at<p_end
  ),
  payment as (
    select p.method,sum(p.amount) as amount
    from public.sales_payment_lines p join tx on tx.id=p.transaction_id
    group by p.method
  ),
  units as (
    select count(*)::bigint as total
    from public.sales_transaction_items i join tx on tx.id=i.transaction_id
  )
  select jsonb_build_object(
    'transaction_count',(select count(*) from tx),
    'unit_count',(select total from units),
    'revenue',(select coalesce(sum(total_amount),0) from tx),
    'cost',(select coalesce(sum(total_cost),0) from tx),
    'profit',(select coalesce(sum(gross_profit),0) from tx),
    'cash',coalesce((select amount from payment where method='CASH'),0),
    'transfer',coalesce((select amount from payment where method='TRANSFER'),0)
  );
$function$
;
