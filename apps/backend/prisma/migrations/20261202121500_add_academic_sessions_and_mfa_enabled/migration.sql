-- AlterTable
ALTER TABLE "users" ADD COLUMN "mfa_enabled" BOOLEAN NOT NULL DEFAULT false;

-- Backfill mfa_enabled for existing SUPER_ADMIN accounts that already have an active mfa_secret
UPDATE "users" u
SET "mfa_enabled" = true
FROM "roles" r
WHERE u."role_id" = r."id"
  AND r."name" = 'SUPER_ADMIN'
  AND u."mfa_secret" IS NOT NULL;

-- CreateTable
CREATE TABLE "academic_sessions" (
    "id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "name" VARCHAR(50) NOT NULL,
    "start_date" DATE NOT NULL,
    "end_date" DATE NOT NULL,
    "is_current" BOOLEAN NOT NULL DEFAULT false,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "academic_sessions_pkey" PRIMARY KEY ("id")
);

-- AlterTable
ALTER TABLE "students" ADD COLUMN "course_id" UUID,
ADD COLUMN "session_id" UUID;

-- AlterTable
ALTER TABLE "batches" ADD COLUMN "session_id" UUID;

-- AlterTable
ALTER TABLE "enrollments" ADD COLUMN "session_id" UUID;

-- AlterTable
ALTER TABLE "exams" ADD COLUMN "session_id" UUID;

-- AlterTable
ALTER TABLE "fee_invoices" ADD COLUMN "session_id" UUID;

-- AlterTable
ALTER TABLE "leads" ADD COLUMN "course_id" UUID,
ADD COLUMN "session_id" UUID;

-- AlterTable
ALTER TABLE "fee_structures" ADD COLUMN "session_id" UUID;

-- CreateIndex
CREATE INDEX "academic_sessions_branch_id_is_current_idx" ON "academic_sessions"("branch_id", "is_current");

-- CreateIndex
CREATE INDEX "academic_sessions_branch_id_is_active_idx" ON "academic_sessions"("branch_id", "is_active");

-- CreateIndex
CREATE UNIQUE INDEX "academic_sessions_branch_id_name_key" ON "academic_sessions"("branch_id", "name");

-- CreateIndex
CREATE INDEX "students_branch_id_session_id_idx" ON "students"("branch_id", "session_id");

-- CreateIndex
CREATE INDEX "students_branch_id_course_id_idx" ON "students"("branch_id", "course_id");

-- CreateIndex
CREATE INDEX "batches_branch_id_session_id_idx" ON "batches"("branch_id", "session_id");

-- CreateIndex
CREATE INDEX "enrollments_student_id_session_id_idx" ON "enrollments"("student_id", "session_id");

-- CreateIndex
CREATE INDEX "enrollments_batch_id_session_id_idx" ON "enrollments"("batch_id", "session_id");

-- CreateIndex
CREATE INDEX "exams_branch_id_session_id_idx" ON "exams"("branch_id", "session_id");

-- CreateIndex
CREATE INDEX "fee_invoices_session_id_idx" ON "fee_invoices"("session_id");

-- CreateIndex
CREATE INDEX "leads_branch_id_session_id_idx" ON "leads"("branch_id", "session_id");

-- CreateIndex
CREATE INDEX "leads_branch_id_course_id_idx" ON "leads"("branch_id", "course_id");

-- CreateIndex
CREATE INDEX "fee_structures_branch_id_session_id_idx" ON "fee_structures"("branch_id", "session_id");

-- AddForeignKey
ALTER TABLE "academic_sessions" ADD CONSTRAINT "academic_sessions_branch_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "branches"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "students" ADD CONSTRAINT "students_course_id_fkey" FOREIGN KEY ("course_id") REFERENCES "courses"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "students" ADD CONSTRAINT "students_session_id_fkey" FOREIGN KEY ("session_id") REFERENCES "academic_sessions"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "batches" ADD CONSTRAINT "batches_session_id_fkey" FOREIGN KEY ("session_id") REFERENCES "academic_sessions"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "enrollments" ADD CONSTRAINT "enrollments_session_id_fkey" FOREIGN KEY ("session_id") REFERENCES "academic_sessions"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "exams" ADD CONSTRAINT "exams_session_id_fkey" FOREIGN KEY ("session_id") REFERENCES "academic_sessions"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "fee_invoices" ADD CONSTRAINT "fee_invoices_session_id_fkey" FOREIGN KEY ("session_id") REFERENCES "academic_sessions"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "leads" ADD CONSTRAINT "leads_course_id_fkey" FOREIGN KEY ("course_id") REFERENCES "courses"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "leads" ADD CONSTRAINT "leads_session_id_fkey" FOREIGN KEY ("session_id") REFERENCES "academic_sessions"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "fee_structures" ADD CONSTRAINT "fee_structures_session_id_fkey" FOREIGN KEY ("session_id") REFERENCES "academic_sessions"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Backfill default "2026-27" current academic session for every existing branch
INSERT INTO "academic_sessions" ("id", "branch_id", "name", "start_date", "end_date", "is_current", "is_active", "created_at", "updated_at")
SELECT
    gen_random_uuid(),
    b."id",
    '2026-27',
    DATE '2026-04-01',
    DATE '2027-03-31',
    true,
    true,
    NOW(),
    NOW()
FROM "branches" b
ON CONFLICT ("branch_id", "name") DO NOTHING;

-- PostgreSQL Row-Level Security (RLS) on academic_sessions + nkc_app privileges
ALTER TABLE "academic_sessions" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "academic_sessions" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "tenant_isolation" ON "academic_sessions";
CREATE POLICY "tenant_isolation" ON "academic_sessions"
FOR ALL
USING (
    branch_id = NULLIF(current_setting('app.current_branch_id', true), '') :: uuid
    OR current_setting('app.bypass_rls', true) = 'true'
)
WITH CHECK (
    branch_id = NULLIF(current_setting('app.current_branch_id', true), '') :: uuid
    OR current_setting('app.bypass_rls', true) = 'true'
);

DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'nkc_app') THEN
        GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "academic_sessions" TO "nkc_app";
    END IF;
END $$;
