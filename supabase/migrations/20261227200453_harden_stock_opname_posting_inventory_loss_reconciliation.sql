create or replace function private.post_stock_opname(p_session_id uuid)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_user uuid := auth.uid();
  v_s public.stock_opname_sessions%rowtype;
  v_missing integer := 0;
  v_counted integer := 0;
  v_line record;
  v_loss numeric(16,2) := 0;
  v_expected_loss numeric(16,2) := 0;
  v_updated integer := 0;
  v_journal uuid;
  v_num text;
  v_date date := (now() at time zone 'Asia/Jakarta')::date;
begin
  if v_user is null or not exists (
    select 1 from public.user_profiles
    where user_id = v_user and is_active = true
  ) then
    raise exception 'Akun tidak aktif';
  end if;

  select * into v_s
  from public.stock_opname_sessions
  where id = p_session_id
  for update;

  if not found or v_s.status <> 'APPROVED' then
    raise exception 'Sesi harus disetujui sebelum posting';
  end if;

  -- Freeze unit mutations while the snapshot is reconciled and posted.
  lock table public.inventory_units in share row exclusive mode;

  if exists (
    select 1 from public.inventory_units iu
    where iu.status = 'AVAILABLE'
      and iu.is_present = true
      and iu.created_at > v_s.created_at
  ) then
    raise exception 'Ada unit baru setelah sesi opname dibuat. Batalkan sesi dan buat opname ulang agar snapshot lengkap.';
  end if;

  perform iu.id
  from public.inventory_units iu
  join public.stock_opname_lines l on l.inventory_unit_id = iu.id
  where l.session_id = p_session_id
  order by iu.id
  for update of iu;

  if exists (
    select 1
    from public.stock_opname_lines l
    join public.inventory_units iu on iu.id = l.inventory_unit_id
    where l.session_id = p_session_id
      and (iu.status <> 'AVAILABLE' or iu.is_present is false)
  ) then
    raise exception 'Status atau kehadiran unit berubah setelah snapshot opname. Buat sesi baru.';
  end if;

  select
    count(*) filter (where not is_counted),
    count(*) filter (where is_counted),
    coalesce(sum(iu.acquisition_cost) filter (where not l.is_counted), 0)
  into v_missing, v_counted, v_expected_loss
  from public.stock_opname_lines l
  join public.inventory_units iu on iu.id = l.inventory_unit_id
  where l.session_id = p_session_id;

  for v_line in
    select l.*, iu.status, iu.is_present, iu.acquisition_cost
    from public.stock_opname_lines l
    join public.inventory_units iu on iu.id = l.inventory_unit_id
    where l.session_id = p_session_id and not l.is_counted
    order by iu.id
    for update of iu
  loop
    update public.inventory_units
    set is_present = false
    where id = v_line.inventory_unit_id
      and status = 'AVAILABLE'
      and is_present = true;

    get diagnostics v_updated = row_count;
    if v_updated <> 1 then
      raise exception 'Gagal mengeluarkan unit % dari stok hadir. Posting dibatalkan.', v_line.identifier;
    end if;

    insert into public.stock_ledger(
      inventory_unit_id, product_id, variant_id, movement_type, direction,
      quantity, unit_cost, source_type, source_id, occurred_at, created_by
    ) values (
      v_line.inventory_unit_id, v_line.product_id, v_line.variant_id,
      'STOCK_ADJUSTMENT', -1, 1, v_line.acquisition_cost,
      'STOCK_OPNAME', p_session_id, now(), v_user
    );

    insert into public.inventory_unit_audit(
      inventory_unit_id, action, reason, before_data, after_data, changed_by
    ) values (
      v_line.inventory_unit_id,
      'UNIT_MARKED_MISSING',
      'Unit tidak ditemukan saat Stock Opname',
      jsonb_build_object('status', v_line.status, 'is_present', true),
      jsonb_build_object(
        'status', v_line.status,
        'is_present', false,
        'opname_session_id', p_session_id
      ),
      v_user
    );
  end loop;

  select coalesce(sum(unit_cost), 0)
  into v_loss
  from public.stock_ledger
  where source_type = 'STOCK_OPNAME'
    and source_id = p_session_id
    and direction = -1;

  if v_loss <> v_expected_loss then
    raise exception 'Nilai koreksi stok tidak cocok dengan HPP unit pada snapshot. Posting dibatalkan.';
  end if;

  if v_loss > 0 then
    v_num := 'JRN-' || to_char(v_date, 'YYYYMMDD') || '-' ||
      lpad(nextval('public.accounting_journal_number_seq')::text, 6, '0');

    insert into public.accounting_journals(
      journal_number, journal_date, description, source_type, source_id, created_by
    ) values (
      v_num, v_date,
      'Kerugian persediaan karena unit tidak ditemukan · ' || v_s.opname_number,
      'STOCK_OPNAME', p_session_id, v_user
    ) returning id into v_journal;

    insert into public.accounting_journal_lines(
      journal_id, account_code, debit, credit, memo
    ) values
      (v_journal, '6000', v_loss, 0, 'Kerugian persediaan dari hasil pemeriksaan fisik'),
      (v_journal, '1100', 0, v_loss, 'Pengurangan nilai persediaan karena unit tidak ditemukan');
  end if;

  update public.stock_opname_sessions
  set status = 'POSTED',
      counted_units = v_counted,
      missing_units = v_missing,
      posted_by = v_user,
      posted_at = now()
  where id = p_session_id;

  return jsonb_build_object(
    'session_id', p_session_id,
    'counted_units', v_counted,
    'missing_units', v_missing,
    'inventory_loss', v_loss,
    'status', 'POSTED'
  );
end;
$function$;

comment on function private.post_stock_opname(uuid) is
  'Memposting hasil Stock Opname secara atomik. Unit hilang mengurangi Persediaan (1100) dan mencatat Kerugian Persediaan (6000), tanpa membuat beban operasional atau mengurangi margin penjualan. Nilai jurnal harus sama dengan HPP unit pada snapshot.';
