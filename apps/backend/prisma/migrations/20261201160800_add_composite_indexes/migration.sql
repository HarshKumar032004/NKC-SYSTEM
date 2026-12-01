-- CreateIndex
CREATE INDEX "attendance_records_branch_id_batch_id_date_idx" ON "attendance_records"("branch_id", "batch_id", "date");

-- CreateIndex
CREATE INDEX "attendance_records_branch_id_date_status_idx" ON "attendance_records"("branch_id", "date", "status");

-- CreateIndex
CREATE INDEX "audit_logs_entity_entity_id_created_at_idx" ON "audit_logs"("entity", "entity_id", "created_at");

-- CreateIndex
CREATE INDEX "audit_logs_action_created_at_idx" ON "audit_logs"("action", "created_at");

-- CreateIndex
CREATE INDEX "enrollments_student_id_status_deleted_at_idx" ON "enrollments"("student_id", "status", "deleted_at");

-- CreateIndex
CREATE INDEX "enrollments_batch_id_status_deleted_at_idx" ON "enrollments"("batch_id", "status", "deleted_at");

-- CreateIndex
CREATE INDEX "exams_branch_id_status_exam_date_idx" ON "exams"("branch_id", "status", "exam_date");

-- CreateIndex
CREATE INDEX "fee_installments_student_id_due_date_idx" ON "fee_installments"("student_id", "due_date");

-- CreateIndex
CREATE INDEX "fee_installments_status_due_date_idx" ON "fee_installments"("status", "due_date");

-- CreateIndex
CREATE INDEX "fee_installments_fee_structure_id_idx" ON "fee_installments"("fee_structure_id");

-- CreateIndex
CREATE INDEX "fee_invoices_status_paid_date_idx" ON "fee_invoices"("status", "paid_date");

-- CreateIndex
CREATE INDEX "fee_invoices_status_amount_idx" ON "fee_invoices"("status", "amount");

-- CreateIndex
CREATE INDEX "leads_branch_id_created_at_idx" ON "leads"("branch_id", "created_at");

-- CreateIndex
CREATE INDEX "leads_branch_id_updated_at_idx" ON "leads"("branch_id", "updated_at");

-- CreateIndex
CREATE INDEX "leads_branch_id_status_updated_at_idx" ON "leads"("branch_id", "status", "updated_at");

-- CreateIndex
CREATE INDEX "notices_created_by_id_published_at_idx" ON "notices"("created_by_id", "published_at");

-- CreateIndex
CREATE INDEX "notifications_branch_id_recipient_id_created_at_idx" ON "notifications"("branch_id", "recipient_id", "created_at");

-- CreateIndex
CREATE INDEX "notifications_branch_id_created_at_idx" ON "notifications"("branch_id", "created_at");

-- CreateIndex
CREATE INDEX "payment_transactions_branch_id_status_created_at_idx" ON "payment_transactions"("branch_id", "status", "created_at");

-- CreateIndex
CREATE INDEX "students_branch_id_deleted_at_created_at_idx" ON "students"("branch_id", "deleted_at", "created_at");

-- CreateIndex
CREATE INDEX "students_branch_id_status_admission_date_idx" ON "students"("branch_id", "status", "admission_date");

-- CreateIndex
CREATE INDEX "timetable_sessions_branch_id_day_of_week_start_time_idx" ON "timetable_sessions"("branch_id", "day_of_week", "start_time");

-- CreateIndex
CREATE INDEX "timetable_sessions_branch_id_teacher_id_day_of_week_idx" ON "timetable_sessions"("branch_id", "teacher_id", "day_of_week");

-- CreateIndex
CREATE INDEX "timetable_sessions_branch_id_batch_id_day_of_week_idx" ON "timetable_sessions"("branch_id", "batch_id", "day_of_week");

-- CreateIndex
CREATE INDEX "timetable_sessions_branch_id_room_id_day_of_week_idx" ON "timetable_sessions"("branch_id", "room_id", "day_of_week");
