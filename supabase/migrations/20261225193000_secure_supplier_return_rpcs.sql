grant usage on schema private to authenticated, service_role;

do $migration$
declare
  v_definition text;
begin
  select pg_get_functiondef('public.create_supplier_return(uuid[],boolean,text,text)'::regprocedure)
  into v_definition;
  v_definition := replace(v_definition, 'FUNCTION public.create_supplier_return(', 'FUNCTION private.create_supplier_return(');
  execute v_definition;

  select pg_get_functiondef('public.receive_supplier_return_refund(uuid,text)'::regprocedure)
  into v_definition;
  v_definition := replace(v_definition, 'FUNCTION public.receive_supplier_return_refund(', 'FUNCTION private.receive_supplier_return_refund(');
  execute v_definition;
end;
$migration$;

revoke all on function private.create_supplier_return(uuid[],boolean,text,text) from public,anon,authenticated,service_role;
revoke all on function private.receive_supplier_return_refund(uuid,text) from public,anon,authenticated,service_role;
grant execute on function private.create_supplier_return(uuid[],boolean,text,text) to authenticated,service_role;
grant execute on function private.receive_supplier_return_refund(uuid,text) to authenticated,service_role;

create or replace function public.create_supplier_return(
 p_unit_ids uuid[],
 p_refund_received boolean,
 p_refund_account_code text default null,
 p_notes text default null
)
returns jsonb
language sql
security invoker
set search_path=''
as $wrapper$
 select private.create_supplier_return($1,$2,$3,$4);
$wrapper$;

create or replace function public.receive_supplier_return_refund(
 p_return_id uuid,
 p_account_code text
)
returns jsonb
language sql
security invoker
set search_path=''
as $wrapper$
 select private.receive_supplier_return_refund($1,$2);
$wrapper$;

revoke all on function public.create_supplier_return(uuid[],boolean,text,text) from public,anon,authenticated,service_role;
revoke all on function public.receive_supplier_return_refund(uuid,text) from public,anon,authenticated,service_role;
grant execute on function public.create_supplier_return(uuid[],boolean,text,text) to authenticated,service_role;
grant execute on function public.receive_supplier_return_refund(uuid,text) to authenticated,service_role;
