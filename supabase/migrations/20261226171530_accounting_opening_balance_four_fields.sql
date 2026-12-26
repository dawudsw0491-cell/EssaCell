create or replace function private.post_opening_capital_with_notes(p_amount numeric, p_date date, p_notes text default null)
returns uuid
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_user uuid := auth.uid();
  v_journal uuid;
begin
  if v_user is null or not exists (
    select 1 from public.user_profiles where user_id = v_user and is_active
  ) then
    raise exception 'Akun tidak aktif';
  end if;

  v_journal := private.post_opening_capital(p_amount, p_date);

  update public.accounting_journals
  set description = case
    when nullif(trim(coalesce(p_notes, '')), '') is null then 'Pencatatan Saldo Modal Awal Kas/Bank Toko'
    else 'Pencatatan Saldo Modal Awal Kas/Bank Toko — ' || trim(p_notes)
  end
  where id = v_journal;

  return v_journal;
end;
$function$;

create or replace function public.post_opening_capital_with_notes(p_amount numeric, p_date date, p_notes text default null)
returns uuid
language sql
set search_path to ''
as $function$
  select private.post_opening_capital_with_notes($1, $2, $3);
$function$;

revoke all on function private.post_opening_capital_with_notes(numeric, date, text) from public, anon, authenticated;
grant execute on function private.post_opening_capital_with_notes(numeric, date, text) to authenticated, service_role;
revoke all on function public.post_opening_capital_with_notes(numeric, date, text) from public, anon;
grant execute on function public.post_opening_capital_with_notes(numeric, date, text) to authenticated, service_role;
