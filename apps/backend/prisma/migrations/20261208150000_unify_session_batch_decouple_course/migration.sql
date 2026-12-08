-- Unify Academic Hierarchy to Academic Session + Batch & Decouple Legacy Course Requirement
-- Non-destructive, idempotent additive migration preserving existing courses rows, RLS, and nkc_app grants.

-- 1. Decouple course_id requirement on batches (nullable + ON DELETE SET NULL)
ALTER TABLE "batches" ALTER COLUMN "course_id" DROP NOT NULL;

DO $$ BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'batches_course_id_fkey'
  ) THEN
    ALTER TABLE "batches" DROP CONSTRAINT "batches_course_id_fkey";
  END IF;
  ALTER TABLE "batches"
    ADD CONSTRAINT "batches_course_id_fkey"
    FOREIGN KEY ("course_id") REFERENCES "courses"("id")
    ON DELETE SET NULL ON UPDATE CASCADE;
END $$;

-- 2. Defensive check: ensure course_id (where present) is nullable on leads, students, fee_structures
DO $$ BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'leads' AND column_name = 'course_id'
  ) THEN
    ALTER TABLE "leads" ALTER COLUMN "course_id" DROP NOT NULL;
  END IF;
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'students' AND column_name = 'course_id'
  ) THEN
    ALTER TABLE "students" ALTER COLUMN "course_id" DROP NOT NULL;
  END IF;
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'fee_structures' AND column_name = 'course_id'
  ) THEN
    ALTER TABLE "fee_structures" ALTER COLUMN "course_id" DROP NOT NULL;
  END IF;
END $$;

-- 3. Add nullable batch_id (+ defensive session_id) to leads for unified Session + Batch workflow
ALTER TABLE "leads" ADD COLUMN IF NOT EXISTS "session_id" UUID;
ALTER TABLE "leads" ADD COLUMN IF NOT EXISTS "batch_id" UUID;

CREATE INDEX IF NOT EXISTS "leads_branch_id_session_id_idx" ON "leads"("branch_id", "session_id");
CREATE INDEX IF NOT EXISTS "leads_branch_id_batch_id_idx" ON "leads"("branch_id", "batch_id");

DO $$ BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'leads_session_id_fkey'
  ) THEN
    ALTER TABLE "leads"
      ADD CONSTRAINT "leads_session_id_fkey"
      FOREIGN KEY ("session_id") REFERENCES "academic_sessions"("id")
      ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'leads_batch_id_fkey'
  ) THEN
    ALTER TABLE "leads"
      ADD CONSTRAINT "leads_batch_id_fkey"
      FOREIGN KEY ("batch_id") REFERENCES "batches"("id")
      ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;

-- 4. Preserve PostgreSQL RLS & FORCE ROW LEVEL SECURITY on batches and leads
ALTER TABLE "batches" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "batches" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "tenant_isolation" ON "batches";
CREATE POLICY "tenant_isolation" ON "batches"
  FOR ALL
  USING (
    "branch_id" = NULLIF(current_setting('app.current_branch_id', true), '')::uuid
    OR current_setting('app.bypass_rls', true) = 'true'
  )
  WITH CHECK (
    "branch_id" = NULLIF(current_setting('app.current_branch_id', true), '')::uuid
    OR current_setting('app.bypass_rls', true) = 'true'
  );

ALTER TABLE "leads" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "leads" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "tenant_isolation" ON "leads";
CREATE POLICY "tenant_isolation" ON "leads"
  FOR ALL
  USING (
    "branch_id" = NULLIF(current_setting('app.current_branch_id', true), '')::uuid
    OR current_setting('app.bypass_rls', true) = 'true'
  )
  WITH CHECK (
    "branch_id" = NULLIF(current_setting('app.current_branch_id', true), '')::uuid
    OR current_setting('app.bypass_rls', true) = 'true'
  );

-- 5. Preserve nkc_app runtime grants across all tables and sequences
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'nkc_app') THEN
    GRANT USAGE ON SCHEMA public TO "nkc_app";
    GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO "nkc_app";
    GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO "nkc_app";
  END IF;
END $$;
