# Phase 11.0.3 Execution Plan: Student Lifecycle Integrity, Dedicated Endpoints & Guardian Upserts (REVISED)

**Phase**: `11.0.3`  
**Milestone**: `v5.0 (Security, Student Lifecycle Integrity & Multi-Branch Correctness)`  
**Directives Addressed**: `BUG-006`  
**Requirements Addressed**: `STU-01`, `STU-02`, `STU-03`, `STU-04`, `STU-05`  
**Dependencies**: `11.0.2`  

---

## 1. Architectural Invariants & Security Boundaries

### A. Dedicated Batch Transfer, Cross-Branch Defense & History Policy (`STU-01`)
- **Dedicated Endpoint**: Batch mutations must occur exclusively through `POST /students/:id/transfer-batch`. General `PATCH /students/:id` will ignore `batchId` to prevent untyped or unverified batch transfers.
- **Cross-Branch Defense**:
  - The target batch's `branchId` must strictly equal the student's active `branchId`.
  - If `targetBatch.branchId !== branchId`, immediately reject with `400 Bad Request` (`"Target batch belongs to a different branch. Cross-branch batch transfers are not permitted."`).
  - Target batch must be active (`isActive: true`).
- **Composite Unique Constraint & Historical Timestamp Policy (`@@unique([studentId, batchId])`)**:
  - The physical table `enrollments` enforces `@@unique([studentId, batchId])` across all records.
  - The Prisma schema lacks a separate `enrollment_history` table; therefore, status transitions must be managed safely on the single record per batch:
    1. **Brand-New Batch Allocation**: If no enrollment row exists for `(studentId, targetBatchId)`, insert via `tx.enrollment.create` with `status: 'ACTIVE'`, `enrolledAt: new Date()`, `deletedAt: null`.
    2. **Transfer to Previously Attended Batch (`TRANSFERRED` or `DROPPED`)**:
       - **Do NOT reset or overwrite `enrolledAt`**. The original `enrolledAt` timestamp must be strictly preserved to retain the student's initial enrollment date in that batch.
       - Update the row via `tx.enrollment.update`: set `status: 'ACTIVE'`, `deletedAt: null`.
       - Record re-entry metadata (transfer timestamp, previous status, actor, remarks) in the append-only `AuditLog` for immutable historical traceability.
    3. **Completed Batch Protection**: If an enrollment row for `(studentId, targetBatchId)` has `status: 'COMPLETED'`, reject with `400 Bad Request` (`"Student has already completed this batch. Re-enrollment into a completed batch is not allowed."`).
    4. **Redundant Transfer Protection**: If the student's current active enrollment is already in `targetBatchId`, reject with `400 Bad Request` (`"Student is already actively enrolled in this batch."`).
- **Enrollment History Deactivation**:
  - The previous active enrollment record is updated to `status: 'TRANSFERRED'`.

### B. Safe Student Status Transitions, Re-Admission & Reinstatement (`STU-02`)
- **Dedicated Endpoint**: `PATCH /students/:id/status` with `UpdateStudentStatusSchema`.
- **Allowed Transitions**:
  - `ENROLLED` → `SUSPENDED`, `ALUMNI`, `WITHDRAWN`
  - `SUSPENDED` → `ENROLLED` (reinstatement), `WITHDRAWN`
  - `ALUMNI` → `ENROLLED` (re-enrollment / additional course)
  - `WITHDRAWN` → `ENROLLED` (re-admission)
- **Enrollment Cascades & History Preservation Policy**:
  1. **Suspension (`→ SUSPENDED`)**: Active enrollments remain untouched (student is temporarily suspended). Pending automated fee reminders are cancelled.
  2. **Withdrawal (`→ WITHDRAWN`)**: Active enrollments are cascaded to `status: 'DROPPED'`. Pending automated fee reminders are cancelled.
  3. **Graduation / Completion (`→ ALUMNI`)**: Active enrollments are cascaded to `status: 'COMPLETED'`.
  4. **Re-Admission from WITHDRAWN (`WITHDRAWN → ENROLLED`)**:
     - Transitions `student.status` to `ENROLLED`.
     - **Historical `DROPPED` enrollments are strictly preserved and NEVER silently reactivated.**
     - Student re-enters with zero active enrollments. Staff must explicitly perform a batch allocation via `POST /students/:id/transfer-batch` to place the re-admitted student into a batch.
  5. **Re-Enrollment from ALUMNI (`ALUMNI → ENROLLED`)**:
     - Transitions `student.status` to `ENROLLED`.
     - **Historical `COMPLETED` enrollments are strictly preserved and NEVER silently reactivated.**
     - Student re-enters with zero active enrollments until explicitly allocated a batch.
  6. **Reinstatement from SUSPENDED (`SUSPENDED → ENROLLED`)**:
     - Transitions `student.status` to `ENROLLED`.
     - Existing enrollments were never dropped, so they remain intact.
  7. **Same Status**: Transitioning to current status rejects with `400 Bad Request`.

### C. Financial Immutability & Queue Cancellation Resilience (`STU-03`)
- **Financial Immutability Invariant**:
  - `FeeInvoice`, `FeeInstallment`, and `PaymentTransaction` records must **never** be deleted, cancelled, zeroed out, or modified during batch transfers, suspensions, or withdrawals. Historical debts and payments remain permanently recorded on the financial ledger.
- **Queue Cancellation Independence**:
  - The PostgreSQL database transaction for status transitions commits **before** any BullMQ queue operations are attempted.
  - Queue cancellation (`this.feeRemindersQueue.getJobs(['delayed', 'waiting'])` and `job.remove()`) runs in an isolated `try/catch` block.
  - If Redis is disconnected, times out, or throws an error, the error is logged as a warning, and the status transition remains **committed**. A queue failure will never abort or roll back a valid status update.
- **Worker-Side Race Defense (`FeeRemindersProcessor`)**:
  - In `FeeRemindersProcessor.process(job)`, immediately after fetching the student from the database:
    ```typescript
    if (!student || student.deletedAt !== null) {
      this.logger.warn(`Student ${studentId} not found or soft-deleted. Skipping fee reminder job ${job.id}`);
      return { skipped: true, reason: 'STUDENT_NOT_FOUND' };
    }

    if (student.status !== 'ENROLLED') {
      this.logger.log(`Skipping fee reminder for student ${studentId} with status ${student.status} (job ${job.id})`);
      return { skipped: true, reason: 'STUDENT_NOT_ENROLLED', status: student.status };
    }
    ```
  - This check occurs immediately prior to guardian dispatch, ensuring that in-flight jobs or jobs executing during backoff retries never send reminders to suspended, withdrawn, or alumni students.

### D. Atomic Guardian Updates & UUID Preservation (`STU-04`)
- **Foreign Guardian ID Rejection**:
  - In `PATCH /students/:id`, query existing guardians for `studentId`:
    `const existingGuardians = await tx.guardian.findMany({ where: { studentId: id } });`
  - For every guardian in `dto.guardians` that includes an `id`:
    If `!existingGuardians.some(g => g.id === item.id)`, immediately reject with `400 Bad Request` (`"Guardian with ID ${item.id} does not belong to this student."`). Foreign guardian IDs are strictly rejected.
- **Final Collection Invariants**:
  - Final collection must contain at least one guardian (`dto.guardians.length >= 1`).
  - Exactly one guardian must be designated `isPrimary: true`. If multiple guardians have `isPrimary: true`, reject with `400 Bad Request`. If none is marked primary, auto-default the first guardian to primary.
- **Atomic In-Place Mutation inside `$transaction`**:
  - Items with valid matching `id`: updated in-place via `tx.guardian.update` (preserving database UUIDs and original `createdAt` timestamps).
  - Items without `id`: created via `tx.guardian.create`.
  - Existing guardians omitted from incoming list: deleted via `tx.guardian.deleteMany({ where: { id: { in: toDeleteIds }, studentId: id } })`.

### E. Multi-Tenancy, CASL Authorization & Audit Logging (`STU-05`)
- **Tenancy Enforcement**:
  - Both endpoints inject `@ActiveBranch() branchId: string`.
  - Neither endpoint is decorated with `@AllowGlobalBranchAccess()`.
  - SuperAdmin must explicitly provide an active branch (`x-branch-id` or param); non-superadmin is locked to `user.branchId`.
  - Queries include `{ id: studentId, branchId }` and `{ id: targetBatchId, branchId }` for defense-in-depth alongside `tenantAls` RLS.
- **CASL Policies**:
  - `@UseGuards(JwtAuthGuard, PoliciesGuard)`
  - `@CheckPolicies((ability) => ability.can(Action.Update, 'Student'))`
- **Audit Logging**:
  - Append-only audit entries in `AuditLog` with entity `'Student'`, capturing pre-state, post-state, user, IP, user-agent, and lifecycle metadata.

---

## 2. Affected Files

| File | Change Type | Description |
|---|---|---|
| `packages/shared-types/src/student.ts` | **MODIFIED** | Add `TransferBatchSchema`, `TransferBatchDto`, `UpdateStudentStatusSchema`, `UpdateStudentStatusDto`. |
| `packages/shared-types/package.json` | **NO CHANGE** | Rebuild with `pnpm --filter @nkc/shared-types build`. |
| `apps/backend/src/modules/students/students.controller.ts` | **MODIFIED** | Add `POST :id/transfer-batch` and `PATCH :id/status` endpoints with validation pipes, CASL guards, and `@ActiveBranch()`. |
| `apps/backend/src/modules/students/students.service.ts` | **MODIFIED** | Implement `transferBatch` (history-preserving), `updateStatus` (re-admission safe), BullMQ cancellation helper (resilient), and hardened guardian updates in `update`. |
| `apps/backend/src/modules/students/students.module.ts` | **MODIFIED** | Register `fee-reminders` BullMQ queue for injection into `StudentsService`. |
| `apps/backend/src/modules/notifications/processors/fee-reminders.processor.ts` | **MODIFIED** | Add pre-dispatch student status check (`student.status !== 'ENROLLED'`) to eliminate in-flight and retry races. |
| `apps/backend/src/modules/students/students.service.spec.ts` | **NEW** | Unit test suite covering batch transfer (branch check, upsert, timestamp preservation, completed batch check), status transitions (cascades, re-admission, financial immutability), queue cancellation resilience, and guardian updates. |
| `apps/backend/package.json` | **MODIFIED** | Add `students.service.spec.ts` to `test` script. |
| `apps/frontend/app/(dashboard)/students/[id]/page.tsx` | **MODIFIED** | Add Transfer Batch modal, Change Status modal, and enhanced enrollment timeline in `EnrollmentsTab`. |
| `apps/frontend/app/(dashboard)/students/[id]/edit/page.tsx` | **MODIFIED** | Ensure guardian ID preservation and direct navigation to batch/status actions. |
| `docs/docs.md` | **MODIFIED** | Document dedicated batch transfer and status update endpoints, enrollment cascade rules, and re-admission behavior. |
| `docs/known-issues.md` | **MODIFIED** | Mark `BUG-006` as `FIXED 2026-10-15` with verification details. |
| `docs/decisions.md` | **MODIFIED** | Add Architectural Decision #18: Student Lifecycle Integrity, Composite Upserts & Queue Cancellation. |

---

## 3. Detailed Implementation Steps

### Step 1: Shared Types & DTO Schemas
**File**: `packages/shared-types/src/student.ts`

Add schemas and inferred types:
```typescript
export const TransferBatchSchema = z.object({
  targetBatchId: z.string().uuid(),
  remarks: z.string().max(500).optional(),
});
export type TransferBatchDto = z.infer<typeof TransferBatchSchema>;

export const UpdateStudentStatusSchema = z.object({
  status: z.enum(['ENROLLED', 'SUSPENDED', 'ALUMNI', 'WITHDRAWN']),
  remarks: z.string().max(500).optional(),
});
export type UpdateStudentStatusDto = z.infer<typeof UpdateStudentStatusSchema>;
```
Run `pnpm --filter @nkc/shared-types build` to update build output.

---

### Step 2: BullMQ Queue Integration in StudentsModule
**File**: `apps/backend/src/modules/students/students.module.ts`

Import `BullModule.registerQueue({ name: 'fee-reminders', defaultJobOptions: DEFAULT_BULLMQ_JOB_OPTIONS })` from `@nestjs/bullmq` so `StudentsService` can inject the queue to cancel pending reminder jobs.

---

### Step 3: FeeRemindersProcessor Inactive Student Guard
**File**: `apps/backend/src/modules/notifications/processors/fee-reminders.processor.ts`

In `process(job: Job<any, any, string>)`, immediately after fetching `student`:
```typescript
if (!student || student.deletedAt !== null) {
  this.logger.warn(`Student ${studentId} not found or soft-deleted. Skipping fee reminder job ${job.id}`);
  return { skipped: true, reason: 'STUDENT_NOT_FOUND' };
}

if (student.status !== 'ENROLLED') {
  this.logger.log(`Skipping fee reminder for student ${studentId} with status ${student.status} (job ${job.id})`);
  return { skipped: true, reason: 'STUDENT_NOT_ENROLLED', status: student.status };
}
```

---

### Step 4: StudentsService — Batch Transfer, Status Transitions & Guardian Updates
**File**: `apps/backend/src/modules/students/students.service.ts`

1. **`transferBatch(studentId, dto, activeBranchId, user, auditContext)`**:
   - Verify student exists in `activeBranchId` and `deletedAt: null`. If not found, throw `NotFoundException`.
   - Verify student status is `ENROLLED`. If `SUSPENDED` or `WITHDRAWN`, throw `BadRequestException('Cannot transfer batch for inactive student. Reactivate student first.')`.
   - Verify target batch exists and `targetBatch.branchId === activeBranchId`. If mismatched, throw `BadRequestException('Target batch belongs to a different branch. Cross-branch batch transfers are not permitted.')`.
   - Verify `targetBatch.isActive === true`.
   - Check student's current active enrollment. If `currentActive?.batchId === dto.targetBatchId`, throw `BadRequestException('Student is already actively enrolled in this batch.')`.
   - Check if an existing enrollment row exists for `(studentId, targetBatchId)`:
     - If `existingTarget?.status === 'COMPLETED'`: throw `BadRequestException('Student has already completed this batch. Re-enrollment into a completed batch is not allowed.')`.
   - Execute in transaction `this.prisma.$transaction`:
     - If `currentActive`: update to `status: 'TRANSFERRED'`.
     - For target batch:
       - If `existingTarget` exists:
         `tx.enrollment.update({ where: { id: existingTarget.id }, data: { status: 'ACTIVE', deletedAt: null } })`
         *(Note: original `enrolledAt` is preserved).*
       - Else:
         `tx.enrollment.create({ data: { studentId, batchId: dto.targetBatchId, status: 'ACTIVE', enrolledAt: new Date() } })`.
     - Record `AuditLog`: action `'UPDATE'`, entity `'Student'`, storing previous batch ID, new batch ID, transfer date, and remarks.
   - Return updated student with enrollments.

2. **`updateStatus(studentId, dto, activeBranchId, user, auditContext)`**:
   - Verify student exists in `activeBranchId`.
   - State transition validation:
     - If `student.status === dto.status`: throw `BadRequestException('Student is already in ${dto.status} status.')`.
     - Disallow invalid transitions (only valid transitions permitted).
   - Execute in transaction `this.prisma.$transaction`:
     - Update student status: `tx.student.update({ where: { id: studentId }, data: { status: dto.status } })`.
     - Cascades:
       - If `dto.status === 'WITHDRAWN'`: update active enrollments to `status: 'DROPPED'` (`updateMany({ where: { studentId, status: 'ACTIVE', deletedAt: null }, data: { status: 'DROPPED' } })`).
       - If `dto.status === 'ALUMNI'`: update active enrollments to `status: 'COMPLETED'` (`updateMany({ where: { studentId, status: 'ACTIVE', deletedAt: null }, data: { status: 'COMPLETED' } })`).
       - If `dto.status === 'SUSPENDED'`: enrollments remain intact (no cascade).
       - If `dto.status === 'ENROLLED'`:
         - From `SUSPENDED`: enrollments already intact.
         - From `WITHDRAWN` or `ALUMNI`: **zero enrollments are modified or reactivated**. Historical records remain `DROPPED` / `COMPLETED`.
     - Audit log: record status change.
   - **Zero Financial Mutation**: No queries against `fee_invoices`, `fee_installments`, or `payment_transactions`.
   - **Queue Cancellation**: If new status is `SUSPENDED` or `WITHDRAWN`:
     ```typescript
     try {
       await this.cancelPendingFeeReminders(studentId);
     } catch (queueErr: any) {
       this.logger.warn(`Failed to remove pending fee-reminder jobs for student ${studentId}: ${queueErr?.message}`);
     }
     ```
   - Return updated student.

3. **`cancelPendingFeeReminders(studentId)`**:
   - `jobs = await this.feeRemindersQueue.getJobs(['delayed', 'waiting'])`.
   - Filter `job.data?.studentId === studentId`.
   - For each job: `await job.remove()`.

4. **Hardened `update(id, dto, activeBranchId, user, auditContext)`**:
   - If `dto.guardians` is provided:
     - Query existing: `const existing = await tx.guardian.findMany({ where: { studentId: id } })`.
     - Map existing IDs: `const existingIds = new Set(existing.map(g => g.id))`.
     - For each incoming guardian with `id`:
       If `!existingIds.has(g.id)`: throw `BadRequestException('Guardian with ID ${g.id} does not belong to this student.')`.
     - Assert `dto.guardians.length >= 1` (cannot delete all guardians).
     - Primary guardian validation: Ensure exactly one is primary. If none, default first to primary. If multiple, throw `BadRequestException`.
     - Separate into `toUpdate` and `toCreate`.
     - Determine `toDeleteIds = existing.filter(g => !incomingIds.has(g.id)).map(g => g.id)`.
     - Execute:
       `if (toDeleteIds.length > 0) await tx.guardian.deleteMany({ where: { id: { in: toDeleteIds }, studentId: id } })`.
       For each in `toUpdate`: `await tx.guardian.update({ where: { id: g.id }, data: { ... } })` (UUIDs preserved).
       For each in `toCreate`: `await tx.guardian.create({ data: { studentId: id, ... } })`.
   - Strip `batchId` and `enrollments` so general update cannot mutate them.

---

### Step 5: StudentsController Endpoints
**File**: `apps/backend/src/modules/students/students.controller.ts`

Add:
```typescript
@Post(':id/transfer-batch')
@CheckPolicies((ability) => ability.can(Action.Update, 'Student'))
@UsePipes(new ZodValidationPipe(TransferBatchSchema))
transferBatch(
  @Param('id', new ParseUUIDPipe()) id: string,
  @Body() dto: TransferBatchDto,
  @Req() req: any,
  @ActiveBranch() branchId: string
) {
  const auditContext = { ip: req.ip, userAgent: req.headers['user-agent'] };
  return this.studentsService.transferBatch(id, dto, branchId, req.user, auditContext);
}

@Patch(':id/status')
@CheckPolicies((ability) => ability.can(Action.Update, 'Student'))
@UsePipes(new ZodValidationPipe(UpdateStudentStatusSchema))
updateStatus(
  @Param('id', new ParseUUIDPipe()) id: string,
  @Body() dto: UpdateStudentStatusDto,
  @Req() req: any,
  @ActiveBranch() branchId: string
) {
  const auditContext = { ip: req.ip, userAgent: req.headers['user-agent'] };
  return this.studentsService.updateStatus(id, dto, branchId, req.user, auditContext);
}
```

---

### Step 6: Frontend Student Management UI
**Files**:
- `apps/frontend/app/(dashboard)/students/[id]/page.tsx`
- `apps/frontend/app/(dashboard)/students/[id]/edit/page.tsx`

1. **In `students/[id]/page.tsx`**:
   - Add state and modal for **Transfer Batch**:
     - Fetches active branch batches using `apiClient.get('/operations/batches')`.
     - Shows current active batch, batch select dropdown (filtering out current batch), remarks input.
     - Submits `POST /students/${id}/transfer-batch`.
     - Invalidates query `['student', id]`, shows success toast, closes modal.
   - Add state and modal for **Change Status**:
     - Shows current status badge.
     - Displays status select (`ENROLLED`, `SUSPENDED`, `ALUMNI`, `WITHDRAWN`) with contextual explanations (e.g. reminders halted on suspension; enrollments dropped on withdrawal; re-admission does not reactivate historical enrollments).
     - Submits `PATCH /students/${id}/status`.
     - Invalidates query `['student', id]`, shows success toast, closes modal.
   - In `EnrollmentsTab`:
     - Render timeline of active and past enrollments with status badges (`ACTIVE`, `TRANSFERRED`, `COMPLETED`, `DROPPED`), enrolled date, course name, and batch code.
2. **In `students/[id]/edit/page.tsx`**:
   - Preserve guardian editing with IDs.
   - Provide direct visual cues and links to batch transfer and status changes.

---

### Step 7: Targeted Unit Test Suite
**File**: `apps/backend/src/modules/students/students.service.spec.ts`

Cover:
1. **Batch Transfer**:
   - Rejects if student not found in branch (`NotFoundException`).
   - Rejects cross-branch batch transfer with `400 Bad Request`.
   - Rejects transfer to inactive batch with `400 Bad Request`.
   - Rejects transfer to already active batch with `400 Bad Request`.
   - Transfer from Batch A to Batch B deactivates Batch A (`TRANSFERRED`) and creates Batch B enrollment (`ACTIVE`).
   - Transfer BACK from Batch B to Batch A updates Batch A (`ACTIVE`, `deletedAt: null`) and **strictly preserves original `enrolledAt` timestamp** without throwing unique constraint collision `23505`.
   - Rejects transfer into a `COMPLETED` batch with `400 Bad Request`.
   - Rejects transfer for inactive student (`SUSPENDED`/`WITHDRAWN`) with `400 Bad Request`.
2. **Student Status Transitions & Re-admission**:
   - Rejects same status transition.
   - Transition to `SUSPENDED`: verifies enrollments preserved, calls queue cleanup.
   - Transition to `WITHDRAWN`: verifies active enrollments cascaded to `DROPPED`, calls queue cleanup.
   - Transition to `ALUMNI`: verifies active enrollments cascaded to `COMPLETED`.
   - Transition from `WITHDRAWN` back to `ENROLLED` (re-admission): updates student status without silently reactivating historical `DROPPED` enrollments.
   - Transition from `ALUMNI` back to `ENROLLED`: updates student status without silently reactivating historical `COMPLETED` enrollments.
   - Transition from `SUSPENDED` back to `ENROLLED`: restores active status with enrollments intact.
   - Verifies financial invoices, installments, and payment transactions are never touched.
   - Queue failure during cancellation is handled gracefully and does not rollback or fail the committed status transition.
3. **Fee Reminders Processor**:
   - Skips reminder execution if `student.status === 'SUSPENDED'` (`reason: 'STUDENT_NOT_ENROLLED'`).
   - Skips reminder execution if `student.status === 'WITHDRAWN'` (`reason: 'STUDENT_NOT_ENROLLED'`).
   - Skips reminder execution if `student.status === 'ALUMNI'` (`reason: 'STUDENT_NOT_ENROLLED'`).
   - Skips reminder execution if student is soft-deleted.
   - Successfully processes reminder if `student.status === 'ENROLLED'`.
4. **Guardian Updates**:
   - Rejects foreign guardian IDs (`400 Bad Request`).
   - Rejects empty guardian list (`400 Bad Request`).
   - Rejects multiple primary guardians (`400 Bad Request`).
   - Updates existing guardians in-place, preserving database UUIDs.
   - Creates new guardians without IDs.
   - Deletes omitted guardians while preserving at least one guardian.

Update `apps/backend/package.json` to include `students.service.spec.ts` in `test` script.

---

### Step 8: Documentation Pack Updates
- `docs/known-issues.md`: Mark `BUG-006` as `FIXED 2026-10-15` with full verification details.
- `docs/docs.md`: Add documentation for `POST /students/:id/transfer-batch` and `PATCH /students/:id/status`, enrollment cascades, and re-admission rules.
- `docs/decisions.md`: Add Architectural Decision #18 (Student Lifecycle Integrity, Composite Upserts & Queue Cancellation).

---

## 4. Verification Checkpoints

1. **Shared Types Build**:
   ```bash
   pnpm --filter @nkc/shared-types build
   ```
2. **Backend Unit Tests**:
   ```bash
   pnpm --filter backend test
   ```
   (Must pass 100% green: all 57 previous tests + new `students.service.spec.ts` tests).
3. **Frontend Type Check**:
   ```bash
   pnpm --filter frontend exec tsc -p tsconfig.json --noEmit
   ```
4. **Playwright E2E Regression**:
   ```bash
   pnpm --filter frontend test:e2e
   ```
5. **Dev Server Health Probes**:
   ```bash
   curl -s http://localhost:3001/health/live
   curl -s -o /dev/null -w "%{http_code}\n" http://localhost:3000/login
   ```
