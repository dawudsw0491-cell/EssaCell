alter table public.accounting_journals drop constraint if exists accounting_journals_source_type_check;
alter table public.accounting_journals add constraint accounting_journals_source_type_check check(source_type in ('OPENING_CAPITAL','OPERATING_EXPENSE','PROFIT_WITHDRAWAL','SALES','STOCK_OPNAME','CLOSEBOOK','INVESTOR_CAPITAL'));

create or replace function public.verify_investor_capital_realization(p_realization_id uuid)
returns jsonb language plpgsql security definer set search_path=''
as $$
declare v_user uuid:=auth.uid(); v_r public.investor_capital_realizations%rowtype; v_amount numeric(16,2); v_committed numeric(16,2); v_verified numeric(16,2); v_journal uuid; v_num text; v_account text;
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
  if not exists(select 1 from public.capital_cash_movements where realization_id=p_realization_id and evidence_url=v_r.evidence_url) then raise exception 'Transaksi kas/bank atau bukti tidak ditemukan'; end if;
 end if;
 select commitment_amount into v_committed from public.investor_capital_commitments where id=v_r.commitment_id and status='ACTIVE' for update;
 if v_committed is null then raise exception 'Komitmen tidak aktif'; end if;
 select coalesce(sum(case when status='VERIFIED' then amount when id=p_realization_id then v_amount else 0 end),0)
 into v_verified from public.investor_capital_realizations where commitment_id=v_r.commitment_id;
 if v_verified>v_committed then raise exception 'Total realisasi melampaui komitmen'; end if;
 if v_r.realization_type in ('CASH','BANK') then
  v_account:=case when v_r.realization_type='CASH' then '1000' else '1010' end;
  v_num:='JRN-'||to_char(v_r.transaction_date,'YYYYMMDD')||'-'||lpad(nextval('public.sales_invoice_number_seq')::text,6,'0');
  insert into public.accounting_journals(journal_number,journal_date,description,source_type,source_id,created_by)
  values(v_num,v_r.transaction_date,'Realisasi modal investor','INVESTOR_CAPITAL',v_r.id,v_user) returning id into v_journal;
  insert into public.accounting_journal_lines(journal_id,account_code,debit,credit,memo)
  values(v_journal,v_account,v_amount,0,'Penerimaan modal investor'),(v_journal,'3000',0,v_amount,'Modal investor terverifikasi');
 end if;
 update public.investor_capital_realizations set amount=v_amount,status='VERIFIED',verified_by=v_user,verified_at=now() where id=p_realization_id;
 return jsonb_build_object('realization_id',p_realization_id,'verified_amount',v_amount,'status','VERIFIED');
end;$$;
revoke all on function public.verify_investor_capital_realization(uuid) from public,anon;
grant execute on function public.verify_investor_capital_realization(uuid) to authenticated;

create or replace function public.get_accounting_summary()
returns jsonb language sql stable set search_path=''
as $$
with capital as (
 select
  coalesce((select sum(iu.acquisition_cost) from public.inventory_units iu where iu.status='AVAILABLE' and iu.is_present=true),0)
  + coalesce((select sum(case when l.account_code in ('1000','1010') then l.debit-l.credit else 0 end)
    from public.accounting_journal_lines l join public.accounting_journals j on j.id=l.journal_id where j.status='POSTED'),0) amount
),
sales as(select coalesce(sum(total_amount),0) revenue,coalesce(sum(total_cost),0) cogs from public.sales_transactions),
expenses as(select coalesce(sum(amount),0) amount from public.accounting_expenses),
closed as(select coalesce(sum(net_profit),0) amount from public.accounting_closebooks),
withdrawn as(select coalesce(sum(amount),0) amount from public.accounting_profit_withdrawals)
select jsonb_build_object('capital',capital.amount,'revenue',sales.revenue,'cogs',sales.cogs,'expenses',expenses.amount,'operating_profit',sales.revenue-sales.cogs-expenses.amount,'closed_profit',closed.amount,'withdrawn_profit',withdrawn.amount,'available_profit',closed.amount-withdrawn.amount)
from capital,sales,expenses,closed,withdrawn;
$$;
revoke all on function public.get_accounting_summary() from public,anon;
grant execute on function public.get_accounting_summary() to authenticated;