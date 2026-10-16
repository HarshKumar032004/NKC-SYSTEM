# Phase 12.0.2 Execution Plan: Attendance Workflow Integrity & Absent Alert Coupling

**Phase**: `12.0.2`  
**Milestone**: `v6.0 (Production Completeness & Business Workflow Integrity)`  
**Requirements Addressed**: `ATT-01`, `ATT-02`, `ATT-03`  
**Dependencies**: `12.0.1`  

---

## 1. Architectural Invariants & Safety Rules

### A. Post-Commit Enqueuing & Branch Isolation (`ATT-01`)
- **Transaction Safety**: In `AttendanceService.markBulkAttendance`, attendance records are upserted inside `await this.prisma.$transaction(...)`. Absent alert jobs must be enqueued **only after** this transaction successfully commits.
- **Selective Filtering**: Only records with `record.status === AttendanceStatus.ABSENT` trigger job creation. Records marked `PRESENT`, `LATE`, or `EXCUSED` must never generate alerts.
- **Queue Payload & Deduplication**:
  ```typescript
  {
    branchId: string;
    studentId: string;
    batchId: string;
    date: string; // ISO date format 'YYYY-MM-DD'
  }
  ```
  Jobs are added with deterministic ID: `jobId: attendance-alert:${branchId}:${studentId}:${date}` to allow BullMQ to drop duplicate requests if marked concurrently.
- **Fault-Tolerant Enqueueing**: If Redis or BullMQ encounters an error during `queue.add()`, the exception must be caught and logged as a warning; it must **not** abort the already-committed attendance records.

### B. Guardian Resolution, Phone Verification & Deduplication (`ATT-02`)
- **Query Scoping & Soft-Delete Invariant**:
  `AttendanceAlertsProcessor` queries the student using:
  `prisma.student.findFirst({ where: { id: studentId, branchId, deletedAt: null }, include: { guardians: { orderBy: [{ isPrimary: 'desc' }, { createdAt: 'asc' }] } } })`.
- **Status Guards**:
  - Missing student or cross-branch mismatch -> skip job with `{ skipped: true, reason: 'STUDENT_NOT_FOUND' }`.
  - Non-enrolled student (`status !== 'ENROLLED'`) -> skip job with `{ skipped: true, reason: 'STUDENT_NOT_ENROLLED' }`.
  - No guardians found -> skip job with `{ skipped: true, reason: 'NO_GUARDIANS' }`.
- **Phone Normalization & Deduplication**:
  - Strip spaces, dashes, and invalid characters from `guardian.phone`. Verify string has at least 10 digits.
  - Track seen normalized phone numbers in a `Set<string>`. If multiple guardians share the same phone number (e.g., Mother and Father listing identical home/mobile numbers), only the primary guardian receives the message.
- **Multi-Session Date Deduplication**:
  - Check for existing notification:
    `prisma.notification.findFirst({ where: { branchId, recipientId: guardian.id, metadata: { path: ['date'], equals: date } } })`.
  - If a notification for this absence date is already `DELIVERED` or `SIMULATED`, skip external dispatch to prevent duplicate messages when a student is marked absent in multiple timetable sessions on the same date.

### C. Truthful Status Recording & Zero-Migration Simulation Architecture (`ATT-03`)
- **Database Schema Immutability**:
  - In PostgreSQL `nkc_test` and `schema.prisma`, `enum NotificationStatus` is strictly `{ QUEUED, SENT, DELIVERED, FAILED }`.
  - No database migration will be run. `SIMULATED` delivery status will be tracked truthfully in `metadata.deliveryStatus = 'SIMULATED'` and `metadata.isSimulated = true`, while setting DB `status = 'SENT'`.
- **Status Mapping Rules**:
  1. **Actual Provider Delivery**: `status: 'DELIVERED'`, `metadata: { deliveryStatus: 'DELIVERED', isSimulated: false, jobId, date }`.
  2. **Mock / Simulated Adapter Dispatch**: `status: 'SENT'`, `metadata: { deliveryStatus: 'SIMULATED', isSimulated: true, jobId, date }`.
  3. **Provider Failure / Exception**: `status: 'FAILED'`, `metadata: { deliveryStatus: 'FAILED', error: providerError, jobId, date }`.
  4. **Retry Safety**: On retry (`attemptsMade > 1`), any guardian already marked `DELIVERED` or `SIMULATED` is skipped. If failures occurred, an exception is thrown to let BullMQ retry up to 3 attempts with exponential backoff.

---

## 2. Affected Files

| File | Change Type | Description |
|---|---|---|
| `apps/backend/src/modules/attendance/attendance.module.ts` | **MODIFIED** | Register BullMQ `attendance-alerts` queue with default job options. |
| `apps/backend/src/modules/attendance/attendance.service.ts` | **MODIFIED** | Inject `attendance-alerts` queue; extract `ABSENT` records post-commit; enqueue deterministic jobs. |
| `apps/backend/src/modules/notifications/processors/attendance-alerts.processor.ts` | **MODIFIED** | Refactor student lookup to scoped `findFirst`; add enrollment guard; phone normalization and recipient deduplication; date deduplication; truthful status recording. |
| `apps/backend/src/modules/attendance/attendance.service.spec.ts` | **NEW** | Unit tests for `markBulkAttendance` verifying absent alert enqueuing, ignoring present/late records, and queue error tolerance. |
| `apps/backend/src/modules/notifications/processors/attendance-alerts.processor.spec.ts` | **NEW** | Unit tests for `AttendanceAlertsProcessor` verifying live delivery, simulated mock dispatch, retry safety, recipient phone deduplication, and multi-session date deduplication. |
| `apps/backend/package.json` | **MODIFIED** | Register `attendance.service.spec.ts` and `attendance-alerts.processor.spec.ts` in test script. |
| `docs/docs.md` | **MODIFIED** | Document attendance alert workflow, queue options, deduplication, and delivery semantics. |
| `docs/known-issues.md` | **MODIFIED** | Mark `STUB-005` as `FIXED`. |

---

## 3. Step-by-Step Implementation Tasks

### Task 1: Module and Queue Registration (`ATT-01`)
**File**: `apps/backend/src/modules/attendance/attendance.module.ts`
1. Import `BullModule` from `@nestjs/bullmq` and `DEFAULT_BULLMQ_JOB_OPTIONS` from `../notifications/bullmq-config`.
2. Add `BullModule.registerQueue({ name: 'attendance-alerts', defaultJobOptions: DEFAULT_BULLMQ_JOB_OPTIONS })` to `imports`.

### Task 2: Attendance Service Absent Alert Producer (`ATT-01`)
**File**: `apps/backend/src/modules/attendance/attendance.service.ts`
1. Import `InjectQueue` from `@nestjs/bullmq`, `Queue` from `bullmq`, `Optional` from `@nestjs/common`, and `DEFAULT_BULLMQ_JOB_OPTIONS` from `../notifications/bullmq-config`.
2. In constructor, inject:
   `@Optional() @InjectQueue('attendance-alerts') private readonly attendanceAlertsQueue?: Queue`
3. In `markBulkAttendance()`:
   - Identify absent records: `const absentRecords = records.filter(r => r.status === 'ABSENT' || r.status === AttendanceStatus.ABSENT);`
   - After `await this.prisma.$transaction(...)` resolves:
     ```typescript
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
         } catch (err: any) {
           this.logger.warn(
             `Failed to enqueue attendance alert for student ${record.studentId} on ${date}: ${err?.message || err}`
           );
         }
       }
     }
     ```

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
   - Function to clean phone: `const cleanPhone = (p: string) => p.replace(/[^\d+]/g, '');`
   - Filter guardians with valid phone numbers (length >= 10).
   - Track `seenPhones = new Set<string>()`. Filter guardians such that only the first guardian with a unique phone number is retained (primary guardian prioritized by order).
   - If no valid guardians remain, return `{ skipped: true, reason: 'NO_VALID_PHONE' }`.
4. Multi-session date deduplication:
   - For each guardian, check if a notification exists for this `branchId`, `guardian.id`, on this `date`:
     ```typescript
     const existingNotification = await this.prisma.notification.findFirst({
       where: {
         branchId,
         recipientId: guardian.id,
         metadata: {
           path: ['date'],
           equals: date,
         },
       },
     });
     ```
   - If `existingNotification?.status === 'DELIVERED'` or `existingNotification?.metadata?.deliveryStatus === 'SIMULATED'`:
     Skip dispatch and log message: guardian already notified for absence on this date.
5. Truthful status dispatch and recording:
   - Check if WhatsApp credentials exist or if provider is operating in mock/simulated mode.
   - Attempt dispatch. If provider returns true in simulated mode, set `dbStatus = 'SENT'`, `deliveryStatus = 'SIMULATED'`, `isSimulated = true`.
   - If provider returns true in live mode, set `dbStatus = 'DELIVERED'`, `deliveryStatus = 'DELIVERED'`, `isSimulated = false`.
   - If provider returns false or throws, set `dbStatus = 'FAILED'`, `deliveryStatus = 'FAILED'`, record error in metadata, increment `failedCount`.
   - Update or create `Notification` record with `metadata: { jobId, date, studentId, attemptsMade, lastAttemptAt, deliveryStatus, isSimulated, error }`.
   - If `failedCount > 0`, throw an error to trigger BullMQ retry.

### Task 4: Unit Test Suite for Attendance Service (`ATT-01`)
**File**: `apps/backend/src/modules/attendance/attendance.service.spec.ts`
1. Test: Enqueues absent alert jobs post-commit for records marked `ABSENT`.
2. Test: Ignores records marked `PRESENT`, `LATE`, or `EXCUSED` (no jobs enqueued).
3. Test: Enqueues with deterministic `jobId: attendance-alert:${branchId}:${studentId}:${date}`.
4. Test: Tolerates queue enqueue error gracefully without rolling back attendance upsert.

### Task 5: Unit Test Suite for Attendance Alerts Processor (`ATT-02`, `ATT-03`)
**File**: `apps/backend/src/modules/notifications/processors/attendance-alerts.processor.spec.ts`
1. Test: Successful live delivery creates notification with status `DELIVERED` and `metadata.deliveryStatus = 'DELIVERED'`.
2. Test: Mock/simulated delivery creates notification with status `SENT` and `metadata.deliveryStatus = 'SIMULATED'`.
3. Test: Provider failure creates notification with status `FAILED` and throws error for BullMQ retry.
4. Test: Skips soft-deleted, missing, or cross-branch students (`findFirst` returns null).
5. Test: Skips inactive students (`status !== 'ENROLLED'`).
6. Test: Deduplicates guardians sharing the same normalized phone number (primary guardian prioritized).
7. Test: Multi-session absence deduplication skips dispatch when guardian was already notified for the same date.
8. Test: Ambiguous timeout / partial retry safety skips already-delivered guardian on attempt 2.

### Task 6: Quality Gate & Documentation Updates
1. Register spec files in `apps/backend/package.json` test script.
2. Run backend test suite: ensure all 103 baseline tests + new tests pass 100% green.
3. Run frontend type check: ensure 0 errors.
4. Update `docs/docs.md` with attendance alert workflow details and update `docs/known-issues.md` marking `STUB-005` as `FIXED`.

---

## 4. Verification & Acceptance Criteria

- [ ] `AttendanceService.markBulkAttendance` detects `ABSENT` records and enqueues jobs to `attendance-alerts` queue.
- [ ] Enqueueing occurs post-commit and catches queue errors without failing attendance marking.
- [ ] `AttendanceAlertsProcessor` queries student using `findFirst({ where: { id: studentId, branchId, deletedAt: null } })`.
- [ ] Non-enrolled students (`SUSPENDED`, `WITHDRAWN`, `ALUMNI`) are skipped.
- [ ] Guardians sharing identical normalized phone numbers are deduplicated, keeping primary guardian.
- [ ] Multiple absence sessions on the same date for the same student do not dispatch duplicate alerts to guardians.
- [ ] Truthful delivery status: `DELIVERED` only on live delivery, `FAILED` on provider failure, `status: 'SENT'` with `metadata.deliveryStatus = 'SIMULATED'` on mock dispatch.
- [ ] Safe retry: guardians already delivered on attempt 1 are not re-contacted on attempt 2.
- [ ] Zero schema migrations; existing PostgreSQL `NotificationStatus` enum preserved.
- [ ] All 103 backend baseline tests + new spec suites pass 100% green.
- [ ] Frontend TypeScript type check passes with 0 errors.
