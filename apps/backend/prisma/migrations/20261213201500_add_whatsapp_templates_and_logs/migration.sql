-- Parent WhatsApp Alerts & Messaging Module (Templates, Delivery Logs, RLS & Webhook Updater)

-- 1. Extend AuditAction safely
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'WHATSAPP_DISPATCH';

-- 2. Create WhatsApp enums idempotently
DO $$ BEGIN
  CREATE TYPE "WhatsappCategory" AS ENUM (
    'ABSENT',
    'EXAM_RESULT',
    'FINE',
    'COMPLAIN',
    'FEE_DEFAULTER',
    'PREVIOUS_FEE_DEFAULTER'
  );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE "WhatsappTemplateStatus" AS ENUM (
    'DRAFT',
    'PENDING',
    'APPROVED',
    'REJECTED'
  );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE "WhatsappDeliveryStatus" AS ENUM (
    'QUEUED',
    'SENT',
    'DELIVERED',
    'READ',
    'FAILED'
  );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE "WhatsappProviderMode" AS ENUM (
    'MOCK',
    'CLOUD_API'
  );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- 3. Create whatsapp_templates table
CREATE TABLE IF NOT EXISTS "whatsapp_templates" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "branch_id" UUID NOT NULL,
  "category" "WhatsappCategory" NOT NULL,
  "title" VARCHAR(150) NOT NULL,
  "body" TEXT NOT NULL,
  "meta_template_name" VARCHAR(120) NOT NULL,
  "meta_language" VARCHAR(20) NOT NULL DEFAULT 'en',
  "variable_order" JSONB NOT NULL DEFAULT '[]'::jsonb,
  "meta_status" "WhatsappTemplateStatus" NOT NULL DEFAULT 'DRAFT',
  "meta_rejection_note" TEXT,
  "version" INTEGER NOT NULL DEFAULT 1,
  "is_active" BOOLEAN NOT NULL DEFAULT true,
  "updated_by_id" UUID,
  "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "whatsapp_templates_pkey" PRIMARY KEY ("id")
);

DO $$ BEGIN
  ALTER TABLE "whatsapp_templates"
    ADD CONSTRAINT "whatsapp_templates_branch_id_fkey"
    FOREIGN KEY ("branch_id") REFERENCES "branches"("id")
    ON DELETE RESTRICT ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "whatsapp_templates"
    ADD CONSTRAINT "whatsapp_templates_updated_by_id_fkey"
    FOREIGN KEY ("updated_by_id") REFERENCES "users"("id")
    ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE UNIQUE INDEX IF NOT EXISTS "whatsapp_templates_branch_id_category_key"
  ON "whatsapp_templates"("branch_id", "category");

CREATE INDEX IF NOT EXISTS "whatsapp_templates_branch_id_idx"
  ON "whatsapp_templates"("branch_id");

-- 4. Create whatsapp_logs table
CREATE TABLE IF NOT EXISTS "whatsapp_logs" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "branch_id" UUID NOT NULL,
  "batch_job_id" UUID,
  "student_id" UUID,
  "category" "WhatsappCategory" NOT NULL,
  "recipient_phone" VARCHAR(30) NOT NULL,
  "recipient_name" VARCHAR(150),
  "template_name" VARCHAR(120) NOT NULL,
  "rendered_message" TEXT NOT NULL,
  "provider_mode" "WhatsappProviderMode" NOT NULL DEFAULT 'MOCK',
  "meta_message_id" VARCHAR(150),
  "status" "WhatsappDeliveryStatus" NOT NULL DEFAULT 'QUEUED',
  "error_message" TEXT,
  "sent_by_id" UUID,
  "sent_at" TIMESTAMPTZ,
  "delivered_at" TIMESTAMPTZ,
  "read_at" TIMESTAMPTZ,
  "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "whatsapp_logs_pkey" PRIMARY KEY ("id")
);

DO $$ BEGIN
  ALTER TABLE "whatsapp_logs"
    ADD CONSTRAINT "whatsapp_logs_branch_id_fkey"
    FOREIGN KEY ("branch_id") REFERENCES "branches"("id")
    ON DELETE RESTRICT ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "whatsapp_logs"
    ADD CONSTRAINT "whatsapp_logs_student_id_fkey"
    FOREIGN KEY ("student_id") REFERENCES "students"("id")
    ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "whatsapp_logs"
    ADD CONSTRAINT "whatsapp_logs_sent_by_id_fkey"
    FOREIGN KEY ("sent_by_id") REFERENCES "users"("id")
    ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE UNIQUE INDEX IF NOT EXISTS "whatsapp_logs_meta_message_id_key"
  ON "whatsapp_logs"("meta_message_id");

CREATE INDEX IF NOT EXISTS "whatsapp_logs_branch_id_category_created_at_idx"
  ON "whatsapp_logs"("branch_id", "category", "created_at" DESC);

CREATE INDEX IF NOT EXISTS "whatsapp_logs_branch_id_student_id_idx"
  ON "whatsapp_logs"("branch_id", "student_id");

CREATE INDEX IF NOT EXISTS "whatsapp_logs_branch_id_status_created_at_idx"
  ON "whatsapp_logs"("branch_id", "status", "created_at" DESC);

CREATE INDEX IF NOT EXISTS "whatsapp_logs_branch_id_batch_job_id_idx"
  ON "whatsapp_logs"("branch_id", "batch_job_id");

-- 5. Enforce PostgreSQL Row-Level Security (tenant isolation) on both tables
ALTER TABLE "whatsapp_templates" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "whatsapp_templates" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "tenant_isolation" ON "whatsapp_templates";
CREATE POLICY "tenant_isolation" ON "whatsapp_templates"
  FOR ALL
  USING (
    "branch_id" = NULLIF(current_setting('app.current_branch_id', true), '')::uuid
    OR current_setting('app.bypass_rls', true) = 'true'
  )
  WITH CHECK (
    "branch_id" = NULLIF(current_setting('app.current_branch_id', true), '')::uuid
    OR current_setting('app.bypass_rls', true) = 'true'
  );

ALTER TABLE "whatsapp_logs" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "whatsapp_logs" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "tenant_isolation" ON "whatsapp_logs";
CREATE POLICY "tenant_isolation" ON "whatsapp_logs"
  FOR ALL
  USING (
    "branch_id" = NULLIF(current_setting('app.current_branch_id', true), '')::uuid
    OR current_setting('app.bypass_rls', true) = 'true'
  )
  WITH CHECK (
    "branch_id" = NULLIF(current_setting('app.current_branch_id', true), '')::uuid
    OR current_setting('app.bypass_rls', true) = 'true'
  );

-- 6. SECURITY DEFINER webhook helper: updates delivery status by meta_message_id
--    without weakening table-level RLS on whatsapp_logs for general queries.
CREATE OR REPLACE FUNCTION "update_whatsapp_log_status_by_meta_id"(
  p_meta_message_id VARCHAR,
  p_status "WhatsappDeliveryStatus",
  p_error_message TEXT DEFAULT NULL,
  p_event_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP
)
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_updated INTEGER := 0;
BEGIN
  IF p_meta_message_id IS NULL OR BTRIM(p_meta_message_id) = '' THEN
    RETURN 0;
  END IF;

  UPDATE "whatsapp_logs"
  SET
    "status" = CASE
      WHEN "status" = 'READ' AND p_status IN ('QUEUED', 'SENT', 'DELIVERED') THEN "status"
      WHEN "status" = 'DELIVERED' AND p_status IN ('QUEUED', 'SENT') THEN "status"
      WHEN "status" = 'SENT' AND p_status = 'QUEUED' THEN "status"
      ELSE p_status
    END,
    "sent_at" = CASE
      WHEN p_status IN ('SENT', 'DELIVERED', 'READ') THEN COALESCE("sent_at", p_event_at)
      ELSE "sent_at"
    END,
    "delivered_at" = CASE
      WHEN p_status IN ('DELIVERED', 'READ') THEN COALESCE("delivered_at", p_event_at)
      ELSE "delivered_at"
    END,
    "read_at" = CASE
      WHEN p_status = 'READ' THEN COALESCE("read_at", p_event_at)
      ELSE "read_at"
    END,
    "error_message" = CASE
      WHEN p_status = 'FAILED' THEN COALESCE(p_error_message, "error_message")
      WHEN p_status IN ('SENT', 'DELIVERED', 'READ') THEN NULL
      ELSE "error_message"
    END
  WHERE "meta_message_id" = BTRIM(p_meta_message_id);

  GET DIAGNOSTICS v_updated = ROW_COUNT;
  RETURN v_updated;
END;
$$;

REVOKE ALL ON FUNCTION "update_whatsapp_log_status_by_meta_id"(VARCHAR, "WhatsappDeliveryStatus", TEXT, TIMESTAMPTZ) FROM PUBLIC;

-- 7. Seed 'whatsapp' permissions and role mappings idempotently
INSERT INTO "permissions" ("id", "resource", "action", "description", "created_at")
SELECT
  gen_random_uuid(),
  'whatsapp',
  a."action",
  a."action" || ' on whatsapp',
  NOW()
FROM (
  VALUES ('create'), ('read'), ('update'), ('delete'), ('export'), ('manage')
) AS a("action")
ON CONFLICT ("resource", "action") DO NOTHING;

INSERT INTO "role_permissions" ("role_id", "permission_id")
SELECT r."id", p."id"
FROM "roles" r
JOIN "permissions" p ON p."resource" = 'whatsapp'
WHERE
  (r."name" IN ('SUPER_ADMIN', 'BRANCH_ADMIN') AND p."action" IN ('create', 'read', 'update', 'delete', 'export', 'manage'))
  OR (
    r."name" IN ('FACULTY', 'TEACHER', 'COUNSELOR', 'ACCOUNTANT', 'RECEPTIONIST', 'STAFF')
    AND p."action" IN ('create', 'read')
  )
ON CONFLICT ("role_id", "permission_id") DO NOTHING;

-- 8. Least-privilege nkc_app grants for new tables & SECURITY DEFINER helper
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'nkc_app') THEN
    GRANT USAGE ON SCHEMA public TO "nkc_app";
    GRANT SELECT, INSERT, UPDATE, DELETE ON "whatsapp_templates", "whatsapp_logs" TO "nkc_app";
    GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO "nkc_app";
    GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO "nkc_app";
    GRANT EXECUTE ON FUNCTION "update_whatsapp_log_status_by_meta_id"(VARCHAR, "WhatsappDeliveryStatus", TEXT, TIMESTAMPTZ) TO "nkc_app";
  END IF;
END $$;
