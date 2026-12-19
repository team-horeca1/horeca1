-- One cut-off rule per pincode: orders for a delivery day close at cutoff_time,
-- cutoff_days_before days ahead (0 = same day, 1 = day before, 2 = two days before).
-- Default 0 reproduces how every existing row has always behaved.
ALTER TABLE "service_areas"
  ADD COLUMN IF NOT EXISTS "cutoff_days_before" INTEGER NOT NULL DEFAULT 0;
