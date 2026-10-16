# Phase 12.0.2 Execution Plan: Attendance Workflow Integrity & Absent Alert Coupling

**Phase**: `12.0.2`  
**Milestone**: `v6.0 (Production Completeness & Business Workflow Integrity)`  
**Requirements Addressed**: `ATT-01`, `ATT-02`, `ATT-03`  
**Dependencies**: `12.0.1`  
**Status**: Revised (Addressing Deduplication, Per-Recipient Retry Safety & Queue Recovery)  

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
- **Queue Failure Recovery & Durable Natural Outbox (Zero Schema Changes)**:
  - *Natural Outbox Principle*: In PostgreSQL, `AttendanceRecord` (indexed on `[branchId, date]`) already stores `studentId`, `batchId`, `branchId`, `date`, and `status = 'ABSENT'`.
  - `AttendanceService.reconcileAbsentAlerts(branchId: string, date: string | Date)`:
    - Queries all `AttendanceRecord` where `status: 'ABSENT'` on `date` for `branchId`.
    - Cross-references `Notification` table: checks if any guardian of that student has a `DELIVERED` or `SIMULATED` notification on that date, or an active `QUEUED` record.
    - If no delivery or active job exists, re-enqueues `send-absent-alert` to `attendanceAlertsQueue` using deterministic `jobId`.
    - Reuses existing PostgreSQL infrastructure without any new tables or schema migrations.
    - Can be executed on-demand via administrative trigger or scheduled via cron (e.g., at 15:00 and 18:00 IST daily).

---

### B. Guardian Resolution, Phone Verification & Deduplication Correctness (`ATT-02`)
- **Query Scoping & Soft-Delete Invariant**:
  `AttendanceAlertsProcessor` queries the student using:
  `prisma.student.findFirst({ where: { id: studentId, branchId, deletedAt: null }, include: { guardians: { orderBy: [{ isPrimary: 'desc' }, { createdAt: 'asc' }] } } })`.
- **Status Guards**:
  - Missing student or cross-branch mismatch -> skip job with `{ skipped: true, reason: 'STUDENT_NOT_FOUND' }`.
  - Non-enrolled student (`status !== 'ENROLLED'`) -> skip job with `{ skipped: true, reason: 'STUDENT_NOT_ENROLLED' }`.
  - No guardians found -> skip job with `{ skipped: true, reason: 'NO_GUARDIANS' }`.
- **Phone Normalization & Deduplication**:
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
| `apps/backend/src/modules/attendance/attendance.service.ts` | **MODIFIED** | Inject `attendance-alerts` queue; extract `ABSENT` records post-commit; enqueue deterministic jobs; handle enqueue errors gracefully; implement `reconcileAbsentAlerts` natural outbox reconciliation. |
| `apps/backend/src/modules/notifications/processors/attendance-alerts.processor.ts` | **MODIFIED** | Scoped `findFirst` student lookup; active enrollment guard; phone normalization and recipient deduplication; recipient-aware date deduplication distinguishing terminal from retriable states; per-recipient retry safety; truthful status recording. |
| `apps/backend/src/modules/attendance/attendance.service.spec.ts` | **NEW** | Unit tests for `markBulkAttendance` verifying absent alert enqueuing, ignoring present/late records, queue error tolerance, and `reconcileAbsentAlerts` recovery. |
| `apps/backend/src/modules/notifications/processors/attendance-alerts.processor.spec.ts` | **NEW** | Unit tests for `AttendanceAlertsProcessor` verifying live delivery, simulated mock dispatch, failed-notification retry, queued-notification handling, partial delivery followed by retry, already-delivered recipient skipping, phone deduplication, and student guards. |
| `apps/backend/package.json` | **MODIFIED** | Register `attendance.service.spec.ts` and `attendance-alerts.processor.spec.ts` in test script. |
| `docs/docs.md` | **MODIFIED** | Document attendance alert workflow, queue options, deduplication status rules, per-recipient retry safety, and reconciliation engine. |
| `docs/known-issues.md` | **MODIFIED** | Mark `STUB-005` as `FIXED`. |

---

## 3. Step-by-Step Implementation Tasks

### Task 1: Module and Queue Registration (`ATT-01`)
**File**: `apps/backend/src/modules/attendance/attendance.module.ts`
1. Import `BullModule` from `@nestjs/bullmq` and `DEFAULT_BULLMQ_JOB_OPTIONS` from `../notifications/notifications.module`.
2. Add `BullModule.registerQueue({ name: 'attendance-alerts', defaultJobOptions: DEFAULT_BULLMQ_JOB_OPTIONS })` to `imports`.

### Task 2: Attendance Service Producer, Enqueue Resilience & Reconciliation (`ATT-01`)
**File**: `apps/backend/src/modules/attendance/attendance.service.ts`
1. Import `InjectQueue` from `@nestjs/bullmq`, `Queue` from `bullmq`, `Optional` from `@nestjs/common`, and `DEFAULT_BULLMQ_JOB_OPTIONS` from `../notifications/notifications.module`.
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
4. Implement `reconcileAbsentAlerts(branchId: string, date: string | Date)`:
   - Find all `AttendanceRecord` where `branchId = branchId`, `date = dateObj`, `status = 'ABSENT'`.
   - Include `student` and `guardians`. Skip soft-deleted or non-`ENROLLED` students.
   - For each absent student, check if any guardian has a `DELIVERED` or `SIMULATED` notification on `date`, or an active `QUEUED` record.
   - If no delivery or active job exists, re-enqueue `send-absent-alert` using deterministic `jobId: attendance-alert:${branchId}:${studentId}:${dateStr}`.
   - Return `{ checked, enqueued, skipped, errors }`.

### Task 3: Hardened Attendance Alerts Processor (`ATT-02`, `ATT-03`)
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
   - Normalize phone: `const cleanPhone = (p: string) => p.replace(/[^\d+]/g, '');`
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

### Task 4: Unit Test Suite for Attendance Service (`ATT-01`)
**File**: `apps/backend/src/modules/attendance/attendance.service.spec.ts`
1. Test: Enqueues absent alert jobs post-commit for records marked `ABSENT`.
2. Test: Ignores records marked `PRESENT`, `LATE`, or `EXCUSED` (0 jobs enqueued).
3. Test: Enqueues with deterministic `jobId: attendance-alert:${branchId}:${studentId}:${date}`.
4. Test: **Enqueue failure recovery**: When `attendanceAlertsQueue.add()` throws an exception, attendance upserts in PostgreSQL are committed and not rolled back; service catches error and reports `queueFailureCount: 1`.
5. Test: **Reconciliation recovery**: `reconcileAbsentAlerts()` scans `AttendanceRecord` where `status: 'ABSENT'` on date, detects missing notifications, and re-enqueues jobs to BullMQ.
6. Test: **Reconciliation deduplication**: `reconcileAbsentAlerts()` skips absent records where guardians already have `DELIVERED` or `SIMULATED` notifications.

### Task 5: Unit Test Suite for Attendance Alerts Processor (`ATT-02`, `ATT-03`)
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

### Task 6: Quality Gate & Documentation Updates
1. Register spec files in `apps/backend/package.json` test script.
2. Run backend test suite: ensure all 103 baseline tests + new tests pass 100% green.
3. Run frontend type check: ensure 0 errors.
4. Update `docs/docs.md` with attendance alert workflow details, deduplication status rules, per-recipient retry safety, and reconciliation engine.
5. Update `docs/known-issues.md` marking `STUB-005` as `FIXED`.

---

## 4. Verification & Acceptance Criteria

- [ ] `AttendanceService.markBulkAttendance` detects `ABSENT` records and enqueues jobs to `attendance-alerts` queue post-commit.
- [ ] Enqueueing catches queue errors without failing attendance marking, reporting failure count to caller.
- [ ] `AttendanceService.reconcileAbsentAlerts` provides durable recovery without schema changes by reconciling `AttendanceRecord` against `Notification`.
- [ ] `AttendanceAlertsProcessor` queries student using `findFirst({ where: { id: studentId, branchId, deletedAt: null } })`.
- [ ] Non-enrolled students (`SUSPENDED`, `WITHDRAWN`, `ALUMNI`) are cleanly skipped.
- [ ] Guardians sharing identical normalized phone numbers are deduplicated, prioritizing primary guardian.
- [ ] Deduplication correctly defines terminal delivery (`DELIVERED`, `metadata.deliveryStatus = 'SIMULATED'`) and does NOT suppress `FAILED` or `QUEUED` retries.
- [ ] Retries are per-recipient aware: already-delivered recipients are skipped, failed/unprocessed recipients are retried.
- [ ] Partial delivery followed by retry is verified by focused unit test.
- [ ] Zero schema migrations; existing PostgreSQL `NotificationStatus` enum preserved.
- [ ] All 103 backend baseline tests + new spec suites pass 100% green.
- [ ] Frontend TypeScript type check passes with 0 errors.
