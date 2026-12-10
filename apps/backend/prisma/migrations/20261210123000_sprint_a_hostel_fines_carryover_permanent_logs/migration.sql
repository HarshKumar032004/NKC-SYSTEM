-- Upgrade Sprint A: Hostel Stay Tracking, Fines & Complaints, Cross-Session Installment Attribution,
-- Student-Linked Immutable Audit Logs, and Permanent Lead/Audit Retention Triggers

-- 1. Top-level enum extensions (outside transaction blocks for PostgreSQL safety)
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'NO_DUES_CERTIFICATE_GENERATED';
ALTER TYPE "InstallmentStatus" ADD VALUE IF NOT EXISTS 'WAIVED';
ALTER TYPE "FeeChargeType" ADD VALUE IF NOT EXISTS 'FINE';

-- 2. Create Sprint A enums idempotently
DO $$ BEGIN CREATE TYPE "HostelStayStatus" AS ENUM ('ACTIVE_HOSTELER', 'LEFT_TO_DAY_SCHOLAR', 'COMPLETED'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE TYPE "StudentFineComplaintType" AS ENUM ('FINE', 'COMPLAINT'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE TYPE "StudentFineComplaintStatus" AS ENUM ('OPEN', 'PAID', 'WAIVED', 'RESOLVED'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- 3. Add nullable session_id to fee_installments for unambiguous carryover session attribution
ALTER TABLE "fee_installments"
  ADD COLUMN IF NOT EXISTS "session_id" UUID;

DO $$ BEGIN
  ALTER TABLE "fee_installments"
    ADD CONSTRAINT "fee_installments_session_id_fkey"
    FOREIGN KEY ("session_id") REFERENCES "academic_sessions"("id")
    ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE INDEX IF NOT EXISTS "fee_installments_student_id_session_id_idx"
  ON "fee_installments"("student_id", "session_id");

UPDATE "fee_installments" fi
SET "session_id" = COALESCE(fs."session_id", s."session_id")
FROM "fee_structures" fs, "students" s
WHERE fi."fee_structure_id" = fs."id"
  AND fi."student_id" = s."id"
  AND fi."session_id" IS NULL;

-- 4. Add nullable student_id + composite indexes to audit_logs for fast Student Profile audit queries
ALTER TABLE "audit_logs"
  ADD COLUMN IF NOT EXISTS "student_id" UUID;

DO $$ BEGIN
  ALTER TABLE "audit_logs"
    ADD CONSTRAINT "audit_logs_student_id_fkey"
    FOREIGN KEY ("student_id") REFERENCES "students"("id")
    ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE INDEX IF NOT EXISTS "audit_logs_branch_id_student_id_created_at_idx"
  ON "audit_logs"("branch_id", "student_id", "created_at");

CREATE INDEX IF NOT EXISTS "audit_logs_student_id_created_at_idx"
  ON "audit_logs"("student_id", "created_at");

UPDATE "audit_logs" al
SET "student_id" = s."id"
FROM "students" s
WHERE al."student_id" IS NULL
  AND al."entity" = 'Student'
  AND al."entity_id" ~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$'
  AND al."entity_id"::uuid = s."id";

-- 5. Create student_hostel_stays table
CREATE TABLE IF NOT EXISTS "student_hostel_stays" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "branch_id" UUID NOT NULL,
  "student_id" UUID NOT NULL,
  "session_id" UUID,
  "check_in_date" DATE NOT NULL,
  "leave_date" DATE,
  "room_no" VARCHAR(60),
  "hostel_name" VARCHAR(120),
  "status" "HostelStayStatus" NOT NULL DEFAULT 'ACTIVE_HOSTELER',
  "remarks" TEXT,
  "recorded_by_id" UUID NOT NULL,
  "updated_by_id" UUID,
  "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "student_hostel_stays_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "student_hostel_stays_branch_id_student_id_idx"
  ON "student_hostel_stays"("branch_id", "student_id");
CREATE INDEX IF NOT EXISTS "student_hostel_stays_branch_id_status_idx"
  ON "student_hostel_stays"("branch_id", "status");
CREATE INDEX IF NOT EXISTS "student_hostel_stays_student_id_check_in_date_idx"
  ON "student_hostel_stays"("student_id", "check_in_date");

DO $$ BEGIN
  ALTER TABLE "student_hostel_stays"
    ADD CONSTRAINT "student_hostel_stays_branch_id_fkey"
    FOREIGN KEY ("branch_id") REFERENCES "branches"("id")
    ON DELETE RESTRICT ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "student_hostel_stays"
    ADD CONSTRAINT "student_hostel_stays_student_id_fkey"
    FOREIGN KEY ("student_id") REFERENCES "students"("id")
    ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "student_hostel_stays"
    ADD CONSTRAINT "student_hostel_stays_session_id_fkey"
    FOREIGN KEY ("session_id") REFERENCES "academic_sessions"("id")
    ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "student_hostel_stays"
    ADD CONSTRAINT "student_hostel_stays_recorded_by_id_fkey"
    FOREIGN KEY ("recorded_by_id") REFERENCES "users"("id")
    ON DELETE RESTRICT ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "student_hostel_stays"
    ADD CONSTRAINT "student_hostel_stays_updated_by_id_fkey"
    FOREIGN KEY ("updated_by_id") REFERENCES "users"("id")
    ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- 6. Create student_fines_complaints table
CREATE TABLE IF NOT EXISTS "student_fines_complaints" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "branch_id" UUID NOT NULL,
  "student_id" UUID NOT NULL,
  "session_id" UUID,
  "type" "StudentFineComplaintType" NOT NULL,
  "title" VARCHAR(200) NOT NULL,
  "description" TEXT NOT NULL,
  "incident_date" DATE NOT NULL,
  "fine_amount" INTEGER NOT NULL DEFAULT 0,
  "fee_installment_id" UUID,
  "status" "StudentFineComplaintStatus" NOT NULL DEFAULT 'OPEN',
  "recorded_by_id" UUID NOT NULL,
  "resolved_by_id" UUID,
  "resolved_at" TIMESTAMPTZ,
  "resolution_remarks" TEXT,
  "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "student_fines_complaints_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "student_fines_complaints_fee_installment_id_key"
  ON "student_fines_complaints"("fee_installment_id");
CREATE INDEX IF NOT EXISTS "student_fines_complaints_branch_id_student_id_type_idx"
  ON "student_fines_complaints"("branch_id", "student_id", "type");
CREATE INDEX IF NOT EXISTS "student_fines_complaints_branch_id_status_idx"
  ON "student_fines_complaints"("branch_id", "status");
CREATE INDEX IF NOT EXISTS "student_fines_complaints_student_id_created_at_idx"
  ON "student_fines_complaints"("student_id", "created_at");

DO $$ BEGIN
  ALTER TABLE "student_fines_complaints"
    ADD CONSTRAINT "student_fines_complaints_branch_id_fkey"
    FOREIGN KEY ("branch_id") REFERENCES "branches"("id")
    ON DELETE RESTRICT ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "student_fines_complaints"
    ADD CONSTRAINT "student_fines_complaints_student_id_fkey"
    FOREIGN KEY ("student_id") REFERENCES "students"("id")
    ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "student_fines_complaints"
    ADD CONSTRAINT "student_fines_complaints_session_id_fkey"
    FOREIGN KEY ("session_id") REFERENCES "academic_sessions"("id")
    ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "student_fines_complaints"
    ADD CONSTRAINT "student_fines_complaints_fee_installment_id_fkey"
    FOREIGN KEY ("fee_installment_id") REFERENCES "fee_installments"("id")
    ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "student_fines_complaints"
    ADD CONSTRAINT "student_fines_complaints_recorded_by_id_fkey"
    FOREIGN KEY ("recorded_by_id") REFERENCES "users"("id")
    ON DELETE RESTRICT ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "student_fines_complaints"
    ADD CONSTRAINT "student_fines_complaints_resolved_by_id_fkey"
    FOREIGN KEY ("resolved_by_id") REFERENCES "users"("id")
    ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- 7. Enforce strict PostgreSQL RLS on student_hostel_stays and student_fines_complaints
ALTER TABLE "student_hostel_stays" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "student_hostel_stays" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "tenant_isolation" ON "student_hostel_stays";
CREATE POLICY "tenant_isolation" ON "student_hostel_stays"
  FOR ALL
  USING (
    "branch_id" = NULLIF(current_setting('app.current_branch_id', true), '')::uuid
    OR current_setting('app.bypass_rls', true) = 'true'
  )
  WITH CHECK (
    "branch_id" = NULLIF(current_setting('app.current_branch_id', true), '')::uuid
    OR current_setting('app.bypass_rls', true) = 'true'
  );

ALTER TABLE "student_fines_complaints" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "student_fines_complaints" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "tenant_isolation" ON "student_fines_complaints";
CREATE POLICY "tenant_isolation" ON "student_fines_complaints"
  FOR ALL
  USING (
    "branch_id" = NULLIF(current_setting('app.current_branch_id', true), '')::uuid
    OR current_setting('app.bypass_rls', true) = 'true'
  )
  WITH CHECK (
    "branch_id" = NULLIF(current_setting('app.current_branch_id', true), '')::uuid
    OR current_setting('app.bypass_rls', true) = 'true'
  );

-- 8. Permanent retention triggers on leads and audit_logs (even SUPER_ADMIN cannot delete)
-- Teardown in isolated test databases (dbname ILIKE '%test%') may pass transaction-local
-- app.allow_test_cleanup = 'true'; production databases NEVER honor cleanup overrides.
CREATE OR REPLACE FUNCTION "prevent_permanent_record_delete"()
RETURNS TRIGGER AS $$
BEGIN
  IF current_setting('app.allow_test_cleanup', true) = 'true'
     AND current_database() ILIKE '%test%' THEN
    RETURN OLD;
  END IF;
  RAISE EXCEPTION 'Records in % are permanently retained and cannot be deleted', TG_TABLE_NAME
    USING ERRCODE = '42501';
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS "trg_prevent_lead_delete" ON "leads";
CREATE TRIGGER "trg_prevent_lead_delete"
  BEFORE DELETE ON "leads"
  FOR EACH ROW
  EXECUTE FUNCTION "prevent_permanent_record_delete"();

DROP TRIGGER IF EXISTS "trg_prevent_audit_log_delete" ON "audit_logs";
CREATE TRIGGER "trg_prevent_audit_log_delete"
  BEFORE DELETE ON "audit_logs"
  FOR EACH ROW
  EXECUTE FUNCTION "prevent_permanent_record_delete"();

-- 9. Preserve least-privilege nkc_app grants across all tables and sequences
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'nkc_app') THEN
    GRANT USAGE ON SCHEMA public TO "nkc_app";
    GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO "nkc_app";
    GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO "nkc_app";
  END IF;
END $$;
