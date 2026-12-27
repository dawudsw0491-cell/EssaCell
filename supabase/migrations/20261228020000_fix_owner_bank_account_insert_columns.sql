create or replace function public.save_owner_bank_account(
  p_bank_name text,
  p_account_number text,
  p_account_holder text
)
returns uuid
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_user uuid := auth.uid();
  v_id uuid;
  v_account_number text := regexp_replace(trim(coalesce(p_account_number,'')), '[^0-9]', '', 'g');
begin
  if v_user is null or not exists (
    select 1 from public.user_profiles
    where user_id = v_user and is_active is true
  ) then
    raise exception 'Akun tidak aktif';
  end if;

  if nullif(trim(coalesce(p_bank_name,'')), '') is null
     or nullif(v_account_number, '') is null
     or nullif(trim(coalesce(p_account_holder,'')), '') is null then
    raise exception 'Nama bank, nomor rekening, dan nama pemilik wajib diisi';
  end if;

  insert into public.owner_bank_accounts (
    bank_name,
    account_number,
    account_holder
  )
  values (
    trim(p_bank_name),
    v_account_number,
    trim(p_account_holder)
  )
  returning id into v_id;

  return v_id;
end;
$function$;

comment on function public.save_owner_bank_account(text,text,text) is
  'Menyimpan rekening Owner untuk transaksi Setoran Owner. created_by menggunakan default auth.uid() dari tabel.';
