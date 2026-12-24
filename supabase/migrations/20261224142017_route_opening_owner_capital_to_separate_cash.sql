do $$
declare v_def text;
begin
 v_def:=pg_get_functiondef('private.post_opening_capital(numeric,date)'::regprocedure);
 v_def:=replace(v_def,$a$values(v_journal,'1000',p_amount,0),(v_journal,'3000',0,p_amount);$a$,$a$values(v_journal,'1200',p_amount,0),(v_journal,'3000',0,p_amount);$a$);
 execute v_def;
end $$;