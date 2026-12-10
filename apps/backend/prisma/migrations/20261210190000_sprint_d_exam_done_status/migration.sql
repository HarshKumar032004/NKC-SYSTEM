-- Upgrade Sprint D: Automatic DONE Status for Past-Date Scheduled Exams
-- & Explicit Audit Action for Bulk CSV Exam Marks Upload

ALTER TYPE "ExamStatus" ADD VALUE IF NOT EXISTS 'DONE';
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'EXAM_MARKS_CSV_UPLOADED';
