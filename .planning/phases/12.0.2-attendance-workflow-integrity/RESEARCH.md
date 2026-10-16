# Phase 12.0.2 Research: Attendance Workflow Integrity & Absent Alert Coupling

**Phase**: `12.0.2`  
**Milestone**: `v6.0 (Production Completeness & Business Workflow Integrity)`  
**Requirements**: `ATT-01`, `ATT-02`, `ATT-03`  
**Status**: Final Correctness & Concurrency Review (Colon-Free Job IDs, TOCTOU Lock Race Limits, Mock vs. Live Truthfulness & Ambiguous Timeouts)  
**Date**: 2026-10-16  

---

## 1. Deep Domain & Codebase Analysis

### A. Attendance Bulk Marking, Absent Detection & Queue Failure Recovery (`ATT-01`)
- **Current Implementation**:
  - `apps/backend/src/modules/attendance/attendance.service.ts` provides `markBulkAttendance(branchId, payload, user)`.
  - It validates RBAC and IST marking time windows for teachers, executes rapid upserts in a single `this.prisma.$transaction(...)`, updates Redis rollup cache (`attendance_rollup:${branchId}:${batchId}:${date}`), and broadcasts via `this.gateway.emitAttendanceUpdate(...)`.
  - **Defect/Gap**: It completely lacks any integration with the BullMQ `attendance-alerts` queue (`STUB-005` in `docs/known-issues.md`). Students marked with `status: 'ABSENT'` generate no background alert jobs.
- **Architectural Requirements & Invariants**:
  1. **Post-Commit Enqueueing**: Alert job enqueuing must occur strictly **after** `await this.prisma.$transaction(...)` resolves successfully. If the database transaction rolls back, zero jobs are enqueued.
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
  3. **Deterministic, Colon-Free Job ID for BullMQ Compatibility**:
     - *BullMQ Key Delimiter Constraint*: BullMQ (installed: `^6.3.4`) internally uses the colon (`:`) character as a Redis key separator (e.g., `bull:attendance-alerts:jobId`). Job IDs containing colons interfere with BullMQ key splitting, pattern matching, and Redis cluster key tags.
     - *Collision-Resistant, Colon-Free Format*:
       `jobId: attendance_alert__${branchId}__${studentId}__${date}`
       This format uses double underscores `__` as separators and hyphens `-` within standard UUIDs and ISO dates (`YYYY-MM-DD`). It contains **zero colon characters** and is globally unique per student absence session.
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
            - **COVERED**: Has `status: 'SENT'` with `metadata.deliveryStatus === 'SIMULATED'` (mock dispatch) or `metadata.deliveryStatus === 'GATEWAY_ACCEPTED'` (future live dispatch), `status: 'DELIVERED'` (future handset receipt), or a verified active in-flight `QUEUED` job.
            - **PERMANENT_FAILURE (SUPPRESSED FROM RECONCILIATION)**: Has `status: 'FAILED'` with `metadata.failureType === 'DEFINITIVE_REJECTION'` (or `metadata.isAmbiguous === false`). These failures (such as invalid phone number format, non-WhatsApp recipient, 4xx template rejection) cannot be resolved by re-sending. Reconciliation **must never** re-enqueue these records, preventing infinite daily re-enqueue loops!
            - **UNCOVERED (RETRYABLE)**: Has no notification record, a stale `QUEUED` record without an active BullMQ job, or an ambiguous/transient failure (`status: 'FAILED'` with `metadata.failureType === 'AMBIGUOUS_TIMEOUT'` / `metadata.isAmbiguous === true`) whose total attempts have not exceeded the reconciliation retry budget (`metadata.attemptsMade < 3`).
         4. **Coverage & Enqueue Invariant**:
            - One guardian's successful delivery must **never** suppress alerts for another guardian whose delivery failed or never occurred.
            - If **at least one eligible guardian is uncovered (retryable)**, the student requires an alert job!
            - If all eligible guardians are either covered or in permanent failure, the student is skipped (counted in metrics).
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
       4. When the re-enqueued job executes in `AttendanceAlertsProcessor`, it queries for terminal delivery (`SIMULATED`, `GATEWAY_ACCEPTED`, or `DELIVERED`). Since the record is `QUEUED`, it proceeds to dispatch, and updates the stale record upon provider outcome.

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

  8. **Redis Lock Race Analysis, Protections & Concurrency Limitations**:
     - *The Time-of-Check / Time-of-Use (TOCTOU) Race*:
       1. Worker 1 verifies ownership via `await this.isLockOwner(lockKey, lockToken)` $\rightarrow$ returns `true`.
       2. Immediately after the check, Worker 1 experiences an arbitrary pause (e.g., event loop stall, V8 garbage collection pause, thread freeze, or network lag) exceeding the 30-second TTL.
       3. The lock key expires in Redis.
       4. Worker 2 runs reconciliation and acquires the lock with `token_2`.
       5. Worker 1 unfreezes and performs its mutation: calling `existingJob.remove()` and `queue.add()`.
       6. Concurrently, Worker 2 is also inspecting and mutating jobs for the same date.
     - *Protections Provided by the Implementation*:
       1. **Mutual Exclusion under Normal Operation**: A unique `randomUUID()` token and sequential heartbeat renewal via Lua script extend the lease every 10 seconds during active execution.
       2. **Coarse-Grained Fast Halting**: Pre-mutation `isLockOwner` verification before each batch chunk catches expired locks before new batches begin, setting `leaseLost = true` and halting further loop iterations.
       3. **Safe Release**: Atomic Lua script releases the key *only* if the stored token matches `lockToken`. A stale worker will never delete a foreign lock acquired by another worker.
     - *Concurrency Limitations (Without Storage-Level Fencing)*:
       - Because PostgreSQL and BullMQ do not enforce linearizable fencing tokens (monotonically increasing lock generation numbers checked at the storage transaction layer), **strict mutual exclusion across arbitrary unbounded process pauses cannot be mathematically guaranteed by single-key Redis locks**.
       - If Worker 1 pauses *between* `isLockOwner` verification and `queue.add()`, both Worker 1 and Worker 2 could enqueue jobs.
       - While BullMQ's deterministic `jobId` and PostgreSQL recipient delivery records prevent duplicate jobs in the *majority* of overlapping scenarios, they do **not** guarantee zero duplicate external messages if a worker pauses after external provider acceptance or if two jobs execute across a crash boundary.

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
       1. `status === 'SENT'` AND `metadata.deliveryStatus === 'SIMULATED'` (successful mock/simulation delivery).
       2. `status === 'SENT'` AND `metadata.deliveryStatus === 'GATEWAY_ACCEPTED'` (real provider API confirmed acceptance).
       3. `status === 'DELIVERED'` (handset delivery receipt confirmed by webhook or historical data).
     - **Retriable / Non-Suppressive Statuses (Must Proceed to Dispatch)**:
       1. `status === 'FAILED'` (previous delivery attempt failed; guardian may or may not have received the alert depending on failure type).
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
                     { metadata: { path: ['deliveryStatus'], equals: 'SIMULATED' } },
                     { metadata: { path: ['deliveryStatus'], equals: 'GATEWAY_ACCEPTED' } },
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

### C. Actual WhatsApp Adapter Verification, Ambiguous Outcomes & Delivery Truthfulness (`ATT-03`)
- **Verification of Actual WhatsApp Adapter in Codebase**:
  - `apps/backend/src/modules/notifications/providers/whatsapp.provider.ts`:
    Inspection of active source code confirms `WhatsAppProvider implements NotificationProvider` is **strictly an in-memory mock/placeholder adapter**.
    Its `send(payload)` method returns `Promise<boolean>`: it logs messages to `Logger` and returns `true`.
    No HTTP requests to Meta Cloud API, Gupshup, or Interakt are executed; no WhatsApp environment variables exist in `env.schema.ts`.
  - **Explicit, Type-Safe Provider Outcome Contract**:
    The processor interacts with providers through an explicit, type-safe outcome resolution contract that prevents misinterpreting mock successes as live dispatches:
    ```typescript
    export type DeliveryStatusType = 'SIMULATED' | 'GATEWAY_ACCEPTED';
    export type FailureType = 'DEFINITIVE_REJECTION' | 'AMBIGUOUS_TIMEOUT';

    export interface ProviderOutcome {
      success: boolean;
      deliveryStatus?: DeliveryStatusType;
      isSimulated?: boolean;
      messageId?: string;
      failureType?: FailureType;
      isAmbiguous?: boolean;
      error?: string;
    }
    ```
    - **Current Implementation (Placeholder Truthfulness)**:
      Since `WhatsAppProvider` is a mock returning `Promise<boolean>`, `AttendanceAlertsProcessor` resolves its outcome as:
      - `send()` returns `true`:
        - Database `status`: **`SENT`**.
        - `metadata.deliveryStatus`: **`'SIMULATED'`**.
        - `metadata.isSimulated`: **`true`**.
        - **Strict Rule**: A mock or placeholder success must **never** be recorded as `GATEWAY_ACCEPTED`.
      - `send()` returns `false`:
        - Database `status`: `FAILED`.
        - `metadata.deliveryStatus`: `'FAILED'`.
        - `metadata.failureType`: `'DEFINITIVE_REJECTION'`.
        - `metadata.isAmbiguous`: `false`.
    - **Future Live-Provider Integration (Outside Phase 12.0.2 Scope)**:
      - A live adapter (e.g., Meta Cloud API or Gupshup HTTP integration) is **not** implemented in this phase.
      - In a future phase, a live adapter can implement `NotificationProvider` and return a rich outcome: `{ success: true, deliveryStatus: 'GATEWAY_ACCEPTED', isSimulated: false, messageId: '...' }`.
      - When that future integration occurs, HTTP 200/201 will be recorded as `SENT` with `metadata.deliveryStatus = 'GATEWAY_ACCEPTED'`, confirming gateway acceptance only without claiming handset delivery.
      - **Handset Delivery Confirmation (`DELIVERED`)**: Handset receipt confirmation is strictly deferred to when an asynchronous delivery-receipt (DLR) webhook callback consumer is introduced. Without a verified webhook, `DELIVERED` must **never** be written to database records for live or mock dispatches.
      - Tests in Phase 12.0.2 strictly verify the active mock adapter simulation and outcome contract parsing; they do **not** claim to prove a live adapter integration that is not implemented.

- **Permanent Failure Retry Policy vs. Ambiguous Timeouts**:
  - In distributed messaging, failures fall into two fundamentally different classes that require distinct retry semantics:
    1. **Definitive Rejection (`failureType: 'DEFINITIVE_REJECTION'`, `isAmbiguous: false`)**:
       - *Causes*: HTTP 4xx (400 Bad Request, 404 Invalid Template, 422 Unallocated/Invalid Phone Number), malformed phone number, non-existent WhatsApp user.
       - *Semantics*: The provider definitively rejected the request. Handset delivery definitely did not occur, and re-attempting without data correction will fail identically every time.
       - *Processor Behavior*:
         - Database `status`: `FAILED`.
         - `metadata.deliveryStatus`: `'FAILED'`.
         - `metadata.failureType`: `'DEFINITIVE_REJECTION'`.
         - `metadata.isAmbiguous`: `false`.
         - If all failed recipients of a student are definitive rejections, the processor does **not** throw to BullMQ, avoiding futile immediate BullMQ retries on unfixable recipients.
         - On subsequent job attempts, recipients with existing `DEFINITIVE_REJECTION` are skipped without calling the provider.
       - *Reconciliation Behavior*:
         - Scheduled reconciliation (`reconcileAbsentAlerts`) treats recipients with `metadata.failureType === 'DEFINITIVE_REJECTION'` as **TERMINALLY_FAILED**.
         - It **never** re-enqueues them, eliminating the risk of endless daily cron re-enqueuing loops!
    2. **Ambiguous Outcome (`failureType: 'AMBIGUOUS_TIMEOUT'`, `isAmbiguous: true`)**:
       - *Causes*: Network timeout (`ECONNABORTED`, `ETIMEDOUT`, `TimeoutError`), socket hangup (`ECONNRESET`), or HTTP 502/503/504 *after* payload transmission.
       - *Semantics*: The connection dropped or timed out after bytes left the node. The gateway may have accepted and dispatched the message, but the worker never received the acknowledgment.
       - *Truthfulness Rule*: The system cannot claim the guardian did not receive the message; `status: 'FAILED'` simply reflects transport failure to obtain an affirmative acknowledgment.
       - *Processor Behavior*:
         - Database `status`: `FAILED`.
         - `metadata.deliveryStatus`: `'FAILED'`.
         - `metadata.failureType`: `'AMBIGUOUS_TIMEOUT'`.
         - `metadata.isAmbiguous`: `true`.
         - `metadata.error`: Provider exception or timeout error message.
         - Processor throws an error to BullMQ to schedule an automatic exponential backoff retry (up to BullMQ max attempts).
       - *Reconciliation Behavior*:
         - Scheduled reconciliation permits bounded re-enqueuing if `metadata.attemptsMade < 3`.
       - *Residual Duplicate-Message Risk (Explicitly Documented)*:
         - Because upstream messaging APIs lack transactional HTTP idempotency headers, retrying an ambiguous timeout carries a **residual duplicate-message risk**: if the external gateway accepted the payload during the timeout, the retry will deliver a second message to the guardian.
         - *Documented Trade-Off*: The system prioritizes alerting parents over zero-duplicate purity (at-least-once delivery). Retrying is necessary to prevent silent permanent loss of critical student absence notifications.
         - Audit tracking (`attemptsMade`, `lastAttemptAt`, `isAmbiguous`, `failureType`) truthfully documents the retry history in PostgreSQL JSONB metadata with **zero schema migrations**.

- **Per-Recipient Retry Safety**:
  - A single student-level BullMQ job safely coordinates dispatch to all guardians of that student:
    - The worker iterates each eligible guardian independently.
    - For each guardian, checks `successfulDelivery` in PostgreSQL on `date`.
    - If already delivered or accepted: log skip and continue (0 provider calls).
    - If uncovered (`null`, `FAILED`, or stale `QUEUED`): attempt WhatsApp dispatch.
    - Save delivery result (`SENT` + `SIMULATED`, `SENT` + `GATEWAY_ACCEPTED`, or `FAILED`).
  - **Partial Delivery Handling**:
    - If Guardian 1 succeeds and Guardian 2 fails on Attempt 1:
      - Guardian 1 notification = `SENT` (`SIMULATED`).
      - Guardian 2 notification = `FAILED`.
      - Processor throws error -> BullMQ schedules Attempt 2.
    - On Attempt 2:
      - Guardian 1 has `SIMULATED` $\rightarrow$ cleanly skipped (0 provider calls).
      - Guardian 2 has `FAILED` $\rightarrow$ retried! Provider is called.
      - Guardian 2 succeeds -> notification updated to `SENT` (`SIMULATED`).
      - Job completes with 0 errors.
    - **Decoupled from `attemptsMade`**: The evaluation relies on the per-recipient database state for `(branchId, recipientId, date)`, not solely from `job.attemptsMade`.
- **Database Schema Constraints & Truthful Statuses**:
  - PostgreSQL enum `NotificationStatus` is strictly `{ QUEUED, SENT, DELIVERED, FAILED }`.
  - Zero schema migrations will be executed.
- **Audit Updating vs Insertion**:
  - When a retry succeeds, query for any existing notification for `(branchId, recipientId, date)`:
    - If an existing record is in `FAILED` or `QUEUED` state, update it in-place to `SENT` (`SIMULATED` or `GATEWAY_ACCEPTED`), updating `metadata.attemptsMade`, `metadata.lastAttemptAt`, and clearing/recording errors.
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
   - Enqueue deterministic, colon-free BullMQ jobs with `jobId: attendance_alert__${branchId}__${studentId}__${date}`.
   - Catch queue errors gracefully, log structured `[ATTENDANCE_ALERT_ENQUEUE_FAILED]` warning, and return enqueue metrics.
   - Implement `reconcileAbsentAlerts(branchId, date)` recipient-aware natural outbox reconciliation engine.
   - Implement hardened Redis mutex lock with token, Lua script release, non-overlapping heartbeat, pre-mutation `isLockOwner` verification before each batch chunk, and bounded chunk halting.
   - Implement per-student queue enqueue error resilience (`try ... catch` inside chunk loop).
   - Reconcile `QUEUED` notification status by verifying whether a live BullMQ job exists.
   - Implement BullMQ job lifecycle management (`getJob(jobId)` check, stale failed/completed removal, in-flight preservation using colon-free job IDs).
   - Implement scheduled reconciliation cron method `handleScheduledReconciliation()`.
5. `apps/backend/src/modules/notifications/processors/attendance-alerts.processor.ts`:
   - Refactor student query to scoped `findFirst({ where: { id: studentId, branchId, deletedAt: null } })`.
   - Add active enrollment guard (`status === 'ENROLLED'`).
   - Implement phone normalization and primary-phone deduplication.
   - Implement recipient-aware date deduplication distinguishing terminal success (`SIMULATED`, `GATEWAY_ACCEPTED`, `DELIVERED`) from retriable states (`FAILED`, `QUEUED`).
   - Forward `correlationId` in provider payload metadata.
   - Record truthful delivery statuses:
     - Placeholder/mock adapter $\rightarrow$ `status: 'SENT'`, `metadata.deliveryStatus = 'SIMULATED'`, `metadata.isSimulated = true`. Never `GATEWAY_ACCEPTED`.
     - Future live provider contract $\rightarrow$ parses `{ deliveryStatus: 'GATEWAY_ACCEPTED', isSimulated: false }` for forward compatibility (integration outside Phase 12.0.2).
     - Ambiguous timeout $\rightarrow$ `status: 'FAILED'`, `metadata.failureType = 'AMBIGUOUS_TIMEOUT'`, `metadata.isAmbiguous = true`.
     - Definitive rejection $\rightarrow$ `status: 'FAILED'`, `metadata.failureType = 'DEFINITIVE_REJECTION'`, `metadata.isAmbiguous = false`.
   - Implement per-recipient retry safety: skip already-accepted recipients, skip permanently rejected recipients, retry failed transient recipients.
6. `apps/backend/src/modules/attendance/attendance.service.spec.ts`:
   - **NEW**: Unit tests verifying:
     1. Post-commit alert enqueuing for absent records using colon-free deterministic job IDs (`attendance_alert__${branchId}__${studentId}__${date}`).
     2. Ignoring present, late, and excused records.
     3. Enqueue failure recovery: attendance commit succeeds even if queue throws.
     4. **Genuinely active job vs stale QUEUED notification**: Live waiting/active job is not re-enqueued; stale/orphaned `QUEUED` record without active job is detected as uncovered and re-enqueued.
     5. **Hardened Redis lock ownership**: Releasing with matching token succeeds and deletes key; releasing with mismatching token returns false and preserves key.
     6. **Lock expiry & reacquisition race**: When lock expires and is acquired by Worker 2 with `token_2`, Worker 1 detects ownership mismatch via pre-mutation check, sets `leaseLost`, halts execution, and safe release fails without deleting Worker 2's lock.
     7. **Heartbeat lease loss & work halting**: Heartbeat renewal failure sets `leaseLost` and halts subsequent batch processing.
     8. **Non-overlapping heartbeat renewals**: Heartbeat renewal scheduling prevents overlapping async executions.
     9. **Per-student enqueue error resilience**: When one student's `queue.add` throws, `errors` is incremented and reconciliation continues processing subsequent students.
     10. **Concurrent reconciliation safety**: Second concurrent call returns `concurrentSkipped: true` without disturbing active jobs.
     11. **Partial guardian coverage during reconciliation**: Student with G1 (SIMULATED) and G2 (FAILED transient) is detected as uncovered and re-enqueued.
     12. **Permanent failure suppression during reconciliation**: Student whose guardian has `status: 'FAILED'` with `metadata.failureType === 'DEFINITIVE_REJECTION'` is skipped by reconciliation (not re-enqueued, avoiding infinite cron loops).
     13. **Transient failure bounded retry during reconciliation**: Student whose guardian has `status: 'FAILED'` with `metadata.failureType === 'AMBIGUOUS_TIMEOUT'` and `attemptsMade < 3` is detected as uncovered and re-enqueued.
     14. **Re-enqueue behavior with colon-free BullMQ job ID**: Stale `failed` or `completed` job is removed and re-added; `active`/`waiting` job is preserved.
     15. **Input date validation**: Reconcile method throws `BadRequestException` on invalid date format.
7. `apps/backend/src/modules/notifications/processors/attendance-alerts.processor.spec.ts`:
   - **NEW**: Unit tests verifying:
     1. **Mock adapter delivery truthfulness**: Mock provider dispatch creates notification with `status: 'SENT'` and `metadata.deliveryStatus = 'SIMULATED'`, `isSimulated = true`; does not claim `GATEWAY_ACCEPTED` or `DELIVERED`.
     2. **Future live contract parser compatibility**: Tests that the processor's outcome resolver parses `{ deliveryStatus: 'GATEWAY_ACCEPTED', isSimulated: false, messageId: '...' }` correctly as forward-compatible with future live adapters, without claiming a live adapter is implemented.
     3. **Ambiguous timeout outcome**: Provider timeout exception creates notification with `status: 'FAILED'`, `metadata.failureType = 'AMBIGUOUS_TIMEOUT'`, and `metadata.isAmbiguous = true`, allowing subsequent retry.
     4. **Definitive rejection outcome**: Provider 4xx error or false response creates notification with `status: 'FAILED'`, `metadata.failureType = 'DEFINITIVE_REJECTION'`, and `metadata.isAmbiguous = false`.
     5. **Permanent rejection skipping**: Prior `DEFINITIVE_REJECTION` record skips provider dispatch on subsequent job attempts (0 provider calls).
     6. **Non-blocking definitive rejection**: Job does not re-throw error to BullMQ if all failed recipients are definitive rejections, avoiding fruitless BullMQ retry loops.
     7. **failed-notification transient retry**: Prior `AMBIGUOUS_TIMEOUT` record does not suppress retry; updates status upon success.
     8. **queued-notification handling**: Prior `QUEUED` record does not suppress dispatch attempt; updates to `SENT` upon success.
     9. **already-delivered recipient skipping**: `SIMULATED`, `GATEWAY_ACCEPTED`, or `DELIVERED` record skips provider dispatch (0 provider calls).
     10. **partial delivery followed by retry**: G1 succeeds, G2 fails on Attempt 1; on Attempt 2, G1 is skipped and G2 is retried and succeeds.
     11. **Colon-free job ID parsing**: Processor handles colon-free job IDs without parsing errors.
     12. Correlation metadata forwarding: passes correlation metadata in provider payload.
     13. Guardian phone deduplication: primary guardian prioritized when phones match.
     14. Multi-session date deduplication.
     15. Inactive and soft-deleted student guards.
8. `apps/backend/package.json`:
   - Register new spec files in backend `test` script.
9. `docs/docs.md`:
   - Document attendance alert workflow, queue options, colon-free job ID format, deduplication status rules, per-recipient retry safety, reconciliation endpoint, hardened Redis mutex locking, and provider delivery ambiguity boundary.
10. `docs/known-issues.md`:
    - Mark `STUB-005` (`attendance-alerts` BullMQ processor trigger) as `FIXED`.
