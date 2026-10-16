# Phase 12.0.2 Research: Attendance Workflow Integrity & Absent Alert Coupling

**Phase**: `12.0.2`  
**Milestone**: `v6.0 (Production Completeness & Business Workflow Integrity)`  
**Requirements**: `ATT-01`, `ATT-02`, `ATT-03`  
**Status**: Final Correctness & Concurrency Review (Truthful Delivery Statuses, Lock Expiry/Reacquisition Race & Pre-Mutation Token Validation)  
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
            - **COVERED**: Has `status: 'SENT'` with `metadata.deliveryStatus === 'GATEWAY_ACCEPTED'`, `status: 'DELIVERED'`, `metadata.deliveryStatus === 'SIMULATED'`, or a verified active `QUEUED` job.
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
       4. When the re-enqueued job executes in `AttendanceAlertsProcessor`, it queries for positive terminal delivery (`GATEWAY_ACCEPTED`, `DELIVERED`, or `SIMULATED`). Since the record is `QUEUED`, it proceeds to dispatch, and updates the stale record upon gateway acceptance.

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
       When the recovered job executes in `AttendanceAlertsProcessor`, the processor checks PostgreSQL delivery records per recipient. Any guardian already marked `GATEWAY_ACCEPTED`, `DELIVERED`, or `SIMULATED` is skipped with 0 WhatsApp provider calls! Only uncovered guardians receive messages.

  8. **Redis Lease-Loss Race Analysis & Defense-in-Depth Concurrency Strategy**:
     - *The Race Condition*:
       1. Worker 1 acquires lock with `token_1` (TTL 30s) at $t = 0$.
       2. Worker 1 experiences an unexpected event-loop pause, GC pause, or database latency lasting 35 seconds (from $t = 25$ to $t = 60$).
       3. At $t = 30$, the key expires in Redis.
       4. At $t = 31$, Worker 2 runs reconciliation and acquires the lock with `token_2`.
       5. At $t = 60$, Worker 1 unfreezes. If Worker 1 relied solely on a cached boolean `leaseLost` updated by an asynchronous heartbeat, Worker 1 would execute mutation side effects (`queue.add()` or `job.remove()`) *before* the heartbeat ran, leading to overlapping execution with Worker 2.
     - *Defense Layer 1 — Pre-Mutation Token Verification*:
       Before processing each chunk and before executing any mutation on BullMQ, the worker verifies lock ownership directly against Redis:
       ```typescript
       const currentOwner = await this.redis.get(lockKey);
       if (currentOwner !== lockToken) {
         leaseLost = true;
         this.logger.error(`[LockOwnershipLost] Pre-mutation check failed for ${lockKey}. Current owner is ${currentOwner}, expected ${lockToken}. Aborting reconciliation.`);
         break;
       }
       ```
       If another worker has acquired the lock, Worker 1 detects ownership loss immediately and halts.
     - *Defense Layer 2 — Non-Overlapping Heartbeat with Atomic Lua Extension*:
       - Sequential `setTimeout` heartbeat loop scheduled in `finally` of the previous renewal.
       - Extends TTL only if `get(lockKey) == lockToken`. If it returns 0 or throws, `leaseLost = true` is set immediately.
     - *Defense Layer 3 — Atomic Compare-and-Delete Release*:
       Releases via Lua script `if redis.call("get", KEYS[1]) == ARGV[1] then return redis.call("del", KEYS[1]) else return 0 end`. Never deletes a foreign lock.
     - *Defense Layer 4 — Downstream Idempotency (The Ultimate Safety Guarantee)*:
       Even in the theoretical distributed-systems edge case where a process unfreezes between the `isLockOwner` check and `queue.add()`:
       1. BullMQ's deterministic `jobId` deduplicates jobs at the queue layer.
       2. `AttendanceAlertsProcessor` queries PostgreSQL delivery records per recipient before dispatching.
       Therefore, overlapping reconciliation runs cannot produce duplicate alert jobs or duplicate WhatsApp messages.
     - *Documented Concurrency Limitation*:
       Without storage-level fencing tokens (linearizable distributed transactional consensus), mutual exclusion under arbitrary unbounded process pauses cannot be mathematically absolute. However, token-checked ownership verification combined with downstream deterministic job IDs and recipient database deduplication ensures that any concurrent execution is strictly idempotent and safe.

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
       1. `status === 'SENT'` AND `metadata.deliveryStatus === 'GATEWAY_ACCEPTED'` (gateway accepted live dispatch).
       2. `status === 'SENT'` AND `metadata.deliveryStatus === 'SIMULATED'` (successful mock/simulated delivery).
       3. `status === 'DELIVERED'` (confirmed handset receipt, if set by DLR or historical data).
     - **Retriable / Non-Suppressive Statuses (Must Proceed to Dispatch)**:
       1. `status === 'FAILED'` (previous delivery attempt failed; guardian has NOT received the message).
       2. `status === 'QUEUED'` (notification record created or pending, but delivery has not completed).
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
                 {
                   OR: [
                     { metadata: { path: ['deliveryStatus'], equals: 'GATEWAY_ACCEPTED' } },
                     { metadata: { path: ['deliveryStatus'], equals: 'SIMULATED' } },
                   ],
                 },
               ],
             },
           ],
         },
       });
       ```
       If `successfulDelivery` is found, skip external dispatch for this recipient. If `null`, proceed with delivery attempt even if a `FAILED` or `QUEUED` record exists.

---

### C. Truthful Delivery Statuses, Provider API Acceptance vs. Handset Confirmation (`ATT-03`)
- **Inspection of Adapter & Delivery-Receipt Capabilities**:
  - `apps/backend/src/modules/notifications/providers/whatsapp.provider.ts`:
    Provides `send(payload: NotificationPayload): Promise<boolean>`.
  - In WhatsApp Business Platform (Meta Cloud API / Gupshup / Interakt):
    - `POST /messages` synchronous response confirms only **provider API acceptance / gateway queuing** (HTTP 200/201).
    - Confirmation that the recipient's handset actually received the message (two grey ticks) occurs strictly via **asynchronous delivery-receipt (DLR) webhook callbacks** (`statuses: [{ status: 'delivered' }]`).
    - The backend currently possesses no incoming WhatsApp webhook controller or DLR event consumer.
  - **Truthful Status Definitions**:
    1. **`SENT` with `metadata.deliveryStatus = 'GATEWAY_ACCEPTED'` (Live Provider Dispatch)**:
       The external provider accepted the HTTP request and queued the message for delivery.
       *Truthfulness Rule*: We do **not** claim the recipient handset received the message (`DELIVERED`). Status is truthfully recorded as `SENT` with `metadata.deliveryStatus = 'GATEWAY_ACCEPTED'`.
    2. **`SENT` with `metadata.deliveryStatus = 'SIMULATED'` (Mock / Simulation Dispatch)**:
       The mock adapter simulated dispatch. Truthfully records `metadata.isSimulated = true` and `metadata.deliveryStatus = 'SIMULATED'`. Never claims live dispatch.
    3. **`DELIVERED` (Confirmed Handset Receipt)**:
       Reserved for handset delivery receipts confirmed by asynchronous webhook callbacks. Since no DLR webhook currently exists, live dispatches are recorded as `SENT` (`GATEWAY_ACCEPTED`). If a DLR webhook is introduced in a future milestone, it will transition `SENT` $\rightarrow$ `DELIVERED`.
    4. **`FAILED` (Provider Failure / Exception)**:
       Provider returned false, timed out, or threw an error. Stamped with `metadata.deliveryStatus = 'FAILED'` and `metadata.error`.
    5. **`QUEUED` (Pending Dispatch)**:
       Notification enqueued in BullMQ.
  - **Documented At-Least-Once Delivery Boundary & Idempotency Reality**:
    - Downstream WhatsApp HTTP APIs do not support transactional HTTP idempotency headers.
    - Passing `correlationId` in `metadata` provides **correlation metadata only** for logging, tracing, and auditability.
    - If a worker process crashes in the microsecond window *after* the external provider accepts the HTTP message (HTTP 200) but *before* PostgreSQL commits the `Notification` record:
      The message was already accepted by the provider, but PostgreSQL has no record of `SENT`. Upon BullMQ retry or reconciliation, a duplicate message may be dispatched.
    - *Documented Boundary*: The system guarantees **at-least-once delivery**. A crash in this specific window carries a residual risk of duplicate messages. Local audit logs and timestamps remain truthful.

- **Per-Recipient Retry Safety**:
  - A single student-level BullMQ job safely coordinates dispatch to all guardians of that student:
    - The worker iterates each eligible guardian independently.
    - For each guardian, checks `successfulDelivery` in PostgreSQL on `date`.
    - If already delivered or accepted: log skip and continue (0 provider calls).
    - If uncovered (`null`, `FAILED`, or stale `QUEUED`): attempt WhatsApp dispatch.
    - Save delivery result (`SENT` + `GATEWAY_ACCEPTED`, `SENT` + `SIMULATED`, or `FAILED`).
  - **Partial Delivery Handling**:
    - If Guardian 1 succeeds and Guardian 2 fails on Attempt 1:
      - Guardian 1 notification = `SENT` (`GATEWAY_ACCEPTED`).
      - Guardian 2 notification = `FAILED`.
      - Processor throws error -> BullMQ schedules Attempt 2.
    - On Attempt 2:
      - Guardian 1 has `GATEWAY_ACCEPTED` $\rightarrow$ cleanly skipped (0 provider calls; no duplicate message).
      - Guardian 2 has `FAILED` $\rightarrow$ retried! Provider is called.
      - Guardian 2 succeeds -> notification updated to `SENT` (`GATEWAY_ACCEPTED`).
      - Job completes with 0 errors.
    - **Decoupled from `attemptsMade`**: The evaluation relies on the per-recipient database state for `(branchId, recipientId, date)`, not solely from `job.attemptsMade`.
- **Database Schema Constraints & Truthful Statuses**:
  - PostgreSQL enum `NotificationStatus` is strictly `{ QUEUED, SENT, DELIVERED, FAILED }`.
  - Zero schema migrations will be executed.
- **Audit Updating vs Insertion**:
  - When a retry succeeds, query for any existing notification for `(branchId, recipientId, date)`:
    - If an existing record is in `FAILED` or `QUEUED` state, update it in-place to `SENT` (`GATEWAY_ACCEPTED` or `SIMULATED`), updating `metadata.attemptsMade`, `metadata.lastAttemptAt`, and clearing/recording errors.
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
   - Implement hardened Redis mutex lock with unique token, atomic Lua release, non-overlapping heartbeat, observable `leaseLost` flag, and pre-mutation `isLockOwner` verification before each batch.
   - Implement per-student queue enqueue error resilience (`try ... catch` inside chunk loop).
   - Reconcile `QUEUED` notification status by verifying whether a live BullMQ job exists.
   - Implement BullMQ job lifecycle management (`getJob(jobId)` check, stale failed/completed removal, in-flight preservation).
   - Implement scheduled reconciliation cron method `handleScheduledReconciliation()`.
5. `apps/backend/src/modules/notifications/processors/attendance-alerts.processor.ts`:
   - Refactor student query to scoped `findFirst({ where: { id: studentId, branchId, deletedAt: null } })`.
   - Add active enrollment guard (`status === 'ENROLLED'`).
   - Implement phone normalization and primary-phone deduplication.
   - Implement recipient-aware date deduplication distinguishing terminal success (`GATEWAY_ACCEPTED`, `SIMULATED`, `DELIVERED`) from retriable states (`FAILED`, `QUEUED`).
   - Forward `correlationId` in provider payload metadata.
   - Record truthful delivery statuses (`SENT` with `metadata.deliveryStatus = 'GATEWAY_ACCEPTED'` on live dispatch; `SENT` with `metadata.deliveryStatus = 'SIMULATED'` on mock dispatch; `FAILED` on provider error).
   - Implement per-recipient retry safety: skip already-accepted recipients, retry failed recipients.
6. `apps/backend/src/modules/attendance/attendance.service.spec.ts`:
   - **NEW**: Unit tests verifying:
     1. Post-commit alert enqueuing for absent records.
     2. Ignoring present, late, and excused records.
     3. Deterministic `jobId` formatting.
     4. Enqueue failure recovery: attendance commit succeeds even if queue throws.
     5. **Genuinely active job vs stale QUEUED notification**: Live waiting/active job is not re-enqueued; stale/orphaned `QUEUED` record without active job is detected as uncovered and re-enqueued.
     6. **Hardened Redis lock ownership**: Releasing with matching token succeeds and deletes key; releasing with mismatching token returns false and preserves key.
     7. **Lock expiry & reacquisition race**: When lock expires and is acquired by Worker 2 with `token_2`, Worker 1 detects ownership mismatch via pre-mutation check, sets `leaseLost`, halts execution, and safe release fails without deleting Worker 2's lock.
     8. **Heartbeat lease loss & work halting**: Heartbeat renewal failure sets `leaseLost` and halts subsequent batch processing.
     9. **Non-overlapping heartbeat renewals**: Heartbeat renewal scheduling prevents overlapping async executions.
     10. **Per-student enqueue error resilience**: When one student's `queue.add` throws, `errors` is incremented and reconciliation continues processing subsequent students.
     11. **Concurrent reconciliation safety**: Second concurrent call returns `concurrentSkipped: true` without disturbing active jobs.
     12. **Partial guardian coverage during reconciliation**: Student with G1 (GATEWAY_ACCEPTED) and G2 (FAILED) is detected as uncovered and re-enqueued.
     13. **Re-enqueue behavior with existing BullMQ job ID**: Stale `failed` or `completed` job is removed and re-added; `active`/`waiting` job is preserved.
     14. **Input date validation**: Reconcile method throws `BadRequestException` on invalid date format.
7. `apps/backend/src/modules/notifications/processors/attendance-alerts.processor.spec.ts`:
   - **NEW**: Unit tests verifying:
     1. **Live delivery status truthfulness**: Creates notification with `status: 'SENT'` and `metadata.deliveryStatus = 'GATEWAY_ACCEPTED'` (does not falsely claim handset delivery).
     2. **Simulated mock delivery**: Creates notification with `status: 'SENT'` and `metadata.deliveryStatus = 'SIMULATED'`, `isSimulated = true`.
     3. **Provider failure**: Creates notification with `status: 'FAILED'`, logs error, and throws exception for BullMQ retry.
     4. **failed-notification retry**: Prior `FAILED` record does not suppress retry; updates status to `SENT` (`GATEWAY_ACCEPTED`) upon success.
     5. **queued-notification handling**: Prior `QUEUED` record does not suppress dispatch attempt; updates to `SENT` upon success.
     6. **already-delivered recipient skipping**: `GATEWAY_ACCEPTED`, `DELIVERED`, or `SIMULATED` record skips provider dispatch (0 provider calls).
     7. **partial delivery followed by retry**: G1 succeeds, G2 fails on Attempt 1; on Attempt 2, G1 is skipped and G2 is retried and succeeds.
     8. Correlation metadata forwarding: passes correlation metadata in provider payload.
     9. Guardian phone deduplication: primary guardian prioritized when phones match.
     10. Multi-session date deduplication.
     11. Inactive and soft-deleted student guards.
8. `apps/backend/package.json`:
   - Register new spec files in backend `test` script.
9. `docs/docs.md`:
   - Document attendance alert workflow, queue options, deduplication status rules, per-recipient retry safety, reconciliation endpoint, hardened Redis mutex locking, and provider delivery ambiguity boundary.
10. `docs/known-issues.md`:
    - Mark `STUB-005` (`attendance-alerts` BullMQ processor trigger) as `FIXED`.
