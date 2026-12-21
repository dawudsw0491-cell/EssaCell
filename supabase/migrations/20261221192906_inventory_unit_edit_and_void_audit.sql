alter table public.inventory_units drop constraint if exists inventory_units_status_check;
alter table public.inventory_units add constraint inventory_units_status_check check (status in ('AVAILABLE','SOLD','RETURNED_OUT','VOIDED'));

create table if not exists public.inventory_unit_audit (
  id uuid primary key default gen_random_uuid(),
  inventory_unit_id uuid not null references public.inventory_units(id) on delete restrict,
  action text not null check (action in ('IDENTIFIER_UPDATED','UNIT_VOIDED')),
  reason text not null check (length(trim(reason)) between 3 and 500),
  before_data jsonb not null,
  after_data jsonb not null,
  changed_by uuid not null references auth.users(id),
  changed_at timestamptz not null default now()
);
create index if not exists inventory_unit_audit_unit_time_idx on public.inventory_unit_audit(inventory_unit_id, changed_at desc);
alter table public.inventory_unit_audit enable row level security;
create policy "authenticated users can read unit audit" on public.inventory_unit_audit for select to authenticated using (true);
grant select on public.inventory_unit_audit to authenticated;

create or replace function private.edit_inventory_unit_identifier(p_unit_id uuid, p_identifier text, p_reason text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare u public.inventory_units%rowtype; old_identifier text; normalized_identifier text;
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  normalized_identifier := upper(trim(p_identifier));
  if normalized_identifier is null or length(normalized_identifier) < 3 or length(normalized_identifier) > 100 then raise exception 'IMEI/SN harus berisi 3 sampai 100 karakter'; end if;
  if p_reason is null or length(trim(p_reason)) < 3 or length(trim(p_reason)) > 500 then raise exception 'Alasan koreksi wajib diisi (3-500 karakter)'; end if;
  select * into u from public.inventory_units where id=p_unit_id for update;
  if not found then raise exception 'Unit tidak ditemukan'; end if;
  if u.status <> 'AVAILABLE' then raise exception 'Hanya unit AVAILABLE yang dapat dikoreksi'; end if;
  if exists(select 1 from public.inventory_units x where upper(x.identifier)=normalized_identifier and x.id<>p_unit_id) then raise exception 'IMEI/SN sudah digunakan unit lain'; end if;
  old_identifier := u.identifier;
  update public.inventory_units set identifier=normalized_identifier where id=p_unit_id;
  insert into public.inventory_unit_audit(inventory_unit_id,action,reason,before_data,after_data,changed_by)
  values(p_unit_id,'IDENTIFIER_UPDATED',trim(p_reason),jsonb_build_object('identifier_type',u.identifier_type,'identifier',old_identifier,'status',u.status),jsonb_build_object('identifier_type',u.identifier_type,'identifier',normalized_identifier,'status',u.status),auth.uid());
  return jsonb_build_object('unit_id',p_unit_id,'identifier',normalized_identifier,'status',u.status);
end; $$;

create or replace function private.void_inventory_unit(p_unit_id uuid, p_reason text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare u public.inventory_units%rowtype;
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  if p_reason is null or length(trim(p_reason)) < 3 or length(trim(p_reason)) > 500 then raise exception 'Alasan penghapusan wajib diisi (3-500 karakter)'; end if;
  select * into u from public.inventory_units where id=p_unit_id for update;
  if not found then raise exception 'Unit tidak ditemukan'; end if;
  if u.status <> 'AVAILABLE' then raise exception 'Hanya unit AVAILABLE yang dapat dibatalkan dari stok'; end if;
  update public.inventory_units set status='VOIDED' where id=p_unit_id;
  insert into public.stock_ledger(inventory_unit_id,product_id,variant_id,movement_type,direction,quantity,unit_cost,source_type,source_id,occurred_at,created_by)
  values(u.id,u.product_id,u.variant_id,'STOCK_ADJUSTMENT',-1,1,u.acquisition_cost,'STOCK_UNIT_VOID',u.id,now(),auth.uid());
  insert into public.inventory_unit_audit(inventory_unit_id,action,reason,before_data,after_data,changed_by)
  values(u.id,'UNIT_VOIDED',trim(p_reason),jsonb_build_object('identifier_type',u.identifier_type,'identifier',u.identifier,'status',u.status,'acquisition_cost',u.acquisition_cost),jsonb_build_object('identifier_type',u.identifier_type,'identifier',u.identifier,'status','VOIDED','acquisition_cost',u.acquisition_cost),auth.uid());
  return jsonb_build_object('unit_id',u.id,'status','VOIDED');
end; $$;

revoke all on function private.edit_inventory_unit_identifier(uuid,text,text) from public, anon, authenticated;
revoke all on function private.void_inventory_unit(uuid,text) from public, anon, authenticated;
grant execute on function private.edit_inventory_unit_identifier(uuid,text,text) to authenticated;
grant execute on function private.void_inventory_unit(uuid,text) to authenticated;

create or replace function public.edit_inventory_unit_identifier(p_unit_id uuid, p_identifier text, p_reason text)
returns jsonb language sql security invoker set search_path = '' as $$ select private.edit_inventory_unit_identifier(p_unit_id,p_identifier,p_reason); $$;
create or replace function public.void_inventory_unit(p_unit_id uuid, p_reason text)
returns jsonb language sql security invoker set search_path = '' as $$ select private.void_inventory_unit(p_unit_id,p_reason); $$;
revoke all on function public.edit_inventory_unit_identifier(uuid,text,text) from public, anon;
revoke all on function public.void_inventory_unit(uuid,text) from public, anon;
grant execute on function public.edit_inventory_unit_identifier(uuid,text,text) to authenticated;
grant execute on function public.void_inventory_unit(uuid,text) to authenticated;
