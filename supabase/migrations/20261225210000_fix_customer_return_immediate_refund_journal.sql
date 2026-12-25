-- Keep immediate customer refunds consistent with customer_returns_check.
create or replace function private.create_customer_return(
 p_inventory_unit_id uuid,p_customer_name text,p_refund_amount numeric,p_reason text,
 p_refund_received boolean,p_refund_account_code text default null
) returns jsonb language plpgsql security definer set search_path='' as $$
declare
 v_user uuid:=auth.uid(); v_unit public.inventory_units%rowtype;
 v_sale_item public.sales_transaction_items%rowtype; v_sale public.sales_transactions%rowtype;
 v_id uuid; v_number text; v_journal uuid;
 v_date date:=(timezone('Asia/Jakarta',now()))::date;
begin
 if v_user is null or not exists(select 1 from public.user_profiles where user_id=v_user and is_active) then raise exception 'Akun tidak aktif'; end if;
 if length(trim(coalesce(p_customer_name,''))) not between 1 and 160 then raise exception 'Nama pelanggan wajib diisi'; end if;
 if p_refund_amount is null or p_refund_amount<=0 then raise exception 'Nilai pengembalian wajib lebih besar dari nol'; end if;
 if length(trim(coalesce(p_reason,''))) not between 3 and 500 then raise exception 'Alasan retur wajib diisi'; end if;
 if p_refund_received and p_refund_account_code not in ('1000','1010') then raise exception 'Pilih kas atau bank penerima'; end if;
 if not p_refund_received and p_refund_account_code is not null then raise exception 'Akun penerimaan tidak boleh diisi sebelum dana diterima'; end if;
 perform pg_advisory_xact_lock(hashtext('customer_return_create'));
 select * into v_unit from public.inventory_units where id=p_inventory_unit_id for update;
 if not found or v_unit.status<>'SOLD' or v_unit.is_present then raise exception 'Unit bukan barang terjual yang masih dapat diretur'; end if;
 select * into v_sale_item from public.sales_transaction_items where inventory_unit_id=p_inventory_unit_id;
 if not found then raise exception 'Transaksi penjualan asal unit tidak ditemukan'; end if;
 select * into v_sale from public.sales_transactions where id=v_sale_item.transaction_id;
 if exists(select 1 from public.customer_returns where inventory_unit_id=p_inventory_unit_id) then raise exception 'Unit ini sudah pernah diretur'; end if;
 if exists(select 1 from public.accounting_closebooks where v_date between period_start and period_end) then raise exception 'Tanggal retur berada pada periode yang sudah ditutup'; end if;
 v_number:='RTC-'||to_char(v_date,'YYYYMMDD')||'-'||upper(substr(replace(gen_random_uuid()::text,'-',''),1,6));
 insert into public.accounting_journals(journal_number,journal_date,description,source_type,created_by)
 values('JRN-'||to_char(v_date,'YYYYMMDD')||'-'||lpad(nextval('public.accounting_journal_number_seq')::text,6,'0'),v_date,'Retur pelanggan '||v_number,'CUSTOMER_RETURN',v_user)
 returning id into v_journal;
 insert into public.accounting_journal_lines(journal_id,account_code,debit,credit,memo)
 values(v_journal,'4000',p_refund_amount,0,'Koreksi penjualan retur pelanggan'),
       (v_journal,case when p_refund_received then p_refund_account_code else '2100' end,0,p_refund_amount,'Pengembalian dana pelanggan'),
       (v_journal,'1100',v_unit.acquisition_cost,0,'Persediaan unit retur pelanggan'),
       (v_journal,'5000',0,v_unit.acquisition_cost,'Pembalikan HPP unit retur');
 insert into public.customer_returns(return_number,customer_name,inventory_unit_id,sales_transaction_id,sales_transaction_item_id,refund_amount,refund_status,refund_account_code,reason,return_journal_id,refund_journal_id,created_by,refunded_at)
 values(v_number,trim(p_customer_name),v_unit.id,v_sale.id,v_sale_item.id,p_refund_amount,
 case when p_refund_received then 'REFUNDED' else 'PENDING' end,
 case when p_refund_received then p_refund_account_code else null end,trim(p_reason),v_journal,
 case when p_refund_received then v_journal else null end,v_user,
 case when p_refund_received then now() else null end) returning id into v_id;
 update public.accounting_journals set source_id=v_id where id=v_journal;
 update public.inventory_units set status='AVAILABLE',is_present=true where id=v_unit.id and status='SOLD' and is_present=false;
 if not found then raise exception 'Status unit berubah saat proses retur'; end if;
 insert into public.stock_ledger(inventory_unit_id,product_id,variant_id,movement_type,direction,quantity,unit_cost,source_type,source_id,occurred_at,created_by)
 values(v_unit.id,v_unit.product_id,v_unit.variant_id,'RETURN',1,1,v_unit.acquisition_cost,'CUSTOMER_RETURN',v_id,now(),v_user);
 return jsonb_build_object('return_id',v_id,'return_number',v_number,'refund_amount',p_refund_amount,'refund_status',case when p_refund_received then 'REFUNDED' else 'PENDING' end);
end; $$;
revoke all on function private.create_customer_return(uuid,text,numeric,text,boolean,text) from public,anon,authenticated,service_role;
grant execute on function private.create_customer_return(uuid,text,numeric,text,boolean,text) to authenticated,service_role;
