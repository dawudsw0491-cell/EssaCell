-- Restore supplier refunds to the same funding account used by the original receipt.
do $migration$
declare
  v_return_id uuid;
  v_journal_id uuid;
  v_receipt_account text;
  v_changed integer;
  v_def text;
begin
  alter table public.supplier_returns drop constraint supplier_returns_check;
  alter table public.supplier_returns add constraint supplier_returns_check check (
    (refund_status='PENDING' and refund_account_code is null and refund_journal_id is null and refunded_at is null)
    or (refund_status='REFUNDED' and refund_account_code = any(array['1000','1010','1200','1210']) and refund_journal_id is not null and refunded_at is not null)
  );

  select sr.id,sr.return_journal_id,r.funding_account_code
    into v_return_id,v_journal_id,v_receipt_account
  from public.supplier_returns sr
  join public.supplier_return_items sri on sri.supplier_return_id=sr.id
  join public.stock_receipts r on r.id=sri.source_receipt_id
  where sr.return_number='RTS-20261225-E8E345'
  group by sr.id,sr.return_journal_id,r.funding_account_code;

  if v_return_id is not null then
    if v_receipt_account not in ('1000','1010','1200','1210') then
      raise exception 'Akun sumber dana penerimaan asli tidak valid: %',v_receipt_account;
    end if;
    update public.accounting_journal_lines
       set account_code=v_receipt_account,
           memo='Pengembalian dana retur supplier ke rekening sumber pembelian'
     where journal_id=v_journal_id and account_code='1010'
       and debit=16500000 and credit=0;
    get diagnostics v_changed = row_count;
    if v_changed<>1 then
      raise exception 'Jurnal retur historis tidak cocok untuk koreksi aman. Baris berubah: %',v_changed;
    end if;
    update public.supplier_returns
       set refund_account_code=v_receipt_account
     where id=v_return_id;
  end if;

  -- Make new supplier returns derive the refund destination from the original receipt.
  v_def:=pg_get_functiondef('private.create_supplier_return(uuid[],boolean,text,text)'::regprocedure);
  v_def:=replace(v_def,'v_account text;','v_account text; v_funding_account text; v_funding_count integer;');
  v_def:=replace(v_def,
    'if p_refund_received and p_refund_account_code not in (''1000'',''1010'') then
    raise exception ''Pilih kas atau bank penerima pengembalian dana'';
  end if;',
    '');
  v_def:=replace(v_def,
    'select min(r.source_name),sum(ri.unit_cost)
  into v_supplier,v_total',
    'select min(r.source_name),sum(ri.unit_cost)
  into v_supplier,v_total');
  -- Derive one original funding account for this supplier return; mixed-source returns are split into separate returns.
  v_def:=replace(v_def,
    'if v_supplier is null
     or (select count(*) from public.inventory_units where id=any(p_unit_ids)) <> array_length(p_unit_ids,1)',
    'select min(coalesce(r.funding_account_code,case r.funding_source when ''OWNER_CASH'' then ''1200'' when ''OWNER_BANK'' then ''1210'' when ''STORE_CASH'' then ''1000'' when ''STORE_BANK'' then ''1010'' end)),
           count(distinct coalesce(r.funding_account_code,case r.funding_source when ''OWNER_CASH'' then ''1200'' when ''OWNER_BANK'' then ''1210'' when ''STORE_CASH'' then ''1000'' when ''STORE_BANK'' then ''1010'' end))
      into v_funding_account,v_funding_count
      from public.inventory_units iu join public.stock_receipts r on r.id=iu.source_receipt_id
      where iu.id=any(p_unit_ids);
  if v_funding_account not in (''1000'',''1010'',''1200'',''1210'') or v_funding_count<>1 then
    raise exception ''Unit retur harus berasal dari satu sumber rekening modal/kas yang valid; pisahkan retur berdasarkan sumber dana'';
  end if;

  if v_supplier is null
     or (select count(*) from public.inventory_units where id=any(p_unit_ids)) <> array_length(p_unit_ids,1)');
  v_def:=replace(v_def,
    'v_account:=case when p_refund_received then p_refund_account_code else ''1300'' end;',
    'v_account:=case when p_refund_received then v_funding_account else ''1300'' end;');
  v_def:=replace(v_def,
    'case when p_refund_received then p_refund_account_code else null end,',
    'v_funding_account,');
  if position('v_funding_account' in v_def)=0 then
    raise exception 'Gagal menyiapkan fungsi retur supplier';
  end if;
  execute v_def;

  -- Pending refunds must also be paid back to the original source account, not a user-selected unrelated account.
  v_def:=pg_get_functiondef('private.receive_supplier_return_refund(uuid,text)'::regprocedure);
  v_def:=replace(v_def,
    'if p_account_code not in (''1000'',''1010'') then raise exception ''Pilih kas atau bank penerima''; end if;',
    '');
  v_def:=replace(v_def,
    'if not found or v_return.refund_status<>''PENDING'' then raise exception ''Retur tidak tersedia untuk penerimaan dana''; end if;
 select min(coalesce(r.funding_account_code,case r.funding_source when ''OWNER_CASH'' then ''1200'' when ''OWNER_BANK'' then ''1210'' when ''STORE_CASH'' then ''1000'' when ''STORE_BANK'' then ''1010'' end)) into v_return.refund_account_code from public.supplier_return_items sri join public.stock_receipts r on r.id=sri.source_receipt_id where sri.supplier_return_id=p_return_id;
 if v_return.refund_account_code not in (''1000'',''1010'',''1200'',''1210'') then raise exception ''Akun sumber dana retur tidak valid''; end if;',
    'if not found or v_return.refund_status<>''PENDING'' then raise exception ''Retur tidak tersedia untuk penerimaan dana''; end if;
 if v_return.refund_account_code not in (''1000'',''1010'',''1200'',''1210'') then raise exception ''Akun sumber dana retur tidak valid''; end if;');
  v_def:=replace(v_def,'values(v_journal,p_account_code,v_return.total_value,0,',
    'values(v_journal,v_return.refund_account_code,v_return.total_value,0,');
  v_def:=replace(v_def,
    'set refund_status=''REFUNDED'',refund_account_code=p_account_code,refund_journal_id=v_journal,refunded_at=now()',
    'set refund_status=''REFUNDED'',refund_journal_id=v_journal,refunded_at=now()');
  execute v_def;

  -- Dashboard modal card basis: actual owner cash/bank balance, not contributed-capital account.
  v_def:=pg_get_functiondef('public.get_accounting_summary()'::regprocedure);
  v_def:=replace(v_def,
    '''capital'',coalesce((select credit-debit from account_balances where code=''3000''),0),',
    '''capital'',coalesce((select debit-credit from account_balances where code=''1200''),0)+coalesce((select debit-credit from account_balances where code=''1210''),0),');
  if position('where code=''1200''' in v_def)=0 then raise exception 'Gagal memperbarui sumber modal Dashboard'; end if;
  execute v_def;
end
$migration$;
