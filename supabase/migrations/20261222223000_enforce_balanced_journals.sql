create or replace function private.assert_accounting_journal_balanced()
returns trigger language plpgsql security definer set search_path=''
as $$
declare v_id uuid; v_debit numeric(16,2); v_credit numeric(16,2);
begin
 v_id:=case when tg_op='DELETE' then old.journal_id else new.journal_id end;
 select coalesce(sum(debit),0),coalesce(sum(credit),0) into v_debit,v_credit
 from public.accounting_journal_lines where journal_id=v_id;
 if v_debit<>v_credit then raise exception 'Jurnal tidak seimbang: debit %, kredit %',v_debit,v_credit; end if;
 return null;
end;$$;
drop trigger if exists accounting_journal_lines_balance_check on public.accounting_journal_lines;
create constraint trigger accounting_journal_lines_balance_check
after insert or update or delete on public.accounting_journal_lines
deferrable initially deferred
for each row execute function private.assert_accounting_journal_balanced();