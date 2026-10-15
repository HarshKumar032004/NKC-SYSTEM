# Phase 11.0.3 Research: Student Lifecycle Integrity, Dedicated Endpoints & Guardian Upserts

**Phase**: `11.0.3`  
**Milestone**: `v5.0 (Security, Student Lifecycle Integrity & Multi-Branch Correctness)`  
**Directives Addressed**: `BUG-006`, Requirements `STU-01` through `STU-05`  
**Research Date**: 2026-10-15  

---

## 1. Domain Context & Architectural Problem

The student lifecycle is the central domain entity in NKC IMS, governing admissions, batch allocation, attendance, fee generation, exams, and document verification. Prior to Phase 11.0.3, the system suffered from several key structural deficiencies identified under **`BUG-006`**:
1. **Silent Parameter Dropping**: `StudentsService.update` previously stripped `guardians`, `enrollments`, and `batchId` from incoming DTOs. Clients attempting to change batches or update guardians were silently ignored or faced partial mutations.
2. **Missing Lifecycle Endpoints**: There were no dedicated endpoints for batch transfers or student status transitions (`ENROLLED`, `SUSPENDED`, `ALUMNI`, `WITHDRAWN`).
3. **Database Constraint Collisions (`@@unique([studentId, batchId])`)**: The `Enrollment` model enforces a composite unique constraint on `(student_id, batch_id)`. If a student transfers out of a batch and later transfers back into that same batch, a naive `enrollment.create` crashes with a PostgreSQL duplicate key error (`23505`).
4. **Cross-Branch Batch Vulnerability**: A batch transfer must never assign a student to a batch belonging to a different branch.
5. **Financial & Ledger Integrity (`STU-03`)**: Changing a student's status to `SUSPENDED` or `WITHDRAWN` must never delete, cancel, or modify historical `FeeInvoice`, `FeeInstallment`, or `PaymentTransaction` records. However, pending automated fee reminder jobs queued in BullMQ must be safely cancelled so parents do not receive debt collection SMS/WhatsApp notifications for inactive students.
6. **Destructive Guardian Overwrites**: Naive guardian updates that delete and recreate guardian rows destroy primary keys, breaking foreign-key references in notification audit logs and historical communications.

---

## 2. Technical Findings & Exploration

### A. Batch Transfer Mechanism (`POST /students/:id/transfer-batch` — `STU-01`)
- **Route & Authorization**:
  - `POST /students/:id/transfer-batch`
  - Guarded with `JwtAuthGuard` and `PoliciesGuard`.
  - CASL rule: `@CheckPolicies((ability) => ability.can(Action.Update, 'Student'))`.
  - Active branch context: `@ActiveBranch() branchId: string`.
- **Payload Schema**:
  ```typescript
  export const TransferBatchSchema = z.object({
    targetBatchId: z.string().uuid(),
    remarks: z.string().max(500).optional(),
  });
  export type TransferBatchDto = z.infer<typeof TransferBatchSchema>;
  ```
- **Validation Rules**:
  1. Student existence: Student must exist in the active branch (`branchId`) with `deletedAt: null`. If not found, throw `NotFoundException`.
  2. Student status check: Student must be in `ENROLLED` status (students in `SUSPENDED` or `WITHDRAWN` status cannot transfer batches without status reactivation).
  3. Target batch existence & branch isolation:
     - Target batch must exist and have `deletedAt: null` (if applicable) and `isActive: true`.
     - **Cross-branch defense**: Target batch's `branchId` must equal `branchId`. If mismatched, throw `BadRequestException('Target batch belongs to a different branch. Cross-branch batch transfers are not permitted.')`.
  4. Redundant transfer check: Fetch student's current `ACTIVE` enrollment (`where: { studentId: id, status: 'ACTIVE', deletedAt: null }`). If `currentActive?.batchId === targetBatchId`, throw `BadRequestException('Student is already actively enrolled in this batch.')`.
- **Transaction Execution (`prisma.$transaction`)**:
  1. Deactivate old active enrollment:
     `await tx.enrollment.updateMany({ where: { studentId: id, status: 'ACTIVE' }, data: { status: 'TRANSFERRED' } })`.
  2. Upsert target enrollment to honor `@@unique([studentId, batchId])`:
     ```typescript
     await tx.enrollment.upsert({
       where: {
         studentId_batchId: {
           studentId: id,
           batchId: targetBatchId,
         },
       },
       create: {
         studentId: id,
         batchId: targetBatchId,
         status: 'ACTIVE',
         enrolledAt: new Date(),
       },
       update: {
         status: 'ACTIVE',
         deletedAt: null,
         enrolledAt: new Date(),
       },
     });
     ```
  3. Audit log: Record `TRANSFER_BATCH` on entity `'Student'` with previous batch ID, target batch ID, remarks, and user context.

### B. Student Status Transitions & Enrollment Cascades (`PATCH /students/:id/status` — `STU-02`)
- **Route & Authorization**:
  - `PATCH /students/:id/status`
  - Guarded with `JwtAuthGuard` and `PoliciesGuard`.
  - CASL rule: `@CheckPolicies((ability) => ability.can(Action.Update, 'Student'))`.
  - Active branch context: `@ActiveBranch() branchId: string`.
- **Payload Schema**:
  ```typescript
  export const UpdateStudentStatusSchema = z.object({
    status: z.enum(['ENROLLED', 'SUSPENDED', 'ALUMNI', 'WITHDRAWN']),
    remarks: z.string().max(500).optional(),
  });
  export type UpdateStudentStatusDto = z.infer<typeof UpdateStudentStatusSchema>;
  ```
- **State Transition Matrix**:
  | Current Status | Target Status | Allowed? | Enrollment Cascade | Notes |
  |---|---|---|---|---|
  | `ENROLLED` | `SUSPENDED` | Yes | None (enrollments remain intact) | Cancel pending fee reminders |
  | `ENROLLED` | `ALUMNI` | Yes | `ACTIVE` → `COMPLETED` | Course completion |
  | `ENROLLED` | `WITHDRAWN` | Yes | `ACTIVE` → `DROPPED` | Student dropout / departure; cancel fee reminders |
  | `SUSPENDED` | `ENROLLED` | Yes | None (re-activate student) | Student reinstated |
  | `SUSPENDED` | `WITHDRAWN` | Yes | `ACTIVE` → `DROPPED` | Formal withdrawal following suspension |
  | `ALUMNI` | `ENROLLED` | Yes | None | Re-enrollment for another course |
  | `WITHDRAWN` | `ENROLLED` | Yes | None | Re-admission |
  | Any | Same status | No | N/A | Throw `BadRequestException('Student is already in ${status} status.')` |

### C. Financial Immutability & Queue Cleanup (`STU-03`)
- **Strict Invariant**: No changes, deletions, or status cancellations are performed on `FeeInvoice`, `FeeInstallment`, or `PaymentTransaction`. Invoices and installments represent financial liabilities incurred during active enrollment and must remain on the student's ledger.
- **BullMQ Fee Reminders Cleanup**:
  - In `StudentsService`, inject `@InjectQueue('fee-reminders') private readonly feeRemindersQueue: Queue`.
  - When status changes to `SUSPENDED` or `WITHDRAWN`, invoke `cancelPendingFeeReminders(studentId)`:
    1. Scan waiting and delayed jobs:
       `const jobs = await this.feeRemindersQueue.getJobs(['delayed', 'waiting']);`
    2. Filter jobs where `job.data?.studentId === studentId`.
    3. Remove eligible jobs via `await job.remove()`.
    4. Handle queue errors gracefully in a try/catch block so Redis blips do not abort DB transactions.
  - **In-flight / Retry Guard in `FeeRemindersProcessor`**:
    Update `FeeRemindersProcessor.process` to inspect student status:
    ```typescript
    if (!student || student.status === 'SUSPENDED' || student.status === 'WITHDRAWN') {
      this.logger.log(`Skipping fee reminder for student ${studentId} with inactive status: ${student?.status}`);
      return { skipped: true, reason: 'STUDENT_INACTIVE' };
    }
    ```
    This guarantees that even if a job was already active or in retry when the student was suspended, no external SMS or WhatsApp notifications are dispatched.

### D. Non-Destructive Guardian Updates in `PATCH /students/:id` (`STU-04`)
- In `StudentsService.update`:
  - When `dto.guardians` is supplied:
    1. Query existing guardians for student: `tx.guardian.findMany({ where: { studentId: id } })`.
    2. Validate student ownership: If any incoming guardian has an `id` that does NOT exist in `existingGuardians`, reject immediately with `BadRequestException('Invalid guardian IDs provided: ...')`.
    3. Update existing guardians in-place via `tx.guardian.update` with `name`, `relationship`, `phone`, `email`, `occupation`, and `isPrimary`. Primary key IDs are preserved.
    4. Insert new guardians (items without `id`) via `tx.guardian.create`.
    5. Delete omitted guardians (existing IDs not in incoming list) via `tx.guardian.deleteMany`, ensuring at least one guardian remains (`guardians.length >= 1`).

### E. Frontend UI Controls & Timeline (`STU-05`)
- **Student Profile Page (`apps/frontend/app/(dashboard)/students/[id]/page.tsx`)**:
  - Add **"Transfer Batch"** button & modal in page header:
    - Queries active branch batches via `GET /operations/batches`.
    - Shows current batch vs new batch selection.
    - Calls `POST /students/:id/transfer-batch`.
    - Invalidates `['student', id]` and shows success toast.
  - Add **"Change Status"** button & modal:
    - Status selection dropdown with clear explanations.
    - Calls `PATCH /students/:id/status`.
    - Invalidates `['student', id]` and shows success toast.
  - Enhance **Enrollment History Timeline** in `EnrollmentsTab`:
    - Renders all enrollments with clean badges (`ACTIVE`, `TRANSFERRED`, `COMPLETED`, `DROPPED`).
    - Shows date enrolled, course code, and batch name.
- **Student Edit Page (`apps/frontend/app/(dashboard)/students/[id]/edit/page.tsx`)**:
  - Retain full guardian management (name, relationship, phone, email, occupation, primary toggle).
  - Add link/modal to Transfer Batch and Change Status actions.

---

## 3. Risks & Mitigations

| Risk | Mitigation |
|---|---|
| PostgreSQL unique constraint violation on batch transfer | Use `tx.enrollment.upsert` on composite key `studentId_batchId` instead of `create`. |
| Cross-branch batch transfer leak | Explicitly query `targetBatch.branchId` and verify `targetBatch.branchId === branchId`; reject with `400 Bad Request` if mismatched. |
| In-flight fee reminder SMS sent after student is suspended | Add status guard in `FeeRemindersProcessor` before provider call; remove pending jobs from BullMQ on status change. |
| Deleting all guardians leaves student invalid | Enforce validation that at least one guardian remains when updating guardians list. |
| Destructive financial changes | Invoices, installments, and payments are strictly read-only and preserved across all lifecycle updates. |
