-- Preserve supplier purchase value separately from editable current unit cost.
-- A supplier return reverses the original receipt value, never the retail price
-- and never a later manual correction to the unit's current acquisition_cost.

create or replace function private.create_supplier_return(
  p_unit_ids uuid[],
  p_refund_received boolean,
  p_refund_account_code text default null,
  p_notes text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_user uuid := auth.uid();
  v_return uuid;
  v_return_number text;
  v_supplier text;
  v_total numeric(18,2);
  v_journal uuid;
  v_account text;
  v_date date := (timezone('Asia/Jakarta',now()))::date;
  v_unit record;
begin
  if v_user is null or not exists(select 1 from public.user_profiles where user_id=v_user and is_active) then
    raise exception 'Akun tidak aktif';
  end if;
  if coalesce(array_length(p_unit_ids,1),0)=0 then raise exception 'Pilih minimal satu unit untuk diretur'; end if;
  if (select count(distinct x) from unnest(p_unit_ids) x) <> array_length(p_unit_ids,1) then
    raise exception 'Ada unit yang dipilih lebih dari satu kali';
  end if;
  if p_refund_received and p_refund_account_code not in ('1000','1010') then
    raise exception 'Pilih kas atau bank penerima pengembalian dana';
  end if;
  if not p_refund_received and p_refund_account_code is not null then
    raise exception 'Akun penerimaan tidak boleh diisi sebelum dana diterima';
  end if;

  perform pg_advisory_xact_lock(hashtext('supplier_return_create'));

  select min(r.source_name),sum(ri.unit_cost)
  into v_supplier,v_total
  from public.inventory_units iu
  join public.stock_receipts r on r.id=iu.source_receipt_id
  join public.stock_receipt_items ri
    on ri.receipt_id=iu.source_receipt_id
   and ri.identifier_type=iu.identifier_type
   and ri.identifier=iu.identifier
  where iu.id=any(p_unit_ids)
    and r.source_type='SUPPLIER'
    and iu.status='AVAILABLE'
    and iu.is_present=true;

  if v_supplier is null
     or (select count(*) from public.inventory_units where id=any(p_unit_ids)) <> array_length(p_unit_ids,1)
     or (select count(*) from public.inventory_units iu
         join public.stock_receipt_items ri
           on ri.receipt_id=iu.source_receipt_id
          and ri.identifier_type=iu.identifier_type
          and ri.identifier=iu.identifier
         where iu.id=any(p_unit_ids)) <> array_length(p_unit_ids,1) then
    raise exception 'Sebagian unit tidak ditemukan, bukan stok supplier, atau harga pembelian asal tidak tersedia';
  end if;

  if (select count(distinct r.source_name)
      from public.inventory_units iu
      join public.stock_receipts r on r.id=iu.source_receipt_id
      where iu.id=any(p_unit_ids)) <> 1 then
    raise exception 'Satu transaksi retur hanya boleh memuat unit dari satu supplier';
  end if;
  if exists(
    select 1 from public.inventory_units iu
    join public.stock_receipts r on r.id=iu.source_receipt_id
    where iu.id=any(p_unit_ids)
      and (r.source_type<>'SUPPLIER' or iu.status<>'AVAILABLE' or not iu.is_present)
  ) then
    raise exception 'Hanya unit AVAILABLE yang masih hadir dan berasal dari supplier yang dapat diretur';
  end if;
  if exists(select 1 from public.supplier_return_items where inventory_unit_id=any(p_unit_ids)) then
    raise exception 'Unit yang dipilih sudah pernah diretur';
  end if;
  if exists(select 1 from public.accounting_closebooks where v_date between period_start and period_end) then
    raise exception 'Tanggal retur berada pada periode yang sudah ditutup';
  end if;
  if v_total<=0 then raise exception 'Nilai pembelian retur harus lebih besar dari nol'; end if;

  v_return_number:='RTS-'||to_char(v_date,'YYYYMMDD')||'-'||upper(substr(replace(gen_random_uuid()::text,'-',''),1,6));
  insert into public.accounting_journals(journal_number,journal_date,description,source_type,created_by)
  values('JRN-'||to_char(v_date,'YYYYMMDD')||'-'||lpad(nextval('public.accounting_journal_number_seq')::text,6,'0'),
         v_date,'Retur supplier '||v_return_number,'SUPPLIER_RETURN',v_user)
  returning id into v_journal;

  v_account:=case when p_refund_received then p_refund_account_code else '1300' end;
  insert into public.accounting_journal_lines(journal_id,account_code,debit,credit,memo)
  values(v_journal,v_account,v_total,0,
         case when p_refund_received then 'Pengembalian dana retur supplier diterima' else 'Piutang pengembalian dana dari supplier' end),
        (v_journal,'1100',0,v_total,'Pengurangan persediaan sebesar harga pembelian asal dari supplier');

  insert into public.supplier_returns(
    return_number,supplier_name,return_date,total_value,refund_status,refund_account_code,
    notes,return_journal_id,refund_journal_id,created_by,refunded_at
  )
  values(
    v_return_number,v_supplier,v_date,v_total,
    case when p_refund_received then 'REFUNDED' else 'PENDING' end,
    case when p_refund_received then p_refund_account_code else null end,
    nullif(trim(coalesce(p_notes,'')),''),
    v_journal,
    case when p_refund_received then v_journal else null end,
    v_user,
    case when p_refund_received then now() else null end
  ) returning id into v_return;
  update public.accounting_journals set source_id=v_return where id=v_journal;

  insert into public.supplier_return_items(supplier_return_id,inventory_unit_id,source_receipt_id,unit_cost)
  select v_return,iu.id,iu.source_receipt_id,ri.unit_cost
  from public.inventory_units iu
  join public.stock_receipt_items ri
    on ri.receipt_id=iu.source_receipt_id
   and ri.identifier_type=iu.identifier_type
   and ri.identifier=iu.identifier
  where iu.id=any(p_unit_ids);

  for v_unit in
    select iu.id,iu.product_id,iu.variant_id,ri.unit_cost as purchase_cost,iu.source_receipt_id
    from public.inventory_units iu
    join public.stock_receipt_items ri
      on ri.receipt_id=iu.source_receipt_id
     and ri.identifier_type=iu.identifier_type
     and ri.identifier=iu.identifier
    where iu.id=any(p_unit_ids)
    for update of iu
  loop
    update public.inventory_units set is_present=false
    where id=v_unit.id and status='AVAILABLE' and is_present=true;
    if not found then raise exception 'Status unit berubah saat proses retur'; end if;

    insert into public.stock_ledger(
      inventory_unit_id,product_id,variant_id,movement_type,direction,quantity,
      unit_cost,source_type,source_id,occurred_at,created_by
    )
    values(
      v_unit.id,v_unit.product_id,v_unit.variant_id,'RETURN',-1,1,
      v_unit.purchase_cost,'SUPPLIER_RETURN',v_return,now(),v_user
    );
  end loop;

  return jsonb_build_object(
    'return_id',v_return,'return_number',v_return_number,'supplier_name',v_supplier,
    'total_value',v_total,'refund_status',case when p_refund_received then 'REFUNDED' else 'PENDING' end
  );
end;
$function$;

create or replace function private.edit_inventory_unit_detail(
  p_unit_id uuid,
  p_variant_id uuid,
  p_acquisition_cost numeric,
  p_reason text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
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
            (v_journal,'3100',0,v_delta,'Koreksi nilai tercatat persediaan; tidak mengubah margin penjualan');
    else
      insert into public.accounting_journal_lines(journal_id,account_code,debit,credit,memo)
      values(v_journal,'3100',abs(v_delta),0,'Koreksi nilai tercatat persediaan; tidak mengubah margin penjualan'),
            (v_journal,'1100',0,abs(v_delta),'Pengurangan nilai persediaan dari koreksi harga modal');
    end if;

    if v_unit.variant_id is not distinct from v_variant.id then
      insert into public.stock_ledger(
        inventory_unit_id,product_id,variant_id,movement_type,direction,quantity,
        unit_cost,source_type,source_id,occurred_at,created_by
      ) values(
        v_unit.id,v_unit.product_id,v_variant.id,'STOCK_ADJUSTMENT',
        case when v_delta>0 then 1 else -1 end,1,abs(v_delta),
        'UNIT_COST_CORRECTION',v_journal,now(),auth.uid()
      );
    end if;
    update public.accounting_journals set status='POSTED' where id=v_journal;
  end if;

  return jsonb_build_object(
    'unit_id',v_unit.id,'unit_sku',v_unit.unit_sku,'variant_id',v_variant.id,
    'previous_acquisition_cost',v_unit.acquisition_cost,'acquisition_cost',p_acquisition_cost,
    'cost_delta',v_delta,'journal_id',v_journal,'updated',true
  );
end;
$function$;
