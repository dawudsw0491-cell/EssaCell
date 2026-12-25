create or replace function private.save_stock_input(p_payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
 v_result jsonb;
 v_receipt_id uuid;
 v_source text := coalesce(p_payload->>'funding_source','OPENING_STOCK');
 v_account text := nullif(p_payload->>'funding_account_code','');
 v_total numeric(16,2);
 v_balance numeric(16,2);
 v_user uuid := auth.uid();
 v_date date := ((p_payload->>'received_at')::timestamptz at time zone 'Asia/Jakarta')::date;
 v_journal_id uuid;
 v_journal_no text;
begin
 if v_user is null or not exists(select 1 from public.user_profiles where user_id=v_user and is_active) then
  raise exception 'Akun tidak aktif';
 end if;
 if v_source not in ('OPENING_STOCK','STORE_CASH','STORE_BANK','OWNER_CASH','OWNER_BANK') then
  raise exception 'Sumber pendanaan stok tidak valid';
 end if;
 if (v_source='STORE_CASH' and v_account<>'1000') or (v_source='STORE_BANK' and v_account<>'1010') or (v_source='OWNER_CASH' and v_account<>'1200') or (v_source='OWNER_BANK' and v_account<>'1210') or (v_source='OPENING_STOCK' and v_account is not null) then
  raise exception 'Akun pendanaan tidak sesuai dengan sumber stok';
 end if;
 select coalesce(sum((u->>'unit_cost')::numeric),0)
 into v_total
 from jsonb_array_elements(p_payload->'items') item
 cross join lateral jsonb_array_elements(item->'units') u;
 if v_total<=0 then raise exception 'Total HPP stok harus lebih dari nol'; end if;
 if v_source in ('STORE_CASH','STORE_BANK','OWNER_CASH','OWNER_BANK') then
  select coalesce(sum(l.debit-l.credit),0) into v_balance
  from public.accounting_journal_lines l
  join public.accounting_journals j on j.id=l.journal_id
  where l.account_code=v_account and j.status='POSTED';
  if v_balance<v_total then
   raise exception 'Saldo akun % tidak mencukupi. Saldo tersedia %, kebutuhan %',v_account,v_balance,v_total;
  end if;
 end if;

 v_result := private.save_stock_input_core(p_payload);
 v_receipt_id := (v_result->>'receipt_id')::uuid;
 update public.stock_receipts
 set funding_source=v_source,
     funding_account_code=v_account
 where id=v_receipt_id;

 v_journal_id:=gen_random_uuid();
 v_journal_no:='STK-'||to_char(v_date,'YYYYMMDD')||'-'||upper(substr(replace(v_journal_id::text,'-',''),1,8));
 insert into public.accounting_journals(id,journal_number,journal_date,description,source_type,source_id,status,created_by)
 values(v_journal_id,v_journal_no,v_date,
   case when v_source='OPENING_STOCK' then 'Pengakuan stok awal toko'
        else 'Pembelian stok menggunakan saldo modal' end,
   'STOCK_INPUT',v_receipt_id,'POSTED',v_user);
 insert into public.accounting_journal_lines(journal_id,account_code,debit,credit,memo)
 values(v_journal_id,'1100',v_total,0,
   case when v_source='OPENING_STOCK' then 'Persediaan awal toko' else 'Persediaan dari modal kas/bank' end);
 if v_source='OPENING_STOCK' then
  insert into public.accounting_journal_lines(journal_id,account_code,debit,credit,memo)
  values(v_journal_id,'3900',0,v_total,'Ekuitas pembukaan berupa stok awal');
 else
  insert into public.accounting_journal_lines(journal_id,account_code,debit,credit,memo)
  values(v_journal_id,v_account,0,v_total,'Pengeluaran kas/bank untuk pembelian stok');
 end if;
 return v_result || jsonb_build_object('funding_source',v_source,'accounting_journal',v_journal_no,'accounting_amount',v_total);
end;
$function$;
