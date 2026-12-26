begin;
alter table public.customer_returns
 add column if not exists margin_subsidy numeric(18,2) not null default 0
 check (margin_subsidy >= 0 and margin_subsidy <= refund_amount);

create or replace function private.create_customer_return(
 p_inventory_unit_id uuid,p_customer_name text,p_refund_amount numeric,p_reason text,
 p_refund_received boolean,p_refund_account_code text default null,p_margin_subsidy numeric default 0
) returns jsonb language plpgsql security definer set search_path='' as $function$
declare
 v_user uuid:=auth.uid(); v_unit public.inventory_units%rowtype;
 v_sale_item public.sales_transaction_items%rowtype; v_sale public.sales_transactions%rowtype;
 v_id uuid; v_number text; v_journal uuid; v_date date:=(timezone('Asia/Jakarta',now()))::date;
 v_new_unit_cost numeric(18,2); v_available_margin numeric(18,2);
begin
 if v_user is null or not exists(select 1 from public.user_profiles where user_id=v_user and is_active) then raise exception 'Akun tidak aktif'; end if;
 if length(trim(coalesce(p_customer_name,''))) not between 1 and 160 then raise exception 'Nama pelanggan wajib diisi'; end if;
 if p_refund_amount is null or p_refund_amount<=0 then raise exception 'Nilai pembelian kembali wajib lebih besar dari nol'; end if;
 if length(trim(coalesce(p_reason,''))) not between 3 and 500 then raise exception 'Alasan pembelian kembali wajib diisi'; end if;
 if coalesce(p_margin_subsidy,0)<0 or coalesce(p_margin_subsidy,0)>p_refund_amount then raise exception 'Nilai subsidi margin tidak valid'; end if;
 if p_refund_received and p_refund_account_code not in ('1000') then raise exception 'Pilih kas/bank toko'; end if;
 if not p_refund_received and p_refund_account_code is not null then raise exception 'Akun pembayaran tidak boleh diisi sebelum dana dibayarkan'; end if;
 perform pg_advisory_xact_lock(hashtext('customer_return_create'));
 select * into v_unit from public.inventory_units where id=p_inventory_unit_id for update;
 if not found or v_unit.status<>'SOLD' or v_unit.is_present then raise exception 'Unit bukan barang terjual yang masih dapat dibeli kembali'; end if;
 select * into v_sale_item from public.sales_transaction_items where inventory_unit_id=p_inventory_unit_id;
 if not found then raise exception 'Transaksi penjualan asal unit tidak ditemukan'; end if;
 select * into v_sale from public.sales_transactions where id=v_sale_item.transaction_id;
 if exists(select 1 from public.customer_returns where inventory_unit_id=p_inventory_unit_id) then raise exception 'Unit ini sudah pernah dibeli kembali'; end if;
 if exists(select 1 from public.accounting_closebooks where v_date between period_start and period_end) then raise exception 'Tanggal pembelian kembali berada pada periode yang sudah ditutup'; end if;
 if coalesce(p_margin_subsidy,0)>greatest(0,p_refund_amount-v_unit.acquisition_cost) then raise exception 'Subsidi tidak boleh melebihi selisih harga pembelian kembali dengan modal awal unit'; end if;
 if coalesce(p_margin_subsidy,0)>0 then
  select greatest(0,coalesce(sum(l.credit-l.debit) filter(where l.account_code='4000'),0)-coalesce(sum(l.debit-l.credit) filter(where l.account_code in ('5000','6000')),0)-coalesce(sum(l.debit-l.credit) filter(where l.account_code='3200'),0))
  into v_available_margin from public.accounting_journal_lines l join public.accounting_journals j on j.id=l.journal_id where j.status='POSTED';
  if p_margin_subsidy>v_available_margin then raise exception 'Subsidi melebihi margin yang masih tersedia. Margin tersedia: %',v_available_margin; end if;
 end if;
 v_new_unit_cost:=p_refund_amount-coalesce(p_margin_subsidy,0);
 v_number:='RTC-'||to_char(v_date,'YYYYMMDD')||'-'||upper(substr(replace(gen_random_uuid()::text,'-',''),1,6));
 insert into public.accounting_journals(journal_number,journal_date,description,source_type,created_by)
 values('JRN-'||to_char(v_date,'YYYYMMDD')||'-'||lpad(nextval('public.accounting_journal_number_seq')::text,6,'0'),v_date,'Pembelian kembali unit pelanggan '||v_number,'CUSTOMER_RETURN',v_user) returning id into v_journal;
 insert into public.accounting_journal_lines(journal_id,account_code,debit,credit,memo)
 values(v_journal,'1100',v_new_unit_cost,0,'Nilai modal unit setelah subsidi margin'),
 (v_journal,case when p_refund_received then p_refund_account_code else '2100' end,0,p_refund_amount,case when p_refund_received then 'Pembayaran pembelian kembali unit kepada pelanggan' else 'Utang pembayaran pembelian kembali unit kepada pelanggan' end);
 if coalesce(p_margin_subsidy,0)>0 then insert into public.accounting_journal_lines(journal_id,account_code,debit,credit,memo) values(v_journal,'5000',p_margin_subsidy,0,'Subsidi selisih pembelian kembali dari margin penjualan'); end if;
 insert into public.customer_returns(return_number,customer_name,inventory_unit_id,sales_transaction_id,sales_transaction_item_id,refund_amount,margin_subsidy,refund_status,refund_account_code,reason,return_journal_id,refund_journal_id,created_by,refunded_at)
 values(v_number,trim(p_customer_name),v_unit.id,v_sale.id,v_sale_item.id,p_refund_amount,coalesce(p_margin_subsidy,0),case when p_refund_received then 'REFUNDED' else 'PENDING' end,case when p_refund_received then p_refund_account_code else null end,trim(p_reason),v_journal,case when p_refund_received then v_journal else null end,v_user,case when p_refund_received then now() else null end) returning id into v_id;
 update public.accounting_journals set source_id=v_id where id=v_journal;
 update public.inventory_units set status='AVAILABLE',is_present=true,acquisition_cost=v_new_unit_cost where id=v_unit.id and status='SOLD' and is_present=false;
 if not found then raise exception 'Status unit berubah saat proses pembelian kembali'; end if;
 insert into public.stock_ledger(inventory_unit_id,product_id,variant_id,movement_type,direction,quantity,unit_cost,source_type,source_id,occurred_at,created_by)
 values(v_unit.id,v_unit.product_id,v_unit.variant_id,'RETURN',1,1,v_new_unit_cost,'CUSTOMER_RETURN',v_id,now(),v_user);
 return jsonb_build_object('return_id',v_id,'return_number',v_number,'refund_amount',p_refund_amount,'margin_subsidy',coalesce(p_margin_subsidy,0),'new_unit_cost',v_new_unit_cost,'refund_status',case when p_refund_received then 'REFUNDED' else 'PENDING' end);
end; $function$;

create or replace function public.create_customer_return(p_inventory_unit_id uuid,p_customer_name text,p_refund_amount numeric,p_reason text,p_refund_received boolean,p_refund_account_code text default null)
returns jsonb language sql set search_path='' as $function$ select private.create_customer_return($1,$2,$3,$4,$5,$6,0); $function$;
create or replace function public.create_customer_return(p_inventory_unit_id uuid,p_customer_name text,p_refund_amount numeric,p_reason text,p_refund_received boolean,p_refund_account_code text,p_margin_subsidy numeric)
returns jsonb language sql set search_path='' as $function$ select private.create_customer_return($1,$2,$3,$4,$5,$6,$7); $function$;
revoke all on function private.create_customer_return(uuid,text,numeric,text,boolean,text,numeric) from public,anon,authenticated;
revoke all on function public.create_customer_return(uuid,text,numeric,text,boolean,text) from public,anon;
revoke all on function public.create_customer_return(uuid,text,numeric,text,boolean,text,numeric) from public,anon;
grant execute on function public.create_customer_return(uuid,text,numeric,text,boolean,text) to authenticated;
grant execute on function public.create_customer_return(uuid,text,numeric,text,boolean,text,numeric) to authenticated;
commit;
