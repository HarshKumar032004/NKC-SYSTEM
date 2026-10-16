# Phase 12.0.2 Research: Attendance Workflow Integrity & Absent Alert Coupling

**Phase**: `12.0.2`  
**Milestone**: `v6.0 (Production Completeness & Business Workflow Integrity)`  
**Requirements**: `ATT-01`, `ATT-02`, `ATT-03`  
**Status**: Completed  
**Date**: 2026-10-16  

---

## 1. Deep Domain & Codebase Analysis

### A. Attendance Bulk Marking & Absent Detection (`ATT-01`)
- **Current Implementation**:
  - `apps/backend/src/modules/attendance/attendance.service.ts` provides `markBulkAttendance(branchId, payload, user)`.
  - It validates RBAC and IST marking time windows for teachers, executes rapid upserts in a single `this.prisma.$transaction(...)`, updates Redis rollup cache (`attendance_rollup:${branchId}:${batchId}:${date}`), and broadcasts via `this.gateway.emitAttendanceUpdate(...)`.
  - **Defect/Gap**: It completely lacks any integration with the BullMQ `attendance-alerts` queue (`STUB-005` in `docs/known-issues.md`). Students marked with `status: 'ABSENT'` generate no background alert jobs.
- **Architectural Requirements**:
  1. **Post-Commit Enqueueing**: Alert job enqueuing must occur strictly **after** `await this.prisma.$transaction(...)` resolves successfully. If the database transaction rolls back, no jobs may be enqueued.
  2. **Branch-Scoped Payload**:
     ```typescript
     interface AttendanceAlertJobData {
       branchId: string;
       studentId: string;
       batchId: string;
       date: string; // ISO format 'YYYY-MM-DD'
     }
     ```
  3. **Deterministic Job ID for Queue Deduplication**:
     `jobId: attendance-alert:${branchId}:${record.studentId}:${date}`.
     BullMQ natively rejects duplicate jobs sharing the same `jobId` if a job is already waiting or active.
  4. **Transient Queue Failure Resilience**:
     If Redis or BullMQ encounters a connection blip during `queue.add()`, the attendance service must catch and log the error (`this.logger.warn(...)`) rather than failing the completed attendance submission.
  5. **Module Injection**:
     In `apps/backend/src/modules/attendance/attendance.module.ts`, register `BullModule.registerQueue({ name: 'attendance-alerts', defaultJobOptions: DEFAULT_BULLMQ_JOB_OPTIONS })`. In `AttendanceService`, inject `@Optional() @InjectQueue('attendance-alerts') private readonly attendanceAlertsQueue?: Queue`.

---

### B. Guardian Resolution, Phone Verification & Deduplication (`ATT-02`)
- **Prisma Guardian Model**:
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
  }
  ```
- **Current Flaws in `AttendanceAlertsProcessor`**:
  - Line 23 uses `prisma.student.findUnique({ where: { id: studentId } })` without checking `branchId` or `deletedAt: null`. Soft-deleted students or mismatched branch records would be erroneously processed.
  - Lacks enrollment status validation (`student.status === 'ENROLLED'`). Students who are `WITHDRAWN`, `SUSPENDED`, or `ALUMNI` must not receive absence alerts.
  - Lacks phone validation and recipient deduplication. If multiple guardians (e.g., Mother and Father) share the same mobile number, duplicate messages are sent.
- **Remediation**:
  1. Query student using scoped `findFirst`:
     ```typescript
     const student = await this.prisma.student.findFirst({
       where: { id: studentId, branchId, deletedAt: null },
       include: {
         guardians: {
           orderBy: [{ isPrimary: 'desc' }, { createdAt: 'asc' }],
         },
       },
     });
     ```
  2. Guard against missing, soft-deleted, or inactive students:
     - If `!student`, return `{ skipped: true, reason: 'STUDENT_NOT_FOUND' }`.
     - If `student.status && student.status !== 'ENROLLED'`, return `{ skipped: true, reason: 'STUDENT_NOT_ENROLLED' }`.
     - If `!student.guardians.length`, return `{ skipped: true, reason: 'NO_GUARDIANS' }`.
  3. Phone Validation & Phone-Based Deduplication:
     - Normalize phone string (trim, remove spaces/dashes, verify minimum 10 digits).
     - Iterate through guardians ordered by `isPrimary: desc`. Track seen normalized phone numbers in a `Set<string>`.
     - If multiple guardians share the same phone number, only the primary guardian receives the dispatch.
  4. Multi-Session Absence Deduplication on the Same Date:
     - Check if a notification already exists for this `branchId`, `recipientId: guardian.id`, and `metadata.date === date`.
     - If an existing notification for this absence date is already `DELIVERED` (or `SIMULATED`), skip external dispatch:
       `this.logger.log('Guardian already notified for absence on date. Skipping duplicate dispatch.')`.

---

### C. Hardened Delivery Statuses & Zero-Migration Simulation Architecture (`ATT-03`)
- **Database Schema Constraints**:
  - In PostgreSQL `nkc_test` and `schema.prisma`:
    ```prisma
    enum NotificationStatus {
      QUEUED
      SENT
      DELIVERED
      FAILED
    }
    ```
  - `SIMULATED` is **not** an enum value in `NotificationStatus`. Attempting to write `status: 'SIMULATED'` directly into the PostgreSQL enum column will trigger a database constraint violation error.
  - In accordance with non-negotiable architectural safety rules and confirmed user preference, **zero schema migrations** will be performed.
- **Truthful Status Representation**:
  1. **Actual Provider Delivery**:
     - `notification.status = 'DELIVERED'`
     - `metadata.deliveryStatus = 'DELIVERED'`
     - `metadata.isSimulated = false`
  2. **Mock / Simulated Adapter Dispatch**:
     - `notification.status = 'SENT'`
     - `metadata.deliveryStatus = 'SIMULATED'`
     - `metadata.isSimulated = true`
     - Never claims `DELIVERED` when dispatch was simulated.
  3. **Provider Failure / Timeout**:
     - `notification.status = 'FAILED'`
     - `metadata.deliveryStatus = 'FAILED'`
     - `metadata.error = providerError`
     - Processor increments `failedCount` and throws an error at the end of the batch, triggering BullMQ exponential backoff retries (3 attempts).
  4. **Retry Safety**:
     - On retry attempts (`attemptsMade > 1`), check existing notification records. If already marked `DELIVERED` (or `SIMULATED`), skip external API calls to prevent duplicate messaging.

---

## 2. Affected Files & Deliverables

1. `apps/backend/src/modules/attendance/attendance.module.ts`:
   - Import `BullModule.registerQueue({ name: 'attendance-alerts', defaultJobOptions: DEFAULT_BULLMQ_JOB_OPTIONS })`.
2. `apps/backend/src/modules/attendance/attendance.service.ts`:
   - Inject `@Optional() @InjectQueue('attendance-alerts')`.
   - In `markBulkAttendance()`, extract records with `record.status === AttendanceStatus.ABSENT` after transaction commit.
   - Enqueue deterministic BullMQ jobs with `jobId: attendance-alert:${branchId}:${studentId}:${date}`.
3. `apps/backend/src/modules/notifications/processors/attendance-alerts.processor.ts`:
   - Refactor student query to `findFirst({ where: { id: studentId, branchId, deletedAt: null } })`.
   - Enforce active enrollment guard (`status === 'ENROLLED'`).
   - Implement phone normalization and recipient deduplication.
   - Implement multi-session absence deduplication by `metadata.date`.
   - Record truthful delivery statuses (`DELIVERED`, `FAILED`, and `metadata.deliveryStatus = 'SIMULATED'`).
   - Prevent duplicate dispatch on BullMQ retries.
4. `apps/backend/src/modules/attendance/attendance.service.spec.ts`:
   - **NEW**: Unit tests verifying `markBulkAttendance` enqueues absent alerts post-commit, ignores present/late/excused records, and gracefully handles queue errors.
5. `apps/backend/src/modules/notifications/processors/attendance-alerts.processor.spec.ts`:
   - **NEW**: Unit tests verifying `AttendanceAlertsProcessor` across successful live dispatch, simulated mock dispatch, provider failure retry, soft-deleted student skipping, guardian phone deduplication, and multi-session absence deduplication.
6. `apps/backend/package.json`:
   - Register new spec files in backend `test` script.
7. `docs/docs.md`:
   - Document attendance alert queue coupling, job format, guardian resolution, and deduplication behavior.
8. `docs/known-issues.md`:
   - Mark `STUB-005` (`attendance-alerts` BullMQ processor trigger) as `FIXED`.
