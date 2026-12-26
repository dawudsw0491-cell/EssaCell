-- Automatic unit-purchase funding, payable settlement and supplier-return reversal.
create table if not exists public.inventory_unit_purchase_funding (
  inventory_unit_id uuid primary key references public.inventory_units(id) on delete restrict,
  receipt_id uuid not null references public.stock_receipts(id) on delete restrict,
  source_type text not null check (source_type in ('SUPPLIER','CUSTOMER_BUYBACK','OTHER')),
  purchase_cost numeric(18,2) not null check (purchase_cost >= 0),
  paid_amount numeric(18,2) not null default 0 check (paid_amount >= 0),
  outstanding_amount numeric(18,2) not null default 0 check (outstanding_amount >= 0),
  funding_account_code text not null default '1000',
  settled_at timestamptz,
  created_at timestamptz not null default now(),
  check (round(paid_amount + outstanding_amount,2) = round(purchase_cost,2))
);
create index if not exists inventory_unit_purchase_funding_outstanding_idx
  on public.inventory_unit_purchase_funding(created_at, inventory_unit_id)
  where outstanding_amount > 0;
alter table public.supplier_returns
  add column if not exists refund_receivable_amount numeric(18,2) not null default 0;

insert into public.accounting_accounts(account_code,account_name,account_type,is_active)
values ('2200','Utang Pembelian Unit','LIABILITY',true)
on conflict (account_code) do update set account_name=excluded.account_name, account_type=excluded.account_type, is_active=true;

create or replace function private.settle_unit_purchase_payables()
returns numeric
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_cash numeric(18,2);
  v_due numeric(18,2);
  v_settle numeric(18,2);
  v_journal uuid;
  v_date date := (timezone('Asia/Jakarta',now()))::date;
  v_row record;
  v_remaining numeric(18,2);
  v_piece numeric(18,2);
begin
  perform pg_advisory_xact_lock(hashtext('unit_purchase_payable_settlement'));
  select coalesce(sum(l.debit-l.credit),0) into v_cash
  from public.accounting_journal_lines l
  join public.accounting_journals j on j.id=l.journal_id
  where l.account_code='1000' and j.status='POSTED';
  select coalesce(sum(outstanding_amount),0) into v_due
  from public.inventory_unit_purchase_funding where outstanding_amount>0;
  v_settle:=least(greatest(v_cash,0),v_due);
  if v_settle<=0 then return 0; end if;
  v_journal:=gen_random_uuid();
  insert into public.accounting_journals(id,journal_number,journal_date,description,source_type,source_id,status,created_by)
  values(v_journal,'UPY-'||to_char(v_date,'YYYYMMDD')||'-'||upper(substr(replace(v_journal::text,'-',''),1,8)),
    v_date,'Pelunasan otomatis utang pembelian unit','UNIT_PURCHASE_PAYABLE_SETTLEMENT',null,'POSTED',auth.uid());
  insert into public.accounting_journal_lines(journal_id,account_code,debit,credit,memo)
  values(v_journal,'2200',v_settle,0,'Pelunasan utang pembelian unit secara otomatis'),
        (v_journal,'1000',0,v_settle,'Penggunaan saldo kas toko untuk pelunasan pembelian unit');
  v_remaining:=v_settle;
  for v_row in
    select inventory_unit_id,outstanding_amount
    from public.inventory_unit_purchase_funding
    where outstanding_amount>0
    order by created_at,inventory_unit_id
    for update
  loop
    exit when v_remaining<=0;
    v_piece:=least(v_remaining,v_row.outstanding_amount);
    update public.inventory_unit_purchase_funding
      set paid_amount=paid_amount+v_piece,
          outstanding_amount=outstanding_amount-v_piece,
          settled_at=case when outstanding_amount-v_piece=0 then now() else null end
    where inventory_unit_id=v_row.inventory_unit_id;
    v_remaining:=v_remaining-v_piece;
  end loop;
  return v_settle;
end;
$$;

create or replace function private.save_stock_input(p_payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_result jsonb;
  v_receipt_id uuid;
  v_total numeric(18,2);
  v_cash numeric(18,2);
  v_paid numeric(18,2);
  v_unpaid numeric(18,2);
  v_journal uuid;
  v_number text;
  v_date date := ((p_payload->>'received_at')::timestamptz at time zone 'Asia/Jakarta')::date;
  v_row record;
  v_piece numeric(18,2);
  v_remaining numeric(18,2);
begin
  if auth.uid() is null or not exists(select 1 from public.user_profiles where user_id=auth.uid() and is_active) then
    raise exception 'Akun tidak aktif';
  end if;
  select coalesce(sum((u->>'unit_cost')::numeric),0)
  into v_total
  from jsonb_array_elements(p_payload->'items') item
  cross join lateral jsonb_array_elements(item->'units') u;
  if v_total<=0 then raise exception 'Total harga modal unit harus lebih besar dari nol'; end if;

  perform pg_advisory_xact_lock(hashtext('unit_purchase_funding'));
  select coalesce(sum(l.debit-l.credit),0) into v_cash
  from public.accounting_journal_lines l
  join public.accounting_journals j on j.id=l.journal_id
  where l.account_code='1000' and j.status='POSTED';
  v_paid:=least(greatest(v_cash,0),v_total);
  v_unpaid:=v_total-v_paid;

  v_result:=private.save_stock_input_core(p_payload);
  v_receipt_id:=(v_result->>'receipt_id')::uuid;
  if v_receipt_id is null then raise exception 'Penerimaan unit tidak menghasilkan nomor penerimaan'; end if;
  update public.stock_receipts
    set funding_source='STORE_CASH',funding_account_code='1000'
  where id=v_receipt_id;

  v_remaining:=v_paid;
  for v_row in
    select iu.id,ri.unit_cost
    from public.inventory_units iu
    join public.stock_receipt_items ri
      on ri.receipt_id=iu.source_receipt_id
     and ri.identifier_type=iu.identifier_type and ri.identifier=iu.identifier
    where iu.source_receipt_id=v_receipt_id
    order by iu.created_at,iu.id
    for update of iu
  loop
    v_piece:=least(v_remaining,v_row.unit_cost);
    insert into public.inventory_unit_purchase_funding(
      inventory_unit_id,receipt_id,source_type,purchase_cost,paid_amount,outstanding_amount
    )
    select v_row.id,v_receipt_id,r.source_type,v_row.unit_cost,v_piece,v_row.unit_cost-v_piece
    from public.stock_receipts r where r.id=v_receipt_id;
    v_remaining:=v_remaining-v_piece;
  end loop;

  v_journal:=gen_random_uuid();
  v_number:='STK-'||to_char(v_date,'YYYYMMDD')||'-'||upper(substr(replace(v_journal::text,'-',''),1,8));
  insert into public.accounting_journals(id,journal_number,journal_date,description,source_type,source_id,status,created_by)
  values(v_journal,v_number,v_date,'Pembelian unit melalui Stock Input','STOCK_INPUT',v_receipt_id,'POSTED',auth.uid());
  insert into public.accounting_journal_lines(journal_id,account_code,debit,credit,memo)
  values(v_journal,'1100',v_total,0,'Penambahan persediaan berdasarkan harga modal unit');
  if v_paid>0 then
    insert into public.accounting_journal_lines(journal_id,account_code,debit,credit,memo)
    values(v_journal,'1000',0,v_paid,'Pembayaran pembelian unit dari saldo kas toko');
  end if;
  if v_unpaid>0 then
    insert into public.accounting_journal_lines(journal_id,account_code,debit,credit,memo)
    values(v_journal,'2200',0,v_unpaid,'Utang pembelian unit yang belum terbayar');
  end if;
  return v_result || jsonb_build_object(
    'accounting_journal',v_number,'accounting_amount',v_total,
    'paid_amount',v_paid,'outstanding_amount',v_unpaid
  );
end;
$$;

create or replace function private.post_opening_capital(p_amount numeric,p_date date default (timezone('Asia/Jakarta',now()))::date)
returns uuid language plpgsql security definer set search_path=''
as $$
declare v_user uuid:=auth.uid(); v_journal uuid; v_num text;
begin
 if v_user is null or not exists(select 1 from public.user_profiles where user_id=v_user and is_active) then raise exception 'Akun tidak aktif'; end if;
 if p_amount<=0 then raise exception 'Modal harus lebih besar dari nol'; end if;
 perform pg_advisory_xact_lock(hashtext('accounting_opening_capital'));
 if exists(select 1 from public.accounting_journals where source_type='OPENING_CAPITAL') then raise exception 'Modal awal sudah pernah dicatat'; end if;
 v_num:='JRN-'||to_char(p_date,'YYYYMMDD')||'-'||lpad(nextval('public.accounting_journal_number_seq')::text,6,'0');
 insert into public.accounting_journals(journal_number,journal_date,description,source_type,created_by)
 values(v_num,p_date,'Pencatatan Modal Awal','OPENING_CAPITAL',v_user) returning id into v_journal;
 insert into public.accounting_journal_lines(journal_id,account_code,debit,credit)
 values(v_journal,'1000',p_amount,0),(v_journal,'3000',0,p_amount);
 perform private.settle_unit_purchase_payables();
 return v_journal;
end;
$$;

create or replace function private.post_owner_capital(p_date date,p_amount numeric,p_account_code text,p_description text)
returns uuid language plpgsql security definer set search_path=''
as $$
declare v_user uuid:=auth.uid(); v_journal uuid; v_num text;
begin
 if v_user is null or not exists(select 1 from public.user_profiles where user_id=v_user and is_active) then raise exception 'Akun tidak aktif'; end if;
 if p_amount is null or p_amount<=0 or p_account_code<>'1000' or nullif(trim(p_description),'') is null then raise exception 'Data setoran modal Owner tidak valid'; end if;
 v_num:='JRN-'||to_char(p_date,'YYYYMMDD')||'-'||lpad(nextval('public.accounting_journal_number_seq')::text,6,'0');
 insert into public.accounting_journals(journal_number,journal_date,description,source_type,created_by)
 values(v_num,p_date,p_description,'OWNER_CAPITAL',v_user) returning id into v_journal;
 insert into public.accounting_journal_lines(journal_id,account_code,debit,credit,memo)
 values(v_journal,p_account_code,p_amount,0,'Setoran modal Owner ke kas/bank toko'),
       (v_journal,'3000',0,p_amount,'Penambahan modal Owner');
 perform private.settle_unit_purchase_payables();
 return v_journal;
end;
$$;

create or replace function public.verify_investor_capital_realization(p_realization_id uuid)
returns jsonb language plpgsql security definer set search_path=''
as $$
declare
 v_user uuid:=auth.uid();
 v_r public.investor_capital_realizations%rowtype;
 v_amount numeric(16,2);
 v_committed numeric(16,2);
 v_verified numeric(16,2);
 v_account text;
 v_journal uuid;
 v_number text;
begin
 if v_user is null or not exists(select 1 from public.user_profiles where user_id=v_user and is_active) then raise exception 'Akun tidak aktif'; end if;
 select * into v_r from public.investor_capital_realizations where id=p_realization_id for update;
 if not found or v_r.status<>'PENDING' then raise exception 'Realisasi tidak tersedia untuk verifikasi'; end if;
 perform pg_advisory_xact_lock(hashtextextended(v_r.commitment_id::text,0));
 if v_r.realization_type='GOODS' then
  select coalesce(sum(unit_cost),0) into v_amount from public.stock_receipt_items where receipt_id=v_r.receipt_id;
  if v_amount<=0 or not exists(select 1 from public.stock_receipts where id=v_r.receipt_id and investor_realization_id=p_realization_id) then raise exception 'Penerimaan barang belum terhubung atau belum memiliki HPP'; end if;
 else
  v_amount:=v_r.amount;
  select account_code into v_account from public.capital_cash_movements where realization_id=p_realization_id and evidence_url=v_r.evidence_url;
  if v_account is null then raise exception 'Transaksi kas/bank atau bukti tidak ditemukan'; end if;
 end if;
 select commitment_amount into v_committed from public.investor_capital_commitments where id=v_r.commitment_id and status='ACTIVE' for update;
 if v_committed is null then raise exception 'Komitmen tidak aktif'; end if;
 select coalesce(sum(case when status='VERIFIED' then amount when id=p_realization_id then v_amount else 0 end),0)
 into v_verified from public.investor_capital_realizations where commitment_id=v_r.commitment_id;
 if v_verified>v_committed then raise exception 'Total realisasi melampaui komitmen'; end if;
 update public.investor_capital_realizations set amount=v_amount,status='VERIFIED',verified_by=v_user,verified_at=now() where id=p_realization_id;
 if v_r.realization_type in ('CASH','BANK') then
  v_journal:=gen_random_uuid();
  v_number:='CAP-'||to_char(v_r.transaction_date,'YYYYMMDD')||'-'||upper(substr(replace(v_journal::text,'-',''),1,8));
  insert into public.accounting_journals(id,journal_number,journal_date,description,source_type,source_id,status,created_by)
  values(v_journal,v_number,v_r.transaction_date,'Setoran modal kas/bank','INVESTOR_CAPITAL',p_realization_id,'POSTED',v_user);
  insert into public.accounting_journal_lines(journal_id,account_code,debit,credit,memo)
  values(v_journal,v_account,v_amount,0,'Modal masuk ke kas/bank'),
        (v_journal,'3000',0,v_amount,'Modal disetor');
  if v_account='1000' then perform private.settle_unit_purchase_payables(); end if;
 end if;
 return jsonb_build_object('realization_id',p_realization_id,'verified_amount',v_amount,'status','VERIFIED');
end;
$$;

create or replace function private.create_supplier_return(
 p_unit_ids uuid[],p_refund_received boolean,p_refund_account_code text default null,p_notes text default null
) returns jsonb language plpgsql security definer set search_path=''
as $$
declare
 v_user uuid:=auth.uid(); v_return uuid; v_number text; v_supplier text;
 v_total numeric(18,2):=0; v_paid numeric(18,2):=0; v_due numeric(18,2):=0;
 v_journal uuid; v_date date:=(timezone('Asia/Jakarta',now()))::date;
 v_unit record;
begin
 if v_user is null or not exists(select 1 from public.user_profiles where user_id=v_user and is_active) then raise exception 'Akun tidak aktif'; end if;
 if coalesce(array_length(p_unit_ids,1),0)=0 then raise exception 'Pilih minimal satu unit untuk diretur'; end if;
 if (select count(distinct x) from unnest(p_unit_ids) x)<>array_length(p_unit_ids,1) then raise exception 'Ada unit yang dipilih lebih dari satu kali'; end if;
 if not p_refund_received and p_refund_account_code is not null then raise exception 'Akun penerimaan tidak boleh diisi sebelum dana diterima'; end if;
 perform pg_advisory_xact_lock(hashtext('supplier_return_create'));
 if exists(select 1 from public.accounting_closebooks where v_date between period_start and period_end) then raise exception 'Tanggal retur berada pada periode yang sudah ditutup'; end if;
 select min(r.source_name) into v_supplier
 from public.inventory_units iu join public.stock_receipts r on r.id=iu.source_receipt_id
 where iu.id=any(p_unit_ids) and r.source_type='SUPPLIER' and iu.status='AVAILABLE' and iu.is_present=true;
 if v_supplier is null
   or (select count(*) from public.inventory_units where id=any(p_unit_ids))<>array_length(p_unit_ids,1)
   or (select count(*) from public.inventory_units iu join public.stock_receipts r on r.id=iu.source_receipt_id
       where iu.id=any(p_unit_ids) and r.source_type='SUPPLIER' and iu.status='AVAILABLE' and iu.is_present=true)<>array_length(p_unit_ids,1)
 then raise exception 'Hanya unit AVAILABLE yang masih hadir dan berasal dari supplier yang dapat diretur'; end if;
 if (select count(distinct r.source_name) from public.inventory_units iu join public.stock_receipts r on r.id=iu.source_receipt_id where iu.id=any(p_unit_ids))<>1 then
   raise exception 'Satu transaksi retur hanya boleh memuat unit dari satu supplier'; end if;
 if exists(select 1 from public.supplier_return_items where inventory_unit_id=any(p_unit_ids)) then raise exception 'Unit yang dipilih sudah pernah diretur'; end if;
 if exists(select 1 from public.inventory_unit_purchase_funding f join public.inventory_units iu on iu.id=f.inventory_unit_id
           where iu.id=any(p_unit_ids) and f.source_type<>'SUPPLIER') then raise exception 'Retur supplier hanya untuk unit yang sumber barangnya supplier'; end if;
 select coalesce(sum(f.purchase_cost),0),coalesce(sum(f.paid_amount),0),coalesce(sum(f.outstanding_amount),0)
 into v_total,v_paid,v_due
 from public.inventory_unit_purchase_funding f where f.inventory_unit_id=any(p_unit_ids);
 if v_total<=0 then raise exception 'Data pendanaan unit tidak ditemukan'; end if;
 v_number:='RTS-'||to_char(v_date,'YYYYMMDD')||'-'||upper(substr(replace(gen_random_uuid()::text,'-',''),1,6));
 insert into public.accounting_journals(journal_number,journal_date,description,source_type,created_by)
 values('JRN-'||to_char(v_date,'YYYYMMDD')||'-'||lpad(nextval('public.accounting_journal_number_seq')::text,6,'0'),
   v_date,'Retur supplier '||v_number,'SUPPLIER_RETURN',v_user) returning id into v_journal;
 insert into public.accounting_journal_lines(journal_id,account_code,debit,credit,memo)
 values(v_journal,'1100',0,v_total,'Pengurangan persediaan sebesar harga pembelian asal supplier');
 if v_due>0 then
   insert into public.accounting_journal_lines(journal_id,account_code,debit,credit,memo)
   values(v_journal,'2200',v_due,0,'Pengurangan utang atas unit yang dikembalikan ke supplier');
 end if;
 if v_paid>0 then
   insert into public.accounting_journal_lines(journal_id,account_code,debit,credit,memo)
   values(v_journal,case when p_refund_received then '1000' else '1300' end,v_paid,0,
     case when p_refund_received then 'Pengembalian dana atas bagian pembelian yang sudah dibayar' else 'Piutang pengembalian dana atas bagian pembelian yang sudah dibayar' end);
 end if;
 insert into public.supplier_returns(return_number,supplier_name,return_date,total_value,refund_status,refund_account_code,
   refund_receivable_amount,notes,return_journal_id,refund_journal_id,created_by,refunded_at)
 values(v_number,v_supplier,v_date,v_total,case when p_refund_received then 'REFUNDED' else 'PENDING' end,
   case when p_refund_received then '1000' else null end,case when p_refund_received then 0 else v_paid end,
   nullif(trim(coalesce(p_notes,'')),''),v_journal,case when p_refund_received then v_journal else null end,
   v_user,case when p_refund_received then now() else null end) returning id into v_return;
 update public.accounting_journals set source_id=v_return where id=v_journal;
 insert into public.supplier_return_items(supplier_return_id,inventory_unit_id,source_receipt_id,unit_cost)
 select v_return,iu.id,iu.source_receipt_id,f.purchase_cost
 from public.inventory_units iu join public.inventory_unit_purchase_funding f on f.inventory_unit_id=iu.id
 where iu.id=any(p_unit_ids);
 for v_unit in
   select iu.id,iu.product_id,iu.variant_id,f.purchase_cost
   from public.inventory_units iu join public.inventory_unit_purchase_funding f on f.inventory_unit_id=iu.id
   where iu.id=any(p_unit_ids) for update of iu
 loop
   update public.inventory_units set is_present=false where id=v_unit.id and status='AVAILABLE' and is_present=true;
   if not found then raise exception 'Status unit berubah saat proses retur'; end if;
   insert into public.stock_ledger(inventory_unit_id,product_id,variant_id,movement_type,direction,quantity,unit_cost,source_type,source_id,occurred_at,created_by)
   values(v_unit.id,v_unit.product_id,v_unit.variant_id,'RETURN',-1,1,v_unit.purchase_cost,'SUPPLIER_RETURN',v_return,now(),v_user);
 end loop;
 return jsonb_build_object('return_id',v_return,'return_number',v_number,'supplier_name',v_supplier,
   'total_value',v_total,'paid_amount',v_paid,'payable_reversed',v_due,
   'refund_status',case when p_refund_received then 'REFUNDED' else 'PENDING' end);
end;
$$;

create or replace function private.receive_supplier_return_refund(p_return_id uuid,p_account_code text)
returns jsonb language plpgsql security definer set search_path=''
as $$
declare
 v_user uuid:=auth.uid(); v_return public.supplier_returns%rowtype; v_journal uuid;
 v_date date:=(timezone('Asia/Jakarta',now()))::date; v_amount numeric(18,2);
begin
 if v_user is null or not exists(select 1 from public.user_profiles where user_id=v_user and is_active) then raise exception 'Akun tidak aktif'; end if;
 select * into v_return from public.supplier_returns where id=p_return_id for update;
 if not found or v_return.refund_status<>'PENDING' then raise exception 'Retur tidak tersedia untuk penerimaan dana'; end if;
 v_amount:=coalesce(v_return.refund_receivable_amount,0);
 if v_amount<=0 then raise exception 'Tidak ada nilai pengembalian dana yang masih menjadi piutang'; end if;
 if exists(select 1 from public.accounting_closebooks where v_date between period_start and period_end) then raise exception 'Tanggal penerimaan dana berada pada periode yang sudah ditutup'; end if;
 v_journal:=gen_random_uuid();
 insert into public.accounting_journals(id,journal_number,journal_date,description,source_type,source_id,status,created_by)
 values(v_journal,'JRN-'||to_char(v_date,'YYYYMMDD')||'-'||lpad(nextval('public.accounting_journal_number_seq')::text,6,'0'),
   v_date,'Penerimaan pengembalian supplier '||v_return.return_number,'SUPPLIER_RETURN_REFUND',v_return.id,'POSTED',v_user);
 insert into public.accounting_journal_lines(journal_id,account_code,debit,credit,memo)
 values(v_journal,'1000',v_amount,0,'Dana pengembalian supplier diterima'),
       (v_journal,'1300',0,v_amount,'Pelunasan piutang pengembalian supplier');
 update public.supplier_returns set refund_status='REFUNDED',refund_account_code='1000',refund_journal_id=v_journal,
   refunded_at=now(),refund_receivable_amount=0 where id=p_return_id;
 return jsonb_build_object('return_id',p_return_id,'refund_status','REFUNDED','amount',v_amount,'account_code','1000');
end;
$$;

-- Backfill historic stock receipts as fully paid only where their posted stock journal credited cash.
insert into public.inventory_unit_purchase_funding(inventory_unit_id,receipt_id,source_type,purchase_cost,paid_amount,outstanding_amount)
select iu.id,iu.source_receipt_id,r.source_type,ri.unit_cost,
  case when exists(select 1 from public.accounting_journals j
    join public.accounting_journal_lines l on l.journal_id=j.id
    where j.source_type='STOCK_INPUT' and j.source_id=r.id and l.account_code='1000' and l.credit>0)
    then ri.unit_cost else 0 end,
  case when exists(select 1 from public.accounting_journals j
    join public.accounting_journal_lines l on l.journal_id=j.id
    where j.source_type='STOCK_INPUT' and j.source_id=r.id and l.account_code='1000' and l.credit>0)
    then 0 else ri.unit_cost end
from public.inventory_units iu
join public.stock_receipts r on r.id=iu.source_receipt_id
join public.stock_receipt_items ri on ri.receipt_id=r.id and ri.identifier_type=iu.identifier_type and ri.identifier=iu.identifier
where not exists(select 1 from public.inventory_unit_purchase_funding f where f.inventory_unit_id=iu.id)
  and r.source_type in ('SUPPLIER','CUSTOMER_BUYBACK','OTHER')
  and iu.status='AVAILABLE' and iu.is_present=true;
