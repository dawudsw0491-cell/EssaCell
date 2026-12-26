drop policy if exists "authenticated users can read unit purchase funding" on public.inventory_unit_purchase_funding;
create policy "authenticated users can read unit purchase funding"
on public.inventory_unit_purchase_funding for select to authenticated using (true);
grant select on public.inventory_unit_purchase_funding to authenticated;