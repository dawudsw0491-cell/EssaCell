revoke execute on function public.create_cash_capital_realization(uuid,text,numeric,date,text,text) from public, anon, authenticated;
revoke execute on function public.create_goods_capital_realization(uuid,uuid,text) from public, anon, authenticated;
revoke execute on function public.create_investor_capital_commitment(text,numeric,date,text) from public, anon, authenticated;
revoke execute on function public.verify_investor_capital_realization(uuid) from public, anon, authenticated;
