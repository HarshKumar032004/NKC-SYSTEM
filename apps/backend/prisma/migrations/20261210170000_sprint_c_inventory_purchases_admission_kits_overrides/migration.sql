-- Upgrade Sprint C: Inventory Purchase Metadata, Hierarchical Admission Kits,
-- Smart Repeat-Issue Billing, and SuperAdmin Custom Price Overrides

-- 1. Idempotent enums
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'AdmissionKitCategory') THEN
    CREATE TYPE "AdmissionKitCategory" AS ENUM (
      'BAG',
      'MODULE',
      'APPAREL',
      'ACCESSORY',
      'OTHER'
    );
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'InventorySettlementStatus') THEN
    CREATE TYPE "InventorySettlementStatus" AS ENUM (
      'FREE_ADMISSION_KIT',
      'CHARGED_TO_FEE_LEDGER',
      'PAID_ON_ISSUE',
      'SUPER_ADMIN_SETTLED'
    );
  END IF;
END $$;

-- 2. Extend students with admitted_by_id for fast issuance provenance
ALTER TABLE "students"
  ADD COLUMN IF NOT EXISTS "admitted_by_id" UUID;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.table_constraints
    WHERE constraint_name = 'students_admitted_by_id_fkey'
      AND table_name = 'students'
  ) THEN
    ALTER TABLE "students"
      ADD CONSTRAINT "students_admitted_by_id_fkey"
      FOREIGN KEY ("admitted_by_id") REFERENCES "users"("id")
      ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS "students_branch_id_admitted_by_id_idx"
  ON "students"("branch_id", "admitted_by_id");

-- 3. Extend inventory_items with latest purchase / supplier / cost metadata
ALTER TABLE "inventory_items"
  ADD COLUMN IF NOT EXISTS "unit_purchase_cost" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "last_invoice_number" VARCHAR(120),
  ADD COLUMN IF NOT EXISTS "last_buyer_name" VARCHAR(150),
  ADD COLUMN IF NOT EXISTS "last_supplier_name" VARCHAR(180),
  ADD COLUMN IF NOT EXISTS "last_supplier_contact" VARCHAR(100),
  ADD COLUMN IF NOT EXISTS "last_purchase_date" TIMESTAMPTZ;

-- 4. Create inventory_purchases ledger table
CREATE TABLE IF NOT EXISTS "inventory_purchases" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "branch_id" UUID NOT NULL,
  "item_id" UUID NOT NULL,
  "invoice_number" VARCHAR(120),
  "buyer_name" VARCHAR(150),
  "supplier_name" VARCHAR(180),
  "supplier_contact" VARCHAR(100),
  "purchase_date" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "quantity" INTEGER NOT NULL,
  "unit_cost" INTEGER NOT NULL DEFAULT 0,
  "total_amount" INTEGER NOT NULL DEFAULT 0,
  "remarks" TEXT,
  "recorded_by_id" UUID,
  "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "inventory_purchases_pkey" PRIMARY KEY ("id")
);

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.table_constraints
    WHERE constraint_name = 'inventory_purchases_branch_id_fkey'
      AND table_name = 'inventory_purchases'
  ) THEN
    ALTER TABLE "inventory_purchases"
      ADD CONSTRAINT "inventory_purchases_branch_id_fkey"
      FOREIGN KEY ("branch_id") REFERENCES "branches"("id")
      ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM information_schema.table_constraints
    WHERE constraint_name = 'inventory_purchases_item_id_fkey'
      AND table_name = 'inventory_purchases'
  ) THEN
    ALTER TABLE "inventory_purchases"
      ADD CONSTRAINT "inventory_purchases_item_id_fkey"
      FOREIGN KEY ("item_id") REFERENCES "inventory_items"("id")
      ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM information_schema.table_constraints
    WHERE constraint_name = 'inventory_purchases_recorded_by_id_fkey'
      AND table_name = 'inventory_purchases'
  ) THEN
    ALTER TABLE "inventory_purchases"
      ADD CONSTRAINT "inventory_purchases_recorded_by_id_fkey"
      FOREIGN KEY ("recorded_by_id") REFERENCES "users"("id")
      ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS "inventory_purchases_branch_id_purchase_date_idx"
  ON "inventory_purchases"("branch_id", "purchase_date");
CREATE INDEX IF NOT EXISTS "inventory_purchases_item_id_purchase_date_idx"
  ON "inventory_purchases"("item_id", "purchase_date");
CREATE INDEX IF NOT EXISTS "inventory_purchases_branch_id_invoice_number_idx"
  ON "inventory_purchases"("branch_id", "invoice_number");

-- 5. Create hierarchical admission_kit_items table
CREATE TABLE IF NOT EXISTS "admission_kit_items" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "branch_id" UUID NOT NULL,
  "parent_id" UUID,
  "inventory_item_id" UUID,
  "name" VARCHAR(255) NOT NULL,
  "category" "AdmissionKitCategory" NOT NULL DEFAULT 'OTHER',
  "subject_name" VARCHAR(100),
  "size" VARCHAR(30),
  "color" VARCHAR(50),
  "description" TEXT,
  "unit_price" INTEGER NOT NULL DEFAULT 0,
  "is_included_free_on_admission" BOOLEAN NOT NULL DEFAULT true,
  "max_free_quantity" INTEGER NOT NULL DEFAULT 1,
  "sort_order" INTEGER NOT NULL DEFAULT 0,
  "is_active" BOOLEAN NOT NULL DEFAULT true,
  "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "admission_kit_items_pkey" PRIMARY KEY ("id")
);

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.table_constraints
    WHERE constraint_name = 'admission_kit_items_branch_id_fkey'
      AND table_name = 'admission_kit_items'
  ) THEN
    ALTER TABLE "admission_kit_items"
      ADD CONSTRAINT "admission_kit_items_branch_id_fkey"
      FOREIGN KEY ("branch_id") REFERENCES "branches"("id")
      ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM information_schema.table_constraints
    WHERE constraint_name = 'admission_kit_items_parent_id_fkey'
      AND table_name = 'admission_kit_items'
  ) THEN
    ALTER TABLE "admission_kit_items"
      ADD CONSTRAINT "admission_kit_items_parent_id_fkey"
      FOREIGN KEY ("parent_id") REFERENCES "admission_kit_items"("id")
      ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM information_schema.table_constraints
    WHERE constraint_name = 'admission_kit_items_inventory_item_id_fkey'
      AND table_name = 'admission_kit_items'
  ) THEN
    ALTER TABLE "admission_kit_items"
      ADD CONSTRAINT "admission_kit_items_inventory_item_id_fkey"
      FOREIGN KEY ("inventory_item_id") REFERENCES "inventory_items"("id")
      ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS "admission_kit_items_branch_id_parent_id_sort_order_idx"
  ON "admission_kit_items"("branch_id", "parent_id", "sort_order");
CREATE INDEX IF NOT EXISTS "admission_kit_items_branch_id_category_idx"
  ON "admission_kit_items"("branch_id", "category");
CREATE INDEX IF NOT EXISTS "admission_kit_items_inventory_item_id_idx"
  ON "admission_kit_items"("inventory_item_id");

-- 6. Extend inventory_issuances with kit hierarchy, trace, and SuperAdmin override fields
ALTER TABLE "inventory_issuances"
  ADD COLUMN IF NOT EXISTS "kit_item_id" UUID,
  ADD COLUMN IF NOT EXISTS "original_unit_price" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "charged_unit_price" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "total_charged_amount" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "is_admission_kit_issue" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "was_previously_issued" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "is_super_admin_discounted" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "super_admin_discount_remark" VARCHAR(500),
  ADD COLUMN IF NOT EXISTS "settlement_status" "InventorySettlementStatus" NOT NULL DEFAULT 'PAID_ON_ISSUE',
  ADD COLUMN IF NOT EXISTS "variant_size" VARCHAR(30),
  ADD COLUMN IF NOT EXISTS "variant_color" VARCHAR(50),
  ADD COLUMN IF NOT EXISTS "admission_taken_by_id" UUID,
  ADD COLUMN IF NOT EXISTS "admission_taken_by_name" VARCHAR(150),
  ADD COLUMN IF NOT EXISTS "issued_by_name" VARCHAR(150);

-- Backfill price / settlement status for historical inventory_issuances rows
UPDATE "inventory_issuances"
SET
  "original_unit_price" = CASE WHEN "original_unit_price" = 0 THEN "unit_price" ELSE "original_unit_price" END,
  "charged_unit_price" = CASE WHEN "charged_unit_price" = 0 THEN "unit_price" ELSE "charged_unit_price" END,
  "total_charged_amount" = CASE WHEN "total_charged_amount" = 0 THEN "total_amount" ELSE "total_charged_amount" END,
  "settlement_status" = CASE
    WHEN "issue_type" = 'STUDENT_ISSUE' AND "is_paid" = true AND "fee_installment_id" IS NOT NULL THEN 'CHARGED_TO_FEE_LEDGER'::"InventorySettlementStatus"
    WHEN "issue_type" = 'STUDENT_ISSUE' AND "is_paid" = false THEN 'FREE_ADMISSION_KIT'::"InventorySettlementStatus"
    ELSE 'PAID_ON_ISSUE'::"InventorySettlementStatus"
  END
WHERE "issue_type" = 'STUDENT_ISSUE';

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.table_constraints
    WHERE constraint_name = 'inventory_issuances_kit_item_id_fkey'
      AND table_name = 'inventory_issuances'
  ) THEN
    ALTER TABLE "inventory_issuances"
      ADD CONSTRAINT "inventory_issuances_kit_item_id_fkey"
      FOREIGN KEY ("kit_item_id") REFERENCES "admission_kit_items"("id")
      ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM information_schema.table_constraints
    WHERE constraint_name = 'inventory_issuances_admission_taken_by_id_fkey'
      AND table_name = 'inventory_issuances'
  ) THEN
    ALTER TABLE "inventory_issuances"
      ADD CONSTRAINT "inventory_issuances_admission_taken_by_id_fkey"
      FOREIGN KEY ("admission_taken_by_id") REFERENCES "users"("id")
      ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS "inventory_issuances_branch_id_student_id_item_id_idx"
  ON "inventory_issuances"("branch_id", "student_id", "item_id");
CREATE INDEX IF NOT EXISTS "inventory_issuances_branch_id_settlement_status_idx"
  ON "inventory_issuances"("branch_id", "settlement_status");
CREATE INDEX IF NOT EXISTS "inventory_issuances_kit_item_id_idx"
  ON "inventory_issuances"("kit_item_id");

-- 7. Enforce PostgreSQL RLS on all new Sprint C tables
ALTER TABLE "inventory_purchases" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "inventory_purchases" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "tenant_isolation" ON "inventory_purchases";
CREATE POLICY "tenant_isolation" ON "inventory_purchases"
  FOR ALL
  USING (
    "branch_id" = NULLIF(current_setting('app.current_branch_id', true), '')::uuid
    OR current_setting('app.bypass_rls', true) = 'true'
  )
  WITH CHECK (
    "branch_id" = NULLIF(current_setting('app.current_branch_id', true), '')::uuid
    OR current_setting('app.bypass_rls', true) = 'true'
  );

ALTER TABLE "admission_kit_items" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "admission_kit_items" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "tenant_isolation" ON "admission_kit_items";
CREATE POLICY "tenant_isolation" ON "admission_kit_items"
  FOR ALL
  USING (
    "branch_id" = NULLIF(current_setting('app.current_branch_id', true), '')::uuid
    OR current_setting('app.bypass_rls', true) = 'true'
  )
  WITH CHECK (
    "branch_id" = NULLIF(current_setting('app.current_branch_id', true), '')::uuid
    OR current_setting('app.bypass_rls', true) = 'true'
  );

-- 8. Preserve least-privilege nkc_app grants across all tables and sequences
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'nkc_app') THEN
    GRANT USAGE ON SCHEMA public TO "nkc_app";
    GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO "nkc_app";
    GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO "nkc_app";
  END IF;
END $$;
