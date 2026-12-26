do $fix$
declare v_def text;
begin
 v_def:=pg_get_functiondef('private.receive_supplier_return_refund(uuid,text)'::regprocedure);
 if position('refund_account_code=v_return.refund_account_code' in v_def)=0 then
   v_def:=replace(v_def,
     'set refund_status=''REFUNDED'',refund_journal_id=v_journal,refunded_at=now()',
     'set refund_status=''REFUNDED'',refund_account_code=v_return.refund_account_code,refund_journal_id=v_journal,refunded_at=now()');
 end if;
 if position('refund_account_code=v_return.refund_account_code' in v_def)=0 then
   raise exception 'Gagal menyimpan akun sumber pada penyelesaian retur supplier';
 end if;
 execute v_def;
end
$fix$;