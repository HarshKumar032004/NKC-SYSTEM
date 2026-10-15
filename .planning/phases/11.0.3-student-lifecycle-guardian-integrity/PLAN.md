# Phase 11.0.3 Execution Plan: Student Lifecycle Integrity, Dedicated Endpoints & Guardian Upserts

**Phase**: `11.0.3`  
**Milestone**: `v5.0 (Security, Student Lifecycle Integrity & Multi-Branch Correctness)`  
**Directives Addressed**: `BUG-006`  
**Requirements Addressed**: `STU-01`, `STU-02`, `STU-03`, `STU-04`, `STU-05`  
**Dependencies**: `11.0.2`  

---

## 1. Architectural Invariants & Security Boundaries

### A. Dedicated Batch Transfer with Cross-Branch Defense (`STU-01`)
- **Dedicated Endpoint**: Batch changes must occur exclusively via `POST /students/:id/transfer-batch`. General `PATCH /students/:id` will not accept `batchId` to prevent untyped or unverified batch shifts.
- **Cross-Branch Batch Isolation**:
  - The target batch's `branchId` must strictly match the student's active `branchId`.
  - Attempting to transfer a student into a batch from another branch must be rejected immediately with `400 Bad Request` (`"Target batch belongs to a different branch. Cross-branch batch transfers are not permitted."`).
- **Composite Unique Key Upsert (`@@unique([studentId, batchId])`)**:
  - The `Enrollment` model enforces `@@unique([studentId, batchId])`.
  - Re-enrolling a student in a batch they previously attended (e.g., student was in Batch A, transferred to Batch B, and transfers back to Batch A) must use `tx.enrollment.upsert`, setting `status: 'ACTIVE'`, `deletedAt: null`, and `enrolledAt: new Date()`.
  - Naive `tx.enrollment.create` is strictly prohibited because it triggers PostgreSQL duplicate key constraint violation (`23505`).
- **Enrollment History Lifecycle**:
  - The previous active enrollment must be transitioned to `status: 'TRANSFERRED'`.
  - Redundant transfer (transferring into the already active batch) must throw `400 Bad Request`.

### B. Student Status Transitions & Enrollment Cascades (`STU-02`)
- **Dedicated Endpoint**: Status transitions must occur via `PATCH /students/:id/status` with `UpdateStudentStatusSchema`.
- **Allowed Transitions**:
  - `ENROLLED` → `SUSPENDED`, `ALUMNI`, `WITHDRAWN`
  - `SUSPENDED` → `ENROLLED` (reinstatement), `WITHDRAWN`
  - `ALUMNI` → `ENROLLED` (re-enrollment / additional course)
  - `WITHDRAWN` → `ENROLLED` (re-admission)
- **Non-Destructive Enrollment Cascades**:
  - Transitioning to `WITHDRAWN` updates all active enrollments to `status: 'DROPPED'`.
  - Transitioning to `ALUMNI` updates all active enrollments to `status: 'COMPLETED'`.
  - Transitioning to `SUSPENDED` preserves existing enrollments without dropping them, allowing seamless reinstatement.
  - Soft-delete flags (`deletedAt`) are **never** applied during status transitions; enrollments remain historically queryable.

### C. Financial Immutability & Queue Cleanup (`STU-03`)
- **Zero Financial Mutation**:
  - Historical invoices (`FeeInvoice`), installments (`FeeInstallment`), and payment ledgers (`PaymentTransaction`) must **never** be deleted, cancelled, or altered during suspension or withdrawal. Outstanding amounts remain legally and historically valid debts incurred during active enrollment.
- **Automated Fee Reminder Cleanup**:
  - When a student transitions to `SUSPENDED` or `WITHDRAWN`, `StudentsService` cancels all delayed or waiting jobs in BullMQ's `fee-reminders` queue for that `studentId`.
  - In-flight or retrying jobs must be handled safely: `FeeRemindersProcessor` must check `student.status` upon job execution and gracefully skip reminder generation if the student is `SUSPENDED` or `WITHDRAWN`, returning `{ skipped: true, reason: 'STUDENT_INACTIVE' }`.

### D. Non-Destructive Guardian Updates (`STU-04`)
- **In-Place Primary Key Preservation**:
  - `PATCH /students/:id` must not perform a destructive "delete all and recreate" on guardians.
  - Existing guardians (with matching `id`) must be updated in-place via `tx.guardian.update` preserving their database UUIDs.
  - New guardians (omitting `id`) are created via `tx.guardian.create`.
  - Guardians omitted from the update array may be deleted via `tx.guardian.deleteMany`, provided that at least one guardian remains for the student.
- **Ownership Verification**:
  - Any incoming guardian `id` must belong to the target student. Attempting to pass a guardian `id` belonging to another student throws `400 Bad Request`.

### E. Frontend Management UI & Timeline (`STU-05`)
- **Student Profile Page (`/students/[id]`)**:
  - Add "Transfer Batch" modal / action button in header.
  - Add "Change Status" modal / action button in header.
  - Enhance `EnrollmentsTab` to display complete enrollment timeline with status badges (`ACTIVE`, `TRANSFERRED`, `COMPLETED`, `DROPPED`), enrolled date, and course details.
- **Student Edit Page (`/students/[id]/edit`)**:
  - Maintain robust guardian editing with primary guardian radio/checkbox, preserving guardian IDs.
  - Provide direct navigation/actions for batch transfer and status changes.

---

## 2. Affected Files

| File | Change Type | Description |
|---|---|---|
| `packages/shared-types/src/student.ts` | **MODIFIED** | Add `TransferBatchSchema`, `TransferBatchDto`, `UpdateStudentStatusSchema`, `UpdateStudentStatusDto`. |
| `packages/shared-types/package.json` | **NO CHANGE** | Rebuilt via `pnpm --filter @nkc/shared-types build`. |
| `apps/backend/src/modules/students/students.controller.ts` | **MODIFIED** | Add `POST :id/transfer-batch` and `PATCH :id/status` endpoints with Zod validation, CASL policies, and `@ActiveBranch()`. |
| `apps/backend/src/modules/students/students.service.ts` | **MODIFIED** | Implement `transferBatch`, `updateStatus`, BullMQ fee reminder cancellation helper, and hardened non-destructive guardian updates in `update`. |
| `apps/backend/src/modules/students/students.module.ts` | **MODIFIED** | Register `fee-reminders` queue with BullMQ for injection into `StudentsService`. |
| `apps/backend/src/modules/notifications/processors/fee-reminders.processor.ts` | **MODIFIED** | Add student status guard to skip inactive students during execution or retries. |
| `apps/backend/src/modules/students/students.service.spec.ts` | **NEW** | Unit test suite covering batch transfer (branch check, upsert), status transitions (cascades, immutability), queue cancellation, and guardian updates. |
| `apps/backend/package.json` | **MODIFIED** | Add `students.service.spec.ts` to `test` script. |
| `apps/frontend/app/(dashboard)/students/[id]/page.tsx` | **MODIFIED** | Add Transfer Batch modal, Change Status modal, and enhanced enrollment history timeline. |
| `apps/frontend/app/(dashboard)/students/[id]/edit/page.tsx` | **MODIFIED** | Ensure guardian ID preservation and link to batch/status actions. |
| `docs/docs.md` | **MODIFIED** | Document dedicated batch transfer and status update endpoints and enrollment cascade rules. |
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
Run `pnpm --filter @nkc/shared-types build` to update build artifacts.

---

### Step 2: BullMQ Queue Integration in StudentsModule
**File**: `apps/backend/src/modules/students/students.module.ts`

Import `BullModule.registerQueue({ name: 'fee-reminders', defaultJobOptions: DEFAULT_BULLMQ_JOB_OPTIONS })` from `@nestjs/bullmq` so `StudentsService` can inject the queue to cancel pending reminder jobs.

---

### Step 3: FeeRemindersProcessor Inactive Student Guard
**File**: `apps/backend/src/modules/notifications/processors/fee-reminders.processor.ts`

In `process(job: Job<any, any, string>)`, after loading `student`:
```typescript
if (!student || student.status === 'SUSPENDED' || student.status === 'WITHDRAWN') {
  this.logger.log(`Skipping fee reminder for student ${studentId} with inactive status: ${student?.status}`);
  return { skipped: true, reason: 'STUDENT_INACTIVE' };
}
```

---

### Step 4: StudentsService — Batch Transfer, Status Transitions & Guardian Updates
**File**: `apps/backend/src/modules/students/students.service.ts`

1. **`transferBatch(studentId, dto, activeBranchId, user, auditContext)`**:
   - Verify student exists in `activeBranchId` and has `deletedAt: null`. If not found, throw `NotFoundException`.
   - Verify student is `ENROLLED`.
   - Verify target batch exists, is active, and `targetBatch.branchId === activeBranchId`. If branch differs, throw `BadRequestException('Target batch belongs to a different branch. Cross-branch batch transfers are not permitted.')`.
   - Find current active enrollment. If `currentActive?.batchId === dto.targetBatchId`, throw `BadRequestException('Student is already actively enrolled in this batch.')`.
   - Execute in transaction:
     - If `currentActive`: update to `status: 'TRANSFERRED'`.
     - `tx.enrollment.upsert`:
       - `where: { studentId_batchId: { studentId, batchId: dto.targetBatchId } }`
       - `create: { studentId, batchId: dto.targetBatchId, status: 'ACTIVE', enrolledAt: new Date() }`
       - `update: { status: 'ACTIVE', deletedAt: null, enrolledAt: new Date() }`
     - Audit log: record action `UPDATE` or `TRANSFER_BATCH` with old and new batch IDs.
   - Return updated student with enrollments.

2. **`updateStatus(studentId, dto, activeBranchId, user, auditContext)`**:
   - Verify student exists in `activeBranchId`.
   - Check status transitions:
     - Disallow transitioning to the same status (`BadRequestException`).
     - Allow: `ENROLLED` → `SUSPENDED`, `ALUMNI`, `WITHDRAWN`; `SUSPENDED` → `ENROLLED`, `WITHDRAWN`; `ALUMNI` → `ENROLLED`; `WITHDRAWN` → `ENROLLED`.
   - Execute in transaction:
     - Update student status: `tx.student.update({ where: { id: studentId }, data: { status: dto.status } })`.
     - Cascade enrollments non-destructively:
       - If `dto.status === 'WITHDRAWN'`: update active enrollments to `status: 'DROPPED'`.
       - If `dto.status === 'ALUMNI'`: update active enrollments to `status: 'COMPLETED'`.
     - Audit log: record status change.
   - **Financial Immutability**: Ensure no fee invoices or installments are touched.
   - If new status is `SUSPENDED` or `WITHDRAWN`: invoke `this.cancelPendingFeeReminders(studentId)`.
   - Return updated student.

3. **`cancelPendingFeeReminders(studentId)`**:
   - Retrieve `jobs = await this.feeRemindersQueue.getJobs(['delayed', 'waiting'])`.
   - Filter jobs where `job.data?.studentId === studentId`.
   - Remove matched jobs via `await job.remove()`.
   - Catch and log errors safely without failing the caller.

4. **Hardened `update(id, dto, activeBranchId, user, auditContext)`**:
   - If `dto.guardians` is provided:
     - Query existing guardians for `studentId`.
     - Check that all incoming items with `id` belong to `existingGuardians`. If not, throw `BadRequestException`.
     - Update existing guardians in-place via `tx.guardian.update` (preserving database IDs).
     - Create new guardians without IDs via `tx.guardian.create`.
     - Delete omitted existing guardians via `tx.guardian.deleteMany`, ensuring at least one guardian remains.
   - Remove any legacy batch or enrollment manipulation from general `update`.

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

### Step 6: Frontend Student Profile & Edit UI
**Files**:
- `apps/frontend/app/(dashboard)/students/[id]/page.tsx`
- `apps/frontend/app/(dashboard)/students/[id]/edit/page.tsx`

1. **In `students/[id]/page.tsx`**:
   - Add state and modal for **Transfer Batch**:
     - Fetches active branch batches using `apiClient.get('/operations/batches')`.
     - Displays current batch, batch select dropdown (filtering out current batch), remarks input.
     - Submits `POST /students/${id}/transfer-batch`.
     - Invalidates query `['student', id]`, shows success toast, closes modal.
   - Add state and modal for **Change Status**:
     - Shows current status badge.
     - Displays status select (`ENROLLED`, `SUSPENDED`, `ALUMNI`, `WITHDRAWN`) with contextual explanation text (e.g., fee reminders paused, enrollments marked dropped/completed).
     - Submits `PATCH /students/${id}/status`.
     - Invalidates query `['student', id]`, shows success toast, closes modal.
   - In `EnrollmentsTab`:
     - Render timeline of active and past enrollments with status badges (`ACTIVE`, `TRANSFERRED`, `COMPLETED`, `DROPPED`), enrolled date, course name, and batch code.
2. **In `students/[id]/edit/page.tsx`**:
   - Preserve guardian editing with IDs.
   - Provide visual cues and quick links for batch transfer and status changes.

---

### Step 7: Comprehensive Unit Test Suite
**File**: `apps/backend/src/modules/students/students.service.spec.ts`

Cover:
1. `transferBatch`:
   - Throws `NotFoundException` if student not found in branch.
   - Rejects cross-branch batch transfer with `400 Bad Request`.
   - Rejects transfer to already active batch with `400 Bad Request`.
   - Deactivates previous enrollment to `TRANSFERRED` and upserts target enrollment to `ACTIVE`.
   - Handles re-enrollment into a previously attended batch without duplicate key error.
2. `updateStatus`:
   - Rejects same status transition.
   - Transitions to `SUSPENDED`: verifies enrollments preserved, calls queue cleanup.
   - Transitions to `WITHDRAWN`: verifies active enrollments cascaded to `DROPPED`, calls queue cleanup.
   - Transitions to `ALUMNI`: verifies active enrollments cascaded to `COMPLETED`.
   - Verifies financial invoices, installments, and payment transactions are never altered or deleted.
3. `cancelPendingFeeReminders`:
   - Filters jobs by `studentId` and removes delayed/waiting jobs.
4. `FeeRemindersProcessor`:
   - Skips inactive (`SUSPENDED`/`WITHDRAWN`) students.
5. `updateGuardians`:
   - Rejects foreign guardian IDs (`400 Bad Request`).
   - Updates existing guardians in-place preserving their primary keys.
   - Inserts new guardians without IDs.
   - Deletes omitted guardians while ensuring at least one remains.

Update `apps/backend/package.json` to include `students.service.spec.ts` in `test` script.

---

### Step 8: Documentation Pack Updates
- `docs/known-issues.md`: Mark `BUG-006` as `FIXED 2026-10-15` with full verification details.
- `docs/docs.md`: Add documentation for `POST /students/:id/transfer-batch` and `PATCH /students/:id/status`.
- `docs/decisions.md`: Add Architectural Decision #18 (Student Lifecycle Integrity, Composite Upserts & Queue Cancellation).

---

## 4. Verification Checkpoints

1. **Shared Types Compilation**: `pnpm --filter @nkc/shared-types build` exits with code 0.
2. **Backend Unit Tests**: All backend unit tests (`pnpm --filter backend test`) pass 100% green (all 57 previous tests + new student tests).
3. **Frontend TypeScript Check**: `pnpm --filter frontend exec tsc -p tsconfig.json --noEmit` exits with code 0.
4. **Playwright E2E Regression**: `pnpm --filter frontend test:e2e` passes.
5. **Dev Server Probes**: Both backend (`/health/live`) and frontend (`/login`) respond with HTTP 200.
