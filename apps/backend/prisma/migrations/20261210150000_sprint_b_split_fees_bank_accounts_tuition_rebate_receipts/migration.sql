-- Upgrade Sprint B: Unified Split Fees, 3 Reference Bank Accounts, Tuition-Only Rebate,
-- Continuous Receipt Sequence, Branch Receipt Display Name & Admission-Time Fee Structure

-- 1. Extend PaymentMethod enum with SWAP_MACHINE
ALTER TYPE "PaymentMethod" ADD VALUE IF NOT EXISTS 'SWAP_MACHINE';

-- 2. Create new enums idempotently
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'BankAccountCategory') THEN
    CREATE TYPE "BankAccountCategory" AS ENUM ('TUITION', 'HOSTEL_MESS', 'OTHER', 'GENERAL');
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'BankTransactionDirection') THEN
    CREATE TYPE "BankTransactionDirection" AS ENUM ('CREDIT', 'DEBIT', 'MANUAL_ADJUSTMENT');
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'BankTransactionSourceType') THEN
    CREATE TYPE "BankTransactionSourceType" AS ENUM (
      'FEE_PAYMENT',
      'MAINTENANCE_EXPENSE',
      'INVENTORY_PURCHASE',
      'PAYROLL',
      'MANUAL_BALANCE_UPDATE'
    );
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'FeeSplitHead') THEN
    CREATE TYPE "FeeSplitHead" AS ENUM ('TUITION', 'HOSTEL', 'MESS', 'OTHER');
  END IF;
END $$;

-- 3. Additive columns on existing tables
ALTER TABLE "branches"
  ADD COLUMN IF NOT EXISTS "receipt_display_name" VARCHAR(150);

ALTER TABLE "students"
  ADD COLUMN IF NOT EXISTS "tuition_discount_percent" DECIMAL(5, 2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "tuition_discount_amount" INTEGER NOT NULL DEFAULT 0;

UPDATE "students"
SET "tuition_discount_percent" = "discount_percent"
WHERE "discount_percent" > 0
  AND "tuition_discount_percent" = 0;

ALTER TABLE "fee_structures"
  ADD COLUMN IF NOT EXISTS "admission_tuition_amount" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "admission_hostel_amount" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "admission_mess_amount" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "admission_other_amount" INTEGER NOT NULL DEFAULT 0;

ALTER TABLE "fee_installments"
  ADD COLUMN IF NOT EXISTS "other_component" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "is_admission_fee" BOOLEAN NOT NULL DEFAULT false;

-- Backfill other_component on legacy FINE / INVENTORY_ITEM / OTHER installments and structured splits
UPDATE "fee_installments"
SET "other_component" = CASE WHEN "base_amount" > 0 THEN "base_amount" ELSE "amount_due" END
WHERE "charge_type" IN ('INVENTORY_ITEM', 'FINE', 'OTHER')
  AND "other_component" = 0
  AND "tuition_component" = 0
  AND "hostel_component" = 0
  AND "mess_component" = 0;

UPDATE "fee_installments" fi
SET "other_component" = GREATEST(
  0,
  fi."base_amount" - (fi."tuition_component" + fi."hostel_component" + fi."mess_component")
)
FROM "fee_structures" fs
WHERE fi."fee_structure_id" = fs."id"
  AND fs."other_amount" > 0
  AND fi."other_component" = 0
  AND fi."charge_type" IN ('COMBINED_INSTALLMENT', 'TUITION_INSTALLMENT')
  AND fi."base_amount" > (fi."tuition_component" + fi."hostel_component" + fi."mess_component");

ALTER TABLE "payment_transactions"
  ADD COLUMN IF NOT EXISTS "receipt_date" DATE,
  ADD COLUMN IF NOT EXISTS "transaction_date" DATE;

ALTER TABLE "receipts"
  ADD COLUMN IF NOT EXISTS "receipt_date" DATE,
  ADD COLUMN IF NOT EXISTS "transaction_date" DATE,
  ADD COLUMN IF NOT EXISTS "receipt_branch_id" UUID,
  ADD COLUMN IF NOT EXISTS "receipt_branch_name" VARCHAR(150),
  ADD COLUMN IF NOT EXISTS "received_from" VARCHAR(200),
  ADD COLUMN IF NOT EXISTS "student_address_snapshot" TEXT,
  ADD COLUMN IF NOT EXISTS "batch_name_snapshot" VARCHAR(150),
  ADD COLUMN IF NOT EXISTS "session_name_snapshot" VARCHAR(80),
  ADD COLUMN IF NOT EXISTS "payment_mode_label" VARCHAR(40),
  ADD COLUMN IF NOT EXISTS "utr_cheque_numbers" VARCHAR(500),
  ADD COLUMN IF NOT EXISTS "remaining_tuition_fee" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "remaining_hostel_fee" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "remaining_mess_fee" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "remaining_other_fee" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "collected_by_id" UUID,
  ADD COLUMN IF NOT EXISTS "collected_by_name" VARCHAR(150),
  ADD COLUMN IF NOT EXISTS "remarks" TEXT;

UPDATE "receipts"
SET "receipt_date" = COALESCE("created_at"::date, CURRENT_DATE)
WHERE "receipt_date" IS NULL;

ALTER TABLE "receipts"
  ALTER COLUMN "receipt_date" SET DEFAULT CURRENT_DATE,
  ALTER COLUMN "receipt_date" SET NOT NULL;

ALTER TABLE "maintenance_expenses"
  ADD COLUMN IF NOT EXISTS "bank_account_id" UUID,
  ADD COLUMN IF NOT EXISTS "bank_deducted_amount" INTEGER NOT NULL DEFAULT 0;

ALTER TABLE "payroll_records"
  ADD COLUMN IF NOT EXISTS "bank_account_id" UUID,
  ADD COLUMN IF NOT EXISTS "bank_deducted_amount" INTEGER NOT NULL DEFAULT 0;

-- 4. Create new tables
CREATE TABLE IF NOT EXISTS "receipt_sequences" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "branch_id" UUID,
  "scope_key" VARCHAR(60) NOT NULL,
  "last_number" INTEGER NOT NULL DEFAULT 1000,
  "prefix" VARCHAR(20),
  "updated_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "receipt_sequences_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "receipt_sequences_scope_key_key"
  ON "receipt_sequences"("scope_key");

CREATE TABLE IF NOT EXISTS "bank_accounts" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "branch_id" UUID,
  "account_number" VARCHAR(60) NOT NULL,
  "account_label" VARCHAR(150) NOT NULL,
  "bank_name" VARCHAR(150),
  "default_fee_category" "BankAccountCategory" NOT NULL DEFAULT 'GENERAL',
  "current_balance" BIGINT NOT NULL DEFAULT 0,
  "is_active" BOOLEAN NOT NULL DEFAULT true,
  "updated_by_id" UUID,
  "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "bank_accounts_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "bank_accounts_account_number_key"
  ON "bank_accounts"("account_number");
CREATE INDEX IF NOT EXISTS "bank_accounts_branch_id_is_active_idx"
  ON "bank_accounts"("branch_id", "is_active");
CREATE INDEX IF NOT EXISTS "bank_accounts_default_fee_category_is_active_idx"
  ON "bank_accounts"("default_fee_category", "is_active");

CREATE TABLE IF NOT EXISTS "bank_account_transactions" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "branch_id" UUID NOT NULL,
  "bank_account_id" UUID NOT NULL,
  "direction" "BankTransactionDirection" NOT NULL,
  "amount" BIGINT NOT NULL,
  "balance_before" BIGINT NOT NULL,
  "balance_after" BIGINT NOT NULL,
  "source_type" "BankTransactionSourceType" NOT NULL,
  "source_id" VARCHAR(80),
  "reference_no" VARCHAR(150),
  "remarks" TEXT,
  "recorded_by_id" UUID NOT NULL,
  "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "bank_account_transactions_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "bank_account_transactions_bank_account_id_created_at_idx"
  ON "bank_account_transactions"("bank_account_id", "created_at");
CREATE INDEX IF NOT EXISTS "bank_account_transactions_branch_id_created_at_idx"
  ON "bank_account_transactions"("branch_id", "created_at");
CREATE INDEX IF NOT EXISTS "bank_account_transactions_source_type_source_id_idx"
  ON "bank_account_transactions"("source_type", "source_id");

CREATE TABLE IF NOT EXISTS "fee_payment_splits" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "branch_id" UUID NOT NULL,
  "transaction_id" UUID NOT NULL,
  "receipt_id" UUID NOT NULL,
  "fee_head" "FeeSplitHead" NOT NULL,
  "amount" INTEGER NOT NULL,
  "bank_account_id" UUID,
  "utr_number" VARCHAR(120),
  "installment_id" UUID,
  "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "fee_payment_splits_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "fee_payment_splits_branch_id_created_at_idx"
  ON "fee_payment_splits"("branch_id", "created_at");
CREATE INDEX IF NOT EXISTS "fee_payment_splits_receipt_id_idx"
  ON "fee_payment_splits"("receipt_id");
CREATE INDEX IF NOT EXISTS "fee_payment_splits_transaction_id_idx"
  ON "fee_payment_splits"("transaction_id");
CREATE INDEX IF NOT EXISTS "fee_payment_splits_bank_account_id_idx"
  ON "fee_payment_splits"("bank_account_id");

-- 5. Add Foreign Keys safely (idempotent)
DO $$ BEGIN
  ALTER TABLE "receipts"
    ADD CONSTRAINT "receipts_receipt_branch_id_fkey"
    FOREIGN KEY ("receipt_branch_id") REFERENCES "branches"("id")
    ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "receipts"
    ADD CONSTRAINT "receipts_collected_by_id_fkey"
    FOREIGN KEY ("collected_by_id") REFERENCES "users"("id")
    ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "maintenance_expenses"
    ADD CONSTRAINT "maintenance_expenses_bank_account_id_fkey"
    FOREIGN KEY ("bank_account_id") REFERENCES "bank_accounts"("id")
    ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "payroll_records"
    ADD CONSTRAINT "payroll_records_bank_account_id_fkey"
    FOREIGN KEY ("bank_account_id") REFERENCES "bank_accounts"("id")
    ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "receipt_sequences"
    ADD CONSTRAINT "receipt_sequences_branch_id_fkey"
    FOREIGN KEY ("branch_id") REFERENCES "branches"("id")
    ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "bank_accounts"
    ADD CONSTRAINT "bank_accounts_branch_id_fkey"
    FOREIGN KEY ("branch_id") REFERENCES "branches"("id")
    ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "bank_accounts"
    ADD CONSTRAINT "bank_accounts_updated_by_id_fkey"
    FOREIGN KEY ("updated_by_id") REFERENCES "users"("id")
    ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "bank_account_transactions"
    ADD CONSTRAINT "bank_account_transactions_branch_id_fkey"
    FOREIGN KEY ("branch_id") REFERENCES "branches"("id")
    ON DELETE RESTRICT ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "bank_account_transactions"
    ADD CONSTRAINT "bank_account_transactions_bank_account_id_fkey"
    FOREIGN KEY ("bank_account_id") REFERENCES "bank_accounts"("id")
    ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "bank_account_transactions"
    ADD CONSTRAINT "bank_account_transactions_recorded_by_id_fkey"
    FOREIGN KEY ("recorded_by_id") REFERENCES "users"("id")
    ON DELETE RESTRICT ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "fee_payment_splits"
    ADD CONSTRAINT "fee_payment_splits_branch_id_fkey"
    FOREIGN KEY ("branch_id") REFERENCES "branches"("id")
    ON DELETE RESTRICT ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "fee_payment_splits"
    ADD CONSTRAINT "fee_payment_splits_transaction_id_fkey"
    FOREIGN KEY ("transaction_id") REFERENCES "payment_transactions"("id")
    ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "fee_payment_splits"
    ADD CONSTRAINT "fee_payment_splits_receipt_id_fkey"
    FOREIGN KEY ("receipt_id") REFERENCES "receipts"("id")
    ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "fee_payment_splits"
    ADD CONSTRAINT "fee_payment_splits_bank_account_id_fkey"
    FOREIGN KEY ("bank_account_id") REFERENCES "bank_accounts"("id")
    ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "fee_payment_splits"
    ADD CONSTRAINT "fee_payment_splits_installment_id_fkey"
    FOREIGN KEY ("installment_id") REFERENCES "fee_installments"("id")
    ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- 6. Seed default global receipt sequence and 3 reference bank accounts idempotently
INSERT INTO "receipt_sequences" ("id", "scope_key", "last_number", "updated_at")
VALUES (
  gen_random_uuid(),
  'GLOBAL',
  GREATEST(
    1000,
    COALESCE(
      (
        SELECT MAX(CASE WHEN "receipt_number" ~ '^[0-9]+$' THEN "receipt_number"::int ELSE 0 END)
        FROM "receipts"
      ),
      1000
    )
  ),
  CURRENT_TIMESTAMP
)
ON CONFLICT ("scope_key") DO NOTHING;

INSERT INTO "bank_accounts" (
  "id", "branch_id", "account_number", "account_label", "bank_name",
  "default_fee_category", "current_balance", "is_active", "created_at", "updated_at"
)
VALUES
  (
    gen_random_uuid(), NULL, '327102000000025',
    'Tuition Fee Account (025)', 'Navodaya Reference Bank',
    'TUITION', 0, true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
  ),
  (
    gen_random_uuid(), NULL, '327102000000023',
    'Hostel & Mess Account (023)', 'Navodaya Reference Bank',
    'HOSTEL_MESS', 0, true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
  ),
  (
    gen_random_uuid(), NULL, '327102000000017',
    'Other / Fine / Inventory Account (017)', 'Navodaya Reference Bank',
    'OTHER', 0, true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
  )
ON CONFLICT ("account_number") DO NOTHING;

-- 7. Seed RBAC permissions for bank_accounts
INSERT INTO "permissions" ("id", "resource", "action")
VALUES
  (gen_random_uuid(), 'bank_accounts', 'create'),
  (gen_random_uuid(), 'bank_accounts', 'read'),
  (gen_random_uuid(), 'bank_accounts', 'update'),
  (gen_random_uuid(), 'bank_accounts', 'delete'),
  (gen_random_uuid(), 'bank_accounts', 'manage')
ON CONFLICT ("resource", "action") DO NOTHING;

INSERT INTO "role_permissions" ("role_id", "permission_id")
SELECT r."id", p."id"
FROM "roles" r
JOIN "permissions" p ON (
  (r."name" IN ('SUPER_ADMIN', 'BRANCH_ADMIN', 'ACCOUNTANT') AND p."resource" = 'bank_accounts')
  OR (r."name" IN ('RECEPTIONIST', 'COUNSELOR', 'STAFF', 'TEACHER', 'FACULTY') AND p."resource" = 'bank_accounts' AND p."action" = 'read')
)
ON CONFLICT ("role_id", "permission_id") DO NOTHING;

-- 8. Enforce PostgreSQL RLS on all new Sprint B tables
-- receipt_sequences & bank_accounts support shared NULL branch_id (institute-wide) as well as branch-scoped rows
ALTER TABLE "receipt_sequences" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "receipt_sequences" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "tenant_isolation" ON "receipt_sequences";
CREATE POLICY "tenant_isolation" ON "receipt_sequences"
  FOR ALL
  USING (
    "branch_id" IS NULL
    OR "branch_id" = NULLIF(current_setting('app.current_branch_id', true), '')::uuid
    OR current_setting('app.bypass_rls', true) = 'true'
  )
  WITH CHECK (
    "branch_id" IS NULL
    OR "branch_id" = NULLIF(current_setting('app.current_branch_id', true), '')::uuid
    OR current_setting('app.bypass_rls', true) = 'true'
  );

ALTER TABLE "bank_accounts" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "bank_accounts" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "tenant_isolation" ON "bank_accounts";
CREATE POLICY "tenant_isolation" ON "bank_accounts"
  FOR ALL
  USING (
    "branch_id" IS NULL
    OR "branch_id" = NULLIF(current_setting('app.current_branch_id', true), '')::uuid
    OR current_setting('app.bypass_rls', true) = 'true'
  )
  WITH CHECK (
    "branch_id" IS NULL
    OR "branch_id" = NULLIF(current_setting('app.current_branch_id', true), '')::uuid
    OR current_setting('app.bypass_rls', true) = 'true'
  );

ALTER TABLE "bank_account_transactions" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "bank_account_transactions" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "tenant_isolation" ON "bank_account_transactions";
CREATE POLICY "tenant_isolation" ON "bank_account_transactions"
  FOR ALL
  USING (
    "branch_id" = NULLIF(current_setting('app.current_branch_id', true), '')::uuid
    OR current_setting('app.bypass_rls', true) = 'true'
  )
  WITH CHECK (
    "branch_id" = NULLIF(current_setting('app.current_branch_id', true), '')::uuid
    OR current_setting('app.bypass_rls', true) = 'true'
  );

ALTER TABLE "fee_payment_splits" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "fee_payment_splits" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "tenant_isolation" ON "fee_payment_splits";
CREATE POLICY "tenant_isolation" ON "fee_payment_splits"
  FOR ALL
  USING (
    "branch_id" = NULLIF(current_setting('app.current_branch_id', true), '')::uuid
    OR current_setting('app.bypass_rls', true) = 'true'
  )
  WITH CHECK (
    "branch_id" = NULLIF(current_setting('app.current_branch_id', true), '')::uuid
    OR current_setting('app.bypass_rls', true) = 'true'
  );

-- 9. Preserve least-privilege nkc_app grants across all tables and sequences
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'nkc_app') THEN
    GRANT USAGE ON SCHEMA public TO "nkc_app";
    GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO "nkc_app";
    GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO "nkc_app";
  END IF;
END $$;
