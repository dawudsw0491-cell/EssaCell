with target as (
  select iu.id,iu.acquisition_cost as old_cost,ri.unit_cost as correct_cost,
         iu.unit_sku,iu.identifier,iu.identifier_type
  from public.inventory_units iu
  join public.stock_receipt_items ri
    on ri.receipt_id=iu.source_receipt_id
   and ri.identifier_type=iu.identifier_type
   and ri.identifier=iu.identifier
  where iu.unit_sku='ESC-000027'
    and iu.status='AVAILABLE'
    and iu.is_present=true
    and iu.acquisition_cost<>ri.unit_cost
    and exists (
      select 1 from public.stock_ledger sl
      where sl.inventory_unit_id=iu.id
        and sl.source_type='STOCK_RECEIPT'
        and sl.movement_type='STOCK_INPUT'
        and sl.unit_cost=ri.unit_cost
    )
),
updated as (
  update public.inventory_units iu
  set acquisition_cost=t.correct_cost
  from target t
  where iu.id=t.id
  returning iu.id,iu.unit_sku,iu.identifier,iu.identifier_type,t.old_cost,iu.acquisition_cost as new_cost
)
insert into public.inventory_unit_audit(
  inventory_unit_id,action,reason,before_data,after_data,changed_by
)
select u.id,'UNIT_DETAILS_UPDATED',
       'Pemulihan harga perolehan sesuai penerimaan asli; saldo Buku Besar dan kartu penerimaan sudah menggunakan nilai tersebut.',
       jsonb_build_object('unit_sku',u.unit_sku,'identifier',u.identifier,'identifier_type',u.identifier_type,'acquisition_cost',u.old_cost),
       jsonb_build_object('unit_sku',u.unit_sku,'identifier',u.identifier,'identifier_type',u.identifier_type,'acquisition_cost',u.new_cost),
       (select a.changed_by from public.inventory_unit_audit a where a.inventory_unit_id=u.id order by a.changed_at desc limit 1)
from updated u;