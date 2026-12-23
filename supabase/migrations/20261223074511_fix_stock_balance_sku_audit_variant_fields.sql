do $patch$
declare v_def text;
begin
  select pg_get_functiondef('private.edit_stock_balance_sku(uuid,text,text,text,text,text,numeric,text)'::regprocedure) into v_def;
  v_def:=replace(v_def,'v_unit.variant_sku','v_old.sku');
  v_def:=replace(v_def,'v_unit.network','v_old.network');
  v_def:=replace(v_def,'v_unit.ram','v_old.ram');
  v_def:=replace(v_def,'v_unit.rom','v_old.rom');
  v_def:=replace(v_def,'v_unit.color','v_old.color');
  v_def:=replace(v_def,'v_unit.warranty_type','v_old.warranty_type');
  if v_def like '%v_unit.network%' or v_def like '%v_unit.ram%' or v_def like '%v_unit.variant_sku%' then raise exception 'Patch audit SKU gagal'; end if;
  execute v_def;
end;
$patch$;