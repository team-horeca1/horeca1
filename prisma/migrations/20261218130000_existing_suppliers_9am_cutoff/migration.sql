-- One-off policy change (18 Dec 2026, requested by the founder):
-- every supplier except Plan B and Sandesh & Beyond gets "orders for a delivery day close at
-- 9:00 AM on that day". Pincodes, delivery days and MOV are not touched.
--
-- Safety:
--  1. The old cut-off values are copied to service_area_cutoff_backups first.
--  2. The update runs only when BOTH exempt suppliers are found by name (loose match), so a
--     name mismatch can never apply the change to a supplier that must keep its own cut-off.
--  3. Vendors added after this migration are not affected.

CREATE TABLE "service_area_cutoff_backups" (
    "id" UUID NOT NULL,
    "vendor_id" UUID NOT NULL,
    "pincode" VARCHAR(10) NOT NULL,
    "cutoff_time" VARCHAR(10) NOT NULL,
    "cutoff_days_before" INTEGER NOT NULL,
    "backed_up_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "service_area_cutoff_backups_pkey" PRIMARY KEY ("id")
);

INSERT INTO "service_area_cutoff_backups" ("id", "vendor_id", "pincode", "cutoff_time", "cutoff_days_before")
  SELECT "id", "vendor_id", "pincode", "cutoff_time", "cutoff_days_before" FROM "service_areas";

DO $$
DECLARE
  plan_b_found integer;
  sandesh_found integer;
  changed integer;
BEGIN
  -- Loose name match on purpose: anything that looks like either supplier is treated as exempt,
  -- so a spelling difference can only leave a supplier unchanged, never change it by mistake.
  SELECT count(*) INTO plan_b_found FROM "vendors"
  WHERE "business_name" ILIKE '%plan b%' OR coalesce("display_name", '') ILIKE '%plan b%';
  SELECT count(*) INTO sandesh_found FROM "vendors"
  WHERE "business_name" ILIKE '%sandesh%' OR coalesce("display_name", '') ILIKE '%sandesh%';

  -- Both exempt suppliers must be found. If either is missing the names are not what we expect,
  -- so nothing is changed and the team is told in the deploy log.
  IF plan_b_found = 0 OR sandesh_found = 0 THEN
    RAISE NOTICE '9 AM cut-off NOT applied: Plan B matches=%, Sandesh & Beyond matches=%.', plan_b_found, sandesh_found;
  ELSE
    UPDATE "service_areas"
    SET "cutoff_time" = '09:00', "cutoff_days_before" = 0
    WHERE "vendor_id" NOT IN (
      SELECT "id" FROM "vendors"
      WHERE "business_name" ILIKE '%plan b%' OR coalesce("display_name", '') ILIKE '%plan b%'
         OR "business_name" ILIKE '%sandesh%' OR coalesce("display_name", '') ILIKE '%sandesh%'
    );
    GET DIAGNOSTICS changed = ROW_COUNT;
    RAISE NOTICE '9 AM cut-off applied to % pincode rows; exempt: Plan B (% match), Sandesh & Beyond (% match).', changed, plan_b_found, sandesh_found;
  END IF;
END $$;
