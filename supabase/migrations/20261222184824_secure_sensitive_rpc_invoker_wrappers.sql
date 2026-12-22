grant usage on schema private to authenticated, service_role;

do $migration$
declare
  r record;
  v_definition text;
  v_private_definition text;
  v_call text;
  v_wrapper text;
begin
  for r in
    select p.oid, p.proname, p.pronargs,
           pg_get_function_arguments(p.oid) as arguments,
           pg_get_function_result(p.oid) as result_type,
           oidvectortypes(p.proargtypes) as identity_types
    from pg_proc p
    join pg_namespace n on n.oid=p.pronamespace
    where n.nspname='public'
      and p.proname in (
        'approve_stock_opname',
        'close_accounting_period',
        'create_stock_opname',
        'mark_inventory_unit_missing',
        'post_opening_capital',
        'post_operating_expense',
        'post_profit_withdrawal',
        'post_stock_opname',
        'set_stock_opname_count'
      )
    order by p.proname
  loop
    v_definition := pg_get_functiondef(r.oid);
    v_private_definition := regexp_replace(
      v_definition,
      'FUNCTION public\.' || r.proname || '\(',
      'FUNCTION private.' || r.proname || '(',
      1, 1
    );

    if r.proname='set_stock_opname_count' then
      v_private_definition := regexp_replace(
        v_private_definition,
        'if[[:space:]]+auth\.uid\(\)[[:space:]]+is[[:space:]]+null[[:space:]]+then[[:space:]]+raise[[:space:]]+exception[[:space:]]+''Authentication required'';[[:space:]]+end[[:space:]]+if;',
        'if auth.uid() is null or not exists(select 1 from public.user_profiles where user_id=auth.uid() and is_active=true) then raise exception ''Akun tidak aktif atau profil pengguna tidak ditemukan''; end if;',
        1, 1
      );
    end if;

    execute v_private_definition;

    execute format(
      'revoke all on function private.%I(%s) from public, anon, authenticated, service_role',
      r.proname, r.identity_types
    );
    execute format(
      'grant execute on function private.%I(%s) to authenticated, service_role',
      r.proname, r.identity_types
    );

    select string_agg(format('$%s', i), ', ' order by i)
      into v_call
    from generate_series(1, r.pronargs) as g(i);

    v_wrapper := format(
      'create or replace function public.%I(%s) returns %s language sql security invoker set search_path = '''' as $wrapper$ select private.%I(%s); $wrapper$',
      r.proname, r.arguments, r.result_type, r.proname, coalesce(v_call,'')
    );
    execute v_wrapper;

    execute format(
      'revoke all on function public.%I(%s) from public, anon, authenticated, service_role',
      r.proname, r.identity_types
    );
    execute format(
      'grant execute on function public.%I(%s) to authenticated, service_role',
      r.proname, r.identity_types
    );
  end loop;
end;
$migration$;
