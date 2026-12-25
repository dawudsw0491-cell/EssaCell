do $$
declare
  v_definition text;
begin
  select pg_get_functiondef('public.create_supplier_return(uuid[],boolean,text,text)'::regprocedure)
  into v_definition;
  v_definition := replace(v_definition, 'and r.status=''POSTED''', '');
  v_definition := replace(v_definition, 'or r.status<>''POSTED''', '');
  execute v_definition;
end;
$$;