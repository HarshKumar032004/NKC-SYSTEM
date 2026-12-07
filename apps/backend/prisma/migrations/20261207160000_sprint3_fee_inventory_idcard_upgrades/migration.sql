-- Sprint 3: Smart Fee & Installment Engine, Atomic Inventory Issuance & Billing Sync, Upgraded R2-Photo ID Cards

-- 1. Extend InventoryCategory enum cleanly (top-level statements so PG allows ADD VALUE)
ALTER TYPE "InventoryCategory" ADD VALUE IF NOT EXISTS 'STUDY_MATERIAL';
ALTER TYPE "InventoryCategory" ADD VALUE IF NOT EXISTS 'LAB_KIT';
ALTER TYPE "InventoryCategory" ADD VALUE IF NOT EXISTS 'STATIONERY';
ALTER TYPE "InventoryCategory" ADD VALUE IF NOT EXISTS 'ID_ACCESSORIES';
ALTER TYPE "InventoryCategory" ADD VALUE IF NOT EXISTS 'EQUIPMENT';
ALTER TYPE "InventoryCategory" ADD VALUE IF NOT EXISTS 'CONSUMABLE';
ALTER TYPE "InventoryCategory" ADD VALUE IF NOT EXISTS 'FURNITURE';
ALTER TYPE "InventoryCategory" ADD VALUE IF NOT EXISTS 'OTHER';

-- 2. Create FeeChargeType and InventoryIssueType enums
DO $$
BEGIN
  CREATE TYPE "FeeChargeType" AS ENUM (
    'TUITION_INSTALLMENT',
    'HOSTEL_MESS',
    'COMBINED_INSTALLMENT',
    'INVENTORY_ITEM',
    'OTHER'
  );
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

DO $$
BEGIN
  CREATE TYPE "InventoryIssueType" AS ENUM (
    'STUDENT_ISSUE',
    'INTERNAL_USE',
    'RESTOCK',
    'ADJUSTMENT'
  );
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

-- 3. Extend fee_structures with Tuition/Hostel/Mess/Other breakdown & course/batch linkage
ALTER TABLE "fee_structures"
  ADD COLUMN IF NOT EXISTS "tuition_amount" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "hostel_amount" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "mess_amount" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "other_amount" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "default_installments" INTEGER NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS "installment_interval_days" INTEGER NOT NULL DEFAULT 30,
  ADD COLUMN IF NOT EXISTS "course_id" UUID,
  ADD COLUMN IF NOT EXISTS "batch_id" UUID;

-- Preserve legacy structure totals as tuition_amount where breakdown columns were empty
UPDATE "fee_structures"
SET "tuition_amount" = "total_amount"
WHERE "tuition_amount" = 0
  AND "hostel_amount" = 0
  AND "mess_amount" = 0
  AND "other_amount" = 0
  AND "total_amount" > 0;

DO $$
BEGIN
  ALTER TABLE "fee_structures"
    ADD CONSTRAINT "fee_structures_course_id_fkey"
    FOREIGN KEY ("course_id") REFERENCES "courses"("id")
    ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

DO $$
BEGIN
  ALTER TABLE "fee_structures"
    ADD CONSTRAINT "fee_structures_batch_id_fkey"
    FOREIGN KEY ("batch_id") REFERENCES "batches"("id")
    ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

CREATE INDEX IF NOT EXISTS "fee_structures_branch_id_course_id_idx" ON "fee_structures"("branch_id", "course_id");
CREATE INDEX IF NOT EXISTS "fee_structures_branch_id_batch_id_idx" ON "fee_structures"("branch_id", "batch_id");

-- 4. Extend fee_installments with charge classification, installment metadata & component discounts
ALTER TABLE "fee_installments"
  ADD COLUMN IF NOT EXISTS "charge_type" "FeeChargeType" NOT NULL DEFAULT 'COMBINED_INSTALLMENT',
  ADD COLUMN IF NOT EXISTS "installment_number" INTEGER,
  ADD COLUMN IF NOT EXISTS "total_installments" INTEGER,
  ADD COLUMN IF NOT EXISTS "label" VARCHAR(200),
  ADD COLUMN IF NOT EXISTS "base_amount" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "tuition_component" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "hostel_component" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "mess_component" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "discount_percent" DECIMAL(5,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "discount_amount" INTEGER NOT NULL DEFAULT 0;

CREATE INDEX IF NOT EXISTS "fee_installments_student_id_charge_type_idx" ON "fee_installments"("student_id", "charge_type");

-- 5. Extend inventory_items with student-issuable & paid billing controls
ALTER TABLE "inventory_items"
  ADD COLUMN IF NOT EXISTS "is_student_issuable" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "is_paid_for_student" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "unit" VARCHAR(30) NOT NULL DEFAULT 'pcs';

CREATE INDEX IF NOT EXISTS "inventory_items_branch_id_is_student_issuable_idx" ON "inventory_items"("branch_id", "is_student_issuable");

-- 6. Create inventory_issuances table with tenant RLS and nkc_app grants
CREATE TABLE IF NOT EXISTS "inventory_issuances" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "branch_id" UUID NOT NULL,
  "item_id" UUID NOT NULL,
  "issue_type" "InventoryIssueType" NOT NULL,
  "student_id" UUID,
  "session_id" UUID,
  "quantity" INTEGER NOT NULL,
  "is_paid" BOOLEAN NOT NULL DEFAULT false,
  "unit_price" INTEGER NOT NULL DEFAULT 0,
  "total_amount" INTEGER NOT NULL DEFAULT 0,
  "issued_by_id" UUID NOT NULL,
  "issued_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "recipient_note" TEXT,
  "fee_installment_id" UUID,
  "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "inventory_issuances_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "inventory_issuances_fee_installment_id_key" ON "inventory_issuances"("fee_installment_id");
CREATE INDEX IF NOT EXISTS "inventory_issuances_branch_id_issued_at_idx" ON "inventory_issuances"("branch_id", "issued_at");
CREATE INDEX IF NOT EXISTS "inventory_issuances_branch_id_student_id_idx" ON "inventory_issuances"("branch_id", "student_id");
CREATE INDEX IF NOT EXISTS "inventory_issuances_item_id_idx" ON "inventory_issuances"("item_id");
CREATE INDEX IF NOT EXISTS "inventory_issuances_branch_id_issue_type_idx" ON "inventory_issuances"("branch_id", "issue_type");

DO $$
BEGIN
  ALTER TABLE "inventory_issuances"
    ADD CONSTRAINT "inventory_issuances_branch_id_fkey"
    FOREIGN KEY ("branch_id") REFERENCES "branches"("id")
    ON DELETE RESTRICT ON UPDATE CASCADE;
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

DO $$
BEGIN
  ALTER TABLE "inventory_issuances"
    ADD CONSTRAINT "inventory_issuances_item_id_fkey"
    FOREIGN KEY ("item_id") REFERENCES "inventory_items"("id")
    ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

DO $$
BEGIN
  ALTER TABLE "inventory_issuances"
    ADD CONSTRAINT "inventory_issuances_student_id_fkey"
    FOREIGN KEY ("student_id") REFERENCES "students"("id")
    ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

DO $$
BEGIN
  ALTER TABLE "inventory_issuances"
    ADD CONSTRAINT "inventory_issuances_session_id_fkey"
    FOREIGN KEY ("session_id") REFERENCES "academic_sessions"("id")
    ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

DO $$
BEGIN
  ALTER TABLE "inventory_issuances"
    ADD CONSTRAINT "inventory_issuances_issued_by_id_fkey"
    FOREIGN KEY ("issued_by_id") REFERENCES "users"("id")
    ON DELETE RESTRICT ON UPDATE CASCADE;
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

DO $$
BEGIN
  ALTER TABLE "inventory_issuances"
    ADD CONSTRAINT "inventory_issuances_fee_installment_id_fkey"
    FOREIGN KEY ("fee_installment_id") REFERENCES "fee_installments"("id")
    ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

ALTER TABLE "inventory_issuances" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "inventory_issuances" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "tenant_isolation" ON "inventory_issuances";
CREATE POLICY "tenant_isolation" ON "inventory_issuances"
  FOR ALL
  USING (
    branch_id = NULLIF(current_setting('app.current_branch_id', true), '')::uuid
    OR current_setting('app.bypass_rls', true) = 'true'
  )
  WITH CHECK (
    branch_id = NULLIF(current_setting('app.current_branch_id', true), '')::uuid
    OR current_setting('app.bypass_rls', true) = 'true'
  );

-- 7. Preserve nkc_app runtime grants across all tables and sequences
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'nkc_app') THEN
    GRANT USAGE ON SCHEMA public TO "nkc_app";
    GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO "nkc_app";
    GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO "nkc_app";
  END IF;
END $$;
