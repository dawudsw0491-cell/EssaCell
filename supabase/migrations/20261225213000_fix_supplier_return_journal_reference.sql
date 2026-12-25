begin;
create or replace function private.create_supplier_return(
 p_unit_ids uuid[],
 p_refund_received boolean,
 p_refund_account_code text default null,
 p_notes text default null
) returns jsonb
language plpgsql
security definer
set search_path=''
as $$
declare
 v_user uuid:=auth.uid();
 v_return uuid;
 v_return_number text;
 v_supplier text;
 v_total numeric(18,2);
 v_journal uuid;
 v_account text;
 v_date date:=(timezone('Asia/Jakarta',now()))::date;
 v_unit record;
begin
 if v_user is null or not exists(select 1 from public.user_profiles where user_id=v_user and is_active) then
   raise exception 'Akun tidak aktif';
 end if;
 if coalesce(array_length(p_unit_ids,1),0)=0 then raise exception 'Pilih minimal satu unit untuk diretur'; end if;
 if (select count(distinct x) from unnest(p_unit_ids) x) <> array_length(p_unit_ids,1) then
   raise exception 'Ada unit yang dipilih lebih dari satu kali';
 end if;
 if p_refund_received and p_refund_account_code not in ('1000','1010') then
   raise exception 'Pilih kas atau bank penerima pengembalian dana';
 end if;
 if not p_refund_received and p_refund_account_code is not null then
   raise exception 'Akun penerimaan tidak boleh diisi sebelum dana diterima';
 end if;
 perform pg_advisory_xact_lock(hashtext('supplier_return_create'));
 select min(r.source_name),sum(iu.acquisition_cost) into v_supplier,v_total
 from public.inventory_units iu join public.stock_receipts r on r.id=iu.source_receipt_id
 where iu.id=any(p_unit_ids) and r.source_type='SUPPLIER' and iu.status='AVAILABLE' and iu.is_present=true;
 if v_supplier is null or (select count(*) from public.inventory_units where id=any(p_unit_ids)) <> array_length(p_unit_ids,1) then
   raise exception 'Sebagian unit tidak ditemukan atau bukan stok supplier';
 end if;
 if (select count(distinct r.source_name) from public.inventory_units iu join public.stock_receipts r on r.id=iu.source_receipt_id where iu.id=any(p_unit_ids)) <> 1 then
   raise exception 'Satu transaksi retur hanya boleh memuat unit dari satu supplier';
 end if;
 if exists(select 1 from public.inventory_units iu join public.stock_receipts r on r.id=iu.source_receipt_id
   where iu.id=any(p_unit_ids) and (r.source_type<>'SUPPLIER' or iu.status<>'AVAILABLE' or not iu.is_present)) then
   raise exception 'Hanya unit AVAILABLE yang masih hadir dan berasal dari supplier yang dapat diretur';
 end if;
 if exists(select 1 from public.supplier_return_items where inventory_unit_id=any(p_unit_ids)) then
   raise exception 'Unit yang dipilih sudah pernah diretur';
 end if;
 if exists(select 1 from public.accounting_closebooks where v_date between period_start and period_end) then
   raise exception 'Tanggal retur berada pada periode yang sudah ditutup';
 end if;
 if v_total<=0 then raise exception 'Nilai modal retur harus lebih besar dari nol'; end if;
 v_return_number:='RTS-'||to_char(v_date,'YYYYMMDD')||'-'||upper(substr(replace(gen_random_uuid()::text,'-',''),1,6));
 insert into public.accounting_journals(journal_number,journal_date,description,source_type,created_by)
 values('JRN-'||to_char(v_date,'YYYYMMDD')||'-'||lpad(nextval('public.accounting_journal_number_seq')::text,6,'0'),
 v_date,'Retur supplier '||v_return_number,'SUPPLIER_RETURN',v_user) returning id into v_journal;
 insert into public.accounting_journal_lines(journal_id,account_code,debit,credit,memo)
 values(v_journal,case when p_refund_received then p_refund_account_code else '1300' end,v_total,0,
 case when p_refund_received then 'Pengembalian dana retur supplier diterima' else 'Piutang pengembalian dana dari supplier' end),
 (v_journal,'1100',0,v_total,'Pengurangan persediaan sesuai HPP aktual unit retur');
 insert into public.supplier_returns(return_number,supplier_name,return_date,total_value,refund_status,refund_account_code,
 notes,return_journal_id,refund_journal_id,created_by,refunded_at)
 values(v_return_number,v_supplier,v_date,v_total,case when p_refund_received then 'REFUNDED' else 'PENDING' end,
 case when p_refund_received then p_refund_account_code else null end,nullif(trim(coalesce(p_notes,'')),''),
 v_journal,case when p_refund_received then v_journal else null end,v_user,
 case when p_refund_received then now() else null end) returning id into v_return;
 update public.accounting_journals set source_id=v_return where id=v_journal;
 insert into public.supplier_return_items(supplier_return_id,inventory_unit_id,source_receipt_id,unit_cost)
 select v_return,iu.id,iu.source_receipt_id,iu.acquisition_cost from public.inventory_units iu where iu.id=any(p_unit_ids);
 for v_unit in select iu.id,iu.product_id,iu.variant_id,iu.acquisition_cost,iu.source_receipt_id
   from public.inventory_units iu where iu.id=any(p_unit_ids) for update loop
   update public.inventory_units set is_present=false where id=v_unit.id and status='AVAILABLE' and is_present=true;
   if not found then raise exception 'Status unit berubah saat proses retur'; end if;
   insert into public.stock_ledger(inventory_unit_id,product_id,variant_id,movement_type,direction,quantity,unit_cost,source_type,source_id,occurred_at,created_by)
   values(v_unit.id,v_unit.product_id,v_unit.variant_id,'RETURN',-1,1,v_unit.acquisition_cost,'SUPPLIER_RETURN',v_return,now(),v_user);
 end loop;
 return jsonb_build_object('return_id',v_return,'return_number',v_return_number,'supplier_name',v_supplier,
 'total_value',v_total,'refund_status',case when p_refund_received then 'REFUNDED' else 'PENDING' end);
end;
$$;
revoke all on function private.create_supplier_return(uuid[],boolean,text,text) from public,anon;
grant execute on function private.create_supplier_return(uuid[],boolean,text,text) to authenticated;
commit;