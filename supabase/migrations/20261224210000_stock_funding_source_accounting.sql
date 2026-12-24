-- Stock source classification and atomic cash/inventory accounting.
alter table public.stock_receipts
  add column if not exists funding_source text not null default 'OPENING_STOCK',
  add column if not exists funding_account_code text,
  add constraint stock_receipts_funding_source_check
    check (funding_source in ('OPENING_STOCK','CAPITAL_CASH','CAPITAL_BANK')),
  add constraint stock_receipts_funding_account_check
    check ((funding_source='CAPITAL_CASH' and funding_account_code='1000')
        or (funding_source='CAPITAL_BANK' and funding_account_code='1010')
        or (funding_source='OPENING_STOCK' and funding_account_code is null));

alter function private.save_stock_input(jsonb) rename to save_stock_input_core;

create or replace function private.save_stock_input(p_payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path=''
as $$
declare
 v_result jsonb;
 v_receipt_id uuid;
 v_source text := coalesce(p_payload->>'funding_source','OPENING_STOCK');
 v_account text := nullif(p_payload->>'funding_account_code','');
 v_total numeric(16,2);
 v_balance numeric(16,2);
 v_user uuid := auth.uid();
 v_date date := (p_payload->>'received_at')::date;
 v_journal_id uuid;
 v_journal_no text;
begin
 if v_user is null or not exists(select 1 from public.user_profiles where user_id=v_user and is_active) then
  raise exception 'Akun tidak aktif';
 end if;
 if v_source not in ('OPENING_STOCK','CAPITAL_CASH','CAPITAL_BANK') then
  raise exception 'Sumber pendanaan stok tidak valid';
 end if;
 if (v_source='CAPITAL_CASH' and v_account<>'1000')
    or (v_source='CAPITAL_BANK' and v_account<>'1010')
    or (v_source='OPENING_STOCK' and v_account is not null) then
  raise exception 'Akun pendanaan tidak sesuai dengan sumber stok';
 end if;
 select coalesce(sum((u->>'unit_cost')::numeric),0)
 into v_total
 from jsonb_array_elements(p_payload->'items') item
 cross join lateral jsonb_array_elements(item->'units') u;
 if v_total<=0 then raise exception 'Total HPP stok harus lebih dari nol'; end if;
 if v_source in ('CAPITAL_CASH','CAPITAL_BANK') then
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
   'STOCK_OPNAME',v_receipt_id,'POSTED',v_user);
 insert into public.accounting_journal_lines(journal_id,account_code,debit,credit,memo)
 values(v_journal_id,'1100',v_total,0,
   case when v_source='OPENING_STOCK' then 'Persediaan awal toko' else 'Persediaan dari modal kas/bank' end);
 if v_source='OPENING_STOCK' then
  insert into public.accounting_journal_lines(journal_id,account_code,debit,credit,memo)
  values(v_journal_id,'3000',0,v_total,'Ekuitas pembukaan berupa stok awal');
 else
  insert into public.accounting_journal_lines(journal_id,account_code,debit,credit,memo)
  values(v_journal_id,v_account,0,v_total,'Pengeluaran kas/bank untuk pembelian stok');
 end if;
 return v_result || jsonb_build_object('funding_source',v_source,'accounting_journal',v_journal_no,'accounting_amount',v_total);
end;
$$;

revoke all on function private.save_stock_input(jsonb) from public,anon,authenticated;
grant execute on function private.save_stock_input(jsonb) to authenticated;
create or replace function public.save_stock_input(p_payload jsonb)
returns jsonb language sql security invoker set search_path=''
as $$ select private.save_stock_input(p_payload); $$;
revoke all on function public.save_stock_input(jsonb) from public,anon;
grant execute on function public.save_stock_input(jsonb) to authenticated;

create or replace function public.get_accounting_summary()
returns jsonb
language sql
stable
set search_path=''
as $$
with capital as (
 select coalesce(sum(l.credit-l.debit),0) amount
 from public.accounting_journal_lines l
 join public.accounting_journals j on j.id=l.journal_id
 where l.account_code='3000' and j.status='POSTED'
),
sales as (
 select coalesce(sum(total_amount),0) revenue,coalesce(sum(total_cost),0) cogs
 from public.sales_transactions
),
expenses as (
 select 0::numeric amount
),
closed as (
 select coalesce(sum(net_profit),0) amount from public.accounting_closebooks
),
withdrawn as (
 select coalesce(sum(amount),0) amount from public.accounting_profit_withdrawals
)
select jsonb_build_object(
 'capital',capital.amount,'revenue',sales.revenue,'cogs',sales.cogs,
 'expenses',expenses.amount,'operating_profit',sales.revenue-sales.cogs,
 'closed_profit',closed.amount,'withdrawn_profit',withdrawn.amount,
 'available_profit',closed.amount-withdrawn.amount
)
from capital,sales,expenses,closed,withdrawn;
$$;
