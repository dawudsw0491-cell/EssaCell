begin;

create or replace function private.edit_inventory_unit_detail(
  p_unit_id uuid,
  p_variant_id uuid,
  p_acquisition_cost numeric,
  p_reason text
)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_unit public.inventory_units%rowtype;
  v_variant public.product_variants%rowtype;
  v_reason text := trim(coalesce(p_reason,''));
  v_delta numeric(18,2);
  v_journal uuid;
  v_date date := (timezone('Asia/Jakarta',now()))::date;
begin
  if auth.uid() is null or not exists(
    select 1 from public.user_profiles where user_id=auth.uid() and is_active=true
  ) then
    raise exception 'Akun tidak aktif atau profil pengguna tidak ditemukan';
  end if;
  if p_acquisition_cost is null or p_acquisition_cost<0 then
    raise exception 'Harga modal harus diisi dan tidak boleh negatif';
  end if;
  if length(v_reason)<3 or length(v_reason)>500 then
    raise exception 'Alasan koreksi wajib diisi (3-500 karakter)';
  end if;

  select * into v_unit from public.inventory_units where id=p_unit_id for update;
  if not found then raise exception 'Unit stok tidak ditemukan'; end if;
  if v_unit.status<>'AVAILABLE' or v_unit.is_present is not true then
    raise exception 'Hanya unit AVAILABLE yang secara fisik tersedia dapat diedit';
  end if;
  select * into v_variant from public.product_variants
  where id=p_variant_id and product_id=v_unit.product_id;
  if not found then raise exception 'Variant tidak sesuai dengan Product unit ini'; end if;

  v_delta:=p_acquisition_cost-v_unit.acquisition_cost;

  update public.inventory_units
  set variant_id=v_variant.id,acquisition_cost=p_acquisition_cost
  where id=v_unit.id;

  insert into public.inventory_unit_audit(
    inventory_unit_id,action,reason,before_data,after_data,changed_by
  ) values(
    v_unit.id,'UNIT_DETAILS_UPDATED',v_reason,
    jsonb_build_object(
      'unit_sku',v_unit.unit_sku,'product_id',v_unit.product_id,'variant_id',v_unit.variant_id,
      'identifier_type',v_unit.identifier_type,'identifier',v_unit.identifier,
      'acquisition_cost',v_unit.acquisition_cost,'status',v_unit.status,'is_present',v_unit.is_present
    ),
    jsonb_build_object(
      'unit_sku',v_unit.unit_sku,'product_id',v_unit.product_id,'variant_id',v_variant.id,
      'network',v_variant.network,'ram',v_variant.ram,'rom',v_variant.rom,'color',v_variant.color,
      'warranty_type',v_variant.warranty_type,'identifier_type',v_unit.identifier_type,
      'identifier',v_unit.identifier,'acquisition_cost',p_acquisition_cost,
      'cost_delta',v_delta,'status',v_unit.status,'is_present',v_unit.is_present
    ),
    auth.uid()
  );

  if v_delta<>0 then
    insert into public.accounting_journals(
      journal_number,journal_date,description,source_type,created_by,source_id
    ) values(
      'JRN-'||to_char(v_date,'YYYYMMDD')||'-'||lpad(nextval('public.accounting_journal_number_seq')::text,6,'0'),
      v_date,'Koreksi harga modal unit '||v_unit.unit_sku,'STOCK_ADJUSTMENT',auth.uid(),v_unit.id
    ) returning id into v_journal;

    if v_delta>0 then
      insert into public.accounting_journal_lines(journal_id,account_code,debit,credit,memo)
      values(v_journal,'1100',v_delta,0,'Penambahan nilai persediaan dari koreksi harga modal'),
            (v_journal,'6000',0,v_delta,'Penyesuaian nilai persediaan; tidak mengubah margin penjualan');
    else
      insert into public.accounting_journal_lines(journal_id,account_code,debit,credit,memo)
      values(v_journal,'6000',abs(v_delta),0,'Penyesuaian nilai persediaan; tidak mengubah margin penjualan'),
            (v_journal,'1100',0,abs(v_delta),'Pengurangan nilai persediaan dari koreksi harga modal');
    end if;
  end if;

  return jsonb_build_object(
    'unit_id',v_unit.id,'unit_sku',v_unit.unit_sku,'variant_id',v_variant.id,
    'previous_acquisition_cost',v_unit.acquisition_cost,'acquisition_cost',p_acquisition_cost,
    'cost_delta',v_delta,'journal_id',v_journal,'updated',true
  );
end;
$function$;

comment on function private.edit_inventory_unit_detail(uuid,uuid,numeric,text) is
  'Koreksi harga modal unit dicatat sebagai penyesuaian persediaan pada akun 6000, tidak memakai akun 3100 Saldo Laba dan tidak membuat pergerakan jumlah stok.';

commit;
