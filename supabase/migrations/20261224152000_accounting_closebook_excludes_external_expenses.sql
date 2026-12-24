create or replace function private.close_accounting_period(p_start date, p_end date)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
 v_user uuid:=auth.uid();
 v_revenue numeric(16,2);
 v_cogs numeric(16,2);
 v_expenses numeric(16,2):=0;
 v_profit numeric(16,2);
 v_close_id uuid;
 v_journal uuid;
 v_num text;
begin
 if v_user is null or not exists(select 1 from public.user_profiles where user_id=v_user and is_active) then
  raise exception 'Akun tidak aktif';
 end if;
 if p_end<p_start or p_end-p_start>9 then
  raise exception 'Tutup buku maksimal 10 hari kalender';
 end if;
 if exists(select 1 from public.accounting_closebooks where daterange(period_start,period_end+1,'[)') && daterange(p_start,p_end+1,'[)')) then
  raise exception 'Periode tutup buku bertabrakan dengan periode yang sudah ditutup';
 end if;
 select coalesce(sum(total_amount),0),coalesce(sum(total_cost),0)
 into v_revenue,v_cogs
 from public.sales_transactions
 where (created_at at time zone 'Asia/Jakarta')::date between p_start and p_end;

 -- Beban operasional dikelola di luar ERP ESA CELL.
 v_expenses:=0;
 v_profit:=v_revenue-v_cogs;

 insert into public.accounting_closebooks(period_start,period_end,revenue,cogs,expenses,net_profit,closed_by)
 values(p_start,p_end,v_revenue,v_cogs,v_expenses,v_profit,v_user)
 returning id into v_close_id;

 v_num:='JRN-'||to_char(p_end,'YYYYMMDD')||'-'||lpad(nextval('public.accounting_journal_number_seq')::text,6,'0');
 insert into public.accounting_journals(journal_number,journal_date,description,source_type,source_id,created_by)
 values(v_num,p_end,'Tutup buku periode '||p_start||' sampai '||p_end,'CLOSEBOOK',v_close_id,v_user)
 returning id into v_journal;

 if v_profit>=0 then
  insert into public.accounting_journal_lines(journal_id,account_code,debit,credit,memo)
  select v_journal,x.code,x.debit,x.credit,x.memo
  from (values
   ('4000'::text,v_revenue,0::numeric,'Penutupan pendapatan periode'::text),
   ('5000',0::numeric,v_cogs,'Penutupan harga pokok penjualan'),
   ('3100',0::numeric,v_profit,'Laba bersih dipindahkan ke saldo laba')
  ) x(code,debit,credit,memo)
  where x.debit>0 or x.credit>0;
 else
  insert into public.accounting_journal_lines(journal_id,account_code,debit,credit,memo)
  select v_journal,x.code,x.debit,x.credit,x.memo
  from (values
   ('4000'::text,v_revenue,0::numeric,'Penutupan pendapatan periode'::text),
   ('3100',-v_profit,0::numeric,'Rugi bersih periode'),
   ('5000',0::numeric,v_cogs,'Penutupan harga pokok penjualan')
  ) x(code,debit,credit,memo)
  where x.debit>0 or x.credit>0;
 end if;

 return jsonb_build_object(
  'period_start',p_start,'period_end',p_end,'revenue',v_revenue,
  'cogs',v_cogs,'expenses',v_expenses,'net_profit',v_profit,'journal_id',v_journal
 );
end;
$function$;
