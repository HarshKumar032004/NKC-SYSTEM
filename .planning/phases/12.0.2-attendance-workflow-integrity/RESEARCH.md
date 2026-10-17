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
            - **COVERED**: Has `status: 'SENT'` with `metadata.deliveryStatus === 'SIMULATED'` (mock dispatch), `status: 'DELIVERED'` (handset receipt), or a verified active in-flight `QUEUED` job.
            - **PERMANENT_FAILURE (SUPPRESSED PERMANENTLY)**: Has `status: 'FAILED'` with `metadata.failureType === 'DEFINITIVE_REJECTION'` (or `metadata.canRetry === false`). These failures (such as invalid phone number format, non-WhatsApp recipient, 4xx template rejection) cannot be resolved by re-sending. In Phase 12.0.2, automated scheduled reconciliation, administrative reconciliation (`POST /attendance/reconcile-alerts`), and BullMQ **strictly and unconditionally suppress** these records. Retroactive re-authorization of permanently rejected alerts for the same historical absence date is explicitly deferred to a future phase.
            - **EXHAUSTED (SUPPRESSED AT CAP)**: Has `status: 'FAILED'` with `(metadata.attemptsMade ?? 0) >= MAX_ALERT_ATTEMPTS` (where `MAX_ALERT_ATTEMPTS = 3`). The single cumulative retry budget has been exhausted for this absence date; reconciliation will not re-enqueue.
            - **UNCOVERED (RETRYABLE)**: Has no notification record, a stale `QUEUED` record without an active BullMQ job, or an ambiguous/transient failure (`metadata.failureType === 'AMBIGUOUS_TIMEOUT'` or `'UNCLASSIFIED_FAILURE'`) whose attempt count is below the cap: `(metadata.attemptsMade ?? 0) < MAX_ALERT_ATTEMPTS`.
         4. **Coverage & Enqueue Invariant**:
            - One guardian's successful delivery must **never** suppress alerts for another guardian whose delivery failed or never occurred.
            - If **at least one eligible guardian is uncovered (retryable)**, the student requires an alert job!
            - If all eligible guardians are covered, permanently rejected, or exhausted, the student is skipped (counted in metrics).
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
       4. When the re-enqueued job executes in `AttendanceAlertsProcessor`, it queries for terminal delivery (`SIMULATED` or `DELIVERED`). Since the record is `QUEUED`, it proceeds to dispatch, and updates the stale record upon provider outcome.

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
  4. **Deduplication Correctness — Precise Status & Attempt Semantics**:
     - **Successful Deduplication (Suppress External Dispatch)**:
       1. `status === 'SENT'` AND `metadata.deliveryStatus === 'SIMULATED'` (successful mock/simulation delivery).
       2. `status === 'DELIVERED'` (handset delivery receipt confirmed by webhook or historical data).
     - **Permanent / Exhausted Suppression (Suppress External Dispatch)**:
       1. `status === 'FAILED'` AND `metadata.failureType === 'DEFINITIVE_REJECTION'` (definitive rejection; permanently suppressed across all triggers in Phase 12.0.2; retroactive correction workflow deferred).
       2. `status === 'FAILED'` AND `(metadata.attemptsMade ?? 0) >= MAX_ALERT_ATTEMPTS` (retry budget exhausted).
     - **Retriable / Non-Suppressive Statuses (Must Proceed to Dispatch)**:
       1. `status === 'FAILED'` with `metadata.failureType === 'AMBIGUOUS_TIMEOUT'` or `'UNCLASSIFIED_FAILURE'` AND `(metadata.attemptsMade ?? 0) < MAX_ALERT_ATTEMPTS` (transient failure within retry budget).
       2. `status === 'QUEUED'` (stale record without active job; delivery not completed).
       3. No notification record exists for this guardian on this date.
     - **Deterministic Multi-Record Deduplication Strategy (No Arbitrary `findFirst`)**:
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
  - `apps/backend/src/modules/notifications/providers/whatsapp.provider.ts`:
    Inspection of active source code confirms `WhatsAppProvider implements NotificationProvider` is **strictly an in-memory mock/placeholder adapter**.
    Its `send(payload)` method returns `Promise<boolean>`: it logs messages to `Logger` and returns `true`.
    No HTTP requests to Meta Cloud API, Gupshup, or Interakt are executed; no WhatsApp environment variables exist in `env.schema.ts`.
  - **Explicit, Type-Safe Provider Outcome Contract**:
    The processor resolves provider execution outcomes via an explicit, type-safe discriminated union (`ProviderOutcome`):
    ```typescript
    export type ProviderOutcome =
      | {
          outcome: 'SUCCESS';
          deliveryStatus: 'SIMULATED';
          isSimulated: true;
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
      Compatible with the existing `WhatsAppProvider.send(): Promise<boolean>`:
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
      - Success is strictly recorded as `status: 'SENT'` with `metadata.deliveryStatus = 'SIMULATED'` and `metadata.isSimulated = true`.
      - No live provider integration is implemented or implied. Handset delivery confirmation (`DELIVERED`) is never written for mock dispatches.

- **Failure Handling Consistency**:
  - Provider outcomes are categorized into three distinct behaviors:
    1. **Definitive Rejection (`DEFINITIVE_REJECTION`, `canRetry: false`, `isAmbiguous: false`)**:
       - *Semantics*: Invalid phone format, non-WhatsApp recipient, 4xx template error, or explicit provider rejection. The request is permanently unserviceable.
       - *Dispatch Rule*: Must **never** be dispatched again by BullMQ retries or scheduled reconciliation.
       - *Processor Action*: Records `status: 'FAILED'`, `metadata.failureType = 'DEFINITIVE_REJECTION'`, `metadata.canRetry = false`. If all failed recipients of a student are definitive rejections, the processor does **not** throw to BullMQ, avoiding futile retry loops.
       - *Reconciliation Action*: Treated as `PERMANENT_FAILURE`. Reconciliation **never** re-enqueues these records, eliminating infinite cron loops.
       - *Explicit Deferral of Correction & Override Workflow*: In Phase 12.0.2, definitive rejections are strictly suppressed across BullMQ retries, scheduled reconciliation (`@Cron('0 15,18 * * *')`), and administrative reconciliation (`POST /attendance/reconcile-alerts`). Neither scheduled nor administrative reconciliation supports an override in this phase. Correcting the guardian's phone number or template configuration in Student Management applies to future attendance dates. Re-authorizing an alert for the same historical absence date requires an explicit administrative override action (e.g. an administrative endpoint or parameter to reset or archive the prior `DEFINITIVE_REJECTION` notification), which is explicitly deferred to a future phase.
    2. **Ambiguous Transport Timeout (`AMBIGUOUS_TIMEOUT`, `canRetry: true`, `isAmbiguous: true`)**:
       - *Semantics*: Connection timed out or dropped after request transmission.
       - *Dispatch Rule*: Allowed to retry within the single retry budget.
       - *Processor Action*: Records `status: 'FAILED'`, `metadata.failureType = 'AMBIGUOUS_TIMEOUT'`, `metadata.isAmbiguous = true`. Throws error to BullMQ to execute exponential backoff retry.
       - *Reconciliation Action*: Eligible for bounded re-enqueueing if cumulative `metadata.attemptsMade < MAX_ALERT_ATTEMPTS`.
       - *Residual Duplicate Risk*: If the external gateway processed the message before the timeout, retrying may deliver a duplicate WhatsApp message. This trade-off is accepted to guarantee student absence awareness.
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

- **Per-Recipient Retry Safety**:
  - A single student-level BullMQ job safely coordinates dispatch to all guardians of that student:
    - The worker iterates each eligible guardian independently.
    - For each guardian, checks `successfulDelivery` in PostgreSQL on `date`.
    - If already delivered: log skip and continue (0 provider calls).
    - If permanently rejected (`DEFINITIVE_REJECTION`) or exhausted (`attemptsMade >= 3`): log skip and continue (0 provider calls).
    - If uncovered (`null`, transient `FAILED` with attempts < 3, or stale `QUEUED`): attempt dispatch, incrementing `attemptsMade`.
    - Save delivery result (`SENT` + `SIMULATED`, or `FAILED` with classification).
  - **Partial Delivery Handling**:
    - If Guardian 1 succeeds (`SIMULATED`) and Guardian 2 experiences an ambiguous timeout on Attempt 1:
      - G1 notification = `SENT` (`SIMULATED`).
      - G2 notification = `FAILED` (`AMBIGUOUS_TIMEOUT`, `attemptsMade: 1`).
      - Processor throws error -> BullMQ schedules Attempt 2.
    - On Attempt 2:
      - G1 has `SIMULATED` $\rightarrow$ cleanly skipped (0 provider calls).
      - G2 has `AMBIGUOUS_TIMEOUT` and attempts < 3 $\rightarrow$ retried! Provider is called (`attemptsMade: 2`).
      - G2 succeeds $\rightarrow$ notification updated to `SENT` (`SIMULATED`).
      - Job completes with 0 errors.
  - **Audit Updating vs Insertion**:
    - When a retry succeeds, update existing `FAILED` or `QUEUED` record in-place to `SENT` (`SIMULATED`), updating `metadata.attemptsMade`, `metadata.lastAttemptAt`, and clearing errors.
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
   - Implement recipient-aware date deduplication distinguishing terminal success (`SIMULATED`, `DELIVERED`) from retriable states (`FAILED`, `QUEUED`).
   - Forward `correlationId` in provider payload metadata.
   - Record truthful delivery statuses using discriminated union:
     - Placeholder/mock adapter $\rightarrow$ `status: 'SENT'`, `metadata.deliveryStatus = 'SIMULATED'`, `metadata.isSimulated = true`.
     - Definitive rejection $\rightarrow$ `status: 'FAILED'`, `metadata.failureType = 'DEFINITIVE_REJECTION'`, `metadata.canRetry = false`.
     - Ambiguous timeout $\rightarrow$ `status: 'FAILED'`, `metadata.failureType = 'AMBIGUOUS_TIMEOUT'`, `metadata.isAmbiguous = true`, `metadata.canRetry = true`.
     - Unclassified failure $\rightarrow$ `status: 'FAILED'`, `metadata.failureType = 'UNCLASSIFIED_FAILURE'`, `metadata.isAmbiguous = true`, `metadata.isUnclassified = true`, `metadata.canRetry = true`.
   - Implement per-recipient retry safety: skip already-accepted recipients, skip permanently rejected recipients, skip recipients that reached the 3-attempt cap, and retry failed transient recipients.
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
     14. **One retry budget suppression at cap**: Student whose guardian has `status: 'FAILED'` with `attemptsMade >= 3` is treated as exhausted and skipped by reconciliation.
     15. **Repeated reconciliation (e.g. 15:00 and 18:00 cron runs or repeated admin calls)**: Verifies that repeated reconciliation for the same date preserves active/waiting BullMQ jobs without duplicate enqueueing, re-enqueues failed jobs below cap (Attempt 2), and suppresses re-enqueueing once cumulative attempts reach 3 (`attemptsMade >= 3`), preventing duplicate active jobs or budget cap breaches across repeated cron executions.
     16. **Re-enqueue behavior with colon-free BullMQ job ID**: Stale `failed` or `completed` job is removed and re-added; `active`/`waiting` job is preserved.
     17. **Input date validation**: Reconcile method throws `BadRequestException` on invalid date format.
7. `apps/backend/src/modules/notifications/processors/attendance-alerts.processor.spec.ts`:
   - **NEW**: Unit tests verifying:
     1. **Mock adapter delivery truthfulness**: Mock provider dispatch creates notification with `status: 'SENT'` and `metadata.deliveryStatus = 'SIMULATED'`, `isSimulated = true`; does not claim live provider acceptance or handset delivery.
     2. **Unclassified exception outcome**: Unexpected runtime error (e.g. TypeError, HTTP 500) creates notification with `status: 'FAILED'`, `metadata.failureType = 'UNCLASSIFIED_FAILURE'`, `metadata.isAmbiguous = true`, and `metadata.isUnclassified = true`, permitting retry.
     3. **Ambiguous timeout outcome**: Provider timeout exception creates notification with `status: 'FAILED'`, `metadata.failureType = 'AMBIGUOUS_TIMEOUT'`, and `metadata.isAmbiguous = true`, allowing subsequent retry.
     4. **Definitive rejection outcome**: Provider 4xx error or false response creates notification with `status: 'FAILED'`, `metadata.failureType = 'DEFINITIVE_REJECTION'`, and `metadata.canRetry = false`.
     5. **Permanent rejection skipping**: Prior `DEFINITIVE_REJECTION` record skips provider dispatch on subsequent job attempts (0 provider calls; strictly suppressed across all triggers in Phase 12.0.2).
     6. **Non-blocking definitive rejection**: Job does not re-throw error to BullMQ if all failed recipients are definitive rejections, avoiding fruitless BullMQ retry loops.
     7. **Concurrency-safe retry cap reservation at budget limit (`attemptsMade = 2`)**: When concurrent processor executions attempt to dispatch for a guardian with `attemptsMade = 2`, transaction-level advisory locking serializes reservation so only the first execution reserves attempt 3 and invokes the provider, while the second detects `cumulativeAttempts >= 3` and skips dispatch (total provider calls = 1, cumulative attempts = 3, never 4).
     8. **Concurrency-safe reservation with absent initial Notification record**: When concurrent workers process an absent recipient with 0 initial notification records in PostgreSQL, transaction-scoped advisory locking serializes execution so only 1 authoritative record is created with `attemptsMade = 1` and only 1 external provider dispatch occurs without creating duplicate records or double-dispatching.
     9. **Deterministic multi-record authoritative selection**: When multiple duplicate/legacy notification records match `(branchId, recipientId, date)`, deterministic evaluation checks terminal delivery (`DELIVERED`/`SIMULATED`) across all records, checks definitive rejection across all records, consolidates cumulative attempts using `Math.max`, and deterministically selects the latest record (`matchingRecords[0]` via `orderBy: { createdAt: 'desc' }`) as authoritative for updates.
     10. **failed-notification transient retry**: Prior `AMBIGUOUS_TIMEOUT` with attempts < 3 does not suppress retry; updates status upon success.
     11. **queued-notification handling**: Prior `QUEUED` record does not suppress dispatch attempt; updates to `SENT` upon success.
     12. **already-delivered recipient skipping**: `SIMULATED` or `DELIVERED` record skips provider dispatch (0 provider calls).
     13. **partial delivery followed by retry**: G1 succeeds, G2 fails on Attempt 1; on Attempt 2, G1 is skipped and G2 is retried and succeeds.
     14. **Colon-free job ID parsing**: Processor handles colon-free job IDs without parsing errors.
     15. Correlation metadata forwarding: passes correlation metadata in provider payload.
     16. Guardian phone deduplication: primary guardian prioritized when phones match.
     17. Multi-session date deduplication.
     18. Inactive and soft-deleted student guards.
8. `apps/backend/package.json`:
   - Register new spec files in backend `test` script.
9. `docs/docs.md`:
   - Document attendance alert workflow, queue options, colon-free job ID format, deduplication status rules, per-recipient retry safety, reconciliation endpoint, hardened Redis mutex locking, and provider delivery ambiguity boundary.
10. `docs/known-issues.md`:
    - Mark `STUB-005` (`attendance-alerts` BullMQ processor trigger) as `FIXED`.
