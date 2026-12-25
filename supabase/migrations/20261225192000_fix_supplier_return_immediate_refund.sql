do $$
declare
  v_definition text;
begin
  select pg_get_functiondef('public.create_supplier_return(uuid[],boolean,text,text)'::regprocedure)
  into v_definition;
  v_definition := replace(
    v_definition,
    'refund_account_code,notes,return_journal_id,created_by,refunded_at)',
    'refund_account_code,notes,return_journal_id,refund_journal_id,created_by,refunded_at)'
  );
  v_definition := replace(
    v_definition,
    'nullif(trim(coalesce(p_notes,'')),''),v_journal,v_user,',
    'nullif(trim(coalesce(p_notes,'')),''),v_journal,case when p_refund_received then v_journal else null end,v_user,'
  );
  execute v_definition;
end;
$$;