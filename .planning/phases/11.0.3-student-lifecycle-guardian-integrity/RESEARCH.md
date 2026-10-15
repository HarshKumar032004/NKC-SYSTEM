# Phase 11.0.3 Research: Student Lifecycle Integrity, Dedicated Endpoints & Guardian Upserts (REVISED)

**Phase**: `11.0.3`  
**Milestone**: `v5.0 (Security, Student Lifecycle Integrity & Multi-Branch Correctness)`  
**Directives Addressed**: `BUG-006`  
**Requirements Addressed**: `STU-01`, `STU-02`, `STU-03`, `STU-04`, `STU-05`  
**Research Date**: 2026-10-15  

---

## 1. Domain Context & Architectural Problem

The student lifecycle is the central domain entity in NKC IMS, governing admissions, batch allocation, attendance, fee generation, exams, and document verification. Prior to Phase 11.0.3, the system suffered from several key structural deficiencies identified under **`BUG-006`**:
1. **Silent Parameter Dropping**: `StudentsService.update` previously stripped `guardians`, `enrollments`, and `batchId` from incoming DTOs. Clients attempting to change batches or update guardians were silently ignored or faced partial mutations.
2. **Missing Lifecycle Endpoints**: There were no dedicated endpoints for batch transfers or student status transitions (`ENROLLED`, `SUSPENDED`, `ALUMNI`, `WITHDRAWN`).
3. **Database Constraint Collisions (`@@unique([studentId, batchId])`)**: The `Enrollment` model enforces a composite unique constraint on `(student_id, batch_id)`. If a student transfers out of a batch and later transfers back into that same batch, a naive `enrollment.create` crashes with a PostgreSQL duplicate key error (`23505`).
4. **Timestamp & History Destruction on Re-enrollment**: Overwriting `enrolledAt: new Date()` on existing enrollment rows during re-entry erases the student's initial enrollment timestamp.
5. **Cross-Branch Batch Vulnerability**: A batch transfer must never assign a student to a batch belonging to a different branch.
6. **Financial & Ledger Integrity (`STU-03`)**: Changing a student's status to `SUSPENDED` or `WITHDRAWN` must never delete, cancel, or modify historical `FeeInvoice`, `FeeInstallment`, or `PaymentTransaction` records.
7. **Fee Reminder Queue & In-Flight Retry Races**: Pending automated fee reminder jobs queued in BullMQ must be safely cancelled so parents do not receive debt collection SMS/WhatsApp notifications for inactive students. Furthermore, queue errors must not abort committed database transactions, and processors must verify student status immediately before message dispatch.
8. **Destructive Guardian Overwrites**: Naive guardian updates that delete and recreate guardian rows destroy primary keys, breaking foreign-key references in notification audit logs and historical communications.

---

## 2. Technical Findings & Deep Policy Analysis

### A. Enrollment Constraint & History Policy (`STU-01`)
- **Schema Reality**:
  ```prisma
  model Enrollment {
    id         String           @id @default(uuid()) @db.Uuid
    studentId  String           @map("student_id") @db.Uuid
    batchId    String           @map("batch_id") @db.Uuid
    enrolledAt DateTime         @default(now()) @map("enrolled_at") @db.Timestamptz
    status     EnrollmentStatus @default(ACTIVE)
    deletedAt  DateTime?        @map("deleted_at") @db.Timestamptz

    student Student @relation(fields: [studentId], references: [id])
    batch   Batch   @relation(fields: [batchId], references: [id])

    @@unique([studentId, batchId])
    @@index([batchId, status])
    @@map("enrollments")
  }
  ```
- **Constraint Impact**: `@@unique([studentId, batchId])` spans all records regardless of `status` or `deletedAt`. PostgreSQL does not permit multiple enrollment records for the same `(studentId, batchId)` pair.
- **Unresolved Schema Limitation**: The Prisma schema lacks a separate `enrollment_history` or `batch_transfers` table. Therefore, status transitions for a batch must be tracked on the existing record or preserved in audit logs.
- **Explicit History & Timestamp Policy**:
  1. **New Batch Transfer**: If no row exists for `(studentId, targetBatchId)`, insert a new row with `status: 'ACTIVE'`, `enrolledAt: new Date()`, `deletedAt: null`.
  2. **Re-Enrollment in Prior Batch (`TRANSFERRED` or `DROPPED`)**:
     - **DO NOT overwrite `enrolledAt`**. The original `enrolledAt` timestamp must be strictly preserved to maintain when the student first entered the batch.
     - Set `status: 'ACTIVE'` and clear `deletedAt: null`.
     - Log the re-admission event with the new transfer date, original `enrolledAt`, previous status, and actor into the append-only `AuditLog` (`entity: 'Student'`).
  3. **Completed Batch Re-entry Guard**: If the student's enrollment record in the target batch is already `COMPLETED`, reject with `400 Bad Request ('Student has already completed this batch. Re-enrollment into a completed batch is not allowed.')`.
  4. **Active Batch Transfer Guard**: If the target batch is already `ACTIVE` for this student, reject with `400 Bad Request ('Student is already actively enrolled in this batch.')`.
  5. **Previous Enrollment Deactivation**: The student's current `ACTIVE` enrollment record is transitioned to `status: 'TRANSFERRED'`.

### B. Safe Re-Admission & Reinstatement Policy (`STU-02`)
- **State Transition Matrix**:
  | Current Status | Target Status | Policy & Enrollment Action |
  |---|---|---|
  | `ENROLLED` | `SUSPENDED` | Allowed. Active enrollments remain untouched (student is temporarily suspended). Pending fee reminders cancelled. |
  | `ENROLLED` | `ALUMNI` | Allowed. Active enrollments cascade to `status: 'COMPLETED'`. |
  | `ENROLLED` | `WITHDRAWN` | Allowed. Active enrollments cascade to `status: 'DROPPED'`. Pending fee reminders cancelled. |
  | `SUSPENDED` | `ENROLLED` | Allowed (Reinstatement). Enrollments remain intact. No historical enrollments altered. |
  | `SUSPENDED` | `WITHDRAWN` | Allowed. Active enrollments cascade to `status: 'DROPPED'`. Fee reminders cancelled. |
  | `ALUMNI` | `ENROLLED` | Allowed (Re-enrollment for new course). **Historical `COMPLETED` enrollments are strictly preserved and NEVER silently reactivated.** Student begins with zero active enrollments until explicitly allocated via `POST /students/:id/transfer-batch`. |
  | `WITHDRAWN` | `ENROLLED` | Allowed (Re-admission). **Historical `DROPPED` enrollments are strictly preserved and NEVER silently reactivated.** Student begins with zero active enrollments until explicitly allocated via `POST /students/:id/transfer-batch`. |
  | Any | Same status | Rejected with `400 Bad Request ('Student is already in ${status} status.')`. |

### C. Fee-Reminder Cancellation, Retry Races & Queue Resilience (`STU-03`)
- **Queue Disconnection Safety**:
  - The status change in PostgreSQL is committed **before** queue cancellation is attempted.
  - Queue operations (`feeRemindersQueue.getJobs(['delayed', 'waiting'])` and `job.remove()`) are executed inside a standalone `try/catch` block.
  - If Redis is down, unreachable, or throws an error, the error is logged as a warning, and the status transition remains **committed**. A queue blip must never undo or fail a valid student lifecycle update.
- **Worker-Side Execution Guard (In-Flight & Retry Race Defense)**:
  - Even if a job is in-flight during the status transition, or queued in backoff retry, `FeeRemindersProcessor.process(job)` executes:
    ```typescript
    const student = await this.prisma.student.findUnique({
      where: { id: studentId },
      select: { id: true, firstName: true, status: true, deletedAt: true, guardians: true }
    });

    if (!student || student.deletedAt !== null) {
      this.logger.warn(`Student ${studentId} not found or soft-deleted. Skipping fee reminder job ${job.id}`);
      return { skipped: true, reason: 'STUDENT_NOT_FOUND' };
    }

    if (student.status !== 'ENROLLED') {
      this.logger.log(`Skipping fee reminder for student ${studentId} with status ${student.status} (job ${job.id})`);
      return { skipped: true, reason: 'STUDENT_NOT_ENROLLED', status: student.status };
    }
    ```
  - Checking `student.status !== 'ENROLLED'` right before iterating over guardians guarantees that no SMS/WhatsApp message is dispatched to parents of suspended, withdrawn, or alumni students.

### D. Guardian Collection Validation & Primary Key Preservation (`STU-04`)
- **Schema Reality**:
  ```prisma
  model Guardian {
    id           String   @id @default(uuid()) @db.Uuid
    studentId    String   @map("student_id") @db.Uuid
    name         String   @db.VarChar(150)
    relationship String   @db.VarChar(50)
    phone        String   @db.VarChar(20)
    email        String?  @db.VarChar(255)
    occupation   String?  @db.VarChar(100)
    isPrimary    Boolean  @default(false) @map("is_primary")
    createdAt    DateTime @default(now()) @map("created_at") @db.Timestamptz

    student Student @relation(fields: [studentId], references: [id], onDelete: Cascade)
    @@index([studentId])
  }
  ```
- **Validation & Atomic Mutation Flow**:
  1. Fetch existing guardians: `const existing = await tx.guardian.findMany({ where: { studentId: id } })`.
  2. **Foreign ID Rejection**: Any guardian in `dto.guardians` with an `id` that does NOT exist in `existing` causes immediate `BadRequestException('Guardian with ID ${g.id} does not belong to this student.')`.
  3. **Collection Integrity**:
     - Final collection cannot be empty (`dto.guardians.length >= 1`).
     - Exactly one guardian must have `isPrimary: true`. If multiple are primary, throw `BadRequestException`. If none is primary, default the first guardian to primary.
  4. **Preservation of UUIDs**:
     - Existing guardians matching incoming IDs are updated in-place via `tx.guardian.update` (preserving primary key UUIDs and creation timestamps).
     - New guardians (no `id`) are created via `tx.guardian.create`.
     - Omitted guardians are removed via `tx.guardian.deleteMany({ where: { id: { in: toDeleteIds }, studentId: id } })`.

### E. Financial Immutability Invariant (`STU-03`)
- Under **NO circumstances** are `FeeInvoice`, `FeeInstallment`, or `PaymentTransaction` records deleted, marked inactive, or zeroed out during batch transfer, suspension, or withdrawal.
- Historical financial liabilities remain preserved on the student ledger.

### F. Multi-Tenancy & Authorization (Phase 11.0.2 Compatibility)
- `POST /students/:id/transfer-batch` and `PATCH /students/:id/status` require:
  - `@UseGuards(JwtAuthGuard, PoliciesGuard)`
  - `@CheckPolicies((ability) => ability.can(Action.Update, 'Student'))`
  - `@ActiveBranch() branchId: string` (enforcing active branch for `SUPER_ADMIN` and locking non-superadmin to `user.branchId`).
  - Database queries explicitly filter by `branchId` for defense-in-depth alongside `tenantAls` RLS.
  - Cross-branch target batches are strictly rejected with `400 Bad Request`.

---

## 3. Risks & Mitigations Matrix

| Risk | Cause | Mitigation |
|---|---|---|
| PostgreSQL Unique Key Violation (`23505`) on batch transfer | Re-enrolling in previously attended batch | Inspect existing `(studentId, batchId)` record: update status to `ACTIVE` and clear `deletedAt`, without inserting duplicate row. |
| Loss of initial enrollment date | Overwriting `enrolledAt` on re-enrollment | Preserve existing `enrolledAt` timestamp; log the transfer event and date in append-only `AuditLog`. |
| Re-activating a completed batch | Student transfers into batch they completed | Throw `BadRequestException` if target batch enrollment is `COMPLETED`. |
| Silent reactivation of old enrollments on re-admission | Student status set from `WITHDRAWN` to `ENROLLED` | Status transition does NOT touch enrollments; student has no active batch until explicitly assigned. |
| In-flight fee reminder sent to suspended student | Reminder job executing during status change | `FeeRemindersProcessor` checks `student.status !== 'ENROLLED'` immediately before dispatch and skips. |
| Status transition fails because Redis is unreachable | Queue cancellation error unhandled | Wrap queue cancellation in `try/catch`; log warning without rolling back DB transaction. |
| Foreign guardian ID injection | User submits another student's guardian ID | Verify all incoming IDs against `studentId`'s existing guardians; reject foreign IDs with `400 Bad Request`. |
| Missing primary guardian | Form submits without primary guardian | Auto-default first guardian to `isPrimary: true` if none selected; reject if multiple are marked primary. |
| Cross-branch batch transfer | SuperAdmin or staff selects batch from Branch B | Query `targetBatch.branchId` and assert `targetBatch.branchId === branchId`; reject with `400 Bad Request`. |
