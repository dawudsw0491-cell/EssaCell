do $migration$
declare
  v_definition text;
  v_old text := 'select p.id,p.category into v_product_id,v_category';
  v_new text := 'select p.id into v_product_id';
begin
  v_definition := pg_get_functiondef('private.create_sales_transaction(jsonb)'::regprocedure);

  if position(v_old in v_definition) = 0 then
    raise exception 'Expected trade-in product lookup statement was not found; migration aborted';
  end if;

  v_definition := replace(v_definition, v_old, v_new);
  execute v_definition;
end;
$migration$;
