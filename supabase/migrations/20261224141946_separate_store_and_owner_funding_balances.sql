insert into public.accounting_accounts(code,name,account_type,is_system)
values ('1200','Kas Modal Owner','ASSET',true),('1210','Bank Modal Owner','ASSET',true)
on conflict (code) do update set name=excluded.name,account_type=excluded.account_type,is_system=true;

alter table public.stock_receipts drop constraint if exists stock_receipts_funding_source_check;
alter table public.stock_receipts drop constraint if exists stock_receipts_funding_account_check;
alter table public.stock_receipts add constraint stock_receipts_funding_source_check
check (funding_source = any (array['OPENING_STOCK','STORE_CASH','STORE_BANK','OWNER_CASH','OWNER_BANK']));
alter table public.stock_receipts add constraint stock_receipts_funding_account_check
check ((funding_source='OPENING_STOCK' and funding_account_code is null) or
(funding_source='STORE_CASH' and funding_account_code='1000') or
(funding_source='STORE_BANK' and funding_account_code='1010') or
(funding_source='OWNER_CASH' and funding_account_code='1200') or
(funding_source='OWNER_BANK' and funding_account_code='1210'));

do $$
declare v_def text;
begin
 v_def:=pg_get_functiondef('private.save_stock_input(jsonb)'::regprocedure);
 v_def:=replace(v_def,$a$if v_source not in ('OPENING_STOCK','CAPITAL_CASH','CAPITAL_BANK') then$a$,$a$if v_source not in ('OPENING_STOCK','STORE_CASH','STORE_BANK','OWNER_CASH','OWNER_BANK') then$a$);
 v_def:=replace(v_def,$a$if (v_source='CAPITAL_CASH' and v_account<>'1000')
    or (v_source='CAPITAL_BANK' and v_account<>'1010')
    or (v_source='OPENING_STOCK' and v_account is not null) then$a$,$a$if (v_source='STORE_CASH' and v_account<>'1000') or (v_source='STORE_BANK' and v_account<>'1010') or (v_source='OWNER_CASH' and v_account<>'1200') or (v_source='OWNER_BANK' and v_account<>'1210') or (v_source='OPENING_STOCK' and v_account is not null) then$a$);
 v_def:=replace(v_def,$a$if v_source in ('CAPITAL_CASH','CAPITAL_BANK') then$a$,$a$if v_source in ('STORE_CASH','STORE_BANK','OWNER_CASH','OWNER_BANK') then$a$);
 execute v_def;
end $$;

do $$
declare v_def text;
begin
 v_def:=pg_get_functiondef('public.create_cash_capital_realization(uuid,text,numeric,date,text,text)'::regprocedure);
 v_def:=replace(v_def,$a$case when p_type='CASH' then '1000' else '1010' end$a$,$a$case when p_type='CASH' then '1200' else '1210' end$a$);
 execute v_def;
end $$;
