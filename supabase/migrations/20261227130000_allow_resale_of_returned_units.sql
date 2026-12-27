-- A returned physical unit may be sold again. Keep every sale in history,
-- while inventory_units.status + row locking in create_sales_transaction
-- prevents the same available unit from being sold concurrently.
ALTER TABLE public.sales_transaction_items
  DROP CONSTRAINT IF EXISTS sales_transaction_items_inventory_unit_id_key;

CREATE INDEX IF NOT EXISTS sales_transaction_items_inventory_unit_id_idx
  ON public.sales_transaction_items (inventory_unit_id);
