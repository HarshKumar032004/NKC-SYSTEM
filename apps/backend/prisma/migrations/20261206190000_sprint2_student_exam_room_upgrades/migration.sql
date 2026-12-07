-- Sprint 2: Complete Student Personal/Address Profile, Exam Marks Absent/Decimal Support, Rich Rooms Metadata & Relations

-- 1. Create RoomType enum cleanly
DO $$
BEGIN
  CREATE TYPE "RoomType" AS ENUM (
    'CLASSROOM',
    'SCIENCE_LAB',
    'COMPUTER_LAB',
    'SEMINAR_HALL',
    'AUDITORIUM',
    'LIBRARY',
    'OFFICE',
    'OTHER'
  );
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

-- 2. Extend students table with additive nullable personal, address & emergency contact columns
ALTER TABLE "students"
  ADD COLUMN IF NOT EXISTS "category" VARCHAR(40),
  ADD COLUMN IF NOT EXISTS "nationality" VARCHAR(80),
  ADD COLUMN IF NOT EXISTS "city" VARCHAR(100),
  ADD COLUMN IF NOT EXISTS "state" VARCHAR(100),
  ADD COLUMN IF NOT EXISTS "pincode" VARCHAR(12),
  ADD COLUMN IF NOT EXISTS "emergency_contact_name" VARCHAR(150),
  ADD COLUMN IF NOT EXISTS "emergency_contact_phone" VARCHAR(20);

-- 3. Extend exam_results for fractional marks precision and absent flag
ALTER TABLE "exam_results"
  ALTER COLUMN "marks_obtained" TYPE DOUBLE PRECISION USING "marks_obtained"::DOUBLE PRECISION;

ALTER TABLE "exam_results"
  ADD COLUMN IF NOT EXISTS "is_absent" BOOLEAN NOT NULL DEFAULT false;

-- 4. Extend rooms with rich venue classification and facilities metadata
ALTER TABLE "rooms"
  ADD COLUMN IF NOT EXISTS "room_type" "RoomType" NOT NULL DEFAULT 'CLASSROOM',
  ADD COLUMN IF NOT EXISTS "floor" VARCHAR(50),
  ADD COLUMN IF NOT EXISTS "building" VARCHAR(100),
  ADD COLUMN IF NOT EXISTS "facilities" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  ADD COLUMN IF NOT EXISTS "description" TEXT,
  ADD COLUMN IF NOT EXISTS "is_active" BOOLEAN NOT NULL DEFAULT true;

CREATE INDEX IF NOT EXISTS "rooms_branch_id_room_type_idx" ON "rooms"("branch_id", "room_type");
CREATE INDEX IF NOT EXISTS "rooms_branch_id_is_active_idx" ON "rooms"("branch_id", "is_active");

-- 5. Optional room linkage on exams and maintenance_expenses
ALTER TABLE "exams"
  ADD COLUMN IF NOT EXISTS "room_id" UUID;

DO $$
BEGIN
  ALTER TABLE "exams"
    ADD CONSTRAINT "exams_room_id_fkey"
    FOREIGN KEY ("room_id") REFERENCES "rooms"("id")
    ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

CREATE INDEX IF NOT EXISTS "exams_branch_id_room_id_idx" ON "exams"("branch_id", "room_id");

ALTER TABLE "maintenance_expenses"
  ADD COLUMN IF NOT EXISTS "room_id" UUID;

DO $$
BEGIN
  ALTER TABLE "maintenance_expenses"
    ADD CONSTRAINT "maintenance_expenses_room_id_fkey"
    FOREIGN KEY ("room_id") REFERENCES "rooms"("id")
    ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

CREATE INDEX IF NOT EXISTS "maintenance_expenses_branch_id_room_id_idx" ON "maintenance_expenses"("branch_id", "room_id");

-- 6. Preserve nkc_app runtime grants across all tables and sequences
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'nkc_app') THEN
    GRANT USAGE ON SCHEMA public TO "nkc_app";
    GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO "nkc_app";
    GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO "nkc_app";
  END IF;
END $$;
