-- One-off policy change (18 Dec 2026, requested by the founder):
-- every supplier except Plan B and Sandesh & Beyond gets "orders for a delivery day close at
-- 9:00 AM on that day". Pincodes, delivery days and MOV are not touched.
--
-- Safety:
--  1. The old cut-off values are copied to service_area_cutoff_backups first.
--  2. The update runs only when at least one of the two exempt suppliers is found by name,
--     so a name mismatch can never apply the change to the suppliers that must keep theirs.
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
  exempt_found integer;
  changed integer;
BEGIN
  SELECT count(*) INTO exempt_found
  FROM "vendors"
  WHERE lower(btrim("business_name")) IN ('plan b', 'sandesh & beyond', 'sandesh and beyond')
     OR lower(btrim(coalesce("display_name", ''))) IN ('plan b', 'sandesh & beyond', 'sandesh and beyond');

  IF exempt_found = 0 THEN
    RAISE NOTICE 'Exempt suppliers (Plan B, Sandesh & Beyond) not found by name: 9 AM cut-off NOT applied.';
  ELSE
    UPDATE "service_areas"
    SET "cutoff_time" = '09:00', "cutoff_days_before" = 0
    WHERE "vendor_id" NOT IN (
      SELECT "id" FROM "vendors"
      WHERE lower(btrim("business_name")) IN ('plan b', 'sandesh & beyond', 'sandesh and beyond')
         OR lower(btrim(coalesce("display_name", ''))) IN ('plan b', 'sandesh & beyond', 'sandesh and beyond')
    );
    GET DIAGNOSTICS changed = ROW_COUNT;
    RAISE NOTICE '9 AM cut-off applied to % pincode rows; % exempt supplier(s) left unchanged.', changed, exempt_found;
  END IF;
END $$;
