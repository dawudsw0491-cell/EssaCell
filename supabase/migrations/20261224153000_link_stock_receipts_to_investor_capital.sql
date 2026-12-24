create or replace function public.create_goods_capital_realization(p_commitment_id uuid,p_receipt_id uuid,p_notes text default null)
returns uuid language plpgsql security definer set search_path=''
as $$
declare v_user uuid:=auth.uid(); v_id uuid; v_remaining numeric; v_value numeric;
begin
 if v_user is null or not exists(select 1 from public.user_profiles where user_id=v_user and is_active) then raise exception 'Akun tidak aktif'; end if;
 perform pg_advisory_xact_lock(hashtextextended(p_commitment_id::text,0));
 select coalesce(sum(unit_cost),0) into v_value from public.stock_receipt_items where receipt_id=p_receipt_id;
 if v_value<=0 or not exists(select 1 from public.stock_receipts where id=p_receipt_id) then raise exception 'Penerimaan tidak ditemukan atau tidak memiliki HPP'; end if;
 select c.commitment_amount-coalesce(sum(case when r.status='VERIFIED' then r.amount else 0 end),0)
 into v_remaining from public.investor_capital_commitments c left join public.investor_capital_realizations r on r.commitment_id=c.id
 where c.id=p_commitment_id and c.status='ACTIVE' group by c.id,c.commitment_amount;
 if v_remaining is null then raise exception 'Komitmen tidak ditemukan atau tidak aktif'; end if;
 if v_value>v_remaining then raise exception 'Nilai HPP penerimaan melebihi sisa komitmen: %',v_remaining; end if;
 insert into public.investor_capital_realizations(commitment_id,realization_type,amount,receipt_id,transaction_date,notes,created_by)
 select p_commitment_id,'GOODS',0,p_receipt_id,(r.received_at at time zone 'Asia/Jakarta')::date,nullif(trim(coalesce(p_notes,'')),''),v_user
 from public.stock_receipts r where r.id=p_receipt_id returning id into v_id;
 update public.stock_receipts set investor_realization_id=v_id where id=p_receipt_id and investor_realization_id is null;
 if not found then raise exception 'Penerimaan sudah terhubung dengan realisasi modal lain'; end if;
 return v_id;
end;$$;
revoke all on function public.create_goods_capital_realization(uuid,uuid,text) from public,anon;
grant execute on function public.create_goods_capital_realization(uuid,uuid,text) to authenticated;