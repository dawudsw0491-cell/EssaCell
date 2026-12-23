-- ESA CELL logic hardening: SKU correction, stock-input identity validation,
-- closed-period withdrawal guard, and isolated document number sequences.

create sequence if not exists public.accounting_journal_number_seq;
create sequence if not exists public.stock_opname_number_seq;

select setval('public.sales_transaction_number_seq',
  coalesce((select max((regexp_match(transaction_number, '-([0-9]+)$'))[1]::bigint) from public.sales_transactions),0) + 1,
  false);
select setval('public.sales_invoice_number_seq',
  coalesce((select max((regexp_match(invoice_number, '-([0-9]+)$'))[1]::bigint) from public.sales_invoices),0) + 1,
  false);
select setval('public.accounting_journal_number_seq',
  coalesce((select max((regexp_match(journal_number, '-([0-9]+)$'))[1]::bigint) from public.accounting_journals),0) + 1,
  false);
select setval('public.stock_opname_number_seq',
  coalesce((select max((regexp_match(opname_number, '-([0-9]+)$'))[1]::bigint) from public.stock_opname_sessions),0) + 1,
  false);

create or replace function private.edit_stock_balance_sku(
  p_variant_id uuid,p_network text,p_ram text,p_rom text,p_color text,
  p_warranty_type text,p_acquisition_cost numeric,p_reason text
)
returns jsonb language plpgsql security definer set search_path=''
as $function$
declare
  v_old public.product_variants%rowtype;
  v_target public.product_variants%rowtype;
  v_unit record;
  v_spec_changed boolean;
  v_reason text:=trim(coalesce(p_reason,''));
  v_moved integer:=0;
  v_cost_changed integer:=0;
begin
  if auth.uid() is null or not exists(select 1 from public.user_profiles where user_id=auth.uid() and is_active=true) then
    raise exception 'Akun tidak aktif atau profil pengguna tidak ditemukan';
  end if;
  if p_acquisition_cost is null or p_acquisition_cost<0 then raise exception 'Harga modal harus diisi dan tidak boleh negatif'; end if;
  if length(v_reason) not between 3 and 500 then raise exception 'Alasan koreksi wajib diisi (3-500 karakter)'; end if;
  select * into v_old from public.product_variants where id=p_variant_id for update;
  if not found then raise exception 'SKU tidak ditemukan'; end if;

  v_spec_changed :=
    v_old.network is distinct from nullif(trim(p_network),'') or
    v_old.ram is distinct from nullif(upper(trim(p_ram)),'') or
    v_old.rom is distinct from nullif(upper(trim(p_rom)),'') or
    v_old.color is distinct from nullif(upper(trim(p_color)),'') or
    v_old.warranty_type is distinct from nullif(trim(p_warranty_type),'');

  if v_spec_changed then
    select * into v_target from public.product_variants pv
    where pv.product_id=v_old.product_id
      and pv.network is not distinct from nullif(trim(p_network),'')
      and pv.ram is not distinct from nullif(upper(trim(p_ram)),'')
      and pv.rom is not distinct from nullif(upper(trim(p_rom)),'')
      and pv.color is not distinct from nullif(upper(trim(p_color)),'')
      and pv.warranty_type is not distinct from nullif(trim(p_warranty_type),'')
    limit 1 for update;
    if v_target.id is null then
      insert into public.product_variants(product_id,network,ram,rom,color,warranty_type,created_by)
      values(v_old.product_id,nullif(trim(p_network),''),nullif(upper(trim(p_ram)),''),nullif(upper(trim(p_rom)),''),nullif(upper(trim(p_color)),''),nullif(trim(p_warranty_type),''),auth.uid())
      returning * into v_target;
    end if;
  else
    v_target:=v_old;
  end if;

  for v_unit in
    select * from public.inventory_units
    where variant_id=v_old.id and status='AVAILABLE' and is_present=true
    order by received_at,id for update
  loop
    if v_spec_changed or v_unit.acquisition_cost is distinct from p_acquisition_cost then
      update public.inventory_units set variant_id=v_target.id,acquisition_cost=p_acquisition_cost where id=v_unit.id;
      insert into public.inventory_unit_audit(inventory_unit_id,action,reason,before_data,after_data,changed_by)
      values(
        v_unit.id,'UNIT_DETAILS_UPDATED',v_reason,
        jsonb_build_object('product_id',v_unit.product_id,'variant_id',v_old.id,'variant_sku',v_old.sku,'network',v_old.network,'ram',v_old.ram,'rom',v_old.rom,'color',v_old.color,'warranty_type',v_old.warranty_type,'acquisition_cost',v_unit.acquisition_cost,'status',v_unit.status,'is_present',v_unit.is_present),
        jsonb_build_object('product_id',v_unit.product_id,'variant_id',v_target.id,'variant_sku',v_target.sku,'network',v_target.network,'ram',v_target.ram,'rom',v_target.rom,'color',v_target.color,'warranty_type',v_target.warranty_type,'acquisition_cost',p_acquisition_cost,'status',v_unit.status,'is_present',v_unit.is_present),
        auth.uid()
      );
      if v_spec_changed then v_moved:=v_moved+1; end if;
      if v_unit.acquisition_cost is distinct from p_acquisition_cost then v_cost_changed:=v_cost_changed+1; end if;
    end if;
  end loop;

  return jsonb_build_object('product_id',v_old.product_id,'previous_variant_id',v_old.id,'previous_sku',v_old.sku,'variant_id',v_target.id,'sku',v_target.sku,'specification_changed',v_spec_changed,'available_units_moved',v_moved,'available_units_cost_updated',v_cost_changed,'historical_units_preserved',true);
end;
$function$;
revoke all on function private.edit_stock_balance_sku(uuid,text,text,text,text,text,numeric,text) from public,anon,authenticated,service_role;
grant execute on function private.edit_stock_balance_sku(uuid,text,text,text,text,text,numeric,text) to authenticated,service_role;

create or replace function public.edit_stock_balance_sku(p_variant_id uuid,p_network text,p_ram text,p_rom text,p_color text,p_warranty_type text,p_acquisition_cost numeric,p_reason text)
returns jsonb language sql security invoker set search_path=''
as $wrapper$ select private.edit_stock_balance_sku($1,$2,$3,$4,$5,$6,$7,$8); $wrapper$;
revoke all on function public.edit_stock_balance_sku(uuid,text,text,text,text,text,numeric,text) from public,anon,authenticated,service_role;
grant execute on function public.edit_stock_balance_sku(uuid,text,text,text,text,text,numeric,text) to authenticated,service_role;

do $patch$
declare v_def text;
begin
  select pg_get_functiondef('private.save_stock_input(jsonb)'::regprocedure) into v_def;
  v_def:=replace(v_def,
    'if v_user_id is null then raise exception ''Authentication required''; end if;',
    'if v_user_id is null or not exists(select 1 from public.user_profiles where user_id=v_user_id and is_active=true) then raise exception ''Akun tidak aktif atau profil pengguna tidak ditemukan''; end if;');
  v_def:=replace(v_def,
    'if jsonb_array_length(v_item->''units'')=0 and not coalesce((v_item->>''create_product'')::boolean,false) and not coalesce((v_item->>''create_variant'')::boolean,false) then raise exception ''Tanpa unit fisik, item harus mendaftarkan Product atau SKU baru''; end if;',
    'if jsonb_array_length(v_item->''units'')=0 then raise exception ''Setiap item Stock Input wajib memiliki minimal satu unit fisik dengan IMEI/SN''; end if;');
  v_def:=replace(v_def,
    'if length(v_identifier) not between 3 and 100 then raise exception ''IMEI/SN harus berisi 3 sampai 100 karakter''; end if;',
    'if v_identifier_type=''IMEI'' and v_identifier !~ ''^[0-9]{15}$'' then raise exception ''IMEI wajib terdiri dari tepat 15 digit angka''; end if; if v_identifier_type=''SN'' and length(v_identifier) not between 3 and 100 then raise exception ''Serial Number harus berisi 3 sampai 100 karakter''; end if;');
  if v_def not like '%Setiap item Stock Input wajib memiliki minimal satu unit fisik%' then raise exception 'Patch Stock Input gagal: guard unit fisik tidak ditemukan'; end if;
  if v_def not like '%IMEI wajib terdiri dari tepat 15 digit angka%' then raise exception 'Patch Stock Input gagal: validasi IMEI tidak ditemukan'; end if;
  execute v_def;
end;
$patch$;

do $patch$
declare v_def text;
begin
  select pg_get_functiondef('private.post_profit_withdrawal(date,numeric,text)'::regprocedure) into v_def;
  v_def:=replace(v_def,
    'if p_amount<=0 or nullif(trim(p_description),'''') is null then raise exception ''Data penarikan tidak valid''; end if;',
    'if p_amount<=0 or nullif(trim(p_description),'''') is null then raise exception ''Data penarikan tidak valid''; end if; if exists(select 1 from public.accounting_closebooks where p_date between period_start and period_end) then raise exception ''Tanggal penarikan berada pada periode yang sudah di-closebook''; end if;');
  if v_def not like '%Tanggal penarikan berada pada periode yang sudah di-closebook%' then raise exception 'Patch withdrawal gagal: closed-period guard tidak terpasang'; end if;
  execute v_def;
end;
$patch$;

do $sequences$
declare r record; v_def text;
begin
  for r in
    select p.oid,p.proname from pg_proc p join pg_namespace n on n.oid=p.pronamespace
    where n.nspname='private' and p.prokind='f'
      and p.proname in ('create_stock_opname','create_sales_accounting_journal','mark_inventory_unit_missing','post_opening_capital','post_operating_expense','post_profit_withdrawal','post_stock_opname','close_accounting_period')
  loop
    v_def:=pg_get_functiondef(r.oid);
    if r.proname='create_stock_opname' then v_def:=replace(v_def,'sales_transaction_number_seq','stock_opname_number_seq');
    else v_def:=replace(v_def,'sales_invoice_number_seq','accounting_journal_number_seq'); end if;
    execute v_def;
  end loop;
end;
$sequences$;
