-- Sprint 4: Unified Employees Directory + R2 Vault & HR Sync, Rich Maintenance Payment Tracking, Institute Settings, and Multi-Branch Audit Logs

-- 1. Extend enums safely (top-level ADD VALUE statements)
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'PAYMENT';
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'ISSUE';
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'SECURITY';

ALTER TYPE "PaymentMethod" ADD VALUE IF NOT EXISTS 'BANK_TRANSFER';
ALTER TYPE "PaymentMethod" ADD VALUE IF NOT EXISTS 'CARD';
ALTER TYPE "PaymentMethod" ADD VALUE IF NOT EXISTS 'OTHER';

ALTER TYPE "ExpenseCategory" ADD VALUE IF NOT EXISTS 'ELECTRICAL';
ALTER TYPE "ExpenseCategory" ADD VALUE IF NOT EXISTS 'PLUMBING';
ALTER TYPE "ExpenseCategory" ADD VALUE IF NOT EXISTS 'HVAC_AC';
ALTER TYPE "ExpenseCategory" ADD VALUE IF NOT EXISTS 'CLEANING_HOUSEKEEPING';
ALTER TYPE "ExpenseCategory" ADD VALUE IF NOT EXISTS 'IT_EQUIPMENT';
ALTER TYPE "ExpenseCategory" ADD VALUE IF NOT EXISTS 'INTERNET_UTILITIES';
ALTER TYPE "ExpenseCategory" ADD VALUE IF NOT EXISTS 'RENT_LEASE';
ALTER TYPE "ExpenseCategory" ADD VALUE IF NOT EXISTS 'SECURITY';
ALTER TYPE "ExpenseCategory" ADD VALUE IF NOT EXISTS 'TRANSPORT_FUEL';
ALTER TYPE "ExpenseCategory" ADD VALUE IF NOT EXISTS 'MESS_KITCHEN';
ALTER TYPE "ExpenseCategory" ADD VALUE IF NOT EXISTS 'BUILDING_REPAIR';
ALTER TYPE "ExpenseCategory" ADD VALUE IF NOT EXISTS 'STATIONERY_SUPPLIES';

-- 2. Create Sprint 4 enums idempotently
DO $$ BEGIN CREATE TYPE "MaintenancePriority" AS ENUM ('LOW', 'MEDIUM', 'HIGH', 'URGENT'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE TYPE "MaintenanceWorkStatus" AS ENUM ('REPORTED', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE TYPE "ExpensePaymentStatus" AS ENUM ('UNPAID', 'PARTIAL', 'PAID'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE TYPE "EmployeeCategory" AS ENUM ('TEACHER', 'LAB_ASSISTANT', 'OFFICE_STAFF', 'COUNSELOR', 'RECEPTIONIST', 'ACCOUNTANT', 'WARDEN', 'LIBRARIAN', 'GATE_GUARD', 'COOK', 'DRIVER', 'HELPER', 'MAID', 'PEON', 'CLEANER', 'MAINTENANCE_STAFF', 'OTHER'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE TYPE "EmploymentType" AS ENUM ('FULL_TIME', 'PART_TIME', 'CONTRACT', 'DAILY_WAGE'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE TYPE "PaymentFrequency" AS ENUM ('MONTHLY', 'WEEKLY', 'DAILY'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE TYPE "EmployeeStatus" AS ENUM ('ACTIVE', 'ON_LEAVE', 'INACTIVE', 'TERMINATED'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE TYPE "EmployeeDocumentType" AS ENUM ('PHOTO', 'ID_PROOF', 'RESUME', 'JOINING_LETTER', 'POLICE_VERIFICATION', 'DRIVING_LICENSE', 'EXPERIENCE_CERT', 'OTHER'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- 3. Create employees & employee_documents tables
CREATE TABLE IF NOT EXISTS "employees" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "branch_id" UUID NOT NULL,
  "employee_code" VARCHAR(30) NOT NULL,
  "first_name" VARCHAR(100) NOT NULL,
  "last_name" VARCHAR(100) NOT NULL,
  "category" "EmployeeCategory" NOT NULL,
  "designation" VARCHAR(120),
  "department" VARCHAR(100),
  "photo_url" TEXT,
  "dob" DATE,
  "gender" "Gender",
  "blood_group" "BloodGroup",
  "phone" VARCHAR(20) NOT NULL,
  "alternate_phone" VARCHAR(20),
  "email" VARCHAR(255),
  "address" TEXT,
  "city" VARCHAR(100),
  "state" VARCHAR(100),
  "pincode" VARCHAR(12),
  "emergency_contact_name" VARCHAR(150),
  "emergency_contact_phone" VARCHAR(20),
  "joining_date" DATE NOT NULL DEFAULT CURRENT_DATE,
  "employment_type" "EmploymentType" NOT NULL DEFAULT 'FULL_TIME',
  "shift_timing" VARCHAR(80),
  "base_salary" INTEGER NOT NULL DEFAULT 0,
  "hourly_rate" INTEGER NOT NULL DEFAULT 0,
  "payment_frequency" "PaymentFrequency" NOT NULL DEFAULT 'MONTHLY',
  "bank_name" VARCHAR(120),
  "bank_account_no" VARCHAR(50),
  "ifsc_code" VARCHAR(20),
  "upi_id" VARCHAR(100),
  "pan_number" VARCHAR(20),
  "gov_id_type" VARCHAR(40),
  "gov_id_last4" VARCHAR(10),
  "status" "EmployeeStatus" NOT NULL DEFAULT 'ACTIVE',
  "notes" TEXT,
  "teacher_profile_id" UUID,
  "user_id" UUID,
  "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "employees_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "employees_branch_id_employee_code_key" ON "employees"("branch_id", "employee_code");
CREATE UNIQUE INDEX IF NOT EXISTS "employees_teacher_profile_id_key" ON "employees"("teacher_profile_id");
CREATE UNIQUE INDEX IF NOT EXISTS "employees_user_id_key" ON "employees"("user_id");
CREATE INDEX IF NOT EXISTS "employees_branch_id_status_idx" ON "employees"("branch_id", "status");
CREATE INDEX IF NOT EXISTS "employees_branch_id_category_idx" ON "employees"("branch_id", "category");
CREATE INDEX IF NOT EXISTS "employees_branch_id_created_at_idx" ON "employees"("branch_id", "created_at");

DO $$ BEGIN
  ALTER TABLE "employees" ADD CONSTRAINT "employees_branch_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "branches"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "employees" ADD CONSTRAINT "employees_teacher_profile_id_fkey" FOREIGN KEY ("teacher_profile_id") REFERENCES "teacher_profiles"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "employees" ADD CONSTRAINT "employees_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE TABLE IF NOT EXISTS "employee_documents" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "branch_id" UUID NOT NULL,
  "employee_id" UUID NOT NULL,
  "title" VARCHAR(150) NOT NULL,
  "doc_type" "EmployeeDocumentType" NOT NULL DEFAULT 'OTHER',
  "file_name" VARCHAR(255) NOT NULL,
  "file_key" VARCHAR(255) NOT NULL,
  "mime_type" VARCHAR(100) NOT NULL,
  "size_bytes" INTEGER NOT NULL,
  "uploaded_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "employee_documents_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "employee_documents_file_key_key" ON "employee_documents"("file_key");
CREATE INDEX IF NOT EXISTS "employee_documents_employee_id_idx" ON "employee_documents"("employee_id");
CREATE INDEX IF NOT EXISTS "employee_documents_branch_id_employee_id_idx" ON "employee_documents"("branch_id", "employee_id");

DO $$ BEGIN
  ALTER TABLE "employee_documents" ADD CONSTRAINT "employee_documents_branch_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "branches"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "employee_documents" ADD CONSTRAINT "employee_documents_employee_id_fkey" FOREIGN KEY ("employee_id") REFERENCES "employees"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- 4. Update payroll_records for unified Teaching & Support payroll
ALTER TABLE "payroll_records"
  ALTER COLUMN "teacher_id" DROP NOT NULL,
  ADD COLUMN IF NOT EXISTS "employee_id" UUID;

DO $$ BEGIN
  ALTER TABLE "payroll_records" ADD CONSTRAINT "payroll_records_employee_id_fkey" FOREIGN KEY ("employee_id") REFERENCES "employees"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE UNIQUE INDEX IF NOT EXISTS "payroll_records_employee_id_month_year_key" ON "payroll_records"("employee_id", "month", "year");
CREATE INDEX IF NOT EXISTS "payroll_records_branch_id_month_year_idx" ON "payroll_records"("branch_id", "month", "year");
CREATE INDEX IF NOT EXISTS "payroll_records_employee_id_idx" ON "payroll_records"("employee_id");

-- 5. Backfill existing teacher_profiles -> employees cleanly & link payroll_records
WITH ranked_teachers AS (
  SELECT
    tp.*,
    ROW_NUMBER() OVER (PARTITION BY tp."branch_id" ORDER BY tp."created_at" ASC, tp."id" ASC) AS rn,
    COALESCE((SELECT COUNT(*) FROM "employees" e2 WHERE e2."branch_id" = tp."branch_id"), 0) AS existing_count
  FROM "teacher_profiles" tp
  WHERE NOT EXISTS (
    SELECT 1 FROM "employees" e WHERE e."teacher_profile_id" = tp."id"
  )
)
INSERT INTO "employees" (
  "id",
  "branch_id",
  "employee_code",
  "first_name",
  "last_name",
  "category",
  "designation",
  "phone",
  "email",
  "address",
  "joining_date",
  "base_salary",
  "hourly_rate",
  "teacher_profile_id",
  "user_id",
  "status",
  "created_at",
  "updated_at"
)
SELECT
  gen_random_uuid(),
  rt."branch_id",
  'EMP-' || LPAD((rt.existing_count + rt.rn)::TEXT, 3, '0'),
  SPLIT_PART(TRIM(rt."name"), ' ', 1),
  COALESCE(NULLIF(TRIM(SUBSTRING(TRIM(rt."name") FROM POSITION(' ' IN TRIM(rt."name")) + 1)), ''), '-'),
  'TEACHER'::"EmployeeCategory",
  COALESCE(rt."specialization", 'Faculty'),
  COALESCE(rt."phone", '0000000000'),
  (SELECT u."email" FROM "users" u WHERE u."id" = rt."user_id"),
  rt."address",
  rt."joining_date",
  rt."base_salary",
  rt."hourly_rate",
  rt."id",
  rt."user_id",
  'ACTIVE'::"EmployeeStatus",
  rt."created_at",
  rt."updated_at"
FROM ranked_teachers rt
ON CONFLICT DO NOTHING;

UPDATE "payroll_records" pr
SET "employee_id" = e."id"
FROM "employees" e
WHERE pr."teacher_id" = e."teacher_profile_id"
  AND pr."employee_id" IS NULL;

-- 6. Extend maintenance_expenses with rich payment & vendor tracking
ALTER TABLE "maintenance_expenses"
  ALTER COLUMN "payment_mode" DROP NOT NULL,
  ADD COLUMN IF NOT EXISTS "priority" "MaintenancePriority" NOT NULL DEFAULT 'MEDIUM',
  ADD COLUMN IF NOT EXISTS "work_status" "MaintenanceWorkStatus" NOT NULL DEFAULT 'COMPLETED',
  ADD COLUMN IF NOT EXISTS "payment_status" "ExpensePaymentStatus" NOT NULL DEFAULT 'PAID',
  ADD COLUMN IF NOT EXISTS "paid_amount" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "payment_reference" VARCHAR(120),
  ADD COLUMN IF NOT EXISTS "expense_date" DATE NOT NULL DEFAULT CURRENT_DATE,
  ADD COLUMN IF NOT EXISTS "paid_date" TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS "vendor_name" VARCHAR(150),
  ADD COLUMN IF NOT EXISTS "vendor_phone" VARCHAR(20),
  ADD COLUMN IF NOT EXISTS "invoice_number" VARCHAR(80),
  ADD COLUMN IF NOT EXISTS "notes" TEXT;

UPDATE "maintenance_expenses"
SET
  "payment_status" = CASE
    WHEN "status" = 'RESOLVED' THEN 'PAID'::"ExpensePaymentStatus"
    ELSE 'UNPAID'::"ExpensePaymentStatus"
  END,
  "paid_amount" = CASE
    WHEN "status" = 'RESOLVED' THEN "amount"
    ELSE 0
  END,
  "paid_date" = CASE
    WHEN "status" = 'RESOLVED' THEN COALESCE("resolved_at", "created_at")
    ELSE NULL
  END,
  "work_status" = CASE
    WHEN "status" = 'RESOLVED' THEN 'COMPLETED'::"MaintenanceWorkStatus"
    ELSE 'IN_PROGRESS'::"MaintenanceWorkStatus"
  END,
  "expense_date" = ("created_at" AT TIME ZONE 'UTC')::date
WHERE "paid_amount" = 0 AND "paid_date" IS NULL;

CREATE INDEX IF NOT EXISTS "maintenance_expenses_branch_id_payment_status_idx" ON "maintenance_expenses"("branch_id", "payment_status");
CREATE INDEX IF NOT EXISTS "maintenance_expenses_branch_id_expense_date_idx" ON "maintenance_expenses"("branch_id", "expense_date");

-- 7. Create institute_settings table
CREATE TABLE IF NOT EXISTS "institute_settings" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "branch_id" UUID NOT NULL,
  "display_name" VARCHAR(150) NOT NULL,
  "tagline" VARCHAR(200),
  "support_email" VARCHAR(255),
  "support_phone" VARCHAR(20),
  "website" VARCHAR(255),
  "address" TEXT,
  "city" VARCHAR(100),
  "state" VARCHAR(100),
  "pincode" VARCHAR(20),
  "working_days" TEXT[] NOT NULL DEFAULT ARRAY['MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY', 'FRIDAY', 'SATURDAY']::TEXT[],
  "opening_time" VARCHAR(5) NOT NULL DEFAULT '08:00',
  "closing_time" VARCHAR(5) NOT NULL DEFAULT '19:00',
  "attendance_cutoff_time" VARCHAR(5) NOT NULL DEFAULT '10:30',
  "default_grace_period_days" INTEGER NOT NULL DEFAULT 7,
  "receipt_prefix" VARCHAR(20) NOT NULL DEFAULT 'NKC-REC',
  "enrollment_prefix" VARCHAR(20) NOT NULL DEFAULT 'NKC',
  "currency_code" VARCHAR(10) NOT NULL DEFAULT 'INR',
  "low_stock_default_threshold" INTEGER NOT NULL DEFAULT 10,
  "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "institute_settings_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "institute_settings_branch_id_key" ON "institute_settings"("branch_id");

DO $$ BEGIN
  ALTER TABLE "institute_settings" ADD CONSTRAINT "institute_settings_branch_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "branches"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- 8. Extend audit_logs with multi-branch actor & module metadata
ALTER TABLE "audit_logs"
  ADD COLUMN IF NOT EXISTS "branch_id" UUID,
  ADD COLUMN IF NOT EXISTS "branch_name" VARCHAR(150),
  ADD COLUMN IF NOT EXISTS "actor_name" VARCHAR(150),
  ADD COLUMN IF NOT EXISTS "actor_role" VARCHAR(50),
  ADD COLUMN IF NOT EXISTS "module" VARCHAR(60),
  ADD COLUMN IF NOT EXISTS "summary" VARCHAR(500),
  ADD COLUMN IF NOT EXISTS "metadata" JSONB;

DO $$ BEGIN
  ALTER TABLE "audit_logs" ADD CONSTRAINT "audit_logs_branch_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "branches"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE INDEX IF NOT EXISTS "audit_logs_branch_id_created_at_idx" ON "audit_logs"("branch_id", "created_at");
CREATE INDEX IF NOT EXISTS "audit_logs_module_created_at_idx" ON "audit_logs"("module", "created_at");

UPDATE "audit_logs" al
SET
  "branch_id" = u."branch_id",
  "branch_name" = b."name",
  "actor_name" = COALESCE(u."name", u."email"),
  "actor_role" = r."name"
FROM "users" u
LEFT JOIN "branches" b ON b."id" = u."branch_id"
LEFT JOIN "roles" r ON r."id" = u."role_id"
WHERE al."user_id" = u."id"
  AND al."branch_id" IS NULL;

-- 9. Enforce strict PostgreSQL RLS on employees, employee_documents, institute_settings & audit_logs
ALTER TABLE "employees" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "employees" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "tenant_isolation" ON "employees";
CREATE POLICY "tenant_isolation" ON "employees"
  FOR ALL
  USING (
    "branch_id" = NULLIF(current_setting('app.current_branch_id', true), '')::uuid
    OR current_setting('app.bypass_rls', true) = 'true'
  )
  WITH CHECK (
    "branch_id" = NULLIF(current_setting('app.current_branch_id', true), '')::uuid
    OR current_setting('app.bypass_rls', true) = 'true'
  );

ALTER TABLE "employee_documents" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "employee_documents" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "tenant_isolation" ON "employee_documents";
CREATE POLICY "tenant_isolation" ON "employee_documents"
  FOR ALL
  USING (
    "branch_id" = NULLIF(current_setting('app.current_branch_id', true), '')::uuid
    OR current_setting('app.bypass_rls', true) = 'true'
  )
  WITH CHECK (
    "branch_id" = NULLIF(current_setting('app.current_branch_id', true), '')::uuid
    OR current_setting('app.bypass_rls', true) = 'true'
  );

ALTER TABLE "institute_settings" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "institute_settings" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "tenant_isolation" ON "institute_settings";
CREATE POLICY "tenant_isolation" ON "institute_settings"
  FOR ALL
  USING (
    "branch_id" = NULLIF(current_setting('app.current_branch_id', true), '')::uuid
    OR current_setting('app.bypass_rls', true) = 'true'
  )
  WITH CHECK (
    "branch_id" = NULLIF(current_setting('app.current_branch_id', true), '')::uuid
    OR current_setting('app.bypass_rls', true) = 'true'
  );

ALTER TABLE "audit_logs" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "audit_logs" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "tenant_isolation" ON "audit_logs";
CREATE POLICY "tenant_isolation" ON "audit_logs"
  FOR ALL
  USING (
    "branch_id" = NULLIF(current_setting('app.current_branch_id', true), '')::uuid
    OR current_setting('app.bypass_rls', true) = 'true'
  )
  WITH CHECK (
    "branch_id" = NULLIF(current_setting('app.current_branch_id', true), '')::uuid
    OR current_setting('app.bypass_rls', true) = 'true'
    OR "branch_id" IS NULL
  );

-- 10. Seed Sprint 4 RBAC permissions idempotently into existing databases
INSERT INTO "permissions" ("id", "resource", "action")
VALUES
  (gen_random_uuid(), 'employees', 'create'),
  (gen_random_uuid(), 'employees', 'read'),
  (gen_random_uuid(), 'employees', 'update'),
  (gen_random_uuid(), 'employees', 'delete'),
  (gen_random_uuid(), 'employees', 'manage'),
  (gen_random_uuid(), 'settings', 'read'),
  (gen_random_uuid(), 'settings', 'update'),
  (gen_random_uuid(), 'settings', 'manage')
ON CONFLICT ("resource", "action") DO NOTHING;

INSERT INTO "role_permissions" ("role_id", "permission_id")
SELECT r."id", p."id"
FROM "roles" r
JOIN "permissions" p ON (
  (r."name" = 'SUPER_ADMIN' AND p."resource" IN ('employees', 'settings'))
  OR (r."name" = 'BRANCH_ADMIN' AND p."resource" IN ('employees', 'settings', 'audit_logs'))
  OR (r."name" = 'ACCOUNTANT' AND p."resource" = 'employees' AND p."action" IN ('read'))
)
ON CONFLICT ("role_id", "permission_id") DO NOTHING;

-- 11. Preserve nkc_app runtime grants across all tables and sequences
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'nkc_app') THEN
    GRANT USAGE ON SCHEMA public TO "nkc_app";
    GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO "nkc_app";
    GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO "nkc_app";
  END IF;
END $$;
