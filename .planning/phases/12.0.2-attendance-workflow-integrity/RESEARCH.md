# Phase 12.0.2 Research: Attendance Workflow Integrity & Absent Alert Coupling

**Phase**: `12.0.2`  
**Milestone**: `v6.0 (Production Completeness & Business Workflow Integrity)`  
**Requirements**: `ATT-01`, `ATT-02`, `ATT-03`  
**Status**: Final Safety Review (Observable Lease Loss, Non-Overlapping Heartbeat, Provider Idempotency Reality & Enqueue Error Resilience)  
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
       correlationId?: string;
     }
     ```
  3. **Deterministic Job ID for Queue Deduplication**:
     `jobId: attendance-alert:${branchId}:${record.studentId}:${date}`.
  4. **Transient Queue Failure Resilience**:
     If Redis or BullMQ encounters a connection blip or downtime during `queue.add()`, `AttendanceService` must catch and log the error (`[ATTENDANCE_ALERT_ENQUEUE_FAILED]`) rather than failing or rolling back the already-committed attendance submission.
  5. **Durable Natural Outbox Recovery (Zero Schema Changes)**:
     - *Existing Infrastructure Inspection*:
       - `apps/backend/prisma/schema.prisma` already defines `AttendanceRecord` (indexed on `[branchId, date]`), storing `studentId`, `batchId`, `branchId`, `date`, and `status` (`ABSENT`, `PRESENT`, `LATE`, `EXCUSED`).
       - `Notification` already records all alerts with `recipientId`, `branchId`, `status`, and JSONB `metadata` (`{ date, studentId, jobId, deliveryStatus }`).
       - Therefore, PostgreSQL's `AttendanceRecord` already serves as a **durable, committed natural outbox** of student absence state.
     - *Recipient-Aware Reconciliation Engine (`AttendanceService.reconcileAbsentAlerts`)*:
       - **Per-Recipient Coverage Evaluation**:
         For every absent, enrolled student on date $D$:
         1. Resolve student's guardians ordered by `isPrimary: desc`, `createdAt: asc`.
         2. Apply phone normalization and primary-phone deduplication (only the primary guardian is retained if multiple guardians share the same normalized phone number).
         3. For each eligible guardian, query `Notification` for this `branchId`, `guardian.id`, and `metadata.date === date`:
            - **COVERED**: Has `status: 'DELIVERED'`, `metadata.deliveryStatus === 'SIMULATED'`, or a verified active `QUEUED` job.
            - **UNCOVERED**: Has no record, only a `FAILED` record, or a stale `QUEUED` record without an active BullMQ job.
         4. **Coverage Invariant**: One guardian's successful delivery must **never** suppress alerts for another guardian whose delivery failed or never occurred.
            If **at least one eligible guardian is uncovered**, the student requires an alert job.
            If all eligible guardians are covered, the student is skipped.
       - **Per-Student Enqueue Error Resilience**:
         When enqueuing jobs for uncovered students, wrap each student's `queue.add` operation in a `try ... catch` block. If enqueuing fails for one student, log `[ReconciliationEnqueueError]`, increment `errors++`, and continue to the next student. A single student enqueue failure must never abort the reconciliation of remaining absent students!

  6. **Reconciling the QUEUED Status Policy (Active In-Flight vs. Stale Orphaned Record)**:
     - When a guardian on date $D$ has a `Notification` with `status: 'QUEUED'`:
       1. Reconciliation queries BullMQ for the backing job: `const existingJob = await this.attendanceAlertsQueue.getJob(jobId);`
       2. **Genuinely Active Job**:
          If `existingJob` exists and `await existingJob.getState()` is `'active'`, `'waiting'`, or `'delayed'`:
          $\rightarrow$ The job is genuinely alive in the queue. The guardian is **COVERED / IN-FLIGHT**. Reconciliation does not interfere.
       3. **Stale / Orphaned QUEUED Record**:
          If `existingJob` is `null` OR its state is `'failed'` or `'completed'`:
          $\rightarrow$ The database `QUEUED` record is stale (the worker never completed it, or the job was lost). The guardian is **UNCOVERED**.
          Reconciliation treats the guardian as needing delivery, removes any stale BullMQ job entry, and re-enqueues the job!
       4. When the re-enqueued job executes in `AttendanceAlertsProcessor`, it queries for positive terminal delivery (`DELIVERED` or `SIMULATED`). Since the record is `QUEUED`, it proceeds to dispatch, and updates the stale record to `DELIVERED` (or `SENT`+`SIMULATED`).

  7. **BullMQ Deterministic Job-ID Lifecycle Management Across All States**:
     - BullMQ stores jobs in Redis sets and hashes keyed by `bull:attendance-alerts:<jobId>`.
     - **Lifecycle Analysis**:
       - `waiting` / `active` / `delayed`: The job is currently in queue or processing. `queue.add` with the same `jobId` will be ignored/dropped by BullMQ.
       - `failed`: In `DEFAULT_BULLMQ_JOB_OPTIONS`, failed jobs are retained for 7 days (`removeOnFail: { count: 5000, age: 604800 }`). A failed job retains its ID in Redis; calling `queue.add` with the same `jobId` will NOT re-run the job!
       - `completed`: Completed jobs are retained for 24 hours (`removeOnComplete: { count: 1000, age: 86400 }`). A completed job retains its ID in Redis; calling `queue.add` with the same `jobId` will be rejected by BullMQ!
     - **Safe Recovery Strategy**:
       Before enqueuing, check existing BullMQ job state:
       ```typescript
       const existingJob = await this.attendanceAlertsQueue.getJob(jobId);
       if (existingJob) {
         const state = await existingJob.getState();
         if (state === 'active' || state === 'waiting' || state === 'delayed') {
           // In-flight job; preserve without interference
           continue;
         }
         if (state === 'failed' || state === 'completed') {
           // Stale retained job prevents re-adding the deterministic ID.
           // Remove the stale entry so BullMQ allows re-enqueuing.
           await existingJob.remove();
         }
       }
       await this.attendanceAlertsQueue.add('send-absent-alert', jobData, {
         jobId,
         ...DEFAULT_BULLMQ_JOB_OPTIONS,
       });
       ```
     - **Zero Duplicate Risk**:
       When the recovered job executes in `AttendanceAlertsProcessor`, the processor checks PostgreSQL delivery records per recipient. Any guardian already marked `DELIVERED` or `SIMULATED` is skipped with 0 WhatsApp provider calls! Only uncovered guardians receive messages.

  8. **Hardened Redis Mutex Locking (Unique Token, Atomic Lua Release, Observable Lease Loss & Non-Overlapping Heartbeat)**:
     - *Flaws of Naive Locks*:
       1. Unconditional `DEL` risks deleting another process's newly acquired lock if the first process ran past its TTL.
       2. Simple `setInterval` can trigger overlapping asynchronous renewal requests if a Redis command experiences network latency.
       3. Heartbeat failures that only log warnings allow the worker to continue running after the lock has been lost, causing split-brain concurrent work.
     - *Hardened Architecture*:
       1. **Unique Acquisition Token**:
          Each lock acquisition generates a cryptographically random UUID (`randomUUID()`).
          Acquired via: `await this.redis.set(lockKey, lockToken, 'EX', 30, 'NX')`.
       2. **Safe Atomic Release via Lua Script**:
          Releases the lock *only* if the stored token matches caller's token:
          ```lua
          if redis.call("get", KEYS[1]) == ARGV[1] then
            return redis.call("del", KEYS[1])
          else
            return 0
          end
          ```
          Never unconditionally executes `DEL`. If the lock expired or was acquired by another process, the script returns 0 safely without deleting another process's lock.
       3. **Non-Overlapping Heartbeat with Observable Lease Loss**:
          - Heartbeat renewals are scheduled strictly sequentially using a recursive `setTimeout` loop (the next renewal is scheduled in the `finally` block of the current renewal). Overlapping asynchronous renewals are impossible.
          - If the renewal Lua script returns 0 (the lock expired or was taken by another process) OR if Redis throws a network error:
            The service sets an observable flag `leaseLost = true` and logs an error: `[ReconciliationLeaseLost] Lock lease lost. Aborting reconciliation to prevent split-brain work.`
            The heartbeat loop halts immediately.
       4. **Bounded-Batch Processing & Work Halting**:
          Absent records are processed in bounded batches (50 records per chunk). Before processing each chunk and before enqueuing each student, the service checks `if (leaseLost) break;`. If the lease was lost, all remaining work is halted immediately!
       5. **Safe Cleanup**:
          In `finally`: the heartbeat timer is cleared (`clearTimeout`), and if `!leaseLost`, atomic compare-and-delete is executed.

  9. **Operational Mechanisms, Registration & Input Validation**:
     - *Administrative Invocation (`POST /attendance/reconcile-alerts`)*:
       - Registered in `AttendanceController` with class-level `@UseGuards(JwtAuthGuard, PoliciesGuard)`.
       - Protected by `@CheckPolicies((ability) => ability.can(Action.Update, 'AttendanceRecord'))`.
       - Branch isolation enforced by `@ActiveBranch() branchId: string`:
         - SuperAdmin can target any branch via `x-branch-id`.
         - Non-SuperAdmin staff is strictly locked to their assigned `branchId` (cross-branch attempts rejected with 403 Forbidden).
         - Unauthenticated requests rejected with 401 Unauthorized.
       - **Strict Input Validation**:
         Uses a dedicated DTO with `class-validator` and service-level regex check:
         ```typescript
         export class ReconcileAlertsDto {
           @IsOptional()
           @IsDateString({}, { message: 'date must be a valid ISO-8601 date string (YYYY-MM-DD)' })
           @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'date must match format YYYY-MM-DD' })
           date?: string;
         }
         ```
         Rejects invalid date strings (e.g., `'not-a-date'`, `'2026-99-99'`) with `400 Bad Request`.
         If omitted, defaults to the current date in IST (`Asia/Kolkata`).
       - Returns `{ success: true, branchId, date, checked, enqueued, skipped, errors }`.
     - *Scheduled Invocation (`handleScheduledReconciliation`)*:
       - Module registration compatibility:
         `ScheduleModule.forRoot()` is registered in `ReportsModule`, which is loaded in `AppModule`. To ensure full explicit compatibility across modules, `ScheduleModule` is imported in `AttendanceModule`.
       - Configured with `@Cron('0 15,18 * * *', { timeZone: 'Asia/Kolkata' })` (runs at 3:00 PM and 6:00 PM IST daily).
       - Queries active branches (`status: 'ACTIVE'`) and iterates each branch independently. Each branch is reconciled in complete isolation.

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
  3. Phone Normalization & Primary-Phone Deduplication:
     - Normalize phone string (trim, remove non-numeric characters except leading `+`, verify minimum 10 digits).
     - Filter guardians ordered by `isPrimary: desc`. Track seen normalized phone numbers in a `Set<string>`.
     - If multiple guardians share the same phone number (e.g., parents sharing identical home/mobile numbers), only the primary guardian receives the message.
  4. **Deduplication Correctness — Precise Status Semantics**:
     - **Successful Deduplication (Suppress External Dispatch)**:
       1. `status === 'DELIVERED'` (confirmed delivery from provider in live mode).
       2. `status === 'SENT'` AND `metadata.deliveryStatus === 'SIMULATED'` (successful mock/simulated delivery under zero-migration simulation architecture).
     - **Retriable / Non-Suppressive Statuses (Must Proceed to Dispatch)**:
       1. `status === 'FAILED'` (previous delivery attempt failed; guardian has NOT received the message).
       2. `status === 'QUEUED'` (notification record created or pending, but delivery has not completed).
       3. `status === 'SENT'` with `metadata.deliveryStatus !== 'SIMULATED'` (unconfirmed or non-terminal state).
     - **Deduplication Query**:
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

### C. Provider Idempotency Reality, Per-Recipient Retry Safety & Status Truthfulness (`ATT-03`)
- **Inspection of WhatsApp Provider Adapter & API Behavior**:
  - `apps/backend/src/modules/notifications/providers/whatsapp.provider.ts`:
    The current implementation is an asynchronous placeholder provider (`send(payload: NotificationPayload): Promise<boolean>`).
    It accepts `{ to, title, body, metadata }`.
  - **The Idempotency Key Reality**:
    The downstream WhatsApp HTTP APIs (Meta Cloud API, Gupshup, Interakt) do **not** provide standard idempotency key headers that ensure transactional deduplication across HTTP dispatches. Passing `metadata: { correlationId: ... }` provides **correlation metadata only** for logging and tracing. It does **not** guarantee provider-side deduplication.
  - **The Distributed Crash Window & Residual Duplicate Risk**:
    - If a worker crashes or loses DB connectivity in the microsecond window *after* the external provider accepts the HTTP message (HTTP 200) but *before* `prisma.notification.update/create` commits to PostgreSQL:
      - The WhatsApp message was already accepted/delivered by the provider.
      - PostgreSQL has no recorded `DELIVERED` status.
      - Upon BullMQ retry or reconciliation, the system observes no `DELIVERED` record and re-attempts delivery.
    - **Documented Boundary**: The system provides **at-least-once delivery**. A crash in this specific window can result in duplicate messages to guardians.
  - **Status and Logging Truthfulness**:
    - If provider and DB write succeed, status is marked `DELIVERED` (or `SIMULATED`).
    - If provider returns false or throws, status is marked `FAILED` with the exact provider error.
    - Every retry increments `attemptsMade` and timestamps `lastAttemptAt`, preserving a truthful audit trail.
- **Per-Recipient Retry Safety Mechanics**:
  - A single student-level BullMQ job safely coordinates dispatch to all guardians of that student:
    - The worker iterates each eligible guardian independently.
    - For each guardian, checks `successfulDelivery` in PostgreSQL on `date`.
    - If already delivered or simulated: log skip and continue (0 provider calls).
    - If uncovered (`null`, `FAILED`, or stale `QUEUED`): attempt WhatsApp dispatch.
    - Save delivery result (`DELIVERED`, `SENT`+`SIMULATED`, or `FAILED`).
  - **Partial Delivery Handling**:
    - If Guardian 1 succeeds and Guardian 2 fails on Attempt 1:
      - Guardian 1 notification = `DELIVERED`.
      - Guardian 2 notification = `FAILED`.
      - Processor throws error -> BullMQ schedules Attempt 2.
    - On Attempt 2:
      - Guardian 1 has `DELIVERED` $\rightarrow$ cleanly skipped (0 provider calls; no duplicate message).
      - Guardian 2 has `FAILED` $\rightarrow$ retried.
      - Guardian 2 succeeds -> notification updated to `DELIVERED`.
      - Job completes with 0 errors.
    - **Decoupled from `attemptsMade`**: The evaluation relies on the per-recipient database state for `(branchId, recipientId, date)`, not solely from `job.attemptsMade`.
- **Database Schema Constraints & Truthful Statuses**:
  - PostgreSQL enum `NotificationStatus` is strictly `{ QUEUED, SENT, DELIVERED, FAILED }`.
  - Zero schema migrations will be executed.
  - **Status Mapping**:
    1. **Live Delivery**: `status: 'DELIVERED'`, `metadata: { deliveryStatus: 'DELIVERED', isSimulated: false, date, studentId, jobId, attemptsMade, correlationId }`.
    2. **Mock / Simulated Adapter Dispatch**: `status: 'SENT'`, `metadata: { deliveryStatus: 'SIMULATED', isSimulated: true, date, studentId, jobId, attemptsMade, correlationId }`. Never claims `DELIVERED`.
    3. **Provider Failure / Timeout**: `status: 'FAILED'`, `metadata: { deliveryStatus: 'FAILED', error: providerError, date, studentId, jobId, attemptsMade, correlationId }`.
- **Audit Updating vs Insertion**:
  - When a retry succeeds, query for any existing notification for `(branchId, recipientId, date)`:
    - If an existing record is in `FAILED` or `QUEUED` state, update it in-place to `DELIVERED` (or `SENT`+`SIMULATED`), updating `metadata.attemptsMade`, `metadata.lastAttemptAt`, and clearing/recording errors.
    - If no record exists, create a new `Notification` record.

---

## 2. Affected Files & Deliverables

1. `apps/backend/src/modules/attendance/attendance.module.ts`:
   - Import `ScheduleModule` and `BullModule.registerQueue({ name: 'attendance-alerts', defaultJobOptions: DEFAULT_BULLMQ_JOB_OPTIONS })`.
2. `apps/backend/src/modules/attendance/attendance.controller.ts`:
   - Add administrative operational endpoint: `POST /attendance/reconcile-alerts` with `ReconcileAlertsDto` date validation, `@CheckPolicies(Action.Update, 'AttendanceRecord')`, and `@ActiveBranch()`.
3. `apps/backend/src/modules/attendance/dto/reconcile-alerts.dto.ts`:
   - DTO with `class-validator` validating date format `YYYY-MM-DD`.
4. `apps/backend/src/modules/attendance/attendance.service.ts`:
   - Inject `@Optional() @InjectQueue('attendance-alerts')`.
   - In `markBulkAttendance()`, extract records with `record.status === AttendanceStatus.ABSENT` post-transaction commit.
   - Enqueue deterministic BullMQ jobs with `jobId: attendance-alert:${branchId}:${studentId}:${date}`.
   - Catch queue errors gracefully, log structured `[ATTENDANCE_ALERT_ENQUEUE_FAILED]` warning, and return enqueue metrics.
   - Implement `reconcileAbsentAlerts(branchId, date)` recipient-aware natural outbox reconciliation engine.
   - Implement hardened Redis mutex lock with token, atomic Lua release, non-overlapping heartbeat, observable `leaseLost` flag, and bounded chunk halting.
   - Implement per-student queue enqueue error resilience (`try ... catch` inside chunk loop).
   - Reconcile `QUEUED` notification status by verifying whether a live BullMQ job exists.
   - Implement BullMQ job lifecycle management (`getJob(jobId)` check, stale failed/completed removal, in-flight preservation).
   - Implement scheduled reconciliation cron method `handleScheduledReconciliation()`.
5. `apps/backend/src/modules/notifications/processors/attendance-alerts.processor.ts`:
   - Refactor student query to scoped `findFirst({ where: { id: studentId, branchId, deletedAt: null } })`.
   - Add active enrollment guard (`status === 'ENROLLED'`).
   - Implement phone normalization and primary-phone deduplication.
   - Implement recipient-aware date deduplication distinguishing terminal success (`DELIVERED`, `SIMULATED`) from retriable states (`FAILED`, `QUEUED`).
   - Forward `correlationId` in provider payload metadata.
   - Record truthful delivery statuses (`DELIVERED`, `FAILED`, and `metadata.deliveryStatus = 'SIMULATED'`).
   - Implement per-recipient retry safety: skip already-delivered recipients, retry failed recipients.
6. `apps/backend/src/modules/attendance/attendance.service.spec.ts`:
   - **NEW**: Unit tests verifying:
     1. Post-commit alert enqueuing for absent records.
     2. Ignoring present, late, and excused records.
     3. Deterministic `jobId` formatting.
     4. Enqueue failure recovery: attendance commit succeeds even if queue throws.
     5. **Genuinely active job vs stale QUEUED notification**: Live waiting/active job is not re-enqueued; stale/orphaned `QUEUED` record without active job is detected as uncovered and re-enqueued.
     6. **Hardened Redis lock ownership**: Releasing with matching token succeeds; releasing with mismatching token returns false and preserves key.
     7. **Safe release after expiry**: Releasing an expired or reacquired lock returns false and does not delete foreign token.
     8. **Heartbeat lease loss & work halting**: Heartbeat renewal failure sets `leaseLost` and halts subsequent batch processing.
     9. **Non-overlapping heartbeat renewals**: Heartbeat renewal scheduling prevents overlapping async executions.
     10. **Per-student enqueue error resilience**: When one student's `queue.add` throws, `errors` is incremented and reconciliation continues processing subsequent students.
     11. **Concurrent reconciliation safety**: Second concurrent call returns `concurrentSkipped: true` without disturbing active jobs.
     12. **Partial guardian coverage during reconciliation**: Student with G1 (DELIVERED) and G2 (FAILED) is detected as uncovered and re-enqueued.
     13. **Re-enqueue behavior with existing BullMQ job ID**: Stale `failed` or `completed` job is removed and re-added; `active`/`waiting` job is preserved.
     14. **Input date validation**: Reconcile method throws `BadRequestException` on invalid date format.
7. `apps/backend/src/modules/notifications/processors/attendance-alerts.processor.spec.ts`:
   - **NEW**: Unit tests verifying:
     1. Live delivery (`DELIVERED`).
     2. Simulated mock dispatch (`status: 'SENT'`, `metadata.deliveryStatus = 'SIMULATED'`).
     3. Provider failure (`FAILED`) and BullMQ error throw.
     4. **failed-notification retry**: prior `FAILED` record does not suppress retry; updates status to `DELIVERED` upon success.
     5. **queued-notification handling**: prior `QUEUED` record does not suppress dispatch attempt; updates to `DELIVERED` upon success.
     6. **already-delivered recipient skipping**: `DELIVERED` or `SIMULATED` record skips provider dispatch (0 provider calls).
     7. **partial delivery followed by retry**: G1 succeeds, G2 fails on Attempt 1; on Attempt 2, G1 is skipped and G2 is retried and succeeds.
     8. Correlation metadata forwarding: passes correlation metadata in provider payload.
     9. Guardian phone deduplication (primary prioritized).
     10. Multi-session date deduplication.
     11. Inactive and soft-deleted student guards.
8. `apps/backend/package.json`:
   - Register new spec files in backend `test` script.
9. `docs/docs.md`:
   - Document attendance alert workflow, queue options, deduplication status rules, per-recipient retry safety, reconciliation endpoint, hardened Redis mutex locking, and provider delivery ambiguity boundary.
10. `docs/known-issues.md`:
    - Mark `STUB-005` (`attendance-alerts` BullMQ processor trigger) as `FIXED`.
