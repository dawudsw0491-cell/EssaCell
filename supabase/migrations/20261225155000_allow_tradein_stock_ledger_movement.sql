alter table public.stock_ledger
  drop constraint if exists stock_ledger_movement_type_check;

alter table public.stock_ledger
  add constraint stock_ledger_movement_type_check
  check (movement_type = any (array[
    'STOCK_INPUT'::text,
    'PURCHASE'::text,
    'RETURN'::text,
    'SALE'::text,
    'STOCK_ADJUSTMENT'::text,
    'REVERSAL'::text,
    'TRADE_IN'::text
  ]));
