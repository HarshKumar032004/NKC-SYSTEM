# Phase 12.0.2 Execution Plan: Attendance Workflow Integrity & Absent Alert Coupling

**Phase**: `12.0.2`  
**Milestone**: `v6.0 (Production Completeness & Business Workflow Integrity)`  
**Requirements Addressed**: `ATT-01`, `ATT-02`, `ATT-03`  
**Dependencies**: `12.0.1`  
**Status**: Final Correctness & Concurrency Review (Colon-Free Job IDs, TOCTOU Lock Race Limits, Mock vs. Live Truthfulness & Ambiguous Timeouts)  

---

## 1. Architectural Invariants & Safety Rules

### A. Post-Commit Enqueuing & Queue Failure Recovery (`ATT-01`)
- **Transaction Safety & Commit Invariant**:
  - In `AttendanceService.markBulkAttendance`, all attendance records are upserted inside `await this.prisma.$transaction(...)`.
  - Alert jobs must be enqueued strictly **after** this transaction commits successfully to PostgreSQL.
  - If the database transaction rolls back, zero jobs are enqueued.
- **Selective Filtering**: Only records with `record.status === AttendanceStatus.ABSENT` trigger job creation. Records marked `PRESENT`, `LATE`, or `EXCUSED` must never generate alerts.
- **Queue Payload & Colon-Free Deterministic ID**:
  - In BullMQ `^6.3.4`, colons (`:`) are internal Redis key delimiters. Job IDs containing colons can interfere with BullMQ key splitting.
  - Payload and job ID format:
    ```typescript
    interface AttendanceAlertJobData {
      branchId: string;
      studentId: string;
      batchId: string;
      date: string; // ISO format 'YYYY-MM-DD'
      correlationId?: string;
    }
    ```
    Jobs are added with deterministic, colon-free ID:
    `jobId: attendance_alert__${branchId}__${studentId}__${date}`.
- **Fault-Tolerant Enqueueing & Non-Blocking Commit**:
  - If Redis or BullMQ encounters an error or network partition during `queue.add()`, the exception is caught and logged as an error (`[ATTENDANCE_ALERT_ENQUEUE_FAILED]`).
  - The committed attendance records in PostgreSQL are **never** aborted or rolled back.
  - The return object of `markBulkAttendance` includes `{ success: true, count: records.length, absentCount, enqueuedCount, queueFailureCount }` providing clear feedback to the caller.
- **Durable Natural Outbox & Recipient-Aware Reconciliation (Zero Schema Changes)**:
  - *Natural Outbox Principle*: In PostgreSQL, `AttendanceRecord` (indexed on `[branchId, date]`) already stores `studentId`, `batchId`, `branchId`, `date`, and `status = 'ABSENT'`.
  - *Recipient-Aware Evaluation*:
    For each absent, enrolled student:
    1. Resolve student's guardians ordered by `isPrimary: desc`, `createdAt: asc`.
    2. Normalize phone numbers and apply primary-phone deduplication (if multiple guardians share the same normalized phone, only the primary guardian is retained).
    3. For each eligible guardian, query `Notification` for `(branchId, recipientId, date)`:
       - Guardian is **COVERED** if notification has `status: 'SENT'` with `metadata.deliveryStatus === 'SIMULATED'` or `metadata.deliveryStatus === 'GATEWAY_ACCEPTED'`, `status: 'DELIVERED'`, or a verified active in-flight `QUEUED` job.
       - Guardian is **PERMANENT_FAILURE (SUPPRESSED FROM RECONCILIATION)** if notification has `status: 'FAILED'` with `metadata.failureType === 'DEFINITIVE_REJECTION'` (or `metadata.isAmbiguous === false`). These failures (such as invalid phone number format, non-WhatsApp recipient, 4xx template rejection) cannot be resolved by re-sending. Reconciliation **must never** re-enqueue these records, preventing infinite daily re-enqueue loops!
       - Guardian is **UNCOVERED (RETRYABLE)** if no notification exists, if a stale `QUEUED` notification exists without an active BullMQ job, or if an ambiguous/transient failure exists (`status: 'FAILED'` with `metadata.failureType === 'AMBIGUOUS_TIMEOUT'` / `metadata.isAmbiguous === true`) whose total attempts have not exceeded the reconciliation retry budget (`metadata.attemptsMade < 3`).
    4. **Coverage & Enqueue Invariant**:
       - One guardian's successful delivery must **never** suppress alerts for another guardian whose delivery failed or never occurred.
       - If **at least one eligible guardian is uncovered (retryable)**, the student requires an alert job!
       - If all eligible guardians are either covered or in permanent failure, the student is skipped (counted in metrics).
  - *Student-Level Job Coordination*:
    One student-level deterministic BullMQ job safely coordinates delivery to all uncovered guardians of that student. In `AttendanceAlertsProcessor`, each guardian is independently checked against PostgreSQL: already-accepted guardians are skipped (0 provider calls), and failed or uncovered guardians are dispatched to.
  - *Per-Student Enqueue Error Resilience*:
    In `reconcileAbsentAlerts`, every individual student's `queue.add` operation is wrapped in a `try ... catch` block. If enqueuing fails for a student, the service logs `[ReconciliationEnqueueError]`, increments `errors++`, and continues processing the remaining absent students.
- **Reconciled QUEUED Status Policy (Active In-Flight vs. Stale Orphaned Record)**:
  - When a guardian on date $D$ has a `Notification` with `status: 'QUEUED'`:
    1. Check backing job in BullMQ: `const existingJob = await this.attendanceAlertsQueue.getJob(jobId);`
    2. If `existingJob` exists and `await existingJob.getState()` is `'active'`, `'waiting'`, or `'delayed'`:
       $\rightarrow$ **Genuinely Active Job**: In-flight in queue. The guardian is considered **COVERED**; reconciliation will not re-enqueue or interfere.
    3. If `existingJob` is `null` OR its state is `'failed'` or `'completed'`:
       $\rightarrow$ **Stale Orphaned Record**: The BullMQ job was lost, pruned, or failed without completing notification delivery. The guardian is considered **UNCOVERED**.
       Reconciliation treats the guardian as needing delivery, removes any stale BullMQ job entry, and re-enqueues the job.
    4. When `AttendanceAlertsProcessor` processes the re-enqueued job, it recognizes that terminal delivery has not occurred, sends the WhatsApp message, and updates the stale `QUEUED` notification record upon provider outcome.
- **BullMQ Deterministic Job-ID Lifecycle Management Across Waiting, Active, Failed & Completed States**:
  - In BullMQ, jobs with retained deterministic IDs in `failed` (7-day retention) or `completed` (24-hour retention) states prevent subsequent `queue.add` calls with the same ID from executing.
  - **Safe Recovery Strategy**:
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
- **Hardened Redis Mutex Locking, TOCTOU Race & Concurrency Limitations**:
  - *The TOCTOU Race Scenario*:
    Worker 1 verifies ownership via `await this.isLockOwner(lockKey, lockToken)` $\rightarrow$ returns `true`. Immediately after, Worker 1 pauses (event-loop freeze, GC, DB latency) past the 30-second TTL. The lock expires in Redis, Worker 2 acquires the lock with `token_2`, and Worker 1 unfreezes and mutates the queue (`queue.add()` or `job.remove()`).
  - *Protections Provided by the System*:
    1. **Pre-Mutation Token Verification**: Before processing each chunk and before enqueuing jobs, the worker checks `await this.redis.get(lockKey) === lockToken`. If ownership is lost, `leaseLost = true` halts processing.
    2. **Non-Overlapping Heartbeat**: Recursive `setTimeout` in `finally` of the previous renewal extends TTL via Lua script.
    3. **Safe Release**: Atomic Lua script deletes the lock *only* if the stored token matches `lockToken`. Never deletes a foreign lock.
  - *Documented Concurrency Limitations (Without Storage-Level Fencing)*:
    Without storage-level fencing tokens (linearizable distributed consensus), mutual exclusion under arbitrary unbounded process pauses cannot be absolute. If Worker 1 pauses *between* `isLockOwner` verification and `queue.add()`, both workers could enqueue jobs. While BullMQ deterministic job IDs and PostgreSQL recipient deduplication prevent duplicates in the majority of overlapping runs, they do **not** guarantee zero duplicate external messages if a worker pauses after external provider acceptance or across crash boundaries.
- **Operational Mechanisms & Strict Date Validation**:
  - *Administrative Invocation (`POST /attendance/reconcile-alerts`)*:
    - Located in `AttendanceController` with class-level `@UseGuards(JwtAuthGuard, PoliciesGuard)`.
    - Protected by `@CheckPolicies((ability) => ability.can(Action.Update, 'AttendanceRecord'))`.
    - Scoped by `@ActiveBranch() branchId: string`:
      - SuperAdmin can specify target branch via `x-branch-id`.
      - Non-SuperAdmin staff is strictly restricted to their assigned `branchId` (cross-branch attempts rejected with 403 Forbidden).
      - Unauthenticated callers rejected with 401 Unauthorized.
    - **Strict Input Validation**:
      Uses `ReconcileAlertsDto` validated with `class-validator` and service-level regex check:
      `@Matches(/^\d{4}-\d{2}-\d{2}$/)`.
      Rejects invalid date strings with `400 Bad Request`.
      If omitted, defaults to the current date in IST (`Asia/Kolkata`).
    - Response: `{ success: true, branchId, date, checked, enqueued, skipped, errors }`.
  - *Automated Scheduled Invocation (`handleScheduledReconciliation`)*:
    - `AttendanceModule` explicitly imports `ScheduleModule`.
    - Configured with `@Cron('0 15,18 * * *', { timeZone: 'Asia/Kolkata' })` (runs at 3:00 PM and 6:00 PM IST daily).
    - Iterates active branches (`status: 'ACTIVE'`) and executes `reconcileAbsentAlerts(branch.id, todayIST)` per branch in isolated contexts.

---

### B. Guardian Resolution, Phone Verification & Deduplication Correctness (`ATT-02`)
- **Query Scoping & Soft-Delete Invariant**:
  `AttendanceAlertsProcessor` queries the student using:
  `prisma.student.findFirst({ where: { id: studentId, branchId, deletedAt: null }, include: { guardians: { orderBy: [{ isPrimary: 'desc' }, { createdAt: 'asc' }] } } })`.
- **Status Guards**:
  - Missing student or cross-branch mismatch -> skip job with `{ skipped: true, reason: 'STUDENT_NOT_FOUND' }`.
  - Non-enrolled student (`status !== 'ENROLLED'`) -> skip job with `{ skipped: true, reason: 'STUDENT_NOT_ENROLLED' }`.
  - No guardians found -> skip job with `{ skipped: true, reason: 'NO_GUARDIANS' }`.
- **Phone Normalization & Primary-Phone Deduplication**:
  - Strip whitespace, dashes, and invalid characters from `guardian.phone` (keeping leading `+`). Verify length >= 10.
  - Prioritize primary guardians (`isPrimary: desc`). Track seen normalized phone numbers in a `Set<string>`.
  - If multiple guardians share the same phone number, only the primary guardian receives the message.
- **Deduplication Correctness — Precise Status Rules**:
  - *Statuses counting as Successful Deduplication (Suppress External Dispatch)*:
    1. `status === 'SENT'` AND `metadata.deliveryStatus === 'SIMULATED'` (successful mock/simulation delivery).
    2. `status === 'SENT'` AND `metadata.deliveryStatus === 'GATEWAY_ACCEPTED'` (real provider API confirmed acceptance).
    3. `status === 'DELIVERED'` (handset delivery receipt confirmed by webhook or historical data).
  - *Statuses that DO NOT suppress retry (Must Proceed to Dispatch)*:
    1. `status === 'FAILED'` (prior attempt failed or experienced an ambiguous timeout).
    2. `status === 'QUEUED'` (job is waiting/unprocessed; delivery has not completed).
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
    If `successfulDelivery` exists, skip external dispatch. If `null`, proceed with delivery attempt even if a `FAILED` or `QUEUED` notification exists for that guardian on that date.

---

### C. Actual WhatsApp Adapter Verification, Ambiguous Outcomes & Delivery Truthfulness (`ATT-03`)
- **Verification of Actual WhatsApp Adapter in Codebase**:
  - `WhatsAppProvider` in `apps/backend/src/modules/notifications/providers/whatsapp.provider.ts` is strictly an **in-memory mock/placeholder adapter**.
  - Its `send(payload)` method returns `Promise<boolean>`: it logs messages to `Logger` and returns `true`. No external HTTP requests are made, and no live credentials exist in `env.schema.ts`.
  - **Explicit, Type-Safe Provider Outcome Contract**:
    The processor resolves provider execution outcomes via an explicit, type-safe contract:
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
      Since `WhatsAppProvider` returns `Promise<boolean>`, `AttendanceAlertsProcessor` resolves its outcome as:
      - `send()` returns `true`:
        - Database `status`: **`SENT`**.
        - `metadata.deliveryStatus`: **`'SIMULATED'`**.
        - `metadata.isSimulated`: **`true`**.
        - **Strict Invariant**: A mock or placeholder dispatch must **never** be recorded as `GATEWAY_ACCEPTED` or `DELIVERED`.
      - `send()` returns `false`:
        - Database `status`: `FAILED`.
        - `metadata.deliveryStatus`: `'FAILED'`.
        - `metadata.failureType`: `'DEFINITIVE_REJECTION'`.
        - `metadata.isAmbiguous`: `false`.
    - **Future Live-Provider Integration (Outside Phase 12.0.2 Scope)**:
      - A live adapter (e.g. Meta Cloud API or Gupshup HTTP integration) is **not** implemented in this phase.
      - In a future phase, a live adapter can implement `NotificationProvider` returning a rich outcome: `{ success: true, deliveryStatus: 'GATEWAY_ACCEPTED', isSimulated: false, messageId: '...' }`.
      - When that future integration occurs, HTTP 200/201 will be recorded as `SENT` with `metadata.deliveryStatus = 'GATEWAY_ACCEPTED'`, confirming gateway acceptance only without claiming handset delivery.
      - **Handset Delivery Confirmation (`DELIVERED`)**: Handset receipt confirmation is strictly deferred to when an asynchronous delivery-receipt (DLR) webhook callback consumer is introduced. Without a verified webhook, `DELIVERED` must **never** be written to database records.
      - Tests in Phase 12.0.2 verify active mock simulation and outcome contract parsing; they do **not** claim to prove a live adapter integration that is not implemented.

- **Permanent Failure Retry Policy vs. Ambiguous Timeouts**:
  - In distributed messaging, provider failures fall into two distinct classes that require distinct retry semantics:
    1. **Definitive Rejection (`failureType: 'DEFINITIVE_REJECTION'`, `isAmbiguous: false`)**:
       - *Causes*: HTTP 4xx (400 Bad Request, 404 Invalid Template, 422 Invalid Phone Number), malformed phone number, non-WhatsApp recipient.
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
         - `metadata.error`: Provider exception / timeout error message.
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

## 2. Affected Files

| File | Change Type | Description |
|---|---|---|
| `apps/backend/src/modules/attendance/attendance.module.ts` | **MODIFIED** | Register `ScheduleModule` and BullMQ `attendance-alerts` queue with default job options. |
| `apps/backend/src/modules/attendance/attendance.controller.ts` | **MODIFIED** | Add administrative `POST /attendance/reconcile-alerts` endpoint with `ReconcileAlertsDto` date validation, `@CheckPolicies`, and `@ActiveBranch`. |
| `apps/backend/src/modules/attendance/dto/reconcile-alerts.dto.ts` | **NEW** | DTO with `class-validator` validating date format `YYYY-MM-DD`. |
| `apps/backend/src/modules/attendance/attendance.service.ts` | **MODIFIED** | Inject `attendance-alerts` queue; extract `ABSENT` records post-commit; enqueue deterministic, colon-free jobs (`attendance_alert__${branchId}__${studentId}__${date}`); handle enqueue errors gracefully; implement recipient-aware `reconcileAbsentAlerts` natural outbox reconciliation with permanent failure suppression and transient bounded retries; implement hardened Redis mutex lock with token, Lua script release, non-overlapping heartbeat, pre-mutation token checks, and bounded chunk halting; implement per-student queue enqueue error resilience; reconcile `QUEUED` status; implement BullMQ job lifecycle management with colon-free IDs; implement scheduled cron reconciliation. |
| `apps/backend/src/modules/notifications/processors/attendance-alerts.processor.ts` | **MODIFIED** | Scoped `findFirst` student lookup; active enrollment guard; phone normalization and primary-phone deduplication; recipient-aware date deduplication distinguishing terminal success (`SIMULATED`, `GATEWAY_ACCEPTED`, `DELIVERED`) from retriable states (`FAILED`, `QUEUED`); pass `correlationId` in provider payload metadata; explicit type-safe provider outcome contract (`ProviderOutcome`) recording truthful statuses (`SENT` with `metadata.deliveryStatus = 'SIMULATED'` on mock dispatch; future live compatibility parsing; `FAILED` with `failureType` on error); per-recipient retry safety with permanent failure skipping. |
| `apps/backend/src/modules/attendance/attendance.service.spec.ts` | **NEW** | Unit tests for `markBulkAttendance` verifying absent alert enqueuing with colon-free IDs (`attendance_alert__...`), ignoring present/late records, queue error tolerance, recipient-aware reconciliation (partial guardian coverage, permanent failure suppression, transient timeout recovery), hardened Redis lock ownership (matching token deletes, mismatching token preserves), lock expiry & reacquisition race handling, lease loss halting, non-overlapping heartbeat, per-student enqueue error resilience, active vs stale `QUEUED` status handling, and BullMQ job lifecycle handling with colon-free IDs. |
| `apps/backend/src/modules/notifications/processors/attendance-alerts.processor.spec.ts` | **NEW** | Unit tests for `AttendanceAlertsProcessor` verifying truthful mock delivery (`SENT` + `SIMULATED`), future live contract parser compatibility, ambiguous timeout outcome (`FAILED` + `AMBIGUOUS_TIMEOUT`), definitive rejection outcome (`FAILED` + `DEFINITIVE_REJECTION`), permanent rejection skipping, failed-notification retry, queued-notification handling, partial delivery followed by retry, already-delivered recipient skipping, colon-free job ID handling, correlation metadata forwarding, phone deduplication, and student guards. |
| `apps/backend/package.json` | **MODIFIED** | Register `attendance.service.spec.ts` and `attendance-alerts.processor.spec.ts` in test script. |
| `docs/docs.md` | **MODIFIED** | Document attendance alert workflow, queue options, colon-free job ID format, deduplication status rules, per-recipient retry safety, reconciliation endpoint, hardened Redis mutex locking, and provider delivery ambiguity boundary. |
| `docs/known-issues.md` | **MODIFIED** | Mark `STUB-005` as `FIXED`. |

---

## 3. Step-by-Step Implementation Tasks

### Task 1: Module, Queue and Scheduler Registration (`ATT-01`)
**File**: `apps/backend/src/modules/attendance/attendance.module.ts`
1. Import `ScheduleModule` from `@nestjs/schedule`.
2. Import `BullModule` from `@nestjs/bullmq` and `DEFAULT_BULLMQ_JOB_OPTIONS` from `../notifications/notifications.module`.
3. Add `ScheduleModule` and `BullModule.registerQueue({ name: 'attendance-alerts', defaultJobOptions: DEFAULT_BULLMQ_JOB_OPTIONS })` to `imports`.

### Task 2: Attendance Service Producer, Hardened Lock, Reconciliation & Resilience (`ATT-01`)
**File**: `apps/backend/src/modules/attendance/attendance.service.ts`
1. Import `InjectQueue` from `@nestjs/bullmq`, `Queue` from `bullmq`, `Optional` from `@nestjs/common`, `Cron` from `@nestjs/schedule`, `BadRequestException` from `@nestjs/common`, `randomUUID` from `node:crypto`, and `DEFAULT_BULLMQ_JOB_OPTIONS` from `../notifications/notifications.module`.
2. In constructor, inject:
   `@Optional() @InjectQueue('attendance-alerts') private readonly attendanceAlertsQueue?: Queue`
3. Implement Redis lock helper methods:
   ```typescript
   private async acquireReconciliationLock(key: string, token: string, ttlSeconds = 30): Promise<boolean> {
     const res = await this.redis.set(key, token, 'EX', ttlSeconds, 'NX');
     return res === 'OK';
   }

   private async isLockOwner(key: string, token: string): Promise<boolean> {
     const current = await this.redis.get(key);
     return current === token;
   }

   private async releaseReconciliationLock(key: string, token: string): Promise<boolean> {
     const lua = `
       if redis.call("get", KEYS[1]) == ARGV[1] then
         return redis.call("del", KEYS[1])
       else
         return 0
       end
     `;
     const res = await this.redis.eval(lua, 1, key, token);
     return res === 1;
   }

   private async extendReconciliationLock(key: string, token: string, ttlSeconds = 30): Promise<boolean> {
     const lua = `
       if redis.call("get", KEYS[1]) == ARGV[1] then
         return redis.call("expire", KEYS[1], ARGV[2])
       else
         return 0
       end
     `;
     const res = await this.redis.eval(lua, 1, key, token, ttlSeconds);
     return res === 1;
   }
   ```
4. In `markBulkAttendance()`:
   - Identify absent records: `const absentRecords = records.filter(r => r.status === 'ABSENT' || r.status === AttendanceStatus.ABSENT);`
   - After `await this.prisma.$transaction(...)` resolves:
     ```typescript
     let enqueuedCount = 0;
     let queueFailureCount = 0;
     if (this.attendanceAlertsQueue && absentRecords.length > 0) {
       for (const record of absentRecords) {
         const jobId = `attendance_alert__${branchId}__${record.studentId}__${date}`;
         try {
           await this.attendanceAlertsQueue.add(
             'send-absent-alert',
             {
               branchId,
               studentId: record.studentId,
               batchId,
               date,
               correlationId: `absence__${branchId}__${record.studentId}__${date}`,
             },
             {
               jobId,
               ...DEFAULT_BULLMQ_JOB_OPTIONS,
             }
           );
           enqueuedCount++;
         } catch (err: any) {
           queueFailureCount++;
           this.logger.error(
             `[ATTENDANCE_ALERT_ENQUEUE_FAILED] Failed to enqueue alert for student ${record.studentId} on ${date} (branch ${branchId}): ${err?.message || err}`
           );
         }
       }
     }
     ```
   - Return `{ success: true, count: records.length, absentCount: absentRecords.length, enqueuedCount, queueFailureCount }`.
5. Implement `reconcileAbsentAlerts(branchId: string, dateInput?: string | Date)`:
   - Date validation: If `dateInput` is provided, validate format `YYYY-MM-DD` and validity. If invalid, throw `BadRequestException`. If omitted, default to current IST date.
   - Acquire hardened Redis mutex lock using `randomUUID()` token:
     ```typescript
     const lockKey = `lock:attendance_reconciliation:${branchId}:${targetDate}`;
     const lockToken = randomUUID();
     const acquired = await this.acquireReconciliationLock(lockKey, lockToken, 30);
     if (!acquired) {
       this.logger.warn(`Reconciliation already in progress for branch ${branchId} on date ${targetDate}. Skipping concurrent run.`);
       return { checked: 0, enqueued: 0, skipped: 0, errors: 0, concurrentSkipped: true };
     }
     ```
   - Setup non-overlapping heartbeat lease-renewal timer with observable lease loss:
     ```typescript
     let leaseLost = false;
     let isRenewing = false;
     let heartbeatTimeout: NodeJS.Timeout | null = null;
     let heartbeatRunning = true;

     const renewLease = async () => {
       if (!heartbeatRunning || isRenewing) return;
       isRenewing = true;
       try {
         const extended = await this.extendReconciliationLock(lockKey, lockToken, 30);
         if (!extended) {
           leaseLost = true;
           this.logger.error(`[ReconciliationLeaseLost] Lock lease lost for ${lockKey}. Halting reconciliation.`);
           return;
         }
       } catch (err: any) {
         leaseLost = true;
         this.logger.error(`[ReconciliationHeartbeatError] Failed to renew lock lease: ${err?.message}. Halting reconciliation.`);
         return;
       } finally {
         isRenewing = false;
         if (heartbeatRunning && !leaseLost) {
           heartbeatTimeout = setTimeout(renewLease, 10000);
         }
       }
     };

     heartbeatTimeout = setTimeout(renewLease, 10000);
     ```
   - In `try ... finally`:
     - Fetch all `AttendanceRecord` where `branchId = branchId`, `date = dateObj`, and `status = 'ABSENT'`.
     - Chunk records into bounded batches (50 records per chunk).
     - Before each chunk:
       ```typescript
       if (leaseLost || !(await this.isLockOwner(lockKey, lockToken))) {
         leaseLost = true;
         this.logger.error(`[LockOwnershipLost] Pre-mutation check failed for ${lockKey}. Halting reconciliation.`);
         break;
       }
       ```
     - For each record:
       - If `leaseLost`, break.
       - Verify student is active (`!deletedAt && status === 'ENROLLED'`).
       - Normalize and deduplicate guardian phones (retain only primary guardian per unique normalized phone number).
       - Evaluate coverage per guardian:
         - Positive terminal delivery: `status === 'SENT'` with `metadata.deliveryStatus === 'SIMULATED'` or `metadata.deliveryStatus === 'GATEWAY_ACCEPTED'`, or `status === 'DELIVERED'`.
         - In-flight check for `QUEUED`: If a notification has `status === 'QUEUED'`, check `const job = await this.attendanceAlertsQueue.getJob(jobId);`. If `job` state is `'active'`, `'waiting'`, or `'delayed'`, guardian is covered (in-flight). If `job` is null or failed, guardian is uncovered (stale QUEUED record).
         - Permanent failure check: If notification has `status === 'FAILED'` with `metadata.failureType === 'DEFINITIVE_REJECTION'` (or `metadata.isAmbiguous === false`), guardian is permanently failed; reconciliation **must never** re-enqueue this guardian, preventing endless cron re-enqueuing.
         - Ambiguous / transient failure check: If notification has `status === 'FAILED'` with `metadata.failureType === 'AMBIGUOUS_TIMEOUT'` (or `metadata.isAmbiguous === true`), guardian is uncovered (retryable) if `(metadata?.attemptsMade ?? 1) < 3`; otherwise exhausted.
         - If all eligible guardians are covered, permanently rejected, or exhausted: skip student (`skipped++`).
         - If at least one eligible guardian is uncovered (retryable):
           - Remove stale `failed` or `completed` job if present: `if (job && (state === 'failed' || state === 'completed')) await job.remove();`
           - **Per-Student Error Resilience**:
             ```typescript
             try {
               await this.attendanceAlertsQueue.add(
                 'send-absent-alert',
                 jobData,
                 { jobId: `attendance_alert__${branchId}__${record.studentId}__${targetDate}`, ...DEFAULT_BULLMQ_JOB_OPTIONS }
               );
               enqueued++;
             } catch (err: any) {
               errors++;
               this.logger.error(`[ReconciliationEnqueueError] Failed to re-enqueue alert for student ${record.studentId}: ${err?.message}`);
             }
             ```
     - In `finally`:
       `heartbeatRunning = false;`
       `if (heartbeatTimeout) clearTimeout(heartbeatTimeout);`
       `if (!leaseLost) await this.releaseReconciliationLock(lockKey, lockToken);`
   - Return `{ checked: absentRecords.length, enqueued, skipped, errors }`.
6. Implement scheduled reconciliation:
   ```typescript
   @Cron('0 15,18 * * *', { timeZone: 'Asia/Kolkata' })
   async handleScheduledReconciliation() {
     const now = new Date();
     const formatter = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' });
     const todayIST = formatter.format(now);
     const activeBranches = await this.prisma.branch.findMany({ where: { status: 'ACTIVE' }, select: { id: true, name: true } });
     for (const branch of activeBranches) {
       try {
         const res = await this.reconcileAbsentAlerts(branch.id, todayIST);
         this.logger.log(`[ScheduledReconciliation] branch=${branch.id} (${branch.name}) date=${todayIST} checked=${res.checked} enqueued=${res.enqueued} skipped=${res.skipped}`);
       } catch (err: any) {
         this.logger.error(`[ScheduledReconciliationError] branch=${branch.id}: ${err?.message}`);
       }
     }
   }
   ```

### Task 3: Attendance Controller Operational Endpoint & Date Validation (`ATT-01`)
**Files**:
- `apps/backend/src/modules/attendance/dto/reconcile-alerts.dto.ts`
- `apps/backend/src/modules/attendance/attendance.controller.ts`
1. Create `ReconcileAlertsDto`:
   ```typescript
   import { IsOptional, IsDateString, Matches } from 'class-validator';

   export class ReconcileAlertsDto {
     @IsOptional()
     @IsDateString({}, { message: 'date must be a valid ISO-8601 date string (YYYY-MM-DD)' })
     @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'date must match format YYYY-MM-DD' })
     date?: string;
   }
   ```
2. Add administrative reconciliation endpoint in `AttendanceController`:
   ```typescript
   @Post('reconcile-alerts')
   @CheckPolicies((ability) => ability.can(Action.Update, 'AttendanceRecord'))
   async reconcileAlerts(
     @ActiveBranch() branchId: string,
     @Body() dto: ReconcileAlertsDto
   ) {
     return this.attendanceService.reconcileAbsentAlerts(branchId, dto?.date);
   }
   ```
3. Validates unauthenticated requests return 401, unauthorized return 403, and active branch context is strictly scoped.

### Task 4: Hardened Attendance Alerts Processor (`ATT-02`, `ATT-03`)
**File**: `apps/backend/src/modules/notifications/processors/attendance-alerts.processor.ts`
1. Scoped `findFirst` student lookup:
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
2. Guards against missing, soft-deleted, or inactive students (`status !== 'ENROLLED'`).
3. Normalize and deduplicate guardian phone numbers (retain only primary guardian per unique phone).
4. Recipient-aware deduplication and dispatch loop:
   - For each guardian, check `successfulDelivery` (`status === 'SENT'` with `metadata.deliveryStatus === 'SIMULATED'` or `metadata.deliveryStatus === 'GATEWAY_ACCEPTED'`, or `status === 'DELIVERED'`).
   - Skip if positive terminal delivery exists (0 provider calls).
   - Check if guardian has prior `status === 'FAILED'` with `metadata.failureType === 'DEFINITIVE_REJECTION'`: skip dispatch (0 provider calls) as recipient is permanently rejected.
   - Dispatch external WhatsApp message, forwarding `correlationId: absence__${branchId}__${guardian.id}__${date}` in `payload.metadata`.
   - Resolve outcome using explicit, type-safe contract (`ProviderOutcome`):
     - Mock adapter: `send()` returns `true` $\rightarrow$ `status = 'SENT'` with `metadata.deliveryStatus = 'SIMULATED'`, `metadata.isSimulated = true`. (Never claims `GATEWAY_ACCEPTED` or `DELIVERED`).
     - Mock adapter: `send()` returns `false` $\rightarrow$ `status = 'FAILED'`, `metadata.deliveryStatus = 'FAILED'`, `metadata.failureType = 'DEFINITIVE_REJECTION'`, `metadata.isAmbiguous = false`.
     - Future live provider contract: parses `{ deliveryStatus: 'GATEWAY_ACCEPTED', isSimulated: false, messageId }` for forward compatibility (integration outside Phase 12.0.2).
     - On exception / timeout:
       - If network timeout / socket hangup (`ECONNABORTED`, `ETIMEDOUT`, `ECONNRESET`, `TimeoutError`, 502/503/504): `status = 'FAILED'`, `metadata.deliveryStatus = 'FAILED'`, `metadata.failureType = 'AMBIGUOUS_TIMEOUT'`, `metadata.isAmbiguous = true`.
       - If 4xx definitive rejection / invalid format: `status = 'FAILED'`, `metadata.deliveryStatus = 'FAILED'`, `metadata.failureType = 'DEFINITIVE_REJECTION'`, `metadata.isAmbiguous = false`.
   - Update existing `FAILED` or `QUEUED` record, or create a new `Notification` record.
   - If any guardian had an `AMBIGUOUS_TIMEOUT` (transient failure), increment `transientFailureCount++` and throw error at end of batch to schedule BullMQ exponential retry. If all failures were `DEFINITIVE_REJECTION`, do not throw error to BullMQ, avoiding futile retry loops on unfixable recipients.

### Task 5: Unit Test Suite for Attendance Service (`ATT-01`)
**File**: `apps/backend/src/modules/attendance/attendance.service.spec.ts`
1. Test: Enqueues absent alert jobs post-commit for records marked `ABSENT` with colon-free ID (`attendance_alert__...`).
2. Test: Ignores records marked `PRESENT`, `LATE`, or `EXCUSED` (0 jobs enqueued).
3. Test: Enqueue failure recovery: attendance commit succeeds even if queue throws.
4. Test: **Genuinely active job vs stale QUEUED notification**:
   - Case A (Active): Job is in BullMQ in `waiting` state $\rightarrow$ reconciliation detects in-flight job, skips re-enqueueing (`skipped: 1, enqueued: 0`).
   - Case B (Stale): DB has `status: 'QUEUED'` notification, but BullMQ has no active job $\rightarrow$ reconciliation recognizes stale record, treats guardian as uncovered, and re-enqueues job (`enqueued: 1`).
5. Test: **Hardened Redis lock ownership**: Releasing with matching token succeeds and deletes key; releasing with mismatching token returns false and preserves key.
6. Test: **Lock expiry & reacquisition race**: When lock expires and is acquired by Worker 2 with `token_2`, Worker 1 detects ownership mismatch via pre-mutation check, sets `leaseLost`, halts execution, and safe release fails without deleting Worker 2's lock.
7. Test: **Heartbeat lease loss & work halting**: Heartbeat renewal failure sets `leaseLost` and halts subsequent batch processing.
8. Test: **Non-overlapping heartbeat renewals**: Heartbeat renewal scheduling prevents overlapping async executions.
9. Test: **Per-student enqueue error resilience**: When one student's `queue.add` throws, `errors` is incremented and reconciliation continues processing subsequent students.
10. Test: **Concurrent reconciliation safety**: When two reconciliation calls run concurrently, the second call detects active Redis lock and returns `concurrentSkipped: true` without disturbing active jobs.
11. Test: **Partial guardian coverage during reconciliation**: Student with G1 (SIMULATED) and G2 (FAILED transient) is detected as uncovered and re-enqueued (`enqueued: 1`).
12. Test: **Permanent failure suppression during reconciliation**: Student whose guardian has `status: 'FAILED'` with `metadata.failureType === 'DEFINITIVE_REJECTION'` is skipped by reconciliation (not re-enqueued, preventing infinite cron loops).
13. Test: **Transient failure bounded retry during reconciliation**: Student whose guardian has `status: 'FAILED'` with `metadata.failureType === 'AMBIGUOUS_TIMEOUT'` and `attemptsMade < 3` is detected as uncovered and re-enqueued.
14. Test: **Re-enqueue behavior with colon-free BullMQ job ID**: Stale `failed` or `completed` job is removed and re-added; `active`/`waiting` job is preserved.
15. Test: **Input date validation**: Reconcile method throws `BadRequestException` on invalid date format.

### Task 6: Unit Test Suite for Attendance Alerts Processor (`ATT-02`, `ATT-03`)
**File**: `apps/backend/src/modules/notifications/processors/attendance-alerts.processor.spec.ts`
1. Test: **Truthful mock delivery status**: Mock provider dispatch creates notification with `status: 'SENT'` and `metadata.deliveryStatus = 'SIMULATED'`, `isSimulated = true` (does not falsely claim `GATEWAY_ACCEPTED` or `DELIVERED`).
2. Test: **Future live contract parser compatibility**: Tests that the processor's outcome resolver parses `{ deliveryStatus: 'GATEWAY_ACCEPTED', isSimulated: false, messageId: '...' }` correctly as forward-compatible with future live adapters, without claiming a live adapter is implemented.
3. Test: **Ambiguous timeout outcome**: Provider timeout exception creates notification with `status: 'FAILED'`, `metadata.failureType = 'AMBIGUOUS_TIMEOUT'`, and `metadata.isAmbiguous = true`, allowing subsequent retry.
4. Test: **Definitive rejection outcome**: Provider 4xx error or false response creates notification with `status: 'FAILED'`, `metadata.failureType = 'DEFINITIVE_REJECTION'`, and `metadata.isAmbiguous = false`.
5. Test: **Permanent rejection skipping**: Prior `DEFINITIVE_REJECTION` record skips provider dispatch on subsequent job attempts (0 provider calls).
6. Test: **Non-blocking definitive rejection**: Job does not re-throw error to BullMQ if all failed recipients are definitive rejections, avoiding fruitless BullMQ retry loops.
7. Test: **Colon-free job ID handling**: Processor processes jobs with colon-free deterministic IDs without error.
8. Test: **failed-notification transient retry**: Prior `AMBIGUOUS_TIMEOUT` record does not suppress retry; updates status upon success.
9. Test: **queued-notification handling**: Prior `QUEUED` record does not suppress dispatch attempt; updates to `SENT` upon success.
10. Test: **already-delivered recipient skipping**: `SIMULATED`, `GATEWAY_ACCEPTED`, or `DELIVERED` record skips provider dispatch (0 provider calls).
11. Test: **partial delivery followed by retry**: G1 succeeds, G2 fails on Attempt 1; on Attempt 2, G1 is skipped and G2 is retried and succeeds.
12. Test: Correlation metadata forwarding: passes correlation metadata in provider payload.
13. Test: Guardian phone deduplication: primary guardian prioritized when phones match.
14. Test: Multi-session date deduplication: skips if guardian was already notified for that date.
15. Test: Soft-deleted / cross-branch student guard: skips processing if `findFirst` returns null.
16. Test: Non-enrolled student guard: skips processing if student status is `SUSPENDED`, `WITHDRAWN`, or `ALUMNI`.

### Task 7: Quality Gate & Documentation Updates
1. Register spec files in `apps/backend/package.json` test script.
2. Run backend test suite: ensure all 103 baseline tests + new tests pass 100% green.
3. Run frontend type check: ensure 0 errors.
4. Update `docs/docs.md` with attendance alert workflow details, queue options, colon-free job ID format, deduplication status rules, per-recipient retry safety, reconciliation endpoint, hardened Redis mutex locking, and provider delivery ambiguity boundary.
5. Update `docs/known-issues.md` marking `STUB-005` as `FIXED`.

---

## 4. Verification & Acceptance Criteria

- [ ] `AttendanceService.markBulkAttendance` detects `ABSENT` records and enqueues jobs with deterministic, colon-free IDs (`attendance_alert__${branchId}__${studentId}__${date}`) post-commit.
- [ ] Enqueueing catches queue errors without failing attendance marking, reporting failure count to caller.
- [ ] `AttendanceService.reconcileAbsentAlerts` is recipient-aware: evaluates each eligible guardian independently and re-enqueues if any eligible guardian is uncovered.
- [ ] `AttendanceService.reconcileAbsentAlerts` suppresses re-enqueuing for guardians with `DEFINITIVE_REJECTION` (permanent failures) to prevent infinite daily cron loops.
- [ ] Ambiguous timeouts are eligible for bounded reconciliation retries (`attemptsMade < 3`), and the residual duplicate-message risk is explicitly documented.
- [ ] One student-level BullMQ job coordinates delivery to all guardians of that student; already-delivered guardians are skipped, permanently rejected guardians are skipped, and uncovered guardians are retried.
- [ ] Per-student enqueue error resilience: individual queue failure does not abort remaining absent students during reconciliation.
- [ ] Reconciliation preserves primary-phone deduplication so identical phone numbers do not receive duplicate messages.
- [ ] QUEUED status policy is reconciled: distinguishes genuinely active BullMQ jobs from stale orphaned records using BullMQ state checks.
- [ ] Hardened Redis lock: acquires with unique `randomUUID()` token, releases safely via Lua script matching token, and extends lease via non-overlapping heartbeat timer every 10s.
- [ ] Pre-mutation token verification checks `isLockOwner` before each chunk and student, halting immediately if lock was reacquired.
- [ ] Lock expiry and reacquisition race is verified by focused unit test.
- [ ] Concurrency safety & limits: Redis mutex lock and pre-mutation checks prevent concurrent runs from duplicating jobs under normal operation; limitations without storage-level fencing are explicitly documented.
- [ ] BullMQ deterministic job lifecycle: checks `getJob(jobId)` to safely remove stale `failed` or `completed` entries while leaving in-flight `waiting`/`active` jobs untouched.
- [ ] Operational reconciliation: administrative endpoint `POST /attendance/reconcile-alerts` validates date format via `ReconcileAlertsDto` and is guarded by `JwtAuthGuard`, `PoliciesGuard`, `Action.Update on AttendanceRecord`, and `@ActiveBranch`.
- [ ] Scheduled reconciliation: `handleScheduledReconciliation` uses `@Cron('0 15,18 * * *')` with `ScheduleModule` imported in `AttendanceModule` and iterates active branches in isolated contexts.
- [ ] Truthful delivery statuses: mock adapter records `status: 'SENT'` with `metadata.deliveryStatus = 'SIMULATED'` and `isSimulated: true`; future live provider contract parsed for forward compatibility without claiming live implementation; handset confirmation (`DELIVERED`) is never claimed without a verified DLR webhook.
- [ ] Ambiguous provider outcomes (timeouts, network drops) are classified as `AMBIGUOUS_TIMEOUT` with `isAmbiguous: true`, and the residual duplicate-message risk is explicitly documented.
- [ ] `AttendanceAlertsProcessor` queries student using `findFirst({ where: { id: studentId, branchId, deletedAt: null } })`.
- [ ] Non-enrolled students (`SUSPENDED`, `WITHDRAWN`, `ALUMNI`) are cleanly skipped.
- [ ] Deduplication correctly defines terminal delivery (`SIMULATED`, `GATEWAY_ACCEPTED`, `DELIVERED`) and does NOT suppress retries for transient failures or stale records.
- [ ] Retries are per-recipient aware: already-delivered recipients are skipped, failed/unprocessed recipients are retried.
- [ ] Permanent failure suppression during reconciliation is verified by focused unit test.
- [ ] Partial delivery followed by retry is verified by focused unit test.
- [ ] Partial guardian coverage during reconciliation is verified by focused unit test.
- [ ] BullMQ colon-free job-ID recovery across failed/completed states is verified by focused unit test.
- [ ] Zero schema migrations; existing PostgreSQL `NotificationStatus` enum preserved.
- [ ] All 103 backend baseline tests + new spec suites pass 100% green.
- [ ] Frontend TypeScript type check passes with 0 errors.
