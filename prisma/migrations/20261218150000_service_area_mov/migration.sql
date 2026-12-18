-- Per-pincode minimum order value. NULL means "use the supplier's minimum order value",
-- so every existing row keeps its current behaviour.
ALTER TABLE "service_areas"
  ADD COLUMN IF NOT EXISTS "min_order_value" DECIMAL(10,2);
