alter table public.inventory_unit_purchase_funding
  add column if not exists cancelled_at timestamptz,
  add column if not exists cancelled_by uuid references auth.users(id),
  add column if not exists cancellation_journal_id uuid references public.accounting_journals(id);

alter table public.inventory_unit_purchase_funding
  drop constraint if exists inventory_unit_purchase_funding_cancelled_state_check;
alter table public.inventory_unit_purchase_funding
  add constraint inventory_unit_purchase_funding_cancelled_state_check
  check ((cancelled_at is null and cancelled_by is null and cancellation_journal_id is null)
      or (cancelled_at is not null and cancelled_by is not null and cancellation_journal_id is not null));

alter table public.accounting_journals
  drop constraint if exists accounting_journals_source_type_check;
alter table public.accounting_journals
  add constraint accounting_journals_source_type_check
  check (source_type = any (array[
    'OPENING_CAPITAL','OWNER_CAPITAL','OWNER_TRANSFER','OPERATING_EXPENSE',
    'SALES','STOCK_OPNAME','STOCK_INPUT','INVESTOR_CAPITAL','CASH_FLOW',
    'SUPPLIER_RETURN','SUPPLIER_RETURN_REFUND','CUSTOMER_RETURN',
    'CUSTOMER_RETURN_REFUND','CUSTOMER_RETURN_REVERSAL','CUSTOMER_BUYBACK',
    'UNIT_PURCHASE_PAYABLE_SETTLEMENT','STOCK_ADJUSTMENT','STOCK_INPUT_CANCELLATION'
  ]));

alter table public.inventory_unit_audit
  drop constraint if exists inventory_unit_audit_action_check;
alter table public.inventory_unit_audit
  add constraint inventory_unit_audit_action_check
  check (action = any (array[
    'IDENTIFIER_UPDATED','UNIT_VOIDED','UNIT_MARKED_MISSING',
    'UNIT_DETAILS_UPDATED','STOCK_INPUT_CANCELLED'
  ]));

create or replace function private.cancel_stock_input_unit(p_unit_id uuid, p_reason text)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_user_id uuid := auth.uid();
  v_unit public.inventory_units%rowtype;
  v_funding public.inventory_unit_purchase_funding%rowtype;
  v_receipt public.stock_receipts%rowtype;
  v_original_journal public.accounting_journals%rowtype;
  v_journal uuid;
  v_number text;
  v_date date := (timezone('Asia/Jakarta', now()))::date;
  v_reason text := trim(coalesce(p_reason,''));
  v_unit_cost numeric(18,2);
  v_paid numeric(18,2);
  v_outstanding numeric(18,2);
begin
  if v_user_id is null or not exists (
    select 1 from public.user_profiles where user_id=v_user_id and is_active=true
  ) then
    raise exception 'Akun tidak aktif atau profil pengguna tidak ditemukan';
  end if;
  if length(v_reason) not between 3 and 500 then
    raise exception 'Alasan pembatalan wajib diisi (3-500 karakter)';
  end if;

  perform pg_advisory_xact_lock(hashtextextended('stock-input-cancel:'||p_unit_id::text,0));

  select * into v_unit
  from public.inventory_units where id=p_unit_id for update;
  if not found then raise exception 'Unit stok tidak ditemukan'; end if;
  if v_unit.status <> 'AVAILABLE' or v_unit.is_present is not true then
    raise exception 'Hanya unit AVAILABLE yang masih hadir secara fisik dapat dibatalkan';
  end if;
  if v_unit.source_receipt_id is null then
    raise exception 'Unit tidak berasal dari Stock Input';
  end if;

  if exists (
    select 1 from public.stock_ledger
    where inventory_unit_id=v_unit.id
      and not (movement_type='STOCK_INPUT' and source_type='STOCK_RECEIPT')
  ) then
    raise exception 'Unit sudah memiliki pergerakan lanjutan. Gunakan alur transaksi asal untuk koreksi';
  end if;
  if (select count(*) from public.stock_ledger
      where inventory_unit_id=v_unit.id
        and movement_type='STOCK_INPUT'
        and source_type='STOCK_RECEIPT'
        and source_id=v_unit.source_receipt_id) <> 1 then
    raise exception 'Riwayat penerimaan unit tidak lengkap atau tidak cocok';
  end if;

  select * into v_receipt from public.stock_receipts
  where id=v_unit.source_receipt_id for update;
  if not found then raise exception 'Data penerimaan asal tidak ditemukan'; end if;

  select * into v_funding
  from public.inventory_unit_purchase_funding
  where inventory_unit_id=v_unit.id for update;
  if not found then raise exception 'Catatan pendanaan unit tidak ditemukan; pembatalan ditolak';
  end if;
  if v_funding.cancelled_at is not null then
    raise exception 'Unit ini sudah pernah dibatalkan';
  end if;
  v_unit_cost := round(v_unit.acquisition_cost,2);
  if round(v_funding.purchase_cost,2) <> v_unit_cost
     or round(v_funding.paid_amount+v_funding.outstanding_amount,2) <> v_unit_cost then
    raise exception 'Harga modal dan pendanaan unit tidak cocok. Rekonsiliasi diperlukan sebelum pembatalan';
  end if;
  if v_funding.receipt_id <> v_unit.source_receipt_id
     or v_funding.source_type <> v_receipt.source_type then
    raise exception 'Sumber pendanaan tidak cocok dengan penerimaan asal';
  end if;
  if v_funding.funding_account_code <> '1000' then
    raise exception 'Akun pengembalian dana tidak dapat dipastikan dari catatan pendanaan';
  end if;

  select * into v_original_journal
  from public.accounting_journals
  where source_type='STOCK_INPUT'
    and source_id=v_unit.source_receipt_id
    and status='POSTED'
  for update;
  if not found then raise exception 'Jurnal penerimaan asal tidak ditemukan atau tidak berstatus POSTED';
  end if;
  if abs((select coalesce(sum(debit-credit),0)
          from public.accounting_journal_lines where journal_id=v_original_journal.id)) > 0.01 then
    raise exception 'Jurnal penerimaan asal tidak seimbang';
  end if;
  if (select coalesce(sum(debit),0) from public.accounting_journal_lines
      where journal_id=v_original_journal.id and account_code='1100') < v_unit_cost then
    raise exception 'Nilai persediaan pada jurnal asal tidak mencukupi untuk pembalikan unit';
  end if;

  v_paid := round(v_funding.paid_amount,2);
  v_outstanding := round(v_funding.outstanding_amount,2);
  v_journal := gen_random_uuid();
  v_number := 'SIC-'||to_char(v_date,'YYYYMMDD')||'-'||upper(substr(replace(v_journal::text,'-',''),1,8));

  insert into public.accounting_journals(
    id,journal_number,journal_date,description,source_type,source_id,status,created_by
  ) values (
    v_journal,v_number,v_date,
    'Pembatalan Stock Input unit '||v_unit.unit_sku,
    'STOCK_INPUT_CANCELLATION',v_unit.id,'POSTED',v_user_id
  );

  if v_paid > 0 then
    insert into public.accounting_journal_lines(journal_id,account_code,debit,credit,memo)
    values(v_journal,'1000',v_paid,0,'Pengembalian dana pembelian unit ke Kas Toko');
  end if;
  if v_outstanding > 0 then
    insert into public.accounting_journal_lines(journal_id,account_code,debit,credit,memo)
    values(v_journal,'2200',v_outstanding,0,'Pembatalan utang pembelian unit yang belum dibayar');
  end if;
  insert into public.accounting_journal_lines(journal_id,account_code,debit,credit,memo)
  values(v_journal,'1100',0,v_unit_cost,'Pengurangan persediaan dari pembatalan Stock Input');

  update public.inventory_unit_purchase_funding
  set cancelled_at=now(),cancelled_by=v_user_id,cancellation_journal_id=v_journal
  where inventory_unit_id=v_unit.id;

  update public.inventory_units set is_present=false where id=v_unit.id;

  insert into public.stock_ledger(
    inventory_unit_id,product_id,variant_id,movement_type,direction,quantity,
    unit_cost,source_type,source_id,occurred_at,created_by
  ) values (
    v_unit.id,v_unit.product_id,v_unit.variant_id,'REVERSAL',-1,1,
    v_unit_cost,'STOCK_INPUT_CANCELLATION',v_unit.id,now(),v_user_id
  );

  insert into public.inventory_unit_audit(
    inventory_unit_id,action,reason,before_data,after_data,changed_by
  ) values (
    v_unit.id,'STOCK_INPUT_CANCELLED',v_reason,
    jsonb_build_object(
      'status',v_unit.status,'is_present',v_unit.is_present,
      'acquisition_cost',v_unit.acquisition_cost,'source_receipt_id',v_unit.source_receipt_id,
      'paid_amount',v_paid,'outstanding_amount',v_outstanding
    ),
    jsonb_build_object(
      'status',v_unit.status,'is_present',false,
      'acquisition_cost',v_unit.acquisition_cost,'source_receipt_id',v_unit.source_receipt_id,
      'paid_refunded_to_store',v_paid,'payable_reversed',v_outstanding,
      'journal_id',v_journal,'journal_number',v_number
    ),
    v_user_id
  );

  return jsonb_build_object(
    'unit_id',v_unit.id,'journal_id',v_journal,'journal_number',v_number,
    'inventory_value_reversed',v_unit_cost,'cash_returned',v_paid,
    'payable_reversed',v_outstanding,'cancelled',true
  );
end;
$function$;

create or replace function public.cancel_stock_input_unit(p_unit_id uuid, p_reason text)
returns jsonb
language sql
security invoker
set search_path to ''
as $function$
  select private.cancel_stock_input_unit(p_unit_id,p_reason);
$function$;

create or replace function private.settle_unit_purchase_payables()
returns numeric
language plpgsql
security definer
set search_path to ''
as $function$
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
  from public.inventory_unit_purchase_funding
  where outstanding_amount>0 and cancelled_at is null;
  v_settle:=least(greatest(v_cash,0),v_due);
  if v_settle<=0 then return 0; end if;
  v_journal:=gen_random_uuid();
  insert into public.accounting_journals(
    id,journal_number,journal_date,description,source_type,source_id,status,created_by
  ) values (
    v_journal,
    'UPY-'||to_char(v_date,'YYYYMMDD')||'-'||upper(substr(replace(v_journal::text,'-',''),1,8)),
    v_date,'Pelunasan otomatis utang pembelian unit',
    'UNIT_PURCHASE_PAYABLE_SETTLEMENT',null,'POSTED',auth.uid()
  );
  insert into public.accounting_journal_lines(journal_id,account_code,debit,credit,memo)
  values(v_journal,'2200',v_settle,0,'Pelunasan utang pembelian unit secara otomatis'),
        (v_journal,'1000',0,v_settle,'Penggunaan saldo kas toko untuk pelunasan pembelian unit');
  v_remaining:=v_settle;
  for v_row in
    select inventory_unit_id,outstanding_amount
    from public.inventory_unit_purchase_funding
    where outstanding_amount>0 and cancelled_at is null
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
$function$;

grant execute on function public.cancel_stock_input_unit(uuid,text) to authenticated;
grant execute on function private.cancel_stock_input_unit(uuid,text) to authenticated;
