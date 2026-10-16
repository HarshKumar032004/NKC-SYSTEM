# Phase 12.0.2 Execution Plan: Attendance Workflow Integrity & Absent Alert Coupling

**Phase**: `12.0.2`  
**Milestone**: `v6.0 (Production Completeness & Business Workflow Integrity)`  
**Requirements Addressed**: `ATT-01`, `ATT-02`, `ATT-03`  
**Dependencies**: `12.0.1`  
**Status**: Final Review & Revision (Recipient-Aware Reconciliation, BullMQ Job Lifecycle & Operational Authorization)  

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
    date: string; // ISO date format 'YYYY-MM-DD'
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
    2. Normalize phone numbers and deduplicate by phone (if multiple guardians share the same normalized phone, only the primary guardian is retained).
    3. For each eligible guardian, query `Notification` for `(branchId, recipientId, date)`:
       - Guardian is **COVERED** if notification has `status: 'DELIVERED'`, `metadata.deliveryStatus: 'SIMULATED'`, or `status: 'QUEUED'`.
       - Guardian is **UNCOVERED** if no notification exists or only a `FAILED` notification exists.
    4. **Coverage Rule**: One guardian's `DELIVERED` or `SIMULATED` notification must **never** suppress alerts for another guardian whose delivery failed or never occurred.
       If **at least one eligible guardian is uncovered**, the student requires an alert job!
       If all eligible guardians are covered, the student is skipped.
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
- **Operational Mechanisms & Authorization**:
  - *Administrative Invocation (`POST /attendance/reconcile-alerts`)*:
    - Located in `AttendanceController` with class-level `@UseGuards(JwtAuthGuard, PoliciesGuard)`.
    - Protected by `@CheckPolicies((ability) => ability.can(Action.Update, 'AttendanceRecord'))`.
    - Scoped by `@ActiveBranch() branchId: string`:
      - SuperAdmin can specify target branch via `x-branch-id`.
      - Non-SuperAdmin staff is strictly restricted to their assigned `branchId` (cross-branch attempts rejected with 403 Forbidden).
      - Unauthenticated callers rejected with 401 Unauthorized.
    - Payload: `{ date?: string }` (defaults to today's date in IST).
    - Response: `{ success: true, branchId, date, checked, enqueued, skipped, errors }`.
  - *Automated Scheduled Invocation (`handleScheduledReconciliation`)*:
    - Reuses existing `ScheduleModule.forRoot()` already initialized in `ReportsModule` / `AppModule`. Zero new scheduler packages introduced.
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

### C. Per-Recipient Retry Safety & Zero-Migration Simulation Architecture (`ATT-03`)
- **Per-Recipient Retry Safety**:
  - The dispatch loop in `AttendanceAlertsProcessor` evaluates each guardian independently against the database state:
    1. For each guardian, check `successfulDelivery` on `date`.
    2. If already delivered or simulated: log skip and continue (0 provider calls).
    3. If not delivered (no record, `FAILED`, or `QUEUED`): attempt WhatsApp dispatch.
    4. If dispatch succeeds: record `DELIVERED` (live) or `SENT`+`SIMULATED` (mock).
    5. If dispatch fails: record `FAILED`, increment `failedCount`.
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
  1. **Actual Provider Delivery**: `status: 'DELIVERED'`, `metadata: { deliveryStatus: 'DELIVERED', isSimulated: false, jobId, date }`.
  2. **Mock / Simulated Adapter Dispatch**: `status: 'SENT'`, `metadata: { deliveryStatus: 'SIMULATED', isSimulated: true, jobId, date }`.
  3. **Provider Failure / Exception**: `status: 'FAILED'`, `metadata: { deliveryStatus: 'FAILED', error: providerError, jobId, date }`.
- **Updating Existing Retriable Records**:
  When a retry succeeds, if an existing notification record for `(branchId, recipientId, date)` exists in `FAILED` or `QUEUED` state, update it in-place to `DELIVERED` (or `SENT`+`SIMULATED`), updating `metadata.attemptsMade`, `metadata.lastAttemptAt`, and clearing errors.

---

## 2. Affected Files

| File | Change Type | Description |
|---|---|---|
| `apps/backend/src/modules/attendance/attendance.module.ts` | **MODIFIED** | Register BullMQ `attendance-alerts` queue with default job options. |
| `apps/backend/src/modules/attendance/attendance.controller.ts` | **MODIFIED** | Add administrative `POST /attendance/reconcile-alerts` endpoint with `@CheckPolicies` and `@ActiveBranch`. |
| `apps/backend/src/modules/attendance/attendance.service.ts` | **MODIFIED** | Inject `attendance-alerts` queue; extract `ABSENT` records post-commit; enqueue deterministic jobs; handle enqueue errors gracefully; implement recipient-aware `reconcileAbsentAlerts` natural outbox reconciliation; implement BullMQ job lifecycle management; implement scheduled cron reconciliation. |
| `apps/backend/src/modules/notifications/processors/attendance-alerts.processor.ts` | **MODIFIED** | Scoped `findFirst` student lookup; active enrollment guard; phone normalization and primary-phone deduplication; recipient-aware date deduplication distinguishing terminal from retriable states; per-recipient retry safety; truthful status recording. |
| `apps/backend/src/modules/attendance/attendance.service.spec.ts` | **NEW** | Unit tests for `markBulkAttendance` verifying absent alert enqueuing, ignoring present/late records, queue error tolerance, recipient-aware reconciliation (partial guardian coverage), and BullMQ job lifecycle handling (failed/completed re-enqueuing). |
| `apps/backend/src/modules/notifications/processors/attendance-alerts.processor.spec.ts` | **NEW** | Unit tests for `AttendanceAlertsProcessor` verifying live delivery, simulated mock dispatch, failed-notification retry, queued-notification handling, partial delivery followed by retry, already-delivered recipient skipping, phone deduplication, and student guards. |
| `apps/backend/package.json` | **MODIFIED** | Register `attendance.service.spec.ts` and `attendance-alerts.processor.spec.ts` in test script. |
| `docs/docs.md` | **MODIFIED** | Document attendance alert workflow, queue options, deduplication status rules, per-recipient retry safety, reconciliation endpoint, and authorization. |
| `docs/known-issues.md` | **MODIFIED** | Mark `STUB-005` as `FIXED`. |

---

## 3. Step-by-Step Implementation Tasks

### Task 1: Module and Queue Registration (`ATT-01`)
**File**: `apps/backend/src/modules/attendance/attendance.module.ts`
1. Import `BullModule` from `@nestjs/bullmq` and `DEFAULT_BULLMQ_JOB_OPTIONS` from `../notifications/notifications.module`.
2. Add `BullModule.registerQueue({ name: 'attendance-alerts', defaultJobOptions: DEFAULT_BULLMQ_JOB_OPTIONS })` to `imports`.

### Task 2: Attendance Service Producer, Resilience, Recipient-Aware Reconciliation & Job Lifecycle (`ATT-01`)
**File**: `apps/backend/src/modules/attendance/attendance.service.ts`
1. Import `InjectQueue` from `@nestjs/bullmq`, `Queue` from `bullmq`, `Optional` from `@nestjs/common`, `Cron` from `@nestjs/schedule`, and `DEFAULT_BULLMQ_JOB_OPTIONS` from `../notifications/notifications.module`.
2. In constructor, inject:
   `@Optional() @InjectQueue('attendance-alerts') private readonly attendanceAlertsQueue?: Queue`
3. In `markBulkAttendance()`:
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
4. Implement `reconcileAbsentAlerts(branchId: string, date?: string | Date)`:
   - Normalize date to ISO string `YYYY-MM-DD` and `Date` object (defaulting to current IST date).
   - Fetch all `AttendanceRecord` for `branchId` and `date` with `status: AttendanceStatus.ABSENT`.
   - Include `student` and `guardians` (ordered by `isPrimary: desc`, `createdAt: asc`).
   - For each record:
     - Verify student is active (`!deletedAt && status === 'ENROLLED'`).
     - Normalize and deduplicate guardian phones (retain only primary guardian per unique normalized phone number).
     - For each eligible guardian, query `Notification` for `(branchId, guardian.id, date)`.
     - Evaluate coverage: covered if `DELIVERED`, `SIMULATED`, or `QUEUED`.
     - If **all** eligible guardians are covered: increment `skipped` and continue.
     - If **at least one** eligible guardian is uncovered:
       - Manage BullMQ job lifecycle:
         ```typescript
         const jobId = `attendance-alert:${branchId}:${record.studentId}:${dateStr}`;
         const existingJob = await this.attendanceAlertsQueue.getJob(jobId);
         if (existingJob) {
           const state = await existingJob.getState();
           if (state === 'active' || state === 'waiting' || state === 'delayed') {
             skipped++;
             continue;
           }
           if (state === 'failed' || state === 'completed') {
             await existingJob.remove();
           }
         }
         await this.attendanceAlertsQueue.add(
           'send-absent-alert',
           {
             branchId,
             studentId: record.studentId,
             batchId: record.batchId,
             date: dateStr,
           },
           {
             jobId,
             ...DEFAULT_BULLMQ_JOB_OPTIONS,
           }
         );
         enqueued++;
         ```
   - Return `{ checked: absentRecords.length, enqueued, skipped, errors }`.
5. Implement scheduled reconciliation:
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

### Task 3: Attendance Controller Operational Endpoint & Authorization (`ATT-01`)
**File**: `apps/backend/src/modules/attendance/attendance.controller.ts`
1. Add administrative reconciliation endpoint:
   ```typescript
   @Post('reconcile-alerts')
   @CheckPolicies((ability) => ability.can(Action.Update, 'AttendanceRecord'))
   async reconcileAlerts(
     @ActiveBranch() branchId: string,
     @Body() body: { date?: string }
   ) {
     return this.attendanceService.reconcileAbsentAlerts(branchId, body?.date);
   }
   ```
2. Inherits class-level `@UseGuards(JwtAuthGuard, PoliciesGuard)`.
3. Validates that unauthenticated requests return 401, unauthorized return 403, and active branch context is strictly scoped.

### Task 4: Hardened Attendance Alerts Processor (`ATT-02`, `ATT-03`)
**File**: `apps/backend/src/modules/notifications/processors/attendance-alerts.processor.ts`
1. Update student lookup to use `prisma.student.findFirst`:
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
2. Check student validity:
   - If `!student`, return `{ skipped: true, reason: 'STUDENT_NOT_FOUND' }`.
   - If `student.status && student.status !== 'ENROLLED'`, return `{ skipped: true, reason: 'STUDENT_NOT_ENROLLED', status: student.status }`.
   - If `!student.guardians.length`, return `{ skipped: true, reason: 'NO_GUARDIANS' }`.
3. Normalize and deduplicate guardian phone numbers:
   - Clean phone: `const cleanPhone = (p: string) => p.replace(/[^\d+]/g, '');`
   - Filter valid phones (length >= 10).
   - Deduplicate by phone: track `seenPhones = new Set<string>()`. Retain only the first guardian per unique phone (primary prioritized).
   - If no valid guardians remain, return `{ skipped: true, reason: 'NO_VALID_PHONE' }`.
4. Recipient-aware deduplication and dispatch loop:
   ```typescript
   let failedCount = 0;
   const errors: string[] = [];

   for (const guardian of eligibleGuardians) {
     // 1. Check if this guardian already received terminal delivery for this date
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

     // Skip only if terminal positive delivery exists
     if (successfulDelivery) {
       this.logger.log(
         `Guardian ${guardian.id} already received absence alert for date ${date}. Skipping duplicate dispatch.`
       );
       continue;
     }

     // 2. Dispatch external message
     let sent = false;
     let providerError: string | null = null;
     try {
       sent = await this.whatsappProvider.send({
         to: guardian.phone,
         body: message,
       });
       if (!sent) providerError = 'Provider returned false';
     } catch (err: any) {
       sent = false;
       providerError = err?.message || 'Unknown provider error';
     }

     // Determine status according to zero-migration simulation policy
     const isSimulated = !process.env.WHATSAPP_API_KEY && !process.env.META_ACCESS_TOKEN;
     let dbStatus: NotificationStatus;
     let deliveryStatus: string;

     if (sent) {
       if (isSimulated) {
         dbStatus = 'SENT';
         deliveryStatus = 'SIMULATED';
       } else {
         dbStatus = 'DELIVERED';
         deliveryStatus = 'DELIVERED';
       }
     } else {
       dbStatus = 'FAILED';
       deliveryStatus = 'FAILED';
       failedCount++;
       errors.push(`Guardian ${guardian.id} (${guardian.phone}): ${providerError}`);
     }

     // 3. Update existing FAILED/QUEUED record or create new Notification
     const existingRecord = await this.prisma.notification.findFirst({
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

     const metadataPayload = {
       ...((existingRecord?.metadata as object) || {}),
       jobId: String(job.id),
       date,
       studentId,
       attemptsMade,
       lastAttemptAt: new Date().toISOString(),
       deliveryStatus,
       isSimulated,
       error: providerError,
     };

     if (existingRecord) {
       await this.prisma.notification.update({
         where: { id: existingRecord.id },
         data: {
           status: dbStatus,
           metadata: metadataPayload,
         },
       });
     } else {
       await this.prisma.notification.create({
         data: {
           recipientId: guardian.id,
           recipientType: 'GUARDIAN',
           channel: 'WHATSAPP',
           title: 'Absence Alert',
           body: message,
           status: dbStatus,
           branchId,
           metadata: metadataPayload,
         },
       });
     }
   }

   if (failedCount > 0) {
     this.logger.error(
       `Attendance alert job ${job.id} had ${failedCount} failure(s): ${errors.join('; ')}`
     );
     throw new Error(`Failed to deliver WhatsApp attendance alerts: ${errors.join('; ')}`);
   }
   ```

### Task 5: Unit Test Suite for Attendance Service (`ATT-01`)
**File**: `apps/backend/src/modules/attendance/attendance.service.spec.ts`
1. Test: Enqueues absent alert jobs post-commit for records marked `ABSENT`.
2. Test: Ignores records marked `PRESENT`, `LATE`, or `EXCUSED` (0 jobs enqueued).
3. Test: Enqueues with deterministic `jobId: attendance-alert:${branchId}:${studentId}:${date}`.
4. Test: **Enqueue failure recovery**: When `attendanceAlertsQueue.add()` throws an exception, attendance upserts in PostgreSQL are committed and not rolled back; service catches error and reports `queueFailureCount: 1`.
5. Test: **Partial guardian coverage during reconciliation**: Student has Guardian 1 (DELIVERED) and Guardian 2 (FAILED); reconciliation detects Guardian 2 is uncovered and re-enqueues the job (`enqueued: 1`).
6. Test: **Reconciliation deduplication**: Student where all eligible guardians have `DELIVERED` or `SIMULATED` notifications is skipped (`skipped: 1`).
7. Test: **Re-enqueue behavior when old BullMQ job ID exists**:
   - When old job is in `failed` state: removes stale job and re-adds with deterministic ID.
   - When old job is in `completed` state: removes stale job and re-adds with deterministic ID.
   - When old job is in `waiting` or `active` state: preserves job without removal or re-adding.

### Task 6: Unit Test Suite for Attendance Alerts Processor (`ATT-02`, `ATT-03`)
**File**: `apps/backend/src/modules/notifications/processors/attendance-alerts.processor.spec.ts`
1. Test: **Live delivery**: Creates notification with `status: 'DELIVERED'` and `metadata.deliveryStatus = 'DELIVERED'`.
2. Test: **Simulated mock delivery**: Creates notification with `status: 'SENT'` and `metadata.deliveryStatus = 'SIMULATED'`, `isSimulated = true`.
3. Test: **Provider failure**: Creates notification with `status: 'FAILED'`, logs error, and throws exception for BullMQ retry.
4. Test: **failed-notification retry**: When a prior notification exists with `status: 'FAILED'`, the processor does NOT skip dispatch; it retries the send and updates status to `DELIVERED` upon success.
5. Test: **queued-notification handling**: When a prior notification exists with `status: 'QUEUED'`, the processor does NOT treat it as delivered; it proceeds to attempt dispatch.
6. Test: **already-delivered recipient skipping**: When a guardian already has `status: 'DELIVERED'` or `status: 'SENT'` with `metadata.deliveryStatus: 'SIMULATED'`, external provider `send()` is not called (0 calls).
7. Test: **partial delivery followed by retry**:
   - Multi-guardian student (Guardian 1 and Guardian 2).
   - Attempt 1: Guardian 1 succeeds (`DELIVERED`), Guardian 2 fails (`FAILED`). Job throws.
   - Attempt 2: Processor runs again with same job. Guardian 1 is skipped (0 provider calls). Guardian 2 is retried (provider call made and succeeds, status updated to `DELIVERED`). Job finishes with success.
8. Test: **Guardian phone deduplication**: When multiple guardians share identical normalized phone numbers, only primary guardian receives dispatch.
9. Test: **Multi-session date deduplication**: Multiple timetable sessions marked absent on the same date do not send duplicate alerts if guardian was already notified for that date.
10. Test: **Soft-deleted / cross-branch student guard**: Skips processing if `findFirst` returns null.
11. Test: **Non-enrolled student guard**: Skips processing if student status is `SUSPENDED`, `WITHDRAWN`, or `ALUMNI`.

### Task 7: Quality Gate & Documentation Updates
1. Register spec files in `apps/backend/package.json` test script.
2. Run backend test suite: ensure all 103 baseline tests + new tests pass 100% green.
3. Run frontend type check: ensure 0 errors.
4. Update `docs/docs.md` with attendance alert workflow details, deduplication status rules, per-recipient retry safety, reconciliation endpoint, and authorization.
5. Update `docs/known-issues.md` marking `STUB-005` as `FIXED`.

---

## 4. Verification & Acceptance Criteria

- [ ] `AttendanceService.markBulkAttendance` detects `ABSENT` records and enqueues jobs to `attendance-alerts` queue post-commit.
- [ ] Enqueueing catches queue errors without failing attendance marking, reporting failure count to caller.
- [ ] `AttendanceService.reconcileAbsentAlerts` is recipient-aware: evaluates each eligible guardian independently and re-enqueues if any eligible guardian is uncovered.
- [ ] Reconciliation preserves primary-phone deduplication so identical phone numbers do not receive duplicate messages.
- [ ] BullMQ deterministic job lifecycle: checks `getJob(jobId)` to safely remove stale `failed` or `completed` entries while leaving in-flight `waiting`/`active` jobs untouched.
- [ ] Operational reconciliation: administrative endpoint `POST /attendance/reconcile-alerts` is guarded by `JwtAuthGuard`, `PoliciesGuard`, `Action.Update on AttendanceRecord`, and `@ActiveBranch`.
- [ ] Scheduled reconciliation: `handleScheduledReconciliation` reuses existing `ScheduleModule.forRoot()` with `@Cron('0 15,18 * * *')` and iterates active branches in isolated contexts.
- [ ] `AttendanceAlertsProcessor` queries student using `findFirst({ where: { id: studentId, branchId, deletedAt: null } })`.
- [ ] Non-enrolled students (`SUSPENDED`, `WITHDRAWN`, `ALUMNI`) are cleanly skipped.
- [ ] Deduplication correctly defines terminal delivery (`DELIVERED`, `metadata.deliveryStatus = 'SIMULATED'`) and does NOT suppress `FAILED` or `QUEUED` retries.
- [ ] Retries are per-recipient aware: already-delivered recipients are skipped, failed/unprocessed recipients are retried.
- [ ] Partial delivery followed by retry is verified by focused unit test.
- [ ] Partial guardian coverage during reconciliation is verified by focused unit test.
- [ ] BullMQ job-ID recovery across failed/completed states is verified by focused unit test.
- [ ] Zero schema migrations; existing PostgreSQL `NotificationStatus` enum preserved.
- [ ] All 103 backend baseline tests + new spec suites pass 100% green.
- [ ] Frontend TypeScript type check passes with 0 errors.
