-- Delivery Plan v2 (Build 1): per-pincode same-day settings and supplier delivery defaults.
-- Additive only. Existing pincode rows keep today's behaviour (same-day on), so no
-- supplier sees a changed delivery date after this deploy.

ALTER TABLE "service_areas"
  ADD COLUMN IF NOT EXISTS "same_day_available" BOOLEAN,
  ADD COLUMN IF NOT EXISTS "same_day_cutoff_time" VARCHAR(10);

ALTER TABLE "vendors"
  ADD COLUMN IF NOT EXISTS "delivery_defaults" JSONB;
