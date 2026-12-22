create or replace function public.post_opening_capital(p_amount numeric,p_date date default (timezone('Asia/Jakarta',now()))::date)
returns uuid language plpgsql security definer set search_path=''
as $$
declare v_user uuid:=auth.uid(); v_journal uuid; v_num text;
begin
 if v_user is null or not exists(select 1 from public.user_profiles where user_id=v_user and is_active) then raise exception 'Akun tidak aktif'; end if;
 if p_amount<=0 then raise exception 'Modal harus lebih besar dari nol'; end if;
 perform pg_advisory_xact_lock(hashtext('accounting_opening_capital'));
 if exists(select 1 from public.accounting_journals where source_type='OPENING_CAPITAL') then raise exception 'Modal awal sudah pernah dicatat'; end if;
 v_num:='JRN-'||to_char(p_date,'YYYYMMDD')||'-'||lpad(nextval('public.sales_invoice_number_seq')::text,6,'0');
 insert into public.accounting_journals(journal_number,journal_date,description,source_type,created_by) values(v_num,p_date,'Pencatatan Modal Awal','OPENING_CAPITAL',v_user) returning id into v_journal;
 insert into public.accounting_journal_lines(journal_id,account_code,debit,credit) values(v_journal,'1000',p_amount,0),(v_journal,'3000',0,p_amount);
 return v_journal;
end;$$;

create or replace function public.post_profit_withdrawal(p_date date,p_amount numeric,p_description text)
returns uuid language plpgsql security definer set search_path=''
as $$
declare v_user uuid:=auth.uid(); v_available numeric(16,2); v_withdrawal uuid; v_journal uuid; v_num text;
begin
 if v_user is null or not exists(select 1 from public.user_profiles where user_id=v_user and is_active) then raise exception 'Akun tidak aktif'; end if;
 if p_amount<=0 or nullif(trim(p_description),'') is null then raise exception 'Data penarikan tidak valid'; end if;
 perform pg_advisory_xact_lock(hashtext('accounting_profit_withdrawal'));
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