create table public.suppliers (
 id uuid primary key default gen_random_uuid(),
 name text not null check (length(trim(name)) between 2 and 160),
 phone text,
 email text,
 address text,
 city text,
 province text,
 credit_limit numeric(18,2) not null default 50000000 check (credit_limit >= 0),
 payment_term_days integer not null default 14 check (payment_term_days >= 0 and payment_term_days <= 365),
 is_active boolean not null default true,
 notes text,
 created_by uuid not null references auth.users(id),
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now()
);
create unique index suppliers_name_ci_uidx on public.suppliers (lower(name));
create index suppliers_active_name_idx on public.suppliers (is_active, name);

create table public.purchase_orders (
 id uuid primary key default gen_random_uuid(),
 po_number text not null unique,
 supplier_id uuid not null references public.suppliers(id) on delete restrict,
 ordered_at date not null default current_date,
 due_date date,
 status text not null default 'OPEN' check (status in ('OPEN','PARTIAL','RECEIVED','CANCELLED')),
 notes text,
 created_by uuid not null references auth.users(id),
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now(),
 check (due_date is null or due_date >= ordered_at)
);
create index purchase_orders_supplier_date_idx on public.purchase_orders(supplier_id, ordered_at desc);
create index purchase_orders_status_date_idx on public.purchase_orders(status, ordered_at desc);

create table public.purchase_order_items (
 id uuid primary key default gen_random_uuid(),
 purchase_order_id uuid not null references public.purchase_orders(id) on delete restrict,
 product_id uuid not null references public.products(id) on delete restrict,
 variant_id uuid not null references public.product_variants(id) on delete restrict,
 quantity_ordered integer not null check (quantity_ordered > 0),
 quantity_received integer not null default 0 check (quantity_received >= 0 and quantity_received <= quantity_ordered),
 unit_price numeric(18,2) not null check (unit_price >= 0),
 created_at timestamptz not null default now(),
 unique(purchase_order_id, variant_id)
);
create index purchase_order_items_po_idx on public.purchase_order_items(purchase_order_id);
create index purchase_order_items_variant_idx on public.purchase_order_items(variant_id);

create or replace function public.validate_purchase_order_item_variant()
returns trigger language plpgsql set search_path = '' as $$
begin
 if not exists (
  select 1 from public.product_variants v
  where v.id = new.variant_id and v.product_id = new.product_id
 ) then
  raise exception 'Variant tidak sesuai dengan Product yang dipilih';
 end if;
 return new;
end;
$$;
create trigger purchase_order_item_variant_guard
before insert or update of product_id, variant_id on public.purchase_order_items
for each row execute function public.validate_purchase_order_item_variant();

alter table public.suppliers enable row level security;
alter table public.purchase_orders enable row level security;
alter table public.purchase_order_items enable row level security;

create policy "authenticated users can read suppliers" on public.suppliers
for select to authenticated using (true);
create policy "authenticated users can create suppliers" on public.suppliers
for insert to authenticated with check (created_by = (select auth.uid()));
create policy "authenticated users can update suppliers" on public.suppliers
for update to authenticated using (true) with check (true);

create policy "authenticated users can read purchase orders" on public.purchase_orders
for select to authenticated using (true);
create policy "authenticated users can create purchase orders" on public.purchase_orders
for insert to authenticated with check (created_by = (select auth.uid()));
create policy "authenticated users can update purchase orders" on public.purchase_orders
for update to authenticated using (status in ('OPEN','PARTIAL')) with check (status in ('OPEN','PARTIAL','RECEIVED','CANCELLED'));

create policy "authenticated users can read purchase order items" on public.purchase_order_items
for select to authenticated using (true);
create policy "authenticated users can create purchase order items" on public.purchase_order_items
for insert to authenticated with check (exists (
 select 1 from public.purchase_orders po
 where po.id = purchase_order_id and po.status = 'OPEN' and po.created_by = (select auth.uid())
));
create policy "authenticated users can update purchase order items" on public.purchase_order_items
for update to authenticated using (exists (
 select 1 from public.purchase_orders po
 where po.id = purchase_order_id and po.status = 'OPEN' and po.created_by = (select auth.uid())
)) with check (true);

grant select, insert, update on public.suppliers to authenticated;
grant select, insert, update on public.purchase_orders to authenticated;
grant select, insert, update on public.purchase_order_items to authenticated;
