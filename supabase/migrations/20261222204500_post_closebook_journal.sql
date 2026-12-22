create or replace function public.close_accounting_period(p_start date,p_end date)
returns jsonb language plpgsql security definer set search_path=''
as $$
declare v_user uuid:=auth.uid(); v_revenue numeric(16,2); v_cogs numeric(16,2); v_expenses numeric(16,2); v_profit numeric(16,2); v_close_id uuid; v_journal uuid; v_num text;
begin
 if v_user is null or not exists(select 1 from public.user_profiles where user_id=v_user and is_active) then raise exception 'Akun tidak aktif'; end if;
 if p_end<p_start or p_end-p_start>9 then raise exception 'Closebook maksimal 10 hari kalender'; end if;
 if exists(select 1 from public.accounting_closebooks where daterange(period_start,period_end+1,'[)') && daterange(p_start,p_end+1,'[)')) then raise exception 'Periode closebook bertabrakan dengan periode yang sudah ditutup'; end if;
 select coalesce(sum(total_amount),0),coalesce(sum(total_cost),0) into v_revenue,v_cogs from public.sales_transactions where (created_at at time zone 'Asia/Jakarta')::date between p_start and p_end;
 select coalesce(sum(amount),0) into v_expenses from public.accounting_expenses where expense_date between p_start and p_end;
 v_profit:=v_revenue-v_cogs-v_expenses;
 insert into public.accounting_closebooks(period_start,period_end,revenue,cogs,expenses,net_profit,closed_by) values(p_start,p_end,v_revenue,v_cogs,v_expenses,v_profit,v_user) returning id into v_close_id;
 v_num:='JRN-'||to_char(p_end,'YYYYMMDD')||'-'||lpad(nextval('public.sales_invoice_number_seq')::text,6,'0');
 insert into public.accounting_journals(journal_number,journal_date,description,source_type,source_id,created_by)
 values(v_num,p_end,'Closebook periode '||p_start||' sampai '||p_end,'CLOSEBOOK',v_close_id,v_user) returning id into v_journal;
 if v_profit>=0 then
  insert into public.accounting_journal_lines(journal_id,account_code,debit,credit,memo)
  values(v_journal,'4000',v_revenue,0,'Penutupan pendapatan periode'),
        (v_journal,'5000',0,v_cogs,'Penutupan HPP periode'),
        (v_journal,'6000',0,v_expenses,'Penutupan beban periode'),
        (v_journal,'3100',0,v_profit,'Laba bersih dipindahkan ke saldo laba');
 else
  insert into public.accounting_journal_lines(journal_id,account_code,debit,credit,memo)
  values(v_journal,'4000',v_revenue,0,'Penutupan pendapatan periode'),
        (v_journal,'3100',-v_profit,0,'Rugi bersih periode'),
        (v_journal,'5000',0,v_cogs,'Penutupan HPP periode'),
        (v_journal,'6000',0,v_expenses,'Penutupan beban periode');
 end if;
 return jsonb_build_object('period_start',p_start,'period_end',p_end,'revenue',v_revenue,'cogs',v_cogs,'expenses',v_expenses,'net_profit',v_profit,'journal_id',v_journal);
end;$$;

create or replace function public.post_profit_withdrawal(p_date date,p_amount numeric,p_description text)
returns uuid language plpgsql security definer set search_path=''
as $$
declare v_user uuid:=auth.uid(); v_available numeric(16,2); v_withdrawal uuid; v_journal uuid; v_num text;
begin
 if v_user is null or not exists(select 1 from public.user_profiles where user_id=v_user and is_active) then raise exception 'Akun tidak aktif'; end if;
 if p_amount<=0 or nullif(trim(p_description),'') is null then raise exception 'Data penarikan tidak valid'; end if;
 select coalesce(sum(net_profit),0) into v_available from public.accounting_closebooks;
 select v_available-coalesce(sum(amount),0) into v_available from public.accounting_profit_withdrawals;
 if p_amount>v_available then raise exception 'Penarikan melebihi laba bersih yang sudah ditutup. Laba tersedia: %',v_available; end if;
 v_num:='JRN-'||to_char(p_date,'YYYYMMDD')||'-'||lpad(nextval('public.sales_invoice_number_seq')::text,6,'0');
 insert into public.accounting_journals(journal_number,journal_date,description,source_type,created_by) values(v_num,p_date,p_description,'PROFIT_WITHDRAWAL',v_user) returning id into v_journal;
 insert into public.accounting_journal_lines(journal_id,account_code,debit,credit) values(v_journal,'3200',p_amount,0),(v_journal,'1000',0,p_amount);
 insert into public.accounting_profit_withdrawals(withdrawal_date,amount,description,journal_id,created_by) values(p_date,p_amount,p_description,v_journal,v_user) returning id into v_withdrawal;
 update public.accounting_journals set source_id=v_withdrawal where id=v_journal;
 return v_withdrawal;
end;$$;