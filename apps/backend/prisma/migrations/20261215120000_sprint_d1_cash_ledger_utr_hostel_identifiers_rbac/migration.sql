-- Upgrade Sprint D-1: Branch Academic Level, Hostel AC/Non-AC & Laundry Fees,
-- Student Roll Numbers, Lead Extended Fields, Inventory Cleaning & Custom Labels,
-- Bank Account Mapping (00025 Hostel/Mess, 00023 Tuition, 00017 Amenities),
-- Till-Present-Month Receipt Dues, Centralized Editable Cash Ledger & Accountant RBAC

-- 1. Create new enums idempotently
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'BranchAcademicLevel') THEN
    CREATE TYPE "BranchAcademicLevel" AS ENUM ('JUNIOR', 'SENIOR');
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'HostelRoomType') THEN
    CREATE TYPE "HostelRoomType" AS ENUM ('AC', 'NON_AC');
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'CashTransactionDirection') THEN
    CREATE TYPE "CashTransactionDirection" AS ENUM ('INFLOW', 'OUTFLOW');
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'CashTransactionCategory') THEN
    CREATE TYPE "CashTransactionCategory" AS ENUM (
      'FEE_COLLECTION',
      'HOSTEL_MESS',
      'FINE',
      'INVENTORY_PURCHASE',
      'EXPENSE',
      'CASH_DEPOSIT',
      'OTHER'
    );
  END IF;
END $$;

-- 2. Safely upgrade InventoryCategory with CLEANING_ITEMS inside single migration tx
DO $$ BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_enum e
    JOIN pg_type t ON e.enumtypid = t.oid
    WHERE t.typname = 'InventoryCategory' AND e.enumlabel = 'CLEANING_ITEMS'
  ) THEN
    ALTER TYPE "InventoryCategory" RENAME TO "InventoryCategory_old";
    CREATE TYPE "InventoryCategory" AS ENUM (
      'BOOK',
      'STUDY_MATERIAL',
      'UNIFORM',
      'LAB_KIT',
      'STATIONERY',
      'ID_ACCESSORIES',
      'MERCH',
      'EQUIPMENT',
      'CONSUMABLE',
      'FURNITURE',
      'CLEANING_ITEMS',
      'OTHER'
    );
    ALTER TABLE "inventory_items"
      ALTER COLUMN "category" TYPE "InventoryCategory"
      USING ("category"::text::"InventoryCategory");
    DROP TYPE "InventoryCategory_old";
  END IF;
END $$;

-- 3. Safely upgrade BankAccountCategory with AMENITIES inside single migration tx
DO $$ BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_enum e
    JOIN pg_type t ON e.enumtypid = t.oid
    WHERE t.typname = 'BankAccountCategory' AND e.enumlabel = 'AMENITIES'
  ) THEN
    ALTER TYPE "BankAccountCategory" RENAME TO "BankAccountCategory_old";
    CREATE TYPE "BankAccountCategory" AS ENUM (
      'TUITION',
      'HOSTEL_MESS',
      'AMENITIES',
      'OTHER',
      'GENERAL'
    );
    ALTER TABLE "bank_accounts"
      ALTER COLUMN "default_fee_category" DROP DEFAULT,
      ALTER COLUMN "default_fee_category" TYPE "BankAccountCategory"
      USING ("default_fee_category"::text::"BankAccountCategory"),
      ALTER COLUMN "default_fee_category" SET DEFAULT 'GENERAL'::"BankAccountCategory";
    DROP TYPE "BankAccountCategory_old";
  END IF;
END $$;

-- 4. Additive columns on branches (#1)
ALTER TABLE "branches"
  ADD COLUMN IF NOT EXISTS "academic_level" "BranchAcademicLevel" NOT NULL DEFAULT 'SENIOR';

-- 5. Additive columns & unique roll_number index on students (#1, #5, #15)
ALTER TABLE "students"
  ADD COLUMN IF NOT EXISTS "roll_number" VARCHAR(30),
  ADD COLUMN IF NOT EXISTS "academic_level" "BranchAcademicLevel",
  ADD COLUMN IF NOT EXISTS "hostel_room_type" "HostelRoomType",
  ADD COLUMN IF NOT EXISTS "has_laundry" BOOLEAN NOT NULL DEFAULT false;

CREATE UNIQUE INDEX IF NOT EXISTS "students_roll_number_key"
  ON "students"("roll_number");

CREATE INDEX IF NOT EXISTS "students_branch_id_roll_number_idx"
  ON "students"("branch_id", "roll_number");

-- 6. Additive columns on leads (#11)
ALTER TABLE "leads"
  ADD COLUMN IF NOT EXISTS "father_name" VARCHAR(150),
  ADD COLUMN IF NOT EXISTS "address" TEXT,
  ADD COLUMN IF NOT EXISTS "comments" TEXT;

-- 7. Additive columns on fee_structures & receipts (#3, #5)
ALTER TABLE "fee_structures"
  ADD COLUMN IF NOT EXISTS "hostel_ac_fee" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "hostel_non_ac_fee" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "laundry_fee" INTEGER NOT NULL DEFAULT 0;

ALTER TABLE "receipts"
  ADD COLUMN IF NOT EXISTS "remaining_hostel_mess_till_present_month" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "remaining_other_fee_till_present_month" INTEGER NOT NULL DEFAULT 0;

-- 8. Additive columns on inventory_items, inventory_purchases, maintenance_expenses, payroll_records (#2, #6, #10)
ALTER TABLE "inventory_items"
  ADD COLUMN IF NOT EXISTS "custom_category" VARCHAR(100),
  ADD COLUMN IF NOT EXISTS "custom_label" VARCHAR(150);

ALTER TABLE "inventory_purchases"
  ADD COLUMN IF NOT EXISTS "payment_mode" "PaymentMethod",
  ADD COLUMN IF NOT EXISTS "payment_reference" VARCHAR(150);

ALTER TABLE "maintenance_expenses"
  ADD COLUMN IF NOT EXISTS "custom_category" VARCHAR(100),
  ADD COLUMN IF NOT EXISTS "custom_label" VARCHAR(150);

ALTER TABLE "payroll_records"
  ADD COLUMN IF NOT EXISTS "payment_mode" "PaymentMethod",
  ADD COLUMN IF NOT EXISTS "payment_reference" VARCHAR(150);

-- 9. Create Centralized Editable Cash Ledger table (#6)
CREATE TABLE IF NOT EXISTS "cash_transactions" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "branch_id" UUID NOT NULL,
  "transaction_date" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "direction" "CashTransactionDirection" NOT NULL,
  "entry_type" VARCHAR(20) NOT NULL DEFAULT 'RECEIVED',
  "category" "CashTransactionCategory" NOT NULL,
  "custom_category" VARCHAR(100),
  "amount" INTEGER NOT NULL,
  "description" TEXT NOT NULL,
  "party_name" VARCHAR(180),
  "reference_type" VARCHAR(60),
  "reference_id" VARCHAR(80),
  "created_by_id" UUID NOT NULL,
  "updated_by_id" UUID,
  "last_edit_reason" TEXT,
  "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "cash_transactions_pkey" PRIMARY KEY ("id")
);

DO $$ BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'cash_transactions_branch_id_fkey'
  ) THEN
    ALTER TABLE "cash_transactions"
      ADD CONSTRAINT "cash_transactions_branch_id_fkey"
      FOREIGN KEY ("branch_id") REFERENCES "branches"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'cash_transactions_created_by_id_fkey'
  ) THEN
    ALTER TABLE "cash_transactions"
      ADD CONSTRAINT "cash_transactions_created_by_id_fkey"
      FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'cash_transactions_updated_by_id_fkey'
  ) THEN
    ALTER TABLE "cash_transactions"
      ADD CONSTRAINT "cash_transactions_updated_by_id_fkey"
      FOREIGN KEY ("updated_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS "cash_transactions_branch_id_transaction_date_idx"
  ON "cash_transactions"("branch_id", "transaction_date" DESC);

CREATE INDEX IF NOT EXISTS "cash_transactions_branch_id_direction_category_idx"
  ON "cash_transactions"("branch_id", "direction", "category");

CREATE INDEX IF NOT EXISTS "cash_transactions_branch_id_reference_type_reference_id_idx"
  ON "cash_transactions"("branch_id", "reference_type", "reference_id");

-- 10. Remap reference bank accounts safely (#14):
--     00025 -> HOSTEL_MESS, 00023 -> TUITION, 00017 -> AMENITIES
UPDATE "bank_accounts"
SET
  "default_fee_category" = 'HOSTEL_MESS',
  "account_label" = 'Hostel & Mess Account (025)',
  "updated_at" = CURRENT_TIMESTAMP
WHERE "account_number" LIKE '%00025';

UPDATE "bank_accounts"
SET
  "default_fee_category" = 'TUITION',
  "account_label" = 'Tuition Fee Account (023)',
  "updated_at" = CURRENT_TIMESTAMP
WHERE "account_number" LIKE '%00023';

UPDATE "bank_accounts"
SET
  "default_fee_category" = 'AMENITIES',
  "account_label" = 'Amenities Account (017)',
  "updated_at" = CURRENT_TIMESTAMP
WHERE "account_number" LIKE '%00017';

INSERT INTO "bank_accounts" (
  "id", "branch_id", "account_number", "account_label", "bank_name",
  "default_fee_category", "current_balance", "is_active", "created_at", "updated_at"
)
VALUES
  (
    gen_random_uuid(), NULL, '327102000000025',
    'Hostel & Mess Account (025)', 'Navodaya Reference Bank',
    'HOSTEL_MESS', 0, true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
  ),
  (
    gen_random_uuid(), NULL, '327102000000023',
    'Tuition Fee Account (023)', 'Navodaya Reference Bank',
    'TUITION', 0, true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
  ),
  (
    gen_random_uuid(), NULL, '327102000000017',
    'Amenities Account (017)', 'Navodaya Reference Bank',
    'AMENITIES', 0, true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
  )
ON CONFLICT ("account_number") DO NOTHING;

-- 11. Seed cash_ledger & bank_accounts permissions and grant ACCOUNTANT access to /admission, /hr, /staff, /cash-ledger (#6, #9)
INSERT INTO "permissions" ("id", "resource", "action")
VALUES
  (gen_random_uuid(), 'cash_ledger', 'create'),
  (gen_random_uuid(), 'cash_ledger', 'read'),
  (gen_random_uuid(), 'cash_ledger', 'update'),
  (gen_random_uuid(), 'cash_ledger', 'delete'),
  (gen_random_uuid(), 'cash_ledger', 'export'),
  (gen_random_uuid(), 'cash_ledger', 'manage'),
  (gen_random_uuid(), 'bank_accounts', 'create'),
  (gen_random_uuid(), 'bank_accounts', 'read'),
  (gen_random_uuid(), 'bank_accounts', 'update'),
  (gen_random_uuid(), 'bank_accounts', 'delete'),
  (gen_random_uuid(), 'bank_accounts', 'export'),
  (gen_random_uuid(), 'bank_accounts', 'manage'),
  (gen_random_uuid(), 'roles', 'read'),
  (gen_random_uuid(), 'users', 'create'),
  (gen_random_uuid(), 'users', 'read'),
  (gen_random_uuid(), 'users', 'update'),
  (gen_random_uuid(), 'leads', 'create'),
  (gen_random_uuid(), 'leads', 'read'),
  (gen_random_uuid(), 'leads', 'update'),
  (gen_random_uuid(), 'employees', 'create'),
  (gen_random_uuid(), 'employees', 'read'),
  (gen_random_uuid(), 'employees', 'update'),
  (gen_random_uuid(), 'teachers', 'create'),
  (gen_random_uuid(), 'teachers', 'read'),
  (gen_random_uuid(), 'teachers', 'update')
ON CONFLICT ("resource", "action") DO NOTHING;

INSERT INTO "role_permissions" ("role_id", "permission_id")
SELECT r."id", p."id"
FROM "roles" r
JOIN "permissions" p ON (
  (r."name" IN ('SUPER_ADMIN', 'BRANCH_ADMIN') AND p."resource" IN ('cash_ledger', 'bank_accounts'))
  OR (
    r."name" = 'ACCOUNTANT'
    AND (
      (p."resource" IN ('cash_ledger', 'bank_accounts'))
      OR (p."resource" = 'roles' AND p."action" = 'read')
      OR (p."resource" IN (
        'users', 'leads', 'students', 'guardians', 'documents', 'enrollments',
        'teachers', 'employees'
      ) AND p."action" IN ('create', 'read', 'update'))
    )
  )
)
ON CONFLICT ("role_id", "permission_id") DO NOTHING;

-- 12. Enforce PostgreSQL RLS & nkc_app privileges on cash_transactions
ALTER TABLE "cash_transactions" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "cash_transactions" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "tenant_isolation" ON "cash_transactions";
CREATE POLICY "tenant_isolation" ON "cash_transactions"
  FOR ALL
  USING (
    "branch_id" = NULLIF(current_setting('app.current_branch_id', true), '')::uuid
    OR current_setting('app.bypass_rls', true) = 'true'
  )
  WITH CHECK (
    "branch_id" = NULLIF(current_setting('app.current_branch_id', true), '')::uuid
    OR current_setting('app.bypass_rls', true) = 'true'
  );

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'nkc_app') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "cash_transactions" TO nkc_app;
    GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO nkc_app;
  END IF;
END $$;
