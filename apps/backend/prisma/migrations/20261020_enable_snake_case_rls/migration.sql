-- ─────────────────────────────────────────────────────────────────────────────
-- NKC IMS — PostgreSQL Row-Level Security (RLS) Migration
-- Target: 31 Branch-Scoped & Relational Tables (6 Tables Explicitly Exempt)
-- Verified against PostgreSQL 15/16 engine semantics
-- ─────────────────────────────────────────────────────────────────────────────

-- 1. Direct Branch-Scoped Tables (20 Tables)
DO $$
DECLARE
    tbl text;
    direct_tables text[] := ARRAY[
        'attendance_records',
        'batches',
        'courses',
        'exams',
        'fee_structures',
        'grade_scales',
        'inventory_items',
        'leads',
        'maintenance_expenses',
        'material_issues',
        'notification_templates',
        'notifications',
        'payment_transactions',
        'payroll_records',
        'rooms',
        'stock_transactions',
        'students',
        'subjects',
        'teacher_profiles',
        'timetable_sessions'
    ];
BEGIN
    FOREACH tbl IN ARRAY direct_tables
    LOOP
        EXECUTE format('ALTER TABLE "%I" ENABLE ROW LEVEL SECURITY;', tbl);
        EXECUTE format('ALTER TABLE "%I" FORCE ROW LEVEL SECURITY;', tbl);
        EXECUTE format('DROP POLICY IF EXISTS "tenant_isolation" ON "%I";', tbl);
        EXECUTE format('
            CREATE POLICY "tenant_isolation" ON "%I"
            FOR ALL
            USING (
                branch_id = NULLIF(current_setting(''app.current_branch_id'', true), '''') :: uuid
                OR current_setting(''app.bypass_rls'', true) = ''true''
            )
            WITH CHECK (
                branch_id = NULLIF(current_setting(''app.current_branch_id'', true), '''') :: uuid
                OR current_setting(''app.bypass_rls'', true) = ''true''
            );
        ', tbl);
    END LOOP;
END $$;

-- 2. Single-Parent Relational Tables (6 Tables)

-- documents -> students.id
ALTER TABLE "documents" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "documents" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "tenant_isolation" ON "documents";
CREATE POLICY "tenant_isolation" ON "documents"
FOR ALL
USING (
    current_setting('app.bypass_rls', true) = 'true'
    OR EXISTS (
        SELECT 1 FROM "students" s
        WHERE s.id = "documents".student_id
          AND s.branch_id = NULLIF(current_setting('app.current_branch_id', true), '') :: uuid
    )
)
WITH CHECK (
    current_setting('app.bypass_rls', true) = 'true'
    OR EXISTS (
        SELECT 1 FROM "students" s
        WHERE s.id = "documents".student_id
          AND s.branch_id = NULLIF(current_setting('app.current_branch_id', true), '') :: uuid
    )
);

-- guardians -> students.id
ALTER TABLE "guardians" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "guardians" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "tenant_isolation" ON "guardians";
CREATE POLICY "tenant_isolation" ON "guardians"
FOR ALL
USING (
    current_setting('app.bypass_rls', true) = 'true'
    OR EXISTS (
        SELECT 1 FROM "students" s
        WHERE s.id = "guardians".student_id
          AND s.branch_id = NULLIF(current_setting('app.current_branch_id', true), '') :: uuid
    )
)
WITH CHECK (
    current_setting('app.bypass_rls', true) = 'true'
    OR EXISTS (
        SELECT 1 FROM "students" s
        WHERE s.id = "guardians".student_id
          AND s.branch_id = NULLIF(current_setting('app.current_branch_id', true), '') :: uuid
    )
);

-- fee_invoices -> students.id
ALTER TABLE "fee_invoices" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "fee_invoices" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "tenant_isolation" ON "fee_invoices";
CREATE POLICY "tenant_isolation" ON "fee_invoices"
FOR ALL
USING (
    current_setting('app.bypass_rls', true) = 'true'
    OR EXISTS (
        SELECT 1 FROM "students" s
        WHERE s.id = "fee_invoices".student_id
          AND s.branch_id = NULLIF(current_setting('app.current_branch_id', true), '') :: uuid
    )
)
WITH CHECK (
    current_setting('app.bypass_rls', true) = 'true'
    OR EXISTS (
        SELECT 1 FROM "students" s
        WHERE s.id = "fee_invoices".student_id
          AND s.branch_id = NULLIF(current_setting('app.current_branch_id', true), '') :: uuid
    )
);

-- lead_follow_ups -> leads.id
ALTER TABLE "lead_follow_ups" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "lead_follow_ups" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "tenant_isolation" ON "lead_follow_ups";
CREATE POLICY "tenant_isolation" ON "lead_follow_ups"
FOR ALL
USING (
    current_setting('app.bypass_rls', true) = 'true'
    OR EXISTS (
        SELECT 1 FROM "leads" l
        WHERE l.id = "lead_follow_ups".lead_id
          AND l.branch_id = NULLIF(current_setting('app.current_branch_id', true), '') :: uuid
    )
)
WITH CHECK (
    current_setting('app.bypass_rls', true) = 'true'
    OR EXISTS (
        SELECT 1 FROM "leads" l
        WHERE l.id = "lead_follow_ups".lead_id
          AND l.branch_id = NULLIF(current_setting('app.current_branch_id', true), '') :: uuid
    )
);

-- receipts -> payment_transactions.id
ALTER TABLE "receipts" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "receipts" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "tenant_isolation" ON "receipts";
CREATE POLICY "tenant_isolation" ON "receipts"
FOR ALL
USING (
    current_setting('app.bypass_rls', true) = 'true'
    OR EXISTS (
        SELECT 1 FROM "payment_transactions" pt
        WHERE pt.id = "receipts".transaction_id
          AND pt.branch_id = NULLIF(current_setting('app.current_branch_id', true), '') :: uuid
    )
)
WITH CHECK (
    current_setting('app.bypass_rls', true) = 'true'
    OR EXISTS (
        SELECT 1 FROM "payment_transactions" pt
        WHERE pt.id = "receipts".transaction_id
          AND pt.branch_id = NULLIF(current_setting('app.current_branch_id', true), '') :: uuid
    )
);

-- exam_subjects -> exams.id
ALTER TABLE "exam_subjects" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "exam_subjects" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "tenant_isolation" ON "exam_subjects";
CREATE POLICY "tenant_isolation" ON "exam_subjects"
FOR ALL
USING (
    current_setting('app.bypass_rls', true) = 'true'
    OR EXISTS (
        SELECT 1 FROM "exams" e
        WHERE e.id = "exam_subjects".exam_id
          AND e.branch_id = NULLIF(current_setting('app.current_branch_id', true), '') :: uuid
    )
)
WITH CHECK (
    current_setting('app.bypass_rls', true) = 'true'
    OR EXISTS (
        SELECT 1 FROM "exams" e
        WHERE e.id = "exam_subjects".exam_id
          AND e.branch_id = NULLIF(current_setting('app.current_branch_id', true), '') :: uuid
    )
);

-- 3. Multi-Parent Relational & Junction Tables (4 Tables)

-- enrollments -> students.id AND batches.id
ALTER TABLE "enrollments" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "enrollments" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "tenant_isolation" ON "enrollments";
CREATE POLICY "tenant_isolation" ON "enrollments"
FOR ALL
USING (
    current_setting('app.bypass_rls', true) = 'true'
    OR (
        EXISTS (
            SELECT 1 FROM "students" s
            WHERE s.id = "enrollments".student_id
              AND s.branch_id = NULLIF(current_setting('app.current_branch_id', true), '') :: uuid
        )
        AND
        EXISTS (
            SELECT 1 FROM "batches" b
            WHERE b.id = "enrollments".batch_id
              AND b.branch_id = NULLIF(current_setting('app.current_branch_id', true), '') :: uuid
        )
    )
)
WITH CHECK (
    current_setting('app.bypass_rls', true) = 'true'
    OR (
        EXISTS (
            SELECT 1 FROM "students" s
            WHERE s.id = "enrollments".student_id
              AND s.branch_id = NULLIF(current_setting('app.current_branch_id', true), '') :: uuid
        )
        AND
        EXISTS (
            SELECT 1 FROM "batches" b
            WHERE b.id = "enrollments".batch_id
              AND b.branch_id = NULLIF(current_setting('app.current_branch_id', true), '') :: uuid
        )
    )
);

-- fee_installments -> students.id AND fee_structures.id
ALTER TABLE "fee_installments" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "fee_installments" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "tenant_isolation" ON "fee_installments";
CREATE POLICY "tenant_isolation" ON "fee_installments"
FOR ALL
USING (
    current_setting('app.bypass_rls', true) = 'true'
    OR (
        EXISTS (
            SELECT 1 FROM "students" s
            WHERE s.id = "fee_installments".student_id
              AND s.branch_id = NULLIF(current_setting('app.current_branch_id', true), '') :: uuid
        )
        AND
        EXISTS (
            SELECT 1 FROM "fee_structures" fs
            WHERE fs.id = "fee_installments".fee_structure_id
              AND fs.branch_id = NULLIF(current_setting('app.current_branch_id', true), '') :: uuid
        )
    )
)
WITH CHECK (
    current_setting('app.bypass_rls', true) = 'true'
    OR (
        EXISTS (
            SELECT 1 FROM "students" s
            WHERE s.id = "fee_installments".student_id
              AND s.branch_id = NULLIF(current_setting('app.current_branch_id', true), '') :: uuid
        )
        AND
        EXISTS (
            SELECT 1 FROM "fee_structures" fs
            WHERE fs.id = "fee_installments".fee_structure_id
              AND fs.branch_id = NULLIF(current_setting('app.current_branch_id', true), '') :: uuid
        )
    )
);

-- teacher_subjects -> teacher_profiles.id AND subjects.id
ALTER TABLE "teacher_subjects" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "teacher_subjects" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "tenant_isolation" ON "teacher_subjects";
CREATE POLICY "tenant_isolation" ON "teacher_subjects"
FOR ALL
USING (
    current_setting('app.bypass_rls', true) = 'true'
    OR (
        EXISTS (
            SELECT 1 FROM "teacher_profiles" tp
            WHERE tp.id = "teacher_subjects".teacher_id
              AND tp.branch_id = NULLIF(current_setting('app.current_branch_id', true), '') :: uuid
        )
        AND
        EXISTS (
            SELECT 1 FROM "subjects" sub
            WHERE sub.id = "teacher_subjects".subject_id
              AND sub.branch_id = NULLIF(current_setting('app.current_branch_id', true), '') :: uuid
        )
    )
)
WITH CHECK (
    current_setting('app.bypass_rls', true) = 'true'
    OR (
        EXISTS (
            SELECT 1 FROM "teacher_profiles" tp
            WHERE tp.id = "teacher_subjects".teacher_id
              AND tp.branch_id = NULLIF(current_setting('app.current_branch_id', true), '') :: uuid
        )
        AND
        EXISTS (
            SELECT 1 FROM "subjects" sub
            WHERE sub.id = "teacher_subjects".subject_id
              AND sub.branch_id = NULLIF(current_setting('app.current_branch_id', true), '') :: uuid
        )
    )
);

-- exam_results -> exams.id, students.id, and subject_id belongs to exam_id
ALTER TABLE "exam_results" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "exam_results" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "tenant_isolation" ON "exam_results";
CREATE POLICY "tenant_isolation" ON "exam_results"
FOR ALL
USING (
    current_setting('app.bypass_rls', true) = 'true'
    OR (
        EXISTS (
            SELECT 1 FROM "exams" e
            WHERE e.id = "exam_results".exam_id
              AND e.branch_id = NULLIF(current_setting('app.current_branch_id', true), '') :: uuid
        )
        AND
        EXISTS (
            SELECT 1 FROM "students" s
            WHERE s.id = "exam_results".student_id
              AND s.branch_id = NULLIF(current_setting('app.current_branch_id', true), '') :: uuid
        )
        AND
        EXISTS (
            SELECT 1 FROM "exam_subjects" es
            WHERE es.id = "exam_results".subject_id
              AND es.exam_id = "exam_results".exam_id
        )
    )
)
WITH CHECK (
    current_setting('app.bypass_rls', true) = 'true'
    OR (
        EXISTS (
            SELECT 1 FROM "exams" e
            WHERE e.id = "exam_results".exam_id
              AND e.branch_id = NULLIF(current_setting('app.current_branch_id', true), '') :: uuid
        )
        AND
        EXISTS (
            SELECT 1 FROM "students" s
            WHERE s.id = "exam_results".student_id
              AND s.branch_id = NULLIF(current_setting('app.current_branch_id', true), '') :: uuid
        )
        AND
        EXISTS (
            SELECT 1 FROM "exam_subjects" es
            WHERE es.id = "exam_results".subject_id
              AND es.exam_id = "exam_results".exam_id
        )
    )
);

-- 4. Self-Scoped Branch Table (1 Table)
ALTER TABLE "branches" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "branches" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "tenant_isolation" ON "branches";
CREATE POLICY "tenant_isolation" ON "branches"
FOR ALL
USING (
    id = NULLIF(current_setting('app.current_branch_id', true), '') :: uuid
    OR current_setting('app.bypass_rls', true) = 'true'
)
WITH CHECK (
    id = NULLIF(current_setting('app.current_branch_id', true), '') :: uuid
    OR current_setting('app.bypass_rls', true) = 'true'
);
