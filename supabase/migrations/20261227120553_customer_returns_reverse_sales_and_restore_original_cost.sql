-- Applied to Supabase as 20261227120553_customer_returns_reverse_sales_and_restore_original_cost
alter table public.accounting_journals drop constraint if exists accounting_journals_source_type_check;
alter table public.accounting_journals add constraint accounting_journals_source_type_check
check (source_type = any (array[
 'OPENING_CAPITAL','OWNER_CAPITAL','OWNER_TRANSFER','OPERATING_EXPENSE','SALES',
 'STOCK_OPNAME','STOCK_INPUT','INVESTOR_CAPITAL','CASH_FLOW','SUPPLIER_RETURN',
 'SUPPLIER_RETURN_REFUND','CUSTOMER_RETURN','CUSTOMER_RETURN_REFUND',
 'CUSTOMER_RETURN_REVERSAL','CUSTOMER_BUYBACK','UNIT_PURCHASE_PAYABLE_SETTLEMENT',
 'STOCK_ADJUSTMENT','STOCK_INPUT_CANCELLATION'
]::text[]));

create or replace function private.create_customer_return(
 p_inventory_unit_id uuid,p_customer_name text,p_refund_amount numeric,p_reason text,
 p_refund_received boolean,p_refund_account_code text default null,p_margin_subsidy numeric default 0
) returns jsonb language plpgsql security definer set search_path to ''
as $function$
declare
 v_user uuid:=auth.uid(); v_unit public.inventory_units%rowtype;
 v_sale_item public.sales_transaction_items%rowtype; v_sale public.sales_transactions%rowtype;
 v_id uuid; v_number text; v_journal uuid; v_date date:=(timezone('Asia/Jakarta',now()))::date;
begin
 if v_user is null or not exists(select 1 from public.user_profiles where user_id=v_user and is_active) then raise exception 'Akun tidak aktif'; end if;
 if length(trim(coalesce(p_customer_name,''))) not between 1 and 160 then raise exception 'Nama pelanggan wajib diisi'; end if;
 if p_refund_amount is null or p_refund_amount<=0 then raise exception 'Nilai retur tidak valid'; end if;
 if length(trim(coalesce(p_reason,''))) not between 3 and 500 then raise exception 'Alasan retur wajib diisi'; end if;
 if coalesce(p_margin_subsidy,0)<>0 then raise exception 'Retur penjualan membalik margin sesuai HPP asal; subsidi margin tidak digunakan'; end if;
 if p_refund_received and p_refund_account_code not in ('1000') then raise exception 'Pilih kas/bank toko'; end if;
 if not p_refund_received and p_refund_account_code is not null then raise exception 'Akun pembayaran tidak boleh diisi sebelum dana dibayarkan'; end if;
 perform pg_advisory_xact_lock(hashtext('customer_return_create'));
 select * into v_unit from public.inventory_units where id=p_inventory_unit_id for update;
 if not found or v_unit.status<>'SOLD' or v_unit.is_present then raise exception 'Unit bukan barang terjual yang masih dapat diretur'; end if;
 select * into v_sale_item from public.sales_transaction_items where inventory_unit_id=p_inventory_unit_id;
 if not found then raise exception 'Transaksi penjualan asal unit tidak ditemukan'; end if;
 select * into v_sale from public.sales_transactions where id=v_sale_item.transaction_id;
 if not found then raise exception 'Data penjualan asal tidak ditemukan'; end if;
 if round(p_refund_amount,2)<>round(v_sale_item.sale_price,2) then raise exception 'Nilai retur harus sama dengan harga jual unit pada transaksi asal: %',v_sale_item.sale_price; end if;
 if v_sale_item.unit_cost is null or v_sale_item.unit_cost<0 then raise exception 'HPP asal unit tidak tersedia'; end if;
 if exists(select 1 from public.customer_returns where inventory_unit_id=p_inventory_unit_id) then raise exception 'Unit ini sudah pernah diretur'; end if;
 if exists(select 1 from public.accounting_closebooks where v_date between period_start and period_end) then raise exception 'Tanggal retur berada pada periode yang sudah ditutup'; end if;
 v_number:='RTC-'||to_char(v_date,'YYYYMMDD')||'-'||upper(substr(replace(gen_random_uuid()::text,'-',''),1,6));
 insert into public.accounting_journals(journal_number,journal_date,description,source_type,created_by)
 values('JRN-'||to_char(v_date,'YYYYMMDD')||'-'||lpad(nextval('public.accounting_journal_number_seq')::text,6,'0'),
 v_date,'Retur penjualan pelanggan '||v_number,'CUSTOMER_RETURN',v_user) returning id into v_journal;
 insert into public.accounting_journal_lines(journal_id,account_code,debit,credit,memo) values
 (v_journal,'4000',p_refund_amount,0,'Pengurang omzet dari retur penjualan'),
 (v_journal,'1100',v_sale_item.unit_cost,0,'Persediaan kembali sebesar HPP transaksi asal'),
 (v_journal,'5000',0,v_sale_item.unit_cost,'Pembalikan HPP unit yang diretur'),
 (v_journal,case when p_refund_received then p_refund_account_code else '2100' end,0,p_refund_amount,
  case when p_refund_received then 'Pengembalian dana retur penjualan' else 'Utang pengembalian dana retur penjualan' end);
 insert into public.customer_returns(return_number,customer_name,inventory_unit_id,sales_transaction_id,sales_transaction_item_id,
 refund_amount,margin_subsidy,refund_status,refund_account_code,reason,return_journal_id,refund_journal_id,created_by,refunded_at)
 values(v_number,trim(p_customer_name),v_unit.id,v_sale.id,v_sale_item.id,p_refund_amount,0,
 case when p_refund_received then 'REFUNDED' else 'PENDING' end,
 case when p_refund_received then p_refund_account_code else null end,trim(p_reason),v_journal,
 case when p_refund_received then v_journal else null end,v_user,case when p_refund_received then now() else null end)
 returning id into v_id;
 update public.accounting_journals set source_id=v_id where id=v_journal;
 update public.inventory_units set status='AVAILABLE',is_present=true,acquisition_cost=v_sale_item.unit_cost
 where id=v_unit.id and status='SOLD' and is_present=false;
 if not found then raise exception 'Status unit berubah saat proses retur'; end if;
 insert into public.stock_ledger(inventory_unit_id,product_id,variant_id,movement_type,direction,quantity,unit_cost,source_type,source_id,occurred_at,created_by)
 values(v_unit.id,v_unit.product_id,v_unit.variant_id,'RETURN',1,1,v_sale_item.unit_cost,'CUSTOMER_RETURN',v_id,now(),v_user);
 return jsonb_build_object('return_id',v_id,'return_number',v_number,'refund_amount',p_refund_amount,
 'original_unit_cost',v_sale_item.unit_cost,'refund_status',case when p_refund_received then 'REFUNDED' else 'PENDING' end);
end;
$function$;

create or replace function public.get_sales_daily_summary(p_start timestamp with time zone,p_end timestamp with time zone)
returns jsonb language sql stable set search_path to ''
as $function$
with tx as (
 select id,total_amount,total_cost from public.sales_transactions
 where p_start is not null and p_end is not null and p_start<p_end and created_at>=p_start and created_at<p_end
),
payment as (
 select p.method,sum(p.amount) amount from public.sales_payment_lines p join tx on tx.id=p.transaction_id group by p.method
),
units as (
 select count(*)::bigint total from public.sales_transaction_items i join tx on tx.id=i.transaction_id
),
returns as (
 select coalesce(sum(cr.refund_amount),0) revenue,coalesce(sum(sti.unit_cost),0) cost,count(*)::bigint unit_count
 from public.customer_returns cr join public.sales_transaction_items sti on sti.id=cr.sales_transaction_item_id
 where cr.return_date >= (p_start at time zone 'Asia/Jakarta')::date
 and cr.return_date < (p_end at time zone 'Asia/Jakarta')::date
 and p_start is not null and p_end is not null and p_start<p_end
),
withdrawal as (
 select coalesce(sum(l.debit-l.credit),0) amount from public.accounting_journal_lines l
 join public.accounting_journals j on j.id=l.journal_id
 where j.status='POSTED' and l.account_code='3200'
 and p_start is not null and p_end is not null and p_start<p_end
 and j.journal_date >= (p_start at time zone 'Asia/Jakarta')::date
 and j.journal_date < (p_end at time zone 'Asia/Jakarta')::date
),
totals as (select coalesce(sum(total_amount),0) revenue,coalesce(sum(total_cost),0) cost from tx),
net as (
 select totals.revenue-returns.revenue revenue,totals.cost-returns.cost cost,
 returns.unit_count returned_units from totals cross join returns
),
margin as (select revenue-cost amount from net)
select jsonb_build_object(
 'transaction_count',(select count(*) from tx),
 'unit_count',greatest(0,(select total from units)-(select returned_units from net)),
 'revenue',net.revenue,'cost',net.cost,'margin',margin.amount,'profit',margin.amount,
 'available_profit',greatest(0,margin.amount-withdrawal.amount),
 'cash',coalesce((select amount from payment where method='CASH'),0),
 'transfer',coalesce((select amount from payment where method='TRANSFER'),0)
) from net cross join margin cross join withdrawal;
$function$;

do $$
declare v_return record; v_journal uuid; v_date date:=(timezone('Asia/Jakarta',now()))::date;
begin
 for v_return in
  select cr.id,cr.return_number,cr.refund_amount,cr.return_journal_id,sti.unit_cost,sti.sale_price,cr.inventory_unit_id
  from public.customer_returns cr join public.sales_transaction_items sti on sti.id=cr.sales_transaction_item_id
  where cr.return_journal_id is not null and cr.margin_subsidy=0
  and exists(select 1 from public.accounting_journals j where j.id=cr.return_journal_id and j.source_type='CUSTOMER_RETURN')
  and not exists(select 1 from public.accounting_journals j where j.source_type='CUSTOMER_RETURN_REVERSAL' and j.source_id=cr.id)
 loop
  if round(v_return.refund_amount,2)<>round(v_return.sale_price,2) or v_return.unit_cost is null or v_return.unit_cost<0 then
   raise exception 'Data retur % tidak memenuhi syarat koreksi otomatis',v_return.return_number;
  end if;
  insert into public.accounting_journals(journal_number,journal_date,description,source_type,source_id,status,created_by)
  values('JRN-'||to_char(v_date,'YYYYMMDD')||'-'||lpad(nextval('public.accounting_journal_number_seq')::text,6,'0'),
  v_date,'Koreksi retur penjualan '||v_return.return_number,'CUSTOMER_RETURN_REVERSAL',v_return.id,'POSTED',
  (select created_by from public.accounting_journals where id=v_return.return_journal_id)) returning id into v_journal;
  insert into public.accounting_journal_lines(journal_id,account_code,debit,credit,memo) values
  (v_journal,'4000',v_return.refund_amount,0,'Koreksi pengurang omzet retur penjualan'),
  (v_journal,'5000',0,v_return.unit_cost,'Koreksi pembalikan HPP unit retur'),
  (v_journal,'1100',0,v_return.refund_amount-v_return.unit_cost,'Koreksi selisih nilai persediaan dari pencatatan pembelian kembali');
  update public.inventory_units set acquisition_cost=v_return.unit_cost
  where id=v_return.inventory_unit_id and status='AVAILABLE' and is_present=true;
  update public.stock_ledger set unit_cost=v_return.unit_cost
  where source_type='CUSTOMER_RETURN' and source_id=v_return.id and inventory_unit_id=v_return.inventory_unit_id;
 end loop;
end;
$$;
comment on function private.create_customer_return(uuid,text,numeric,text,boolean,text,numeric)
is 'Mencatat retur penjualan penuh: mengurangi omzet, membalik HPP, dan mengembalikan unit pada modal asal.';
