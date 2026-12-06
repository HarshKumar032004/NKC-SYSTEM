-- Additive User Profile Columns
ALTER TABLE "users"
  ADD COLUMN IF NOT EXISTS "name" VARCHAR(150),
  ADD COLUMN IF NOT EXISTS "phone" VARCHAR(20),
  ADD COLUMN IF NOT EXISTS "designation" VARCHAR(100);

-- Backfill user names from linked teacher profiles or email local-part where missing
UPDATE "users" u
SET "name" = tp."name"
FROM "teacher_profiles" tp
WHERE tp."user_id" = u."id"
  AND (u."name" IS NULL OR BTRIM(u."name") = '');

UPDATE "users" u
SET "name" = INITCAP(REGEXP_REPLACE(SPLIT_PART(u."email", '@', 1), '[._-]+', ' ', 'g'))
WHERE u."name" IS NULL OR BTRIM(u."name") = '';

-- Backfill phone from linked teacher profile if available
UPDATE "users" u
SET "phone" = tp."phone"
FROM "teacher_profiles" tp
WHERE tp."user_id" = u."id"
  AND (u."phone" IS NULL OR BTRIM(u."phone") = '')
  AND tp."phone" IS NOT NULL;

-- Ensure all system & institute staff roles exist (preserving STUDENT row for backward compatibility)
INSERT INTO "roles" ("id", "name", "description", "is_system", "created_at")
VALUES
  (gen_random_uuid(), 'SUPER_ADMIN', 'Full system access across all branches', true, NOW()),
  (gen_random_uuid(), 'BRANCH_ADMIN', 'Full management access within assigned branch', true, NOW()),
  (gen_random_uuid(), 'FACULTY', 'Teaching staff access', true, NOW()),
  (gen_random_uuid(), 'TEACHER', 'Teaching faculty access', true, NOW()),
  (gen_random_uuid(), 'COUNSELOR', 'Admissions and student counseling access', true, NOW()),
  (gen_random_uuid(), 'ACCOUNTANT', 'Finance, fees, payroll, and expense management access', true, NOW()),
  (gen_random_uuid(), 'RECEPTIONIST', 'Front desk admissions, students, timetable, and fee desk access', true, NOW()),
  (gen_random_uuid(), 'STAFF', 'Administrative and operations staff access', true, NOW()),
  (gen_random_uuid(), 'STUDENT', 'Legacy student role (disabled from ERP portal access)', true, NOW())
ON CONFLICT ("name") DO UPDATE
SET "description" = EXCLUDED."description";

-- Ensure canonical permissions catalog exists
INSERT INTO "permissions" ("id", "resource", "action", "description", "created_at")
SELECT
  gen_random_uuid(),
  r."resource",
  a."action",
  a."action" || ' on ' || r."resource",
  NOW()
FROM (
  VALUES
    ('branches'),
    ('users'),
    ('roles'),
    ('permissions'),
    ('academic_sessions'),
    ('sessions'),
    ('leads'),
    ('students'),
    ('guardians'),
    ('documents'),
    ('courses'),
    ('batches'),
    ('enrollments'),
    ('attendance'),
    ('exams'),
    ('grades'),
    ('fees'),
    ('payments'),
    ('rooms'),
    ('timetable'),
    ('notices'),
    ('notifications'),
    ('subjects'),
    ('teachers'),
    ('payroll'),
    ('inventory'),
    ('stock'),
    ('expenses'),
    ('reports'),
    ('audit_logs')
) AS r("resource")
CROSS JOIN (
  VALUES
    ('create'),
    ('read'),
    ('update'),
    ('delete'),
    ('export'),
    ('manage')
) AS a("action")
ON CONFLICT ("resource", "action") DO NOTHING;

-- Refresh role-permission mappings for all active institute staff roles cleanly
WITH target_roles AS (
  SELECT "id", "name"
  FROM "roles"
  WHERE "name" IN (
    'SUPER_ADMIN',
    'BRANCH_ADMIN',
    'FACULTY',
    'TEACHER',
    'COUNSELOR',
    'ACCOUNTANT',
    'RECEPTIONIST',
    'STAFF',
    'STUDENT'
  )
)
DELETE FROM "role_permissions"
WHERE "role_id" IN (SELECT "id" FROM target_roles);

WITH mapping("role_name", "resource", "action") AS (
  -- SUPER_ADMIN: full permissions across all resources
  SELECT 'SUPER_ADMIN', p."resource", p."action"
  FROM "permissions" p

  UNION ALL
  -- BRANCH_ADMIN: branch-scoped administration (NO branch create/update/delete/manage)
  SELECT 'BRANCH_ADMIN', v."resource", v."action"
  FROM (
    VALUES
      ('branches', 'read'),
      ('roles', 'read'),
      ('users', 'create'), ('users', 'read'), ('users', 'update'), ('users', 'delete'), ('users', 'manage'),
      ('academic_sessions', 'create'), ('academic_sessions', 'read'), ('academic_sessions', 'update'), ('academic_sessions', 'delete'), ('academic_sessions', 'manage'),
      ('sessions', 'create'), ('sessions', 'read'), ('sessions', 'update'), ('sessions', 'delete'), ('sessions', 'manage'),
      ('leads', 'create'), ('leads', 'read'), ('leads', 'update'), ('leads', 'delete'), ('leads', 'manage'),
      ('students', 'create'), ('students', 'read'), ('students', 'update'), ('students', 'delete'), ('students', 'manage'),
      ('guardians', 'create'), ('guardians', 'read'), ('guardians', 'update'), ('guardians', 'delete'), ('guardians', 'manage'),
      ('documents', 'create'), ('documents', 'read'), ('documents', 'update'), ('documents', 'delete'), ('documents', 'manage'),
      ('courses', 'create'), ('courses', 'read'), ('courses', 'update'), ('courses', 'delete'), ('courses', 'manage'),
      ('batches', 'create'), ('batches', 'read'), ('batches', 'update'), ('batches', 'delete'), ('batches', 'manage'),
      ('enrollments', 'create'), ('enrollments', 'read'), ('enrollments', 'update'), ('enrollments', 'delete'), ('enrollments', 'manage'),
      ('attendance', 'create'), ('attendance', 'read'), ('attendance', 'update'), ('attendance', 'delete'), ('attendance', 'manage'),
      ('exams', 'create'), ('exams', 'read'), ('exams', 'update'), ('exams', 'delete'), ('exams', 'manage'),
      ('grades', 'create'), ('grades', 'read'), ('grades', 'update'), ('grades', 'delete'), ('grades', 'manage'),
      ('fees', 'create'), ('fees', 'read'), ('fees', 'update'), ('fees', 'delete'), ('fees', 'export'), ('fees', 'manage'),
      ('payments', 'create'), ('payments', 'read'), ('payments', 'update'), ('payments', 'delete'), ('payments', 'manage'),
      ('rooms', 'create'), ('rooms', 'read'), ('rooms', 'update'), ('rooms', 'delete'), ('rooms', 'manage'),
      ('timetable', 'create'), ('timetable', 'read'), ('timetable', 'update'), ('timetable', 'delete'), ('timetable', 'manage'),
      ('notices', 'create'), ('notices', 'read'), ('notices', 'update'), ('notices', 'delete'), ('notices', 'manage'),
      ('notifications', 'create'), ('notifications', 'read'), ('notifications', 'update'), ('notifications', 'delete'), ('notifications', 'manage'),
      ('subjects', 'create'), ('subjects', 'read'), ('subjects', 'update'), ('subjects', 'delete'), ('subjects', 'manage'),
      ('teachers', 'create'), ('teachers', 'read'), ('teachers', 'update'), ('teachers', 'delete'), ('teachers', 'manage'),
      ('payroll', 'create'), ('payroll', 'read'), ('payroll', 'update'), ('payroll', 'delete'), ('payroll', 'manage'),
      ('inventory', 'create'), ('inventory', 'read'), ('inventory', 'update'), ('inventory', 'delete'), ('inventory', 'manage'),
      ('stock', 'create'), ('stock', 'read'), ('stock', 'update'), ('stock', 'delete'), ('stock', 'manage'),
      ('expenses', 'create'), ('expenses', 'read'), ('expenses', 'update'), ('expenses', 'delete'), ('expenses', 'manage'),
      ('reports', 'read'), ('reports', 'export'),
      ('audit_logs', 'read'), ('audit_logs', 'export')
  ) AS v("resource", "action")

  UNION ALL
  -- FACULTY & TEACHER: academic delivery
  SELECT role_col."role_name", v."resource", v."action"
  FROM (VALUES ('FACULTY'), ('TEACHER')) AS role_col("role_name")
  CROSS JOIN (
    VALUES
      ('students', 'read'),
      ('guardians', 'read'),
      ('courses', 'read'),
      ('batches', 'read'),
      ('academic_sessions', 'read'),
      ('sessions', 'read'),
      ('rooms', 'read'),
      ('timetable', 'read'),
      ('subjects', 'read'),
      ('attendance', 'create'), ('attendance', 'read'), ('attendance', 'update'),
      ('exams', 'read'), ('exams', 'update'),
      ('grades', 'create'), ('grades', 'read'), ('grades', 'update'),
      ('notices', 'create'), ('notices', 'read'),
      ('notifications', 'read')
  ) AS v("resource", "action")

  UNION ALL
  -- COUNSELOR: admissions pipeline & student onboarding
  SELECT 'COUNSELOR', v."resource", v."action"
  FROM (
    VALUES
      ('leads', 'create'), ('leads', 'read'), ('leads', 'update'), ('leads', 'delete'),
      ('students', 'create'), ('students', 'read'), ('students', 'update'),
      ('guardians', 'create'), ('guardians', 'read'), ('guardians', 'update'),
      ('documents', 'create'), ('documents', 'read'), ('documents', 'update'),
      ('courses', 'read'),
      ('batches', 'read'),
      ('academic_sessions', 'read'),
      ('sessions', 'read'),
      ('enrollments', 'create'), ('enrollments', 'read'), ('enrollments', 'update'),
      ('fees', 'read'),
      ('notices', 'read'),
      ('notifications', 'read')
  ) AS v("resource", "action")

  UNION ALL
  -- ACCOUNTANT: finance, payroll, inventory & expenses
  SELECT 'ACCOUNTANT', v."resource", v."action"
  FROM (
    VALUES
      ('branches', 'read'),
      ('students', 'read'),
      ('courses', 'read'),
      ('batches', 'read'),
      ('academic_sessions', 'read'),
      ('sessions', 'read'),
      ('fees', 'create'), ('fees', 'read'), ('fees', 'update'), ('fees', 'delete'), ('fees', 'export'), ('fees', 'manage'),
      ('payments', 'create'), ('payments', 'read'), ('payments', 'update'),
      ('teachers', 'read'),
      ('payroll', 'create'), ('payroll', 'read'), ('payroll', 'update'), ('payroll', 'manage'),
      ('inventory', 'create'), ('inventory', 'read'), ('inventory', 'update'),
      ('stock', 'create'), ('stock', 'read'), ('stock', 'update'),
      ('expenses', 'create'), ('expenses', 'read'), ('expenses', 'update'),
      ('reports', 'read'), ('reports', 'export'),
      ('notices', 'read'),
      ('notifications', 'read')
  ) AS v("resource", "action")

  UNION ALL
  -- RECEPTIONIST: front desk admissions, student directory, fee desk & timetable/rooms
  SELECT 'RECEPTIONIST', v."resource", v."action"
  FROM (
    VALUES
      ('leads', 'create'), ('leads', 'read'), ('leads', 'update'),
      ('students', 'create'), ('students', 'read'), ('students', 'update'),
      ('guardians', 'create'), ('guardians', 'read'), ('guardians', 'update'),
      ('documents', 'create'), ('documents', 'read'), ('documents', 'update'),
      ('courses', 'read'),
      ('batches', 'read'),
      ('academic_sessions', 'read'),
      ('sessions', 'read'),
      ('rooms', 'read'),
      ('timetable', 'read'),
      ('fees', 'create'), ('fees', 'read'), ('fees', 'update'),
      ('notices', 'read'),
      ('notifications', 'read')
  ) AS v("resource", "action")

  UNION ALL
  -- STAFF: general operational staff
  SELECT 'STAFF', v."resource", v."action"
  FROM (
    VALUES
      ('branches', 'read'),
      ('students', 'read'), ('students', 'update'),
      ('leads', 'create'), ('leads', 'read'), ('leads', 'update'),
      ('courses', 'read'),
      ('batches', 'read'),
      ('academic_sessions', 'read'),
      ('sessions', 'read'),
      ('rooms', 'read'),
      ('timetable', 'read'),
      ('fees', 'create'), ('fees', 'read'), ('fees', 'update'),
      ('inventory', 'create'), ('inventory', 'read'), ('inventory', 'update'),
      ('stock', 'create'), ('stock', 'read'), ('stock', 'update'),
      ('reports', 'read'),
      ('notices', 'read'),
      ('notifications', 'read')
  ) AS v("resource", "action")

  UNION ALL
  -- STUDENT: read-only legacy record
  SELECT 'STUDENT', v."resource", v."action"
  FROM (
    VALUES
      ('students', 'read'),
      ('attendance', 'read'),
      ('grades', 'read'),
      ('fees', 'read'),
      ('notices', 'read'),
      ('courses', 'read'),
      ('batches', 'read')
  ) AS v("resource", "action")
)
INSERT INTO "role_permissions" ("role_id", "permission_id")
SELECT DISTINCT r."id", p."id"
FROM mapping m
JOIN "roles" r ON r."name" = m."role_name"
JOIN "permissions" p ON p."resource" = m."resource" AND p."action" = m."action"
ON CONFLICT ("role_id", "permission_id") DO NOTHING;

-- Maintain least-privilege grants for runtime non-superuser nkc_app
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'nkc_app') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO "nkc_app";
  END IF;
END $$;
