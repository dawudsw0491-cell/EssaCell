-- Require an active application profile for Stock Balance SKU correction.
-- Only physically present AVAILABLE units may be transferred to the corrected SKU.
-- Align the audit action constraint with the action already written by this RPC.

alter table public.inventory_unit_audit
  drop constraint if exists inventory_unit_audit_action_check;

alter table public.inventory_unit_audit
  add constraint inventory_unit_audit_action_check
  check (action = any (array[
    'IDENTIFIER_UPDATED',
    'UNIT_VOIDED',
    'UNIT_MARKED_MISSING',
    'UNIT_DETAILS_UPDATED'
  ]::text[]));

create or replace function private.edit_stock_balance_sku(
  p_variant_id uuid,
  p_network text,
  p_ram text,
  p_rom text,
  p_color text,
  p_warranty_type text,
  p_acquisition_cost numeric,
  p_reason text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_old public.product_variants%rowtype;
  v_target public.product_variants%rowtype;
  v_unit record;
  v_available_count integer := 0;
  v_changed_cost_count integer := 0;
  v_reason text := trim(coalesce(p_reason,''));
begin
  if auth.uid() is null
     or not exists (
       select 1 from public.user_profiles
       where user_id = auth.uid() and is_active = true
     ) then
    raise exception 'Akun tidak aktif atau profil pengguna tidak ditemukan';
  end if;

  if p_acquisition_cost is null or p_acquisition_cost < 0 then
    raise exception 'Harga modal harus diisi dan tidak boleh negatif';
  end if;
  if length(v_reason) < 3 or length(v_reason) > 500 then
    raise exception 'Alasan koreksi wajib diisi (3-500 karakter)';
  end if;

  select * into v_old
  from public.product_variants
  where id = p_variant_id
  for update;
  if not found then raise exception 'SKU tidak ditemukan'; end if;

  select count(*) into v_available_count
  from public.inventory_units
  where variant_id = v_old.id
    and status = 'AVAILABLE'
    and is_present = true;

  if exists (
    select 1 from public.product_variants pv
    where pv.product_id = v_old.product_id
      and coalesce(pv.network,'') = coalesce(nullif(trim(p_network),''),'')
      and coalesce(pv.ram,'') = coalesce(nullif(trim(p_ram),''),'')
      and coalesce(pv.rom,'') = coalesce(nullif(trim(p_rom),''),'')
      and coalesce(pv.color,'') = coalesce(nullif(trim(p_color),''),'')
      and coalesce(pv.warranty_type,'') = coalesce(nullif(trim(p_warranty_type),''),'')
      and pv.id <> v_old.id
  ) then
    raise exception 'Spesifikasi tersebut sudah terdaftar sebagai SKU lain pada Product ini';
  end if;

  insert into public.product_variants(
    product_id, network, ram, rom, color, warranty_type, created_by
  ) values (
    v_old.product_id,
    nullif(trim(p_network),''),
    nullif(trim(p_ram),''),
    nullif(trim(p_rom),''),
    nullif(trim(p_color),''),
    nullif(trim(p_warranty_type),''),
    auth.uid()
  )
  returning * into v_target;

  for v_unit in
    select * from public.inventory_units
    where variant_id = v_old.id
      and status = 'AVAILABLE'
      and is_present = true
    order by received_at, id
    for update
  loop
    update public.inventory_units
    set variant_id = v_target.id,
        acquisition_cost = p_acquisition_cost
    where id = v_unit.id;

    insert into public.inventory_unit_audit(
      inventory_unit_id, action, reason, before_data, after_data, changed_by
    ) values (
      v_unit.id,
      'UNIT_DETAILS_UPDATED',
      v_reason,
      jsonb_build_object(
        'product_id', v_unit.product_id,
        'variant_id', v_old.id,
        'variant_sku', v_old.sku,
        'network', v_old.network,
        'ram', v_old.ram,
        'rom', v_old.rom,
        'color', v_old.color,
        'warranty_type', v_old.warranty_type,
        'acquisition_cost', v_unit.acquisition_cost,
        'status', v_unit.status,
        'is_present', v_unit.is_present
      ),
      jsonb_build_object(
        'product_id', v_unit.product_id,
        'variant_id', v_target.id,
        'variant_sku', v_target.sku,
        'network', v_target.network,
        'ram', v_target.ram,
        'rom', v_target.rom,
        'color', v_target.color,
        'warranty_type', v_target.warranty_type,
        'acquisition_cost', p_acquisition_cost,
        'status', v_unit.status,
        'is_present', v_unit.is_present
      ),
      auth.uid()
    );
    v_changed_cost_count := v_changed_cost_count + 1;
  end loop;

  return jsonb_build_object(
    'product_id', v_old.product_id,
    'previous_variant_id', v_old.id,
    'previous_sku', v_old.sku,
    'variant_id', v_target.id,
    'sku', v_target.sku,
    'available_units_moved', v_changed_cost_count,
    'available_units_cost_updated', v_changed_cost_count,
    'available_present_units_eligible', v_available_count,
    'historical_units_preserved', true
  );
end;
$function$;

revoke all on function private.edit_stock_balance_sku(uuid,text,text,text,text,text,numeric,text)
  from public, anon, authenticated, service_role;
grant execute on function private.edit_stock_balance_sku(uuid,text,text,text,text,text,numeric,text)
  to authenticated, service_role;

create or replace function public.edit_stock_balance_sku(
  p_variant_id uuid,
  p_network text,
  p_ram text,
  p_rom text,
  p_color text,
  p_warranty_type text,
  p_acquisition_cost numeric,
  p_reason text
)
returns jsonb
language sql
security invoker
set search_path = ''
as $wrapper$
  select private.edit_stock_balance_sku(
    p_variant_id,p_network,p_ram,p_rom,p_color,p_warranty_type,p_acquisition_cost,p_reason
  );
$wrapper$;

revoke all on function public.edit_stock_balance_sku(uuid,text,text,text,text,text,numeric,text)
  from public, anon, authenticated, service_role;
grant execute on function public.edit_stock_balance_sku(uuid,text,text,text,text,text,numeric,text)
  to authenticated, service_role;
