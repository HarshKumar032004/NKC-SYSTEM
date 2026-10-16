# Phase 12.0.2 Execution Plan: Attendance Workflow Integrity & Absent Alert Coupling

**Phase**: `12.0.2`  
**Milestone**: `v6.0 (Production Completeness & Business Workflow Integrity)`  
**Requirements Addressed**: `ATT-01`, `ATT-02`, `ATT-03`  
**Dependencies**: `12.0.1`  
**Status**: Final Safety Review (Hardened Mutex with Token & Lease Renewal, Provider Delivery Ambiguity Analysis)  

---

## 1. Architectural Invariants & Safety Rules

### A. Post-Commit Enqueuing & Queue Failure Recovery (`ATT-01`)
- **Transaction Safety & Commit Invariant**:
  - In `AttendanceService.markBulkAttendance`, all attendance records are upserted inside `await this.prisma.$transaction(...)`.
  - Alert jobs must be enqueued strictly **after** this transaction commits successfully to PostgreSQL.
  - If the database transaction rolls back, zero jobs are enqueued.
- **Selective Filtering**: Only records with `record.status === AttendanceStatus.ABSENT` trigger job creation. Records marked `PRESENT`, `LATE`, or `EXCUSED` must never generate alerts.
- **Queue Payload & Deterministic ID**:
  ```typescript
  {
    branchId: string;
    studentId: string;
    batchId: string;
    date: string; // ISO format 'YYYY-MM-DD'
    idempotencyKey?: string;
  }
  ```
  Jobs are added with deterministic ID: `jobId: attendance-alert:${branchId}:${studentId}:${date}` to allow BullMQ to drop duplicate requests if marked concurrently.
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
       - Guardian is **COVERED** if notification has `status: 'DELIVERED'`, `metadata.deliveryStatus === 'SIMULATED'`, or a verified active `QUEUED` job.
       - Guardian is **UNCOVERED** if no notification exists, if only a `FAILED` notification exists, or if a `QUEUED` notification exists without an active BullMQ job (stale record).
    4. **Coverage Rule**: One guardian's `DELIVERED` or `SIMULATED` notification must **never** suppress alerts for another guardian whose delivery failed or never occurred.
       If **at least one eligible guardian is uncovered**, the student requires an alert job!
       If all eligible guardians are covered, the student is skipped.
- **Reconciled QUEUED Status Policy (Active In-Flight vs. Stale Orphaned Record)**:
  - When a guardian on date $D$ has a `Notification` with `status: 'QUEUED'`:
    1. Check backing job in BullMQ: `const existingJob = await this.attendanceAlertsQueue.getJob(jobId);`
    2. If `existingJob` exists and `await existingJob.getState()` is `'active'`, `'waiting'`, or `'delayed'`:
       $\rightarrow$ **Genuinely Active Job**: In-flight in queue. The guardian is considered **COVERED**; reconciliation will not re-enqueue or interfere.
    3. If `existingJob` is `null` OR its state is `'failed'` or `'completed'`:
       $\rightarrow$ **Stale Orphaned Record**: The BullMQ job was lost, pruned, or failed without completing notification delivery. The guardian is considered **UNCOVERED**.
       Reconciliation treats the guardian as needing delivery, removes any stale BullMQ job entry, and re-enqueues the job.
    4. When `AttendanceAlertsProcessor` processes the re-enqueued job, it recognizes that terminal delivery has not occurred, sends the WhatsApp message, and updates the stale `QUEUED` notification record to `DELIVERED` (or `SENT`+`SIMULATED`).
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
  - **Zero Duplicate Risk**: When the job executes, `AttendanceAlertsProcessor` checks PostgreSQL delivery state per recipient. Any guardian already marked `DELIVERED` or `SIMULATED` is skipped with 0 WhatsApp provider calls!
- **Hardened Redis Mutex Locking (Unique Token, Atomic Lua Release & Lease Renewal Heartbeat)**:
  - *Unique Lock Token*: Each reconciliation run generates a unique UUID (`randomUUID()`).
    Acquired via: `await this.redis.set(lockKey, lockToken, 'EX', 30, 'NX')`.
  - *Safe Atomic Release via Lua Script*:
    Releases the lock *only* if the stored token matches the caller's token:
    ```lua
    if redis.call("get", KEYS[1]) == ARGV[1] then
      return redis.call("del", KEYS[1])
    else
      return 0
    end
    ```
    Never unconditionally deletes a potentially expired or reacquired lock.
  - *Heartbeat Lease Renewal*:
    To prevent lock expiration during extensive reconciliation runs:
    - A heartbeat timer runs every 10 seconds (one-third of TTL).
    - Refreshes TTL back to 30 seconds via Lua script matching `lockToken`.
    - If the node crashes or process terminates, the heartbeat halts and Redis auto-expires the lock within 30 seconds.
    - Cleared in `finally` block before safe atomic lock release.
  - *Bounded-Batch Processing*:
    Processes records in bounded batches (e.g. 50 records per chunk), checking lock validity before each chunk to halt immediately if the lock was lost.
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
    1. `status === 'DELIVERED'` (live provider delivery confirmed).
    2. `status === 'SENT'` AND `metadata.deliveryStatus === 'SIMULATED'` (successful mock/simulation delivery).
  - *Statuses that DO NOT suppress retry (Must Proceed to Dispatch)*:
    1. `status === 'FAILED'` (prior attempt failed; guardian has NOT received the alert).
    2. `status === 'QUEUED'` (job is waiting/unprocessed; delivery has not completed).
    3. `status === 'SENT'` with `metadata.deliveryStatus !== 'SIMULATED'` (unconfirmed or non-terminal).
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
    If `successfulDelivery` exists, skip external dispatch. If `null`, proceed with delivery attempt even if a `FAILED` or `QUEUED` notification exists for that guardian on that date.

---

### C. External Provider Delivery Ambiguity, Per-Recipient Retry Safety & Status Truthfulness (`ATT-03`)
- **Inspection of Provider Interfaces for Idempotency Support**:
  - `NotificationPayload` in `notification-provider.interface.ts` accepts an optional `metadata?: any` property.
  - In `AttendanceAlertsProcessor`, dispatch passes:
    ```typescript
    const idempotencyKey = `whatsapp:absence:${branchId}:${guardian.id}:${date}`;
    await this.whatsappProvider.send({
      to: guardian.phone,
      body: message,
      metadata: { idempotencyKey, studentId, date },
    });
    ```
- **Documented Distributed Systems Boundary (External Provider Delivery Ambiguity)**:
  - Third-party WhatsApp messaging APIs (e.g. Meta Cloud API, Gupshup, Interakt) do not participate in two-phase commit (2PC) with PostgreSQL.
  - **The Crash Window**:
    If a worker crashes or loses database connectivity in the microsecond window *after* the external provider accepts the HTTP message (HTTP 200) but *before* `prisma.notification.update/create` commits to PostgreSQL:
    - The WhatsApp message was already sent by the provider.
    - PostgreSQL has no recorded `DELIVERED` status.
    - Upon BullMQ retry or reconciliation, the system observes no `DELIVERED` record and retries delivery.
  - **Residual Duplicate-Delivery Risk**:
    Because the upstream provider API does not support transactional cancellation on worker crash, exactly-once delivery across external network boundaries during crash-recovery cannot be guaranteed. The system guarantees **at-least-once delivery**.
  - **Status and Logging Truthfulness**:
    - The processor records what actually occurred: if provider and DB write succeed, status is marked `DELIVERED` (or `SIMULATED`).
    - If provider returns false or throws, status is marked `FAILED` with the exact provider error.
    - Every retry increments `attemptsMade` and timestamps `lastAttemptAt`, preserving a truthful audit trail.
- **Per-Recipient Retry Safety**:
  - Each guardian is evaluated independently inside the dispatch loop:
    1. Check `successfulDelivery` for `guardian.id` on `date`.
    2. If already delivered or simulated: log skip and continue (0 provider calls).
    3. If not delivered (no record, `FAILED`, or `QUEUED`): attempt WhatsApp dispatch.
    4. Save delivery result (`DELIVERED`, `SENT`+`SIMULATED`, or `FAILED`).
  - **Partial Delivery Followed by Retry**:
    - If Guardian 1 succeeds and Guardian 2 fails on Attempt 1:
      - Guardian 1 notification = `DELIVERED`.
      - Guardian 2 notification = `FAILED`.
      - Processor throws error -> BullMQ schedules Attempt 2.
    - On Attempt 2:
      - Guardian 1 has `DELIVERED` -> skipped cleanly! No duplicate message.
      - Guardian 2 has `FAILED` -> retried! Provider is called.
      - Guardian 2 succeeds -> notification updated to `DELIVERED`.
      - Job completes with 0 errors.
    - **Decoupled from `attemptsMade`**: The evaluation relies on the per-recipient database state for `(branchId, recipientId, date)`, ensuring safety across worker restarts, process crashes, or manual retries.
- **Database Schema Immutability**:
  - In PostgreSQL `nkc_test` and `schema.prisma`, `enum NotificationStatus` is strictly `{ QUEUED, SENT, DELIVERED, FAILED }`.
  - Zero schema migrations will be run.
  - `SIMULATED` delivery status is tracked truthfully in `metadata.deliveryStatus = 'SIMULATED'` and `metadata.isSimulated = true`, setting DB `status = 'SENT'`.
- **Status Mapping Rules**:
  1. **Actual Provider Delivery**: `status: 'DELIVERED'`, `metadata: { deliveryStatus: 'DELIVERED', isSimulated: false, jobId, date, idempotencyKey }`.
  2. **Mock / Simulated Adapter Dispatch**: `status: 'SENT'`, `metadata: { deliveryStatus: 'SIMULATED', isSimulated: true, jobId, date, idempotencyKey }`.
  3. **Provider Failure / Exception**: `status: 'FAILED'`, `metadata: { deliveryStatus: 'FAILED', error: providerError, jobId, date, idempotencyKey }`.
- **Updating Existing Retriable Records**:
  When a retry succeeds, if an existing notification record for `(branchId, recipientId, date)` exists in `FAILED` or `QUEUED` state, update it in-place to `DELIVERED` (or `SENT`+`SIMULATED`), updating `metadata.attemptsMade`, `metadata.lastAttemptAt`, and clearing errors.

---

## 2. Affected Files

| File | Change Type | Description |
|---|---|---|
| `apps/backend/src/modules/attendance/attendance.module.ts` | **MODIFIED** | Register `ScheduleModule` and BullMQ `attendance-alerts` queue with default job options. |
| `apps/backend/src/modules/attendance/attendance.controller.ts` | **MODIFIED** | Add administrative `POST /attendance/reconcile-alerts` endpoint with `ReconcileAlertsDto` date validation, `@CheckPolicies`, and `@ActiveBranch`. |
| `apps/backend/src/modules/attendance/dto/reconcile-alerts.dto.ts` | **NEW** | DTO with `class-validator` validating date format `YYYY-MM-DD`. |
| `apps/backend/src/modules/attendance/attendance.service.ts` | **MODIFIED** | Inject `attendance-alerts` queue; extract `ABSENT` records post-commit; enqueue deterministic jobs; handle enqueue errors gracefully; implement recipient-aware `reconcileAbsentAlerts` natural outbox reconciliation; implement hardened Redis mutex lock with token, Lua script release, and lease renewal heartbeat; reconcile `QUEUED` status; implement BullMQ job lifecycle management; implement scheduled cron reconciliation. |
| `apps/backend/src/modules/notifications/processors/attendance-alerts.processor.ts` | **MODIFIED** | Scoped `findFirst` student lookup; active enrollment guard; phone normalization and primary-phone deduplication; recipient-aware date deduplication distinguishing terminal from retriable states; pass `idempotencyKey` in provider payload metadata; per-recipient retry safety; truthful status recording. |
| `apps/backend/src/modules/attendance/attendance.service.spec.ts` | **NEW** | Unit tests for `markBulkAttendance` verifying absent alert enqueuing, ignoring present/late records, queue error tolerance, recipient-aware reconciliation (partial guardian coverage), hardened Redis lock ownership (matching token deletes, mismatching token preserves), safe release, lease renewal heartbeat, active vs stale `QUEUED` status handling, and BullMQ job lifecycle handling (failed/completed re-enqueuing). |
| `apps/backend/src/modules/notifications/processors/attendance-alerts.processor.spec.ts` | **NEW** | Unit tests for `AttendanceAlertsProcessor` verifying live delivery, simulated mock dispatch, failed-notification retry, queued-notification handling, partial delivery followed by retry, already-delivered recipient skipping, idempotency key forwarding, phone deduplication, and student guards. |
| `apps/backend/package.json` | **MODIFIED** | Register `attendance.service.spec.ts` and `attendance-alerts.processor.spec.ts` in test script. |
| `docs/docs.md` | **MODIFIED** | Document attendance alert workflow, queue options, deduplication status rules, per-recipient retry safety, reconciliation endpoint, hardened Redis mutex locking, and provider delivery ambiguity boundary. |
| `docs/known-issues.md` | **MODIFIED** | Mark `STUB-005` as `FIXED`. |

---

## 3. Step-by-Step Implementation Tasks

### Task 1: Module, Queue and Scheduler Registration (`ATT-01`)
**File**: `apps/backend/src/modules/attendance/attendance.module.ts`
1. Import `ScheduleModule` from `@nestjs/schedule`.
2. Import `BullModule` from `@nestjs/bullmq` and `DEFAULT_BULLMQ_JOB_OPTIONS` from `../notifications/notifications.module`.
3. Add `ScheduleModule` and `BullModule.registerQueue({ name: 'attendance-alerts', defaultJobOptions: DEFAULT_BULLMQ_JOB_OPTIONS })` to `imports`.

### Task 2: Attendance Service Producer, Resilience, Hardened Lock, Reconciliation & Job Lifecycle (`ATT-01`)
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
         const jobId = `attendance-alert:${branchId}:${record.studentId}:${date}`;
         try {
           await this.attendanceAlertsQueue.add(
             'send-absent-alert',
             {
               branchId,
               studentId: record.studentId,
               batchId,
               date,
               idempotencyKey: `absence:${branchId}:${record.studentId}:${date}`,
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
   - Setup heartbeat lease-renewal timer:
     ```typescript
     const heartbeatInterval = setInterval(async () => {
       try {
         await this.extendReconciliationLock(lockKey, lockToken, 30);
       } catch (err: any) {
         this.logger.warn(`Failed to extend reconciliation lock heartbeat: ${err?.message}`);
       }
     }, 10000);
     ```
   - In `try ... finally`:
     - Fetch all `AttendanceRecord` where `branchId = branchId`, `date = dateObj`, and `status = 'ABSENT'`.
     - Process records in bounded chunks (50 records per chunk).
     - For each record:
       - Verify student is active (`!deletedAt && status === 'ENROLLED'`).
       - Normalize and deduplicate guardian phones (retain only primary guardian per unique normalized phone number).
       - Evaluate coverage per guardian:
         - Positive terminal delivery: `status === 'DELIVERED'` or `status === 'SENT'` with `metadata.deliveryStatus === 'SIMULATED'`.
         - In-flight check for `QUEUED`: If a notification has `status === 'QUEUED'`, check `const job = await this.attendanceAlertsQueue.getJob(jobId);`. If `job` state is `'active'`, `'waiting'`, or `'delayed'`, guardian is covered (in-flight). If `job` is null or failed, guardian is uncovered (stale QUEUED record).
         - If all eligible guardians covered: skip student (`skipped++`).
         - If at least one eligible guardian uncovered:
           - Remove stale `failed` or `completed` job if present: `if (job && (state === 'failed' || state === 'completed')) await job.remove();`
           - Enqueue job with deterministic `jobId`: `await this.attendanceAlertsQueue.add('send-absent-alert', jobData, { jobId, ...DEFAULT_BULLMQ_JOB_OPTIONS });`
           - Increment `enqueued++`.
     - In `finally`:
       `clearInterval(heartbeatInterval);`
       `await this.releaseReconciliationLock(lockKey, lockToken);`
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
   - For each guardian, check `successfulDelivery` (`status === 'DELIVERED'` or `status === 'SENT'` with `metadata.deliveryStatus === 'SIMULATED'`).
   - Skip if positive terminal delivery exists.
   - Dispatch external WhatsApp message, forwarding `idempotencyKey: whatsapp:absence:${branchId}:${guardian.id}:${date}` in `payload.metadata`.
   - Set truthful status: `DELIVERED` (live), `status: 'SENT'` with `metadata.deliveryStatus = 'SIMULATED'` (mock), or `FAILED`.
   - Update existing `FAILED` or `QUEUED` record, or create a new `Notification` record.
   - If any guardian fails, increment `failedCount` and throw error at end of batch to trigger BullMQ retry.

### Task 5: Unit Test Suite for Attendance Service (`ATT-01`)
**File**: `apps/backend/src/modules/attendance/attendance.service.spec.ts`
1. Test: Enqueues absent alert jobs post-commit for records marked `ABSENT`.
2. Test: Ignores records marked `PRESENT`, `LATE`, or `EXCUSED` (0 jobs enqueued).
3. Test: Enqueues with deterministic `jobId: attendance-alert:${branchId}:${studentId}:${date}`.
4. Test: **Enqueue failure recovery**: When `attendanceAlertsQueue.add()` throws, attendance upserts in PostgreSQL commit; returns `queueFailureCount: 1`.
5. Test: **Genuinely active job vs stale QUEUED notification**:
   - Case A (Active): Job is in BullMQ in `waiting` state $\rightarrow$ reconciliation detects in-flight job, skips re-enqueueing (`skipped: 1, enqueued: 0`).
   - Case B (Stale): DB has `status: 'QUEUED'` notification, but BullMQ has no active job $\rightarrow$ reconciliation recognizes stale record, treats guardian as uncovered, and re-enqueues job (`enqueued: 1`).
6. Test: **Hardened Redis lock ownership**: Releasing with matching token succeeds and deletes key; releasing with mismatching token returns false and preserves key.
7. Test: **Lock lease renewal**: Heartbeat timer successfully renews lock TTL during execution.
8. Test: **Concurrent reconciliation safety**: When two reconciliation calls run concurrently, the second call detects active Redis lock and returns `concurrentSkipped: true` without disturbing jobs.
9. Test: **Repeated sequential reconciliation**: Calling reconciliation twice sequentially skips the second call because the job is already waiting in queue.
10. Test: **Partial guardian coverage during reconciliation**: Student with G1 (DELIVERED) and G2 (FAILED) is detected as uncovered and re-enqueued (`enqueued: 1`).
11. Test: **Re-enqueue behavior with existing BullMQ job ID**: Stale `failed` or `completed` job is removed and re-added; `active`/`waiting` job is preserved.
12. Test: **Input date validation**: Reconcile method throws `BadRequestException` on invalid date format.

### Task 6: Unit Test Suite for Attendance Alerts Processor (`ATT-02`, `ATT-03`)
**File**: `apps/backend/src/modules/notifications/processors/attendance-alerts.processor.spec.ts`
1. Test: **Live delivery**: Creates notification with `status: 'DELIVERED'` and `metadata.deliveryStatus = 'DELIVERED'`.
2. Test: **Simulated mock delivery**: Creates notification with `status: 'SENT'` and `metadata.deliveryStatus = 'SIMULATED'`, `isSimulated = true`.
3. Test: **Provider failure**: Creates notification with `status: 'FAILED'`, logs error, and throws exception for BullMQ retry.
4. Test: **failed-notification retry**: Prior `FAILED` record does not suppress retry; updates status to `DELIVERED` upon success.
5. Test: **queued-notification handling**: Prior `QUEUED` record does not suppress dispatch attempt; updates to `DELIVERED` upon success.
6. Test: **already-delivered recipient skipping**: `DELIVERED` or `SIMULATED` record skips provider dispatch (0 provider calls).
7. Test: **partial delivery followed by retry**: G1 succeeds, G2 fails on Attempt 1; on Attempt 2, G1 is skipped and G2 is retried and succeeds.
8. Test: **Idempotency key forwarding**: Forwards `idempotencyKey` in provider payload metadata.
9. Test: **Guardian phone deduplication**: Primary guardian prioritized when phones match.
10. Test: **Multi-session date deduplication**: Skips if guardian was already notified for that date.
11. Test: **Soft-deleted / cross-branch student guard**: Skips processing if `findFirst` returns null.
12. Test: **Non-enrolled student guard**: Skips processing if student status is `SUSPENDED`, `WITHDRAWN`, or `ALUMNI`.

### Task 7: Quality Gate & Documentation Updates
1. Register spec files in `apps/backend/package.json` test script.
2. Run backend test suite: ensure all 103 baseline tests + new tests pass 100% green.
3. Run frontend type check: ensure 0 errors.
4. Update `docs/docs.md` with attendance alert workflow details, deduplication status rules, per-recipient retry safety, reconciliation endpoint, hardened Redis mutex locking, and provider delivery ambiguity boundary.
5. Update `docs/known-issues.md` marking `STUB-005` as `FIXED`.

---

## 4. Verification & Acceptance Criteria

- [ ] `AttendanceService.markBulkAttendance` detects `ABSENT` records and enqueues jobs to `attendance-alerts` queue post-commit.
- [ ] Enqueueing catches queue errors without failing attendance marking, reporting failure count to caller.
- [ ] `AttendanceService.reconcileAbsentAlerts` is recipient-aware: evaluates each eligible guardian independently and re-enqueues if any eligible guardian is uncovered.
- [ ] Reconciliation preserves primary-phone deduplication so identical phone numbers do not receive duplicate messages.
- [ ] QUEUED status policy is reconciled: distinguishes genuinely active BullMQ jobs from stale orphaned records using BullMQ state checks.
- [ ] Hardened Redis lock: acquires with unique `randomUUID()` token, releases safely via Lua script matching token, and extends lease via heartbeat timer every 10s.
- [ ] Lock ownership, safe release, expiry, and lease renewal are verified by unit tests.
- [ ] Concurrency safety: Redis mutex lock (`SET lock:attendance_reconciliation:... EX 30 NX`) prevents concurrent runs from duplicating or removing active jobs.
- [ ] BullMQ deterministic job lifecycle: checks `getJob(jobId)` to safely remove stale `failed` or `completed` entries while leaving in-flight `waiting`/`active` jobs untouched.
- [ ] Operational reconciliation: administrative endpoint `POST /attendance/reconcile-alerts` validates date format via `ReconcileAlertsDto` and is guarded by `JwtAuthGuard`, `PoliciesGuard`, `Action.Update on AttendanceRecord`, and `@ActiveBranch`.
- [ ] Scheduled reconciliation: `handleScheduledReconciliation` uses `@Cron('0 15,18 * * *')` with `ScheduleModule` imported in `AttendanceModule` and iterates active branches in isolated contexts.
- [ ] External provider delivery ambiguity is documented: at-least-once delivery boundary, idempotency key forwarding, and truthful audit logging.
- [ ] `AttendanceAlertsProcessor` queries student using `findFirst({ where: { id: studentId, branchId, deletedAt: null } })`.
- [ ] Non-enrolled students (`SUSPENDED`, `WITHDRAWN`, `ALUMNI`) are cleanly skipped.
- [ ] Deduplication correctly defines terminal delivery (`DELIVERED`, `metadata.deliveryStatus = 'SIMULATED'`) and does NOT suppress `FAILED` or `QUEUED` retries.
- [ ] Retries are per-recipient aware: already-delivered recipients are skipped, failed/unprocessed recipients are retried.
- [ ] Partial delivery followed by retry is verified by focused unit test.
- [ ] Partial guardian coverage during reconciliation is verified by focused unit test.
- [ ] BullMQ job-ID recovery across failed/completed states is verified by focused unit test.
- [ ] Concurrency / repeated reconciliation behavior is verified by focused unit test.
- [ ] Zero schema migrations; existing PostgreSQL `NotificationStatus` enum preserved.
- [ ] All 103 backend baseline tests + new spec suites pass 100% green.
- [ ] Frontend TypeScript type check passes with 0 errors.
