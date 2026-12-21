create schema if not exists private;
revoke all on schema private from public,anon,authenticated;
drop policy if exists "authenticated users can update products" on public.products;
create policy "authenticated users can update products" on public.products for update to authenticated using(created_by=(select auth.uid())) with check(created_by=(select auth.uid()));
drop policy if exists "authenticated users can update draft receipts" on public.stock_receipts;
revoke update on public.stock_receipts from authenticated;
revoke insert,update,delete on public.inventory_units from anon,authenticated;
revoke insert,update,delete on public.stock_ledger from anon,authenticated;
create or replace function private.post_stock_receipt(p_receipt_id uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare r public.stock_receipts%rowtype; n integer; inserted integer;
begin
 if auth.uid() is null then raise exception 'Authentication required'; end if;
 select * into r from public.stock_receipts where id=p_receipt_id and created_by=auth.uid() for update;
 if not found then raise exception 'Stock receipt not found or access denied'; end if;
 if r.status<>'DRAFT' then raise exception 'Only draft receipts can be posted'; end if;
 select count(*) into n from public.stock_receipt_items where receipt_id=p_receipt_id;
 if n=0 then raise exception 'Receipt must contain at least one identified unit'; end if;
 if exists(select 1 from public.stock_receipt_items i left join public.product_variants v on v.id=i.variant_id and v.product_id=i.product_id where i.receipt_id=p_receipt_id and v.id is null) then raise exception 'Invalid product variant'; end if;
 if exists(select 1 from public.stock_receipt_items i join public.inventory_units u on upper(u.identifier)=upper(i.identifier) where i.receipt_id=p_receipt_id) then raise exception 'Identifier already exists'; end if;
 insert into public.inventory_units(product_id,variant_id,identifier_type,identifier,acquisition_cost,source_receipt_id,received_at)
 select i.product_id,i.variant_id,i.identifier_type,i.identifier,i.unit_cost,p_receipt_id,r.received_at from public.stock_receipt_items i where i.receipt_id=p_receipt_id;
 get diagnostics inserted=row_count;
 insert into public.stock_ledger(inventory_unit_id,product_id,variant_id,movement_type,direction,quantity,unit_cost,source_type,source_id,occurred_at,created_by)
 select u.id,u.product_id,u.variant_id,'STOCK_INPUT',1,1,u.acquisition_cost,'STOCK_RECEIPT',p_receipt_id,r.received_at,auth.uid()
 from public.inventory_units u where u.source_receipt_id=p_receipt_id;
 update public.stock_receipts set status='POSTED',posted_by=auth.uid(),posted_at=now() where id=p_receipt_id;
 return jsonb_build_object('receipt_id',p_receipt_id,'status','POSTED','units_posted',inserted);
end; $$;
revoke all on function private.post_stock_receipt(uuid) from public,anon;
grant usage on schema private to authenticated;
grant execute on function private.post_stock_receipt(uuid) to authenticated;
drop function if exists public.post_stock_receipt(uuid);
