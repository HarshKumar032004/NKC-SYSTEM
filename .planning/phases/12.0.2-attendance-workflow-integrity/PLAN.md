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
       - Guardian is **COVERED** if notification has `status: 'SENT'` with `metadata.deliveryStatus === 'SIMULATED'`, `status: 'DELIVERED'`, or a verified active in-flight `QUEUED` job.
       - Guardian is **PERMANENT_FAILURE (SUPPRESSED PERMANENTLY)** if notification has `status: 'FAILED'` with `metadata.failureType === 'DEFINITIVE_REJECTION'` (or `metadata.canRetry === false`). These failures (such as invalid phone number format, non-WhatsApp recipient, 4xx template rejection) cannot be resolved by re-sending. In Phase 12.0.2, automated scheduled reconciliation, administrative reconciliation (`POST /attendance/reconcile-alerts`), and BullMQ **strictly and unconditionally suppress** these records. Retroactive re-authorization of permanently rejected alerts for the same historical absence date is explicitly deferred to a future phase.
       - Guardian is **EXHAUSTED (SUPPRESSED AT CAP)** if notification has `status: 'FAILED'` with `(metadata.attemptsMade ?? 0) >= MAX_ALERT_ATTEMPTS` (where `MAX_ALERT_ATTEMPTS = 3`). The single cumulative retry budget has been exhausted for this absence date; reconciliation will not re-enqueue.
       - Guardian is **UNCOVERED (RETRYABLE)** if no notification exists, if a stale `QUEUED` notification exists without an active BullMQ job, or if an ambiguous/transient failure exists (`metadata.failureType === 'AMBIGUOUS_TIMEOUT'` or `'UNCLASSIFIED_FAILURE'`) whose attempt count is below the cap: `(metadata.attemptsMade ?? 0) < MAX_ALERT_ATTEMPTS`.
    4. **Coverage & Enqueue Invariant**:
       - One guardian's successful delivery must **never** suppress alerts for another guardian whose delivery failed or never occurred.
       - If **at least one eligible guardian is uncovered (retryable)**, the student requires an alert job!
       - If all eligible guardians are covered, permanently rejected, or exhausted, the student is skipped (counted in metrics).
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
- **Deduplication Correctness — Precise Status & Attempt Rules**:
  - *Statuses counting as Successful Deduplication (Suppress External Dispatch)*:
    1. `status === 'SENT'` AND `metadata.deliveryStatus === 'SIMULATED'` (successful mock/simulation delivery).
    2. `status === 'DELIVERED'` (handset delivery receipt confirmed by webhook or historical data).
  - *Statuses counting as Permanent / Exhausted Suppression (Suppress External Dispatch)*:
    1. `status === 'FAILED'` AND `metadata.failureType === 'DEFINITIVE_REJECTION'` (definitive rejection; permanently suppressed across all triggers in Phase 12.0.2; retroactive correction workflow deferred).
    2. `status === 'FAILED'` AND `(metadata.attemptsMade ?? 0) >= MAX_ALERT_ATTEMPTS` (cumulative retry budget exhausted).
  - *Statuses that DO NOT suppress retry (Must Proceed to Dispatch)*:
    1. `status === 'FAILED'` with `metadata.failureType === 'AMBIGUOUS_TIMEOUT'` or `'UNCLASSIFIED_FAILURE'` AND `(metadata.attemptsMade ?? 0) < MAX_ALERT_ATTEMPTS` (transient failure below cap).
    2. `status === 'QUEUED'` (stale record without active job; delivery not completed).
    3. No prior notification record exists for this guardian on this date.
  - *Deterministic Multi-Record Deduplication Strategy (No Arbitrary `findFirst`)*:
    In the absence of a database-level unique constraint on `(branchId, recipientId, date)`, multiple notification records may exist (e.g. from historical retries, duplicate enqueue triggers, or partial inserts). Relying on an arbitrary `findFirst` is non-deterministic and unsafe.
    Instead, query all matching records ordered deterministically:
    ```typescript
    const matchingRecords = await this.prisma.notification.findMany({
      where: {
        branchId,
        recipientId: guardian.id,
        metadata: {
          path: ['date'],
          equals: date,
        },
      },
      orderBy: { createdAt: 'desc' },
    });
    ```
    Evaluate state across `matchingRecords` using a deterministic priority hierarchy:
    1. **Terminal Delivery Precedence**: If `matchingRecords.some(r => r.status === 'DELIVERED' || (r.status === 'SENT' && (r.metadata as any)?.deliveryStatus === 'SIMULATED'))`, delivery is complete; skip external dispatch (0 provider calls).
    2. **Definitive Rejection Precedence**: If `matchingRecords.some(r => (r.metadata as any)?.failureType === 'DEFINITIVE_REJECTION')`, recipient is permanently rejected; skip external dispatch (0 provider calls; strictly suppressed across all Phase 12.0.2 triggers; retroactive override deferred).
    3. **Monotonic Cumulative Attempt Consolidation**: Consolidate attempt counts across all matching records:
       ```typescript
       const maxRecordedAttempts = matchingRecords.reduce((max, r) => {
         const attempts = (r.metadata as Record<string, any>)?.attemptsMade ?? 0;
         return Math.max(max, attempts);
       }, 0);
       const cumulativeAttempts = Math.max(maxRecordedAttempts, matchingRecords.length);
       ```
    4. **Retry Budget Check**: If `cumulativeAttempts >= MAX_ALERT_ATTEMPTS (3)`, the budget is exhausted; skip external dispatch (0 provider calls).
    5. **Proceed with Delivery**: If none of the above apply (e.g. 0 records, stale `QUEUED`, or transient `FAILED` with `cumulativeAttempts < 3`), proceed with attempt reservation and delivery.

---

### C. Actual WhatsApp Adapter Verification, Ambiguous Outcomes & Delivery Truthfulness (`ATT-03`)
- **Verification of Actual WhatsApp Adapter in Codebase**:
  - `WhatsAppProvider` in `apps/backend/src/modules/notifications/providers/whatsapp.provider.ts` is strictly an **in-memory mock/placeholder adapter**.
  - Its `send(payload)` method returns `Promise<boolean>`: it logs messages to `Logger` and returns `true`. No external HTTP requests are made, and no live credentials exist in `env.schema.ts`.
  - **Explicit, Type-Safe Discriminated Union (`ProviderOutcome`)**:
    The processor resolves provider execution outcomes via a genuinely type-safe discriminated union:
    ```typescript
    export type ProviderOutcome =
      | {
          outcome: 'SUCCESS';
          deliveryStatus: 'SIMULATED';
          isSimulated: true;
          messageId?: string;
        }
      | {
          outcome: 'DEFINITIVE_REJECTION';
          failureType: 'DEFINITIVE_REJECTION';
          isAmbiguous: false;
          canRetry: false;
          error: string;
        }
      | {
          outcome: 'AMBIGUOUS_TIMEOUT';
          failureType: 'AMBIGUOUS_TIMEOUT';
          isAmbiguous: true;
          canRetry: true;
          error: string;
        }
      | {
          outcome: 'UNCLASSIFIED_FAILURE';
          failureType: 'UNCLASSIFIED_FAILURE';
          isAmbiguous: true;
          canRetry: true;
          isUnclassified: true;
          error: string;
        };
    ```
  - **Typed Outcome Resolver (`resolveProviderOutcome`)**:
    Compatible with existing `WhatsAppProvider.send(): Promise<boolean>` and error boundaries:
    ```typescript
    export function resolveProviderOutcome(
      sendResult: boolean | null | undefined,
      thrownError?: any
    ): ProviderOutcome {
      if (!thrownError) {
        if (sendResult === true) {
          return {
            outcome: 'SUCCESS',
            deliveryStatus: 'SIMULATED',
            isSimulated: true,
          };
        }
        return {
          outcome: 'DEFINITIVE_REJECTION',
          failureType: 'DEFINITIVE_REJECTION',
          isAmbiguous: false,
          canRetry: false,
          error: 'Provider returned false',
        };
      }

      const errMsg = thrownError?.message || String(thrownError);
      const code = thrownError?.code || thrownError?.name || '';
      const status = thrownError?.status || thrownError?.response?.status;

      // 1. Ambiguous transport/socket timeouts:
      if (
        code === 'ECONNABORTED' ||
        code === 'ETIMEDOUT' ||
        code === 'ECONNRESET' ||
        code === 'TimeoutError' ||
        errMsg.toLowerCase().includes('timeout') ||
        errMsg.toLowerCase().includes('socket hang up') ||
        status === 504 ||
        status === 502
      ) {
        return {
          outcome: 'AMBIGUOUS_TIMEOUT',
          failureType: 'AMBIGUOUS_TIMEOUT',
          isAmbiguous: true,
          canRetry: true,
          error: errMsg,
        };
      }

      // 2. Definitive rejections (HTTP 4xx or invalid phone format):
      if (
        (typeof status === 'number' && status >= 400 && status < 500) ||
        errMsg.toLowerCase().includes('invalid phone') ||
        errMsg.toLowerCase().includes('invalid recipient') ||
        errMsg.toLowerCase().includes('template')
      ) {
        return {
          outcome: 'DEFINITIVE_REJECTION',
          failureType: 'DEFINITIVE_REJECTION',
          isAmbiguous: false,
          canRetry: false,
          error: errMsg,
        };
      }

      // 3. Unclassified exceptions (unexpected server/runtime error):
      return {
        outcome: 'UNCLASSIFIED_FAILURE',
        failureType: 'UNCLASSIFIED_FAILURE',
        isAmbiguous: true,
        canRetry: true,
        isUnclassified: true,
        error: errMsg,
      };
    }
    ```
  - **Placeholder Truthfulness**:
    - Current placeholder mock success is recorded strictly as `status: 'SENT'` with `metadata.deliveryStatus = 'SIMULATED'` and `metadata.isSimulated = true`.
    - No live provider integration is implemented or implied. Handset delivery confirmation (`DELIVERED`) is never claimed without an asynchronous verified delivery-receipt (DLR) webhook callback consumer.

- **Failure Handling Consistency**:
  Provider outcomes are categorized into three distinct behaviors across recipient dispatch, reconciliation, partial delivery, and tests:
  1. **Definitive Rejection (`DEFINITIVE_REJECTION`, `canRetry: false`, `isAmbiguous: false`)**:
     - *Semantics*: Invalid phone format, non-WhatsApp recipient, 4xx template error, or explicit provider false response. Handset delivery definitely did not occur, and re-attempting without data correction will fail identically every time.
     - *Dispatch Rule*: Must **never** be dispatched again by BullMQ retries or scheduled reconciliation.
     - *Processor Action*: Records `status: 'FAILED'`, `metadata.failureType = 'DEFINITIVE_REJECTION'`, `metadata.canRetry = false`. If all failed recipients of a student are definitive rejections, the processor does **not** throw to BullMQ, avoiding futile retry loops on unfixable recipients.
     - *Reconciliation Action*: Treated as `PERMANENT_FAILURE`. Reconciliation **never** re-enqueues these records, eliminating infinite cron loops.
     - *Explicit Deferral of Correction & Override Workflow*: In Phase 12.0.2, definitive rejections are strictly suppressed across BullMQ retries, scheduled reconciliation (`@Cron('0 15,18 * * *')`), and administrative reconciliation (`POST /attendance/reconcile-alerts`). Neither scheduled nor administrative reconciliation supports an override in this phase. Correcting the guardian's phone number or template configuration in Student Management applies to future attendance dates. Re-authorizing an alert for the same historical absence date requires an explicit administrative override action (e.g. an administrative endpoint or parameter to reset or archive the prior `DEFINITIVE_REJECTION` notification), which is explicitly deferred to a future phase.
  2. **Ambiguous Transport Timeout (`AMBIGUOUS_TIMEOUT`, `canRetry: true`, `isAmbiguous: true`)**:
     - *Semantics*: Connection timed out or dropped after request transmission (`ECONNABORTED`, `ETIMEDOUT`, `ECONNRESET`, 502/504).
     - *Dispatch Rule*: Allowed to retry within the single unified retry budget.
     - *Processor Action*: Records `status: 'FAILED'`, `metadata.failureType = 'AMBIGUOUS_TIMEOUT'`, `metadata.isAmbiguous = true`. Throws error to BullMQ to execute exponential backoff retry.
     - *Reconciliation Action*: Eligible for bounded re-enqueueing if cumulative `metadata.attemptsMade < MAX_ALERT_ATTEMPTS`.
     - *Residual Duplicate Risk (Documented)*: If the external gateway processed the payload before the timeout, retrying may deliver a duplicate WhatsApp message. This trade-off is accepted to guarantee student absence awareness.
  3. **Unclassified Failure (`UNCLASSIFIED_FAILURE`, `canRetry: true`, `isAmbiguous: true`, `isUnclassified: true`)**:
     - *Semantics*: Unexpected runtime exceptions (e.g. HTTP 500, TypeError, JSON parsing error) that are neither an identifiable timeout nor an explicit 4xx rejection.
     - *Dispatch Rule*: Rather than silently masking the error as an ambiguous timeout or assuming permanent failure, the system explicitly records `metadata.failureType = 'UNCLASSIFIED_FAILURE'` with `metadata.isUnclassified = true`.
     - *Processor Action*: Treated as transient for retry purposes (throws error to BullMQ to allow recovery within the retry budget).
     - *Reconciliation Action*: Eligible for bounded retry if `metadata.attemptsMade < MAX_ALERT_ATTEMPTS`. If all attempts fail, marked as `EXHAUSTED` and logged with `[UNCLASSIFIED_ALERT_FAILURE]` for administrative review.

- **The Single Unified Retry Budget Policy & Concurrency-Safe Attempt Reservation**:
  - **Single Attempt Cap**: `MAX_ALERT_ATTEMPTS = 3` total attempts per guardian per absence date across both BullMQ retries and scheduled reconciliation.
  - **Authoritative Counter**: `Notification.metadata.attemptsMade` in PostgreSQL.
  - **Vulnerability of Non-Atomic Increment**: Under concurrent processor executions (e.g. BullMQ worker stall/reassignment, or reconciliation re-enqueue while an earlier job was delayed), reading `existingNotification.metadata.attemptsMade` and later updating after dispatch creates a classic read-modify-write race. Two concurrent workers could both observe `attemptsMade = 2`, both invoke `whatsappProvider.send()`, and both persist `attemptsMade = 3`, resulting in 4 dispatches and breaching the cap!
  - **Concurrency-Safe Atomic Reservation via PostgreSQL Advisory Lock & Safe Parameterization**:
    To guarantee that the maximum of 3 provider invocations per guardian per absence date cannot be exceeded under concurrent execution, the processor reserves an attempt atomically in PostgreSQL before invoking the external provider:
    1. *Atomic Lock & Reservation Transaction*:
       Within `this.prisma.$transaction(async (tx) => { ... })`:
       - Construct the scoped lock key using string concatenation (incorporating both guardian ID and absence date):
         ```typescript
         const guardianKey = `${guardian.id}:${date}`;
         ```
       - Acquire a transaction-scoped advisory lock using Prisma's `tx.$queryRaw` with safely parameterized tagged template SQL:
         ```typescript
         await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${branchId}), hashtext(${guardianKey}));`;
         ```
         *API and Syntax Rationale*:
         - **`tx.$queryRaw` vs `tx.$executeRaw`**: Prisma's `$queryRaw` is the correct API for executing SQL `SELECT` statements (including database functions returning rows or void). Prisma safely parameterizes `${branchId}` and `${guardianKey}` into native SQL bind variables (`$1`, `$2`), preventing SQL injection. In contrast, `tx.$executeRaw` is intended only for DML statements (`UPDATE`, `DELETE`, `INSERT`) expecting an affected row count (`int`); executing a `SELECT` statement through `$executeRaw` can produce driver-level anomalies or unexpected return values.
         - **Key Concatenation vs Logical OR**: The key expression uses string concatenation `${guardian.id}:${date}` (never JavaScript logical OR `${guardian.id || ':' || date}`, which short-circuited to `guardian.id` because UUID strings are truthy, mistakenly dropping the delimiter and absence date).
         - **Branch Scoping & PostgreSQL 64-Bit Keyspace**:
           `pg_advisory_xact_lock(int4, int4)` takes two 32-bit signed integers:
           - Parameter 1: `hashtext(${branchId})` strictly scopes the lock namespace to the branch, guaranteeing multi-tenant isolation with zero cross-branch lock conflicts (collision probability across 32-bit integer space is $\approx 2^{-32}$).
           - Parameter 2: `hashtext(${guardianKey})` hashes the combined recipient UUID and date string.
         - **PostgreSQL Hash-Collision Considerations**:
           - *Probability*: Within a single branch on a given date, for $N \approx 1,000$ absent alert recipients, the birthday collision probability across signed 32-bit integer space ($2^{32} \approx 4.29 \times 10^9$) is $\approx 1.16 \times 10^{-4}$ (or $2.3 \times 10^{-10}$ for any specific pair).
           - *Impact is Completely Benign*: PostgreSQL advisory locks serialize transaction execution order; they do not alter query semantics or filter database rows. If two distinct recipients within the same branch on the same date produce colliding 32-bit hashes, the second transaction merely serializes (waits < 5ms) behind the first. Once acquired, subsequent queries evaluate exact UUID equality (`recipientId: guardian.id`) and exact date equality (`metadata.date = date`), NOT hashes. Thus, there is ZERO data leakage, ZERO state corruption, and ZERO incorrect counter increment.
       - Query current `Notification` records deterministically without relying on an arbitrary `findFirst`:
         ```typescript
         const matchingRecords = await tx.notification.findMany({
           where: {
             branchId,
             recipientId: guardian.id,
             metadata: {
               path: ['date'],
               equals: date,
             },
           },
           orderBy: { createdAt: 'desc' },
         });
         ```
       - Evaluate delivery and attempt state deterministically:
         - If already delivered (`matchingRecords.some(r => r.status === 'DELIVERED' || (r.status === 'SENT' && (r.metadata as any)?.deliveryStatus === 'SIMULATED'))`), abort with `{ canDispatch: false, reason: 'ALREADY_DELIVERED' }`.
         - If permanently rejected (`matchingRecords.some(r => (r.metadata as any)?.failureType === 'DEFINITIVE_REJECTION')`), abort with `{ canDispatch: false, reason: 'DEFINITIVE_REJECTION' }`.
         - Consolidate cumulative attempts across all matching records:
           ```typescript
           const maxRecordedAttempts = matchingRecords.reduce((max, r) => {
             const attempts = (r.metadata as Record<string, any>)?.attemptsMade ?? 0;
             return Math.max(max, attempts);
           }, 0);
           const cumulativeAttempts = Math.max(maxRecordedAttempts, matchingRecords.length);
           ```
         - If `cumulativeAttempts >= MAX_ALERT_ATTEMPTS (3)`, abort with `{ canDispatch: false, reason: 'CAP_EXHAUSTED' }`.
       - *Deterministic Authoritative Record Selection & Attempt Reservation*:
         - Compute reserved attempts: `reservedAttempts = cumulativeAttempts + 1`.
         - If `matchingRecords.length > 0`:
           Designate `authoritativeRecord = matchingRecords[0]` (the most recently created record, deterministic via `orderBy: { createdAt: 'desc' }`).
           Update authoritative record in-place:
           ```typescript
           await tx.notification.update({
             where: { id: authoritativeRecord.id },
             data: {
               status: 'QUEUED',
               metadata: {
                 ...(authoritativeRecord.metadata as object),
                 date,
                 studentId,
                 recipientPhone: guardian.phone,
                 attemptsMade: reservedAttempts,
                 lastAttemptAt: new Date().toISOString(),
                 isReserved: true,
               },
             },
           });
           ```
         - If `matchingRecords.length === 0` (absent initial Notification record):
           Create a new authoritative record:
           ```typescript
           const authoritativeRecord = await tx.notification.create({
             data: {
               branchId,
               channel: NotificationChannel.WHATSAPP,
               recipientId: guardian.id,
               recipientPhone: guardian.phone,
               status: NotificationStatus.QUEUED,
               metadata: {
                 date,
                 studentId,
                 recipientPhone: guardian.phone,
                 attemptsMade: 1,
                 lastAttemptAt: new Date().toISOString(),
                 isReserved: true,
               },
             },
           });
           ```
       - Commit transaction, returning `{ canDispatch: true, authoritativeId: authoritativeRecord.id }`.
    2. *Outside the Transaction*:
       - If `canDispatch === true`: Invoke `whatsappProvider.send()` outside the database transaction (preventing database connection pool starvation during external HTTP I/O). Resolve outcome via `resolveProviderOutcome` and update the reserved authoritative notification record (`where: { id: authoritativeId }`) with final outcome (`SENT` + `SIMULATED`, or `FAILED` with `failureType`).
       - If `canDispatch === false`: Cleanly skip provider dispatch (0 provider calls).
  - **Enforcement Under Concurrency**:
    - **Absent Initial Notification Record (Attempt 1)**: When Worker 1 and Worker 2 run concurrently with 0 records in PostgreSQL, the advisory lock serializes their transactions. Worker 1 enters, finds 0 records, creates record 1 with `attemptsMade: 1`, commits, and calls provider. Worker 2 waits on the advisory lock. Upon lock acquisition, Worker 2 executes `findMany` and observes record 1. Depending on timing: if Worker 1 already succeeded, Worker 2 detects `ALREADY_DELIVERED` and skips (0 calls); if Worker 1 is in-flight, Worker 2 detects existing reservation and serializes without creating duplicate records or double-dispatching attempt 1.
    - **Retry Budget Cap Enforcement (`attemptsMade = 2` -> Attempt 3)**: If Worker 1 and Worker 2 run concurrently at `attemptsMade = 2`:
      - Worker 1 acquires the advisory lock, sees `cumulativeAttempts = 2`, commits `attemptsMade = 3`.
      - Worker 2 waits on the advisory lock. Upon lock acquisition, Worker 2 runs `findMany`, evaluates `cumulativeAttempts = 3`, detects cap exhaustion (`cumulativeAttempts >= 3`), and immediately aborts dispatch without invoking the provider. Total provider invocations = exactly 3, never 4.
  - **Relationship to BullMQ `job.attemptsMade`**:
    BullMQ's `job.attemptsMade` tracks student-level job attempts in Redis, which reset when jobs are re-enqueued. PostgreSQL `Notification.metadata.attemptsMade` tracks cumulative per-guardian dispatches.
  - **Enforcement in Reconciliation**:
    Before re-enqueuing, reconciliation checks `(existingNotification?.metadata?.attemptsMade ?? 0) >= MAX_ALERT_ATTEMPTS`. If reached, the recipient is treated as `EXHAUSTED` and suppressed from re-enqueueing.
  - **Zero Database Schema Migrations & Invariants Preserved**:
    PostgreSQL native advisory locks (`pg_advisory_xact_lock`) require zero schema migrations. Multi-tenancy branch isolation is preserved (`branchId` hashed into lock key and scoped in queries). The documented Redis TOCTOU limitation for reconciliation is preserved without change (reconciliation queue mutations acknowledge the TOCTOU window, while processor attempt caps are enforced by PostgreSQL ACID serialization).

- **Per-Recipient Retry Safety & Partial Delivery Handling**:
  - A single student-level BullMQ job safely coordinates dispatch to all guardians of that student:
    - The worker iterates each eligible guardian independently.
    - For each guardian, checks `successfulDelivery` in PostgreSQL on `date` (`status === 'DELIVERED'` or `status === 'SENT'` with `metadata.deliveryStatus === 'SIMULATED'`).
    - If already delivered: log skip and continue (0 provider calls).
    - If permanently rejected (`DEFINITIVE_REJECTION`) or exhausted (`attemptsMade >= 3`): log skip and continue (0 provider calls).
    - If uncovered (`null`, transient `FAILED` with attempts < 3, or stale `QUEUED`): attempt dispatch, incrementing `attemptsMade`.
    - Save delivery result (`SENT` + `SIMULATED`, or `FAILED` with classification).
  - **Partial Delivery Flow**:
    - If Guardian 1 succeeds (`SIMULATED`) and Guardian 2 experiences an ambiguous timeout on Attempt 1:
      - Guardian 1 notification = `SENT` (`SIMULATED`).
      - Guardian 2 notification = `FAILED` (`AMBIGUOUS_TIMEOUT`, `attemptsMade: 1`).
      - Processor throws error -> BullMQ schedules Attempt 2.
    - On Attempt 2:
      - Guardian 1 has `SIMULATED` $\rightarrow$ cleanly skipped (0 provider calls).
      - Guardian 2 has `AMBIGUOUS_TIMEOUT` and attempts < 3 $\rightarrow$ retried! Provider is called (`attemptsMade: 2`).
      - Guardian 2 succeeds $\rightarrow$ notification updated to `SENT` (`SIMULATED`).
      - Job completes with 0 errors.
  - **Audit Updating vs Insertion**:
    - When a retry succeeds, query for any existing notification for `(branchId, recipientId, date)`:
      - If an existing record is in `FAILED` or `QUEUED` state, update it in-place to `SENT` (`SIMULATED`), updating `metadata.attemptsMade`, `metadata.lastAttemptAt`, and clearing errors.
      - If no record exists, create a new `Notification` record.

---

## 2. Affected Files

| File | Change Type | Description |
|---|---|---|
| `apps/backend/src/modules/attendance/attendance.module.ts` | **MODIFIED** | Register `ScheduleModule` and BullMQ `attendance-alerts` queue with default job options. |
| `apps/backend/src/modules/attendance/attendance.controller.ts` | **MODIFIED** | Add administrative `POST /attendance/reconcile-alerts` endpoint with `ReconcileAlertsDto` date validation, `@CheckPolicies`, and `@ActiveBranch`. |
| `apps/backend/src/modules/attendance/dto/reconcile-alerts.dto.ts` | **NEW** | DTO with `class-validator` validating date format `YYYY-MM-DD`. |
| `apps/backend/src/modules/attendance/attendance.service.ts` | **MODIFIED** | Inject `attendance-alerts` queue; extract `ABSENT` records post-commit; enqueue deterministic, colon-free jobs (`attendance_alert__${branchId}__${studentId}__${date}`); handle enqueue errors gracefully; implement recipient-aware `reconcileAbsentAlerts` natural outbox reconciliation with permanent failure suppression and single retry budget enforcement (`MAX_ALERT_ATTEMPTS = 3`); implement hardened Redis mutex lock with token, Lua script release, non-overlapping heartbeat, pre-mutation token checks, and bounded chunk halting; implement per-student queue enqueue error resilience; reconcile `QUEUED` status; implement BullMQ job lifecycle management with colon-free IDs; implement scheduled cron reconciliation. |
| `apps/backend/src/modules/notifications/processors/attendance-alerts.processor.ts` | **MODIFIED** | Scoped `findFirst` student lookup; active enrollment guard; phone normalization and primary-phone deduplication; recipient-aware date deduplication distinguishing terminal success (`SIMULATED`, `DELIVERED`) from retriable states (`FAILED`, `QUEUED`); pass `correlationId` in provider payload metadata; explicit type-safe discriminated union provider outcome contract (`ProviderOutcome`) and typed resolver (`resolveProviderOutcome`) recording truthful mock status (`SENT` with `metadata.deliveryStatus = 'SIMULATED'`, or `FAILED` with `failureType: 'DEFINITIVE_REJECTION'`, `'AMBIGUOUS_TIMEOUT'`, or `'UNCLASSIFIED_FAILURE'`); concurrency-safe atomic attempt reservation via transaction-scoped PostgreSQL advisory locking (`pg_advisory_xact_lock`) using `tx.$queryRaw` with safely parameterized tagged template SQL and string concatenation `${guardian.id}:${date}`; deterministic multi-record authoritative selection (`findMany` with `createdAt: 'desc'`) and monotonic attempt consolidation; zero schema migrations. |
| `apps/backend/src/modules/attendance/attendance.service.spec.ts` | **NEW** | Unit tests for `markBulkAttendance` verifying absent alert enqueuing with colon-free IDs (`attendance_alert__...`), ignoring present/late records, queue error tolerance, recipient-aware reconciliation (partial guardian coverage, permanent failure suppression, transient timeout recovery, single retry budget cap enforcement, repeated reconciliation preservation of in-flight jobs and cap suppression), hardened Redis lock ownership (matching token deletes, mismatching token preserves), lock expiry & reacquisition race handling, lease loss halting, non-overlapping heartbeat, per-student enqueue error resilience, active vs stale `QUEUED` status handling, and BullMQ job lifecycle handling with colon-free IDs. |
| `apps/backend/src/modules/notifications/processors/attendance-alerts.processor.spec.ts` | **NEW** | Unit tests for `AttendanceAlertsProcessor` verifying truthful mock delivery (`SENT` + `SIMULATED`), ambiguous timeout outcome (`FAILED` + `AMBIGUOUS_TIMEOUT`), definitive rejection outcome (`FAILED` + `DEFINITIVE_REJECTION`), unclassified failure outcome (`FAILED` + `UNCLASSIFIED_FAILURE` with `isUnclassified: true`), concurrency-safe retry cap reservation at budget limit (`attemptsMade = 2` -> at most 3 provider calls total), absent initial Notification record reservation, deterministic multi-record authoritative selection, permanent rejection skipping across triggers, failed-notification retry, queued-notification handling, partial delivery followed by retry, already-delivered recipient skipping, colon-free job ID handling, correlation metadata forwarding, phone deduplication, and student guards. |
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
         - Positive terminal delivery: `status === 'SENT'` with `metadata.deliveryStatus === 'SIMULATED'`, or `status === 'DELIVERED'`. (Never claims or checks `GATEWAY_ACCEPTED`).
         - In-flight check for `QUEUED`: If a notification has `status === 'QUEUED'`, check `const job = await this.attendanceAlertsQueue.getJob(jobId);`. If `job` state is `'active'`, `'waiting'`, or `'delayed'`, guardian is covered (in-flight). If `job` is null or failed, guardian is uncovered (stale QUEUED record).
         - Permanent failure check: If notification has `status === 'FAILED'` with `metadata.failureType === 'DEFINITIVE_REJECTION'` (or `metadata.canRetry === false`), guardian is permanently failed; reconciliation (both scheduled and administrative) **must never** re-enqueue this guardian, strictly suppressing permanent failures without retroactive override in Phase 12.0.2.
         - Transient / ambiguous failure check: If notification has `status === 'FAILED'` with `metadata.failureType === 'AMBIGUOUS_TIMEOUT'` or `metadata.failureType === 'UNCLASSIFIED_FAILURE'`, guardian is uncovered (retryable) if cumulative `(metadata?.attemptsMade ?? 0) < MAX_ALERT_ATTEMPTS (3)`; if cumulative attempts $\ge 3$, guardian is `EXHAUSTED` (not retryable).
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
4. Recipient-aware deduplication, concurrency-safe reservation, and dispatch loop:
   - For each guardian:
     - Check prior `status === 'FAILED'` with `metadata.failureType === 'DEFINITIVE_REJECTION'`: skip dispatch (0 provider calls) as recipient is permanently rejected (strictly suppressed across all triggers in Phase 12.0.2; retroactive override deferred).
     - **Concurrency-Safe Atomic Attempt Reservation**:
       Within `this.prisma.$transaction(async (tx) => { ... })`:
       - Construct scoped lock key using string concatenation:
         ```typescript
         const guardianKey = `${guardian.id}:${date}`;
         ```
       - Acquire transaction-scoped advisory lock using `tx.$queryRaw` with safely parameterized tagged template SQL:
         ```typescript
         await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${branchId}), hashtext(${guardianKey}));`;
         ```
         Serializes attempt reservation for this specific guardian and date within this branch. Uses `tx.$queryRaw` (Prisma API for SELECT statements with safe variable parameterization) and string concatenation `${guardian.id}:${date}` (fixing JS logical OR bug). Advisory lock releases automatically upon transaction commit or rollback.
       - Query current `Notification` records deterministically without relying on an arbitrary `findFirst`:
         ```typescript
         const matchingRecords = await tx.notification.findMany({
           where: {
             branchId,
             recipientId: guardian.id,
             metadata: {
               path: ['date'],
               equals: date,
             },
           },
           orderBy: { createdAt: 'desc' },
         });
         ```
       - Check terminal, rejection, and cap conditions deterministically:
         - If `matchingRecords.some(r => r.status === 'DELIVERED' || (r.status === 'SENT' && (r.metadata as any)?.deliveryStatus === 'SIMULATED'))`, return `{ canDispatch: false, reason: 'ALREADY_DELIVERED' }`.
         - If `matchingRecords.some(r => (r.metadata as any)?.failureType === 'DEFINITIVE_REJECTION')`, return `{ canDispatch: false, reason: 'DEFINITIVE_REJECTION' }`.
         - Consolidate cumulative attempts across matching records:
           ```typescript
           const maxRecordedAttempts = matchingRecords.reduce((max, r) => {
             const attempts = (r.metadata as Record<string, any>)?.attemptsMade ?? 0;
             return Math.max(max, attempts);
           }, 0);
           const cumulativeAttempts = Math.max(maxRecordedAttempts, matchingRecords.length);
           ```
         - If `cumulativeAttempts >= MAX_ALERT_ATTEMPTS (3)`, return `{ canDispatch: false, reason: 'CAP_EXHAUSTED' }`.
       - Atomically reserve attempt in authoritative record:
         - `const reservedAttempts = cumulativeAttempts + 1;`
         - If `matchingRecords.length > 0`:
           Designate `authoritativeRecord = matchingRecords[0]` (the most recently created record, deterministic via `orderBy: { createdAt: 'desc' }`).
           Update authoritative record in-place:
           ```typescript
           await tx.notification.update({
             where: { id: authoritativeRecord.id },
             data: {
               status: 'QUEUED',
               metadata: {
                 ...(authoritativeRecord.metadata as object),
                 date,
                 studentId,
                 recipientPhone: guardian.phone,
                 attemptsMade: reservedAttempts,
                 lastAttemptAt: new Date().toISOString(),
                 isReserved: true,
               },
             },
           });
           ```
         - If `matchingRecords.length === 0` (absent initial Notification record):
           Create a new authoritative record:
           ```typescript
           const authoritativeRecord = await tx.notification.create({
             data: {
               branchId,
               channel: NotificationChannel.WHATSAPP,
               recipientId: guardian.id,
               recipientPhone: guardian.phone,
               status: NotificationStatus.QUEUED,
               metadata: {
                 date,
                 studentId,
                 recipientPhone: guardian.phone,
                 attemptsMade: 1,
                 lastAttemptAt: new Date().toISOString(),
                 isReserved: true,
               },
             },
           });
           ```
       - Commit transaction, returning `{ canDispatch: true, authoritativeId: authoritativeRecord.id }`.
     - **Outside the Transaction**:
       - If `canDispatch === false`: cleanly skip provider dispatch (0 provider calls).
       - If `canDispatch === true`:
         - Dispatch external WhatsApp message, forwarding `correlationId: absence__${branchId}__${guardian.id}__${date}` in `payload.metadata`.
         - Resolve outcome using explicit, type-safe discriminated union via `resolveProviderOutcome(sendResult, error)`:
           - Outcome `'SUCCESS'`: update authoritative record (`where: { id: authoritativeId }`) to `status = 'SENT'` with `metadata.deliveryStatus = 'SIMULATED'`, `metadata.isSimulated = true`.
           - Outcome `'DEFINITIVE_REJECTION'`: update authoritative record (`where: { id: authoritativeId }`) to `status = 'FAILED'`, `metadata.failureType = 'DEFINITIVE_REJECTION'`, `metadata.isAmbiguous = false`, `metadata.canRetry = false`.
           - Outcome `'AMBIGUOUS_TIMEOUT'`: update authoritative record (`where: { id: authoritativeId }`) to `status = 'FAILED'`, `metadata.failureType = 'AMBIGUOUS_TIMEOUT'`, `metadata.isAmbiguous = true`, `metadata.canRetry = true`.
           - Outcome `'UNCLASSIFIED_FAILURE'`: update authoritative record (`where: { id: authoritativeId }`) to `status = 'FAILED'`, `metadata.failureType = 'UNCLASSIFIED_FAILURE'`, `metadata.isAmbiguous = true`, `metadata.canRetry = true`, `metadata.isUnclassified = true`.
   - If any guardian had an ambiguous timeout or unclassified failure with attempts below cap (`attemptsMade < 3`), increment `transientFailureCount++` and throw error at end of batch to schedule BullMQ exponential retry. If all failures were definitive rejections or reached the cap, do not throw error to BullMQ, avoiding futile retry loops on unfixable recipients.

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
14. Test: **Single retry budget cap enforcement during reconciliation**: Student whose guardian has `status: 'FAILED'` with `metadata.failureType === 'AMBIGUOUS_TIMEOUT'` and cumulative `attemptsMade >= 3` is treated as `EXHAUSTED` and skipped (not re-enqueued).
15. Test: **Repeated reconciliation (e.g. 15:00 and 18:00 cron runs or repeated admin calls)**: Verifies that repeated reconciliation for the same date preserves active/waiting BullMQ jobs without duplicate enqueueing, re-enqueues failed jobs below cap (Attempt 2), and suppresses re-enqueueing once cumulative attempts reach 3 (`attemptsMade >= 3`), preventing duplicate active jobs or budget cap breaches across repeated cron executions.
16. Test: **Re-enqueue behavior with colon-free BullMQ job ID**: Stale `failed` or `completed` job is removed and re-added; `active`/`waiting` job is preserved.
17. Test: **Input date validation**: Reconcile method throws `BadRequestException` on invalid date format.

### Task 6: Unit Test Suite for Attendance Alerts Processor (`ATT-02`, `ATT-03`)
**File**: `apps/backend/src/modules/notifications/processors/attendance-alerts.processor.spec.ts`
1. Test: **Truthful mock delivery status**: Mock provider dispatch creates notification with `status: 'SENT'` and `metadata.deliveryStatus = 'SIMULATED'`, `isSimulated = true` (never claims `GATEWAY_ACCEPTED` or `DELIVERED`).
2. Test: **Ambiguous timeout outcome**: Provider timeout exception creates notification with `status: 'FAILED'`, `metadata.failureType = 'AMBIGUOUS_TIMEOUT'`, `metadata.isAmbiguous = true`, and `metadata.canRetry = true`, allowing subsequent retry.
3. Test: **Definitive rejection outcome**: Provider 4xx error or false response creates notification with `status: 'FAILED'`, `metadata.failureType = 'DEFINITIVE_REJECTION'`, `metadata.isAmbiguous = false`, and `metadata.canRetry = false`.
4. Test: **Unclassified exception outcome**: Provider unexpected runtime exception creates notification with `status: 'FAILED'`, `metadata.failureType = 'UNCLASSIFIED_FAILURE'`, `metadata.isAmbiguous = true`, `metadata.canRetry = true`, and `metadata.isUnclassified = true`.
5. Test: **Concurrency-safe retry cap reservation at budget limit (`attemptsMade = 2`)**: When concurrent processor executions attempt to dispatch for a guardian with `attemptsMade = 2`, transaction-level advisory locking serializes reservation so only the first execution reserves attempt 3 and invokes the provider, while the second detects `cumulativeAttempts >= 3` and skips dispatch (total provider calls = 1, cumulative attempts = 3, never 4).
6. Test: **Concurrency-safe reservation with absent initial Notification record**: When concurrent workers process an absent recipient with 0 initial notification records in PostgreSQL, transaction-scoped advisory locking serializes execution so only 1 authoritative record is created with `attemptsMade = 1` and only 1 external provider dispatch occurs without creating duplicate records or double-dispatching.
7. Test: **Deterministic multi-record authoritative selection**: When multiple duplicate/legacy notification records match `(branchId, recipientId, date)`, deterministic evaluation checks terminal delivery (`DELIVERED`/`SIMULATED`) across all records, checks definitive rejection across all records, consolidates cumulative attempts using `Math.max`, and deterministically selects the latest record (`matchingRecords[0]` via `orderBy: { createdAt: 'desc' }`) as authoritative for updates.
8. Test: **Permanent rejection skipping**: Prior `DEFINITIVE_REJECTION` record skips provider dispatch on subsequent job attempts (0 provider calls; strictly suppressed across all triggers in Phase 12.0.2).
9. Test: **Non-blocking definitive rejection**: Job does not re-throw error to BullMQ if all failed recipients are definitive rejections, avoiding fruitless BullMQ retry loops.
10. Test: **Colon-free job ID handling**: Processor processes jobs with colon-free deterministic IDs without error.
11. Test: **failed-notification transient retry**: Prior `AMBIGUOUS_TIMEOUT` record below cap does not suppress retry; increments `attemptsMade` and updates status upon success.
12. Test: **queued-notification handling**: Prior `QUEUED` record does not suppress dispatch attempt; updates to `SENT` (`SIMULATED`) upon success.
13. Test: **already-delivered recipient skipping**: `SIMULATED` or `DELIVERED` record skips provider dispatch (0 provider calls).
14. Test: **partial delivery followed by retry**: G1 succeeds, G2 fails on Attempt 1; on Attempt 2, G1 is skipped and G2 is retried and succeeds.
15. Test: Correlation metadata forwarding: passes correlation metadata in provider payload.
16. Test: Guardian phone deduplication: primary guardian prioritized when phones match.
17. Test: Multi-session date deduplication: skips if guardian was already notified for that date.
18. Test: Soft-deleted / cross-branch student guard: skips processing if `findFirst` returns null.
19. Test: Non-enrolled student guard: skips processing if student status is `SUSPENDED`, `WITHDRAWN`, or `ALUMNI`.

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
- [ ] Definitive rejections (`DEFINITIVE_REJECTION`, `canRetry: false`) are suppressed permanently and unconditionally across scheduled reconciliation, administrative reconciliation, and processor retries; retroactive re-authorization for the same absence date is explicitly deferred to a future phase.
- [ ] Ambiguous timeouts (`AMBIGUOUS_TIMEOUT`, `canRetry: true`) are eligible for bounded retries below the cap (`attemptsMade < 3`), and the residual duplicate-message risk is explicitly documented.
- [ ] Unclassified exceptions are explicitly classified as `UNCLASSIFIED_FAILURE` (`isUnclassified: true`, `canRetry: true`) and bounded by the single retry budget rather than silently treated as ambiguous or permanent.
- [ ] A single unified retry budget (`MAX_ALERT_ATTEMPTS = 3`) is enforced consistently across BullMQ retries and scheduled reconciliation; the processor reserves attempts atomically using transaction-scoped PostgreSQL advisory locks (`pg_advisory_xact_lock`) via `tx.$queryRaw` with safely parameterized tagged template SQL and string concatenation `${guardian.id}:${date}` so concurrent executions cannot exceed the cap.
- [ ] Deterministic authoritative record selection: evaluates multiple matching records for `(branchId, recipientId, date)` without arbitrary `findFirst`, prioritizing terminal delivery and definitive rejection, consolidating attempts monotonically via `Math.max`, and updating the latest record (`orderBy: { createdAt: 'desc' }`) with zero schema migrations.
- [ ] One student-level BullMQ job coordinates delivery to all guardians of that student; already-delivered guardians are skipped, permanently rejected guardians are skipped, exhausted guardians are skipped, and uncovered guardians below cap are retried.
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
- [ ] Provider outcome contract: processor resolves outcomes via type-safe discriminated union `ProviderOutcome` (`resolveProviderOutcome`), recording truthful mock status `SENT` with `metadata.deliveryStatus = 'SIMULATED'` and `isSimulated: true`.
- [ ] Mock truthfulness: no live provider integration is implemented or implied; handset confirmation (`DELIVERED`) is never claimed without a verified DLR webhook.
- [ ] `AttendanceAlertsProcessor` queries student using `findFirst({ where: { id: studentId, branchId, deletedAt: null } })`.
- [ ] Non-enrolled students (`SUSPENDED`, `WITHDRAWN`, `ALUMNI`) are cleanly skipped.
- [ ] Deduplication correctly defines terminal delivery (`SIMULATED`, `DELIVERED`) and does NOT suppress retries for transient failures or stale records below cap.
- [ ] Retries are per-recipient aware: already-delivered recipients are skipped, failed/unprocessed recipients below cap are retried.
- [ ] Permanent failure suppression across all reconciliation and processor triggers is verified by focused unit test.
- [ ] Concurrency-safe retry cap reservation at budget limit (`attemptsMade = 2`), absent initial Notification record reservation, and repeated reconciliation suppression at cap are verified by focused unit tests.
- [ ] Deterministic multi-record authoritative selection across terminal delivery, permanent rejection, and attempt consolidation is verified by focused unit test.
- [ ] Partial delivery followed by retry is verified by focused unit test.
- [ ] Partial guardian coverage during reconciliation is verified by focused unit test.
- [ ] BullMQ colon-free job-ID recovery across failed/completed states is verified by focused unit test.
- [ ] Zero schema migrations; existing PostgreSQL `NotificationStatus` enum preserved.
- [ ] All 103 backend baseline tests + new spec suites pass 100% green.
- [ ] Frontend TypeScript type check passes with 0 errors.
