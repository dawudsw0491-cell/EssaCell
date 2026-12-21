create extension if not exists pgcrypto;
create sequence if not exists public.variant_sku_seq start 1;

create table public.products (
 id uuid primary key default gen_random_uuid(),
 name text not null check (length(trim(name)) between 2 and 160),
 brand text not null check (length(trim(brand)) between 1 and 100),
 category text not null check (length(trim(category)) between 1 and 100),
 condition text not null check (condition in ('NEW','SECOND')),
 notes text,
 created_by uuid not null references auth.users(id),
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now()
);
create index products_name_idx on public.products using gin(to_tsvector('simple',name));
create index products_brand_idx on public.products(brand);

create table public.product_variants (
 id uuid primary key default gen_random_uuid(),
 product_id uuid not null references public.products(id) on delete restrict,
 sku text not null unique default ('ESC-' || lpad(nextval('public.variant_sku_seq')::text,6,'0')),
 network text, ram text, rom text, color text, warranty_type text,
 created_by uuid not null references auth.users(id),
 created_at timestamptz not null default now(),
 unique(product_id,network,ram,rom,color,warranty_type)
);
create index product_variants_product_idx on public.product_variants(product_id);

create table public.stock_receipts (
 id uuid primary key default gen_random_uuid(),
 receipt_number text not null unique,
 status text not null default 'DRAFT' check(status in ('DRAFT','POSTED','CANCELLED')),
 source_type text not null check(source_type in ('SUPPLIER','CUSTOMER_BUYBACK','OTHER')),
 source_name text not null check(length(trim(source_name)) between 1 and 160),
 received_at timestamptz not null default now(),
 notes text,
 created_by uuid not null references auth.users(id),
 posted_by uuid references auth.users(id),
 posted_at timestamptz,
 created_at timestamptz not null default now()
);

create table public.stock_receipt_items (
 id uuid primary key default gen_random_uuid(),
 receipt_id uuid not null references public.stock_receipts(id) on delete restrict,
 product_id uuid not null references public.products(id) on delete restrict,
 variant_id uuid not null references public.product_variants(id) on delete restrict,
 identifier_type text not null check(identifier_type in ('IMEI','SN')),
 identifier text not null check(length(trim(identifier)) between 3 and 100),
 unit_cost numeric(18,2) not null check(unit_cost>=0),
 created_at timestamptz not null default now(),
 unique(identifier),
 unique(receipt_id,identifier)
);
create index stock_receipt_items_receipt_idx on public.stock_receipt_items(receipt_id);
create index stock_receipt_items_variant_idx on public.stock_receipt_items(variant_id);

create table public.inventory_units (
 id uuid primary key default gen_random_uuid(),
 product_id uuid not null references public.products(id) on delete restrict,
 variant_id uuid not null references public.product_variants(id) on delete restrict,
 identifier_type text not null check(identifier_type in ('IMEI','SN')),
 identifier text not null unique,
 acquisition_cost numeric(18,2) not null check(acquisition_cost>=0),
 status text not null default 'AVAILABLE' check(status in ('AVAILABLE','SOLD','RETURNED_OUT')),
 source_receipt_id uuid not null references public.stock_receipts(id) on delete restrict,
 received_at timestamptz not null,
 created_at timestamptz not null default now()
);
create index inventory_units_variant_status_idx on public.inventory_units(variant_id,status);
create index inventory_units_product_idx on public.inventory_units(product_id);

create table public.stock_ledger (
 id uuid primary key default gen_random_uuid(),
 inventory_unit_id uuid not null references public.inventory_units(id) on delete restrict,
 product_id uuid not null references public.products(id) on delete restrict,
 variant_id uuid not null references public.product_variants(id) on delete restrict,
 movement_type text not null check(movement_type in ('STOCK_INPUT','PURCHASE','RETURN','SALE','STOCK_ADJUSTMENT','REVERSAL')),
 direction smallint not null check(direction in (-1,1)),
 quantity integer not null default 1 check(quantity=1),
 unit_cost numeric(18,2) not null check(unit_cost>=0),
 source_type text not null,
 source_id uuid not null,
 occurred_at timestamptz not null default now(),
 created_by uuid not null references auth.users(id),
 created_at timestamptz not null default now(),
 unique(inventory_unit_id,source_type,source_id,movement_type)
);
create index stock_ledger_variant_time_idx on public.stock_ledger(variant_id,occurred_at desc);
create index stock_ledger_source_idx on public.stock_ledger(source_type,source_id);

create or replace view public.stock_balance with (security_invoker=true) as
select p.id product_id,p.name product_name,p.brand,p.category,p.condition,
 v.id variant_id,v.sku,v.network,v.ram,v.rom,v.color,v.warranty_type,
 count(*) filter(where u.status='AVAILABLE')::integer available_qty,
 coalesce(sum(u.acquisition_cost) filter(where u.status='AVAILABLE'),0)::numeric(18,2) available_value
from public.inventory_units u
join public.products p on p.id=u.product_id
join public.product_variants v on v.id=u.variant_id
group by p.id,p.name,p.brand,p.category,p.condition,v.id,v.sku,v.network,v.ram,v.rom,v.color,v.warranty_type;

create or replace function public.post_stock_receipt(p_receipt_id uuid)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare r public.stock_receipts%rowtype; n integer; inserted integer;
begin
 if auth.uid() is null then raise exception 'Authentication required'; end if;
 select * into r from public.stock_receipts where id=p_receipt_id for update;
 if not found then raise exception 'Stock receipt not found'; end if;
 if r.status<>'DRAFT' then raise exception 'Only draft receipts can be posted'; end if;
 select count(*) into n from public.stock_receipt_items where receipt_id=p_receipt_id;
 if n=0 then raise exception 'Receipt must contain at least one identified unit'; end if;
 if exists(select 1 from public.stock_receipt_items i left join public.product_variants v on v.id=i.variant_id and v.product_id=i.product_id where i.receipt_id=p_receipt_id and v.id is null) then raise exception 'Invalid product variant'; end if;
 if exists(select 1 from public.stock_receipt_items i join public.inventory_units u on u.identifier=i.identifier where i.receipt_id=p_receipt_id) then raise exception 'Identifier already exists'; end if;
 insert into public.inventory_units(product_id,variant_id,identifier_type,identifier,acquisition_cost,source_receipt_id,received_at)
 select product_id,variant_id,identifier_type,identifier,unit_cost,p_receipt_id,r.received_at from public.stock_receipt_items where receipt_id=p_receipt_id;
 get diagnostics inserted=row_count;
 insert into public.stock_ledger(inventory_unit_id,product_id,variant_id,movement_type,direction,quantity,unit_cost,source_type,source_id,occurred_at,created_by)
 select u.id,u.product_id,u.variant_id,'STOCK_INPUT',1,1,u.acquisition_cost,'STOCK_RECEIPT',p_receipt_id,r.received_at,auth.uid()
 from public.inventory_units u where u.source_receipt_id=p_receipt_id;
 update public.stock_receipts set status='POSTED',posted_by=auth.uid(),posted_at=now() where id=p_receipt_id;
 return jsonb_build_object('receipt_id',p_receipt_id,'status','POSTED','units_posted',inserted);
end; $$;

alter table public.products enable row level security;
alter table public.product_variants enable row level security;
alter table public.stock_receipts enable row level security;
alter table public.stock_receipt_items enable row level security;
alter table public.inventory_units enable row level security;
alter table public.stock_ledger enable row level security;

create policy "authenticated users can read products" on public.products for select to authenticated using(true);
create policy "authenticated users can create products" on public.products for insert to authenticated with check(created_by=(select auth.uid()));
create policy "authenticated users can update products" on public.products for update to authenticated using(true) with check(true);
create policy "authenticated users can read variants" on public.product_variants for select to authenticated using(true);
create policy "authenticated users can create variants" on public.product_variants for insert to authenticated with check(created_by=(select auth.uid()));
create policy "authenticated users can read receipts" on public.stock_receipts for select to authenticated using(true);
create policy "authenticated users can create receipts" on public.stock_receipts for insert to authenticated with check(created_by=(select auth.uid()));
create policy "authenticated users can update draft receipts" on public.stock_receipts for update to authenticated using(status='DRAFT' and created_by=(select auth.uid())) with check(created_by=(select auth.uid()));
create policy "authenticated users can read receipt items" on public.stock_receipt_items for select to authenticated using(true);
create policy "authenticated users can add items to own draft receipts" on public.stock_receipt_items for insert to authenticated with check(exists(select 1 from public.stock_receipts r where r.id=receipt_id and r.status='DRAFT' and r.created_by=(select auth.uid())));
create policy "authenticated users can read inventory units" on public.inventory_units for select to authenticated using(true);
create policy "authenticated users can read stock ledger" on public.stock_ledger for select to authenticated using(true);

grant usage on schema public to authenticated;
grant select,insert,update on public.products to authenticated;
grant select,insert on public.product_variants to authenticated;
grant select,insert,update on public.stock_receipts to authenticated;
grant select,insert on public.stock_receipt_items to authenticated;
grant select on public.inventory_units,public.stock_ledger,public.stock_balance to authenticated;
grant usage,select on sequence public.variant_sku_seq to authenticated;
grant execute on function public.post_stock_receipt(uuid) to authenticated;
