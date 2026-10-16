# Phase 12.0.2 Research: Attendance Workflow Integrity & Absent Alert Coupling

**Phase**: `12.0.2`  
**Milestone**: `v6.0 (Production Completeness & Business Workflow Integrity)`  
**Requirements**: `ATT-01`, `ATT-02`, `ATT-03`  
**Status**: Revised (Addressing Deduplication, Per-Recipient Retry Safety & Queue Recovery)  
**Date**: 2026-10-16  

---

## 1. Deep Domain & Codebase Analysis

### A. Attendance Bulk Marking, Absent Detection & Queue Failure Recovery (`ATT-01`)
- **Current Implementation**:
  - `apps/backend/src/modules/attendance/attendance.service.ts` provides `markBulkAttendance(branchId, payload, user)`.
  - It validates RBAC and IST marking time windows for teachers, executes rapid upserts in a single `this.prisma.$transaction(...)`, updates Redis rollup cache (`attendance_rollup:${branchId}:${batchId}:${date}`), and broadcasts via `this.gateway.emitAttendanceUpdate(...)`.
  - **Defect/Gap**: It completely lacks any integration with the BullMQ `attendance-alerts` queue (`STUB-005` in `docs/known-issues.md`). Students marked with `status: 'ABSENT'` generate no background alert jobs.
- **Architectural Requirements & Invariants**:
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
     BullMQ natively rejects duplicate jobs sharing the same `jobId` if a job is already waiting or active in the queue.
  4. **Transient Queue Failure Resilience**:
     If Redis or BullMQ encounters a connection blip or downtime during `queue.add()`, `AttendanceService` must catch and log the error (`this.logger.error(...)`) rather than failing or rolling back the already-committed attendance submission.
  5. **Queue Failure Recovery & Durable Natural Outbox (Zero Schema Changes)**:
     - *Problem*: If Redis is down during attendance submission, jobs are not added to BullMQ. If left unhandled, alerts would be silently lost.
     - *Existing Infrastructure Inspection*:
       - `apps/backend/prisma/schema.prisma` already defines `AttendanceRecord` (indexed on `[branchId, date]`), storing `studentId`, `batchId`, `branchId`, `date`, and `status` (`ABSENT`, `PRESENT`, `LATE`, `EXCUSED`).
       - `Notification` already records all alerts with `recipientId`, `branchId`, `status`, and JSONB `metadata` (`{ date, studentId, jobId, deliveryStatus }`).
       - Therefore, PostgreSQL's `AttendanceRecord` already serves as a **durable, committed natural outbox** of student absence state.
     - *Reconciliation Engine (`AttendanceService.reconcileAbsentAlerts`)*:
       - Queries `AttendanceRecord` where `status: 'ABSENT'` on date `D` for `branchId`.
       - Anti-joins against `Notification`: checks whether any guardian has received a `DELIVERED` or `SIMULATED` notification for that date, or has an active `QUEUED` job.
       - If no delivery or active job exists, re-enqueues `send-absent-alert` to `attendanceAlertsQueue` using the deterministic `jobId`.
       - Exposes reconciliation both for scheduled execution (e.g., cron running at 15:00 and 18:00 IST daily) and on-demand administrator trigger.
     - *Why Schema Changes Are Unnecessary*:
       - Creating a separate `AttendanceOutbox` table would require a Prisma schema migration, dual-write overhead, and table cleanup logic.
       - `AttendanceRecord` + `Notification` already capture 100% of the required domain state with existing indexes. Reusing them provides full crash resilience with zero schema migration risk.
     - *Documented Limitation & Trade-Off*:
       - If a student is initially marked `ABSENT` during a Redis outage, and a teacher subsequently corrects the record to `PRESENT` before reconciliation runs, reconciliation observes the updated status `PRESENT` and correctly suppresses the alert. This is intentional and desirable domain behavior.
  6. **Module Injection**:
     In `apps/backend/src/modules/attendance/attendance.module.ts`, register `BullModule.registerQueue({ name: 'attendance-alerts', defaultJobOptions: DEFAULT_BULLMQ_JOB_OPTIONS })`. In `AttendanceService`, inject `@Optional() @InjectQueue('attendance-alerts') private readonly attendanceAlertsQueue?: Queue`.

---

### B. Guardian Resolution, Phone Verification & Deduplication Correctness (`ATT-02`)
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
- **Remediation & Scoping**:
  1. Scoped `findFirst` query:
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
  3. Phone Normalization & Deduplication:
     - Normalize phone string (trim, remove non-numeric characters except leading `+`, verify minimum 10 digits).
     - Filter guardians ordered by `isPrimary: desc`. Track seen normalized phone numbers in a `Set<string>`.
     - If multiple guardians share the same phone number (e.g., parents sharing home landline or identical mobile), only the primary guardian receives the message.
  4. **Deduplication Correctness — Precise Status Semantics**:
     - *The Problem*: If deduplication naively checks for any existing notification or treats non-terminal statuses as "sent", a prior `FAILED` or still-`QUEUED` record will erroneously suppress retries.
     - *Precise Status Policy*:
       - **Successful Deduplication (Suppress External Dispatch)**:
         1. `status === 'DELIVERED'` (confirmed delivery from provider in live mode).
         2. `status === 'SENT'` AND `metadata.deliveryStatus === 'SIMULATED'` (successful mock/simulated delivery under zero-migration simulation architecture).
       - **Retriable / Non-Suppressive Statuses (Must Proceed to Dispatch)**:
         1. `status === 'FAILED'` (previous delivery attempt failed; guardian has NOT received the message).
         2. `status === 'QUEUED'` (notification record created or pending, but delivery has not completed).
         3. `status === 'SENT'` with `metadata.deliveryStatus !== 'SIMULATED'` (unconfirmed or non-terminal state).
     - *Deduplication Query*:
       ```typescript
       const successfulDelivery = await this.prisma.notification.findFirst({
         where: {
           branchId,
           recipientId: guardian.id,
           metadata: {
             path: ['date'],
             equals: date,
           },
           OR: [
             { status: 'DELIVERED' },
             {
               AND: [
                 { status: 'SENT' },
                 { metadata: { path: ['deliveryStatus'], equals: 'SIMULATED' } },
               ],
             },
           ],
         },
       });
       ```
       If `successfulDelivery` is found, skip external dispatch for this recipient. If `null`, proceed with delivery attempt even if a `FAILED` or `QUEUED` record exists.

---

### C. Per-Recipient Retry Safety & Truthful Status Recording (`ATT-03`)
- **Per-Recipient Retry Safety Mechanics**:
  - A student may have multiple guardians with distinct phone numbers (e.g., Father and Mother).
  - In `AttendanceAlertsProcessor`, each guardian is evaluated independently inside the dispatch loop:
    1. Check if `successfulDelivery` exists for `guardian.id` on `date`.
    2. If YES: Skip guardian (0 provider calls).
    3. If NO: Attempt external dispatch via `whatsappProvider.send()`.
    4. Save delivery result (`DELIVERED`, `SENT`+`SIMULATED`, or `FAILED`).
  - **Partial Delivery Handling**:
    - If Guardian 1 succeeds (`DELIVERED`) and Guardian 2 fails (`FAILED`), the processor logs the failure, increments `failedCount`, and throws an error at the end of the batch.
    - BullMQ catches the exception and schedules Attempt 2 according to exponential backoff.
    - On Attempt 2:
      - Guardian 1 has a `DELIVERED` notification in the database -> cleanly skipped! Zero duplicate messages sent.
      - Guardian 2 has only a `FAILED` notification in the database -> retried!
      - If Guardian 2 succeeds on Attempt 2, its notification is updated to `DELIVERED`, `failedCount === 0`, and the job completes successfully.
    - **Decoupled from `attemptsMade`**: The retry evaluation is derived directly from the per-recipient database state for `(branchId, recipientId, date)`, not solely from `job.attemptsMade`. This ensures resilience across worker restarts, process crashes, and manual re-enqueues.
- **Database Schema Constraints & Truthful Statuses**:
  - PostgreSQL enum `NotificationStatus` is strictly `{ QUEUED, SENT, DELIVERED, FAILED }`.
  - Zero schema migrations will be executed.
  - **Status Mapping**:
    1. **Live Delivery**: `status: 'DELIVERED'`, `metadata: { deliveryStatus: 'DELIVERED', isSimulated: false, date, studentId, jobId, attemptsMade }`.
    2. **Mock / Simulated Adapter Dispatch**: `status: 'SENT'`, `metadata: { deliveryStatus: 'SIMULATED', isSimulated: true, date, studentId, jobId, attemptsMade }`. Never claims `DELIVERED`.
    3. **Provider Failure / Timeout**: `status: 'FAILED'`, `metadata: { deliveryStatus: 'FAILED', error: providerError, date, studentId, jobId, attemptsMade }`.
- **Audit Updating vs Insertion**:
  - When a retry succeeds, query for any existing notification for `(branchId, recipientId, date)`:
    - If an existing record is in `FAILED` or `QUEUED` state, update it in-place to `DELIVERED` (or `SENT`+`SIMULATED`), updating `metadata.attemptsMade`, `metadata.lastAttemptAt`, and clearing/recording errors.
    - If no record exists, create a new `Notification` record.

---

## 2. Affected Files & Deliverables

1. `apps/backend/src/modules/attendance/attendance.module.ts`:
   - Import `BullModule.registerQueue({ name: 'attendance-alerts', defaultJobOptions: DEFAULT_BULLMQ_JOB_OPTIONS })`.
2. `apps/backend/src/modules/attendance/attendance.service.ts`:
   - Inject `@Optional() @InjectQueue('attendance-alerts')`.
   - In `markBulkAttendance()`, extract records with `record.status === AttendanceStatus.ABSENT` post-transaction commit.
   - Enqueue deterministic BullMQ jobs with `jobId: attendance-alert:${branchId}:${studentId}:${date}`.
   - Catch queue errors gracefully, log structured `[ATTENDANCE_ALERT_ENQUEUE_FAILED]` warning, and return enqueue metrics.
   - Implement `reconcileAbsentAlerts(branchId, date)` natural outbox reconciliation engine.
3. `apps/backend/src/modules/notifications/processors/attendance-alerts.processor.ts`:
   - Refactor student query to scoped `findFirst({ where: { id: studentId, branchId, deletedAt: null } })`.
   - Add active enrollment guard (`status === 'ENROLLED'`).
   - Implement phone normalization and recipient deduplication.
   - Implement recipient-aware date deduplication distinguishing terminal success (`DELIVERED`, `SIMULATED`) from retriable states (`FAILED`, `QUEUED`).
   - Record truthful delivery statuses (`DELIVERED`, `FAILED`, and `metadata.deliveryStatus = 'SIMULATED'`).
   - Implement per-recipient retry safety: skip already-delivered recipients, retry failed recipients.
4. `apps/backend/src/modules/attendance/attendance.service.spec.ts`:
   - **NEW**: Unit tests verifying:
     1. Post-commit alert enqueuing for absent records.
     2. Ignoring present, late, and excused records.
     3. Deterministic `jobId` formatting.
     4. Enqueue failure recovery: attendance commit succeeds even if queue throws.
     5. Reconciliation engine: detects missing alerts and re-enqueues them, skipping already delivered alerts.
5. `apps/backend/src/modules/notifications/processors/attendance-alerts.processor.spec.ts`:
   - **NEW**: Unit tests verifying:
     1. Live delivery (`DELIVERED`).
     2. Simulated mock dispatch (`status: 'SENT'`, `metadata.deliveryStatus = 'SIMULATED'`).
     3. Provider failure (`FAILED`) and BullMQ error throw.
     4. **failed-notification retry**: prior `FAILED` record does not suppress retry; status updates to `DELIVERED` upon success.
     5. **queued-notification handling**: prior `QUEUED` record does not suppress dispatch attempt.
     6. **already-delivered recipient skipping**: `DELIVERED` or `SIMULATED` record skips provider dispatch (0 provider calls).
     7. **partial delivery followed by retry**: G1 succeeds, G2 fails on Attempt 1; on Attempt 2, G1 is skipped and G2 is retried and succeeds.
     8. Guardian phone deduplication (primary prioritized).
     9. Multi-session date deduplication.
     10. Inactive and soft-deleted student guards.
6. `apps/backend/package.json`:
   - Register new spec files in backend `test` script.
7. `docs/docs.md`:
   - Document attendance alert queue coupling, job format, guardian resolution, deduplication status policy, and reconciliation engine.
8. `docs/known-issues.md`:
   - Mark `STUB-005` (`attendance-alerts` BullMQ processor trigger) as `FIXED`.
