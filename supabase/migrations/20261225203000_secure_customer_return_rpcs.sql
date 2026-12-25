create schema if not exists private;
grant usage on schema private to authenticated,service_role;
do $migration$
declare v_definition text;
begin
 select pg_get_functiondef('public.create_customer_return(uuid,text,numeric,text,boolean,text)'::regprocedure) into v_definition;
 v_definition:=replace(v_definition,'FUNCTION public.create_customer_return(','FUNCTION private.create_customer_return(');
 execute v_definition;
 select pg_get_functiondef('public.receive_customer_return_refund(uuid,text)'::regprocedure) into v_definition;
 v_definition:=replace(v_definition,'FUNCTION public.receive_customer_return_refund(','FUNCTION private.receive_customer_return_refund(');
 execute v_definition;
end;
$migration$;
revoke all on function private.create_customer_return(uuid,text,numeric,text,boolean,text) from public,anon,authenticated,service_role;
revoke all on function private.receive_customer_return_refund(uuid,text) from public,anon,authenticated,service_role;
grant execute on function private.create_customer_return(uuid,text,numeric,text,boolean,text) to authenticated,service_role;
grant execute on function private.receive_customer_return_refund(uuid,text) to authenticated,service_role;
create or replace function public.create_customer_return(p_inventory_unit_id uuid,p_customer_name text,p_refund_amount numeric,p_reason text,p_refund_received boolean,p_refund_account_code text default null)
returns jsonb language sql security invoker set search_path='' as $$ select private.create_customer_return($1,$2,$3,$4,$5,$6); $$;
create or replace function public.receive_customer_return_refund(p_return_id uuid,p_account_code text)
returns jsonb language sql security invoker set search_path='' as $$ select private.receive_customer_return_refund($1,$2); $$;
revoke all on function public.create_customer_return(uuid,text,numeric,text,boolean,text) from public,anon,authenticated,service_role;
revoke all on function public.receive_customer_return_refund(uuid,text) from public,anon,authenticated,service_role;
grant execute on function public.create_customer_return(uuid,text,numeric,text,boolean,text) to authenticated,service_role;
grant execute on function public.receive_customer_return_refund(uuid,text) to authenticated,service_role;