-- DropIndex
DROP INDEX "exam_results_student_id_subject_id_key";

-- CreateIndex
CREATE UNIQUE INDEX "exam_results_exam_id_student_id_subject_id_key" ON "exam_results"("exam_id", "student_id", "subject_id");
