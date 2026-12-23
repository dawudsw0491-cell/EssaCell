-- Account 1020 represents funds receivable from the Paylater merchant, not a customer payment balance.
update public.accounting_accounts
set name = 'Piutang Merchant Paylater'
where code = '1020'
  and account_type = 'ASSET'
  and name = 'Penerimaan Paylater';

-- Keep account code/type and all historical journal lines unchanged.
