do $$
declare
  v_definition text;
  v_updated text;
begin
  select pg_get_functiondef('private.save_stock_input_core(jsonb)'::regprocedure) into v_definition;
  v_updated := replace(v_definition,
    'v_identifier !~ ''^[0-9]{15}$''',
    'v_identifier !~ ''^[0-9]{5,15}$''');
  if v_updated = v_definition then raise exception 'Validasi IMEI Stock Input tidak ditemukan'; end if;
  v_definition := v_updated;
  v_updated := replace(v_definition,
    'length(v_identifier) not between 3 and 100',
    'length(v_identifier) not between 5 and 100');
  if v_updated = v_definition then raise exception 'Validasi SN Stock Input tidak ditemukan'; end if;
  v_updated := replace(v_updated,
    'IMEI wajib terdiri dari tepat 15 digit angka',
    'IMEI wajib berupa 5 sampai 15 digit angka');
  v_updated := replace(v_updated,
    'Serial Number harus berisi 3 sampai 100 karakter',
    'Serial Number harus berisi 5 sampai 100 karakter');
  execute v_updated;

  select pg_get_functiondef('private.create_sales_transaction(jsonb)'::regprocedure) into v_definition;
  v_updated := replace(v_definition,
    'v_identifier !~ ''^[0-9]{15}$''',
    'v_identifier !~ ''^[0-9]{5,15}$''');
  if v_updated = v_definition then raise exception 'Validasi IMEI Trade-in tidak ditemukan'; end if;
  v_definition := v_updated;
  v_updated := replace(v_definition,
    'length(v_identifier) not between 3 and 100',
    'length(v_identifier) not between 5 and 100');
  if v_updated = v_definition then raise exception 'Validasi SN Trade-in tidak ditemukan'; end if;
  v_updated := replace(v_updated,
    'IMEI trade-in harus tepat 15 digit',
    'IMEI trade-in harus 5 sampai 15 digit');
  v_updated := replace(v_updated,
    'Serial Number trade-in harus 3 sampai 100 karakter',
    'Serial Number trade-in harus 5 sampai 100 karakter');
  execute v_updated;
end
$$;
