# Phase 12.0.1 Research: Security, PII Protection & Global Role Route Authorization (REVISED)

**Phase**: `12.0.1`  
**Milestone**: `v6.0 (Production Completeness & Business Workflow Integrity)`  
**Requirements**: `SEC-01`, `SEC-02`, `SEC-03`, `SEC-04`  
**Status**: Revised  
**Date**: 2026-10-16  

---

## 1. Deep Domain & Codebase Analysis

### A. Privacy Module & Student PII Protection (`SEC-01`, `SEC-02`)
- **Current State**:
  - `apps/backend/src/modules/privacy/privacy.controller.ts` is guarded only with `JwtAuthGuard`. It completely lacks `PoliciesGuard` and `@CheckPolicies((ability) => ability.can(Action.Read, 'Student'))`.
  - In `apps/backend/src/modules/privacy/privacy.service.ts` line 64:
    ```typescript
    const student = await this.prisma.student.findUnique({
      where: { id: studentId, branchId },
      include: { ... }
    });
    ```
- **Prisma Schema Constraints & Deletion Models**:
  - In `apps/backend/prisma/schema.prisma`, `Student` has primary key `@id id String @default(uuid()) @db.Uuid`.
  - There is **no** composite unique constraint `@@unique([id, branchId])`.
  - Passing extra non-unique fields to Prisma `findUnique` violates Prisma Client's type contract (`PrismaClientValidationError` / `PrismaClientKnownRequestError`).
  - `Student` implements soft deletes via `deletedAt DateTime? @map("deleted_at") @db.Timestamptz`. Every student lookup must explicitly enforce `deletedAt: null` (Non-Negotiable Rule #4, `docs/brain.md`).
- **Remediation**:
  1. Add `PoliciesGuard` to `PrivacyController` and decorate `exportPii` with `@CheckPolicies((ability: AppAbility) => ability.can(Action.Read, 'Student'))`.
  2. Add `Param('studentId', new ParseUUIDPipe())` for UUID format validation.
  3. In `PrivacyService.exportStudentPii`, replace `student.findUnique` with:
     ```typescript
     const student = await this.prisma.student.findFirst({
       where: {
         id: studentId,
         branchId,
         deletedAt: null,
       },
       include: {
         guardians: true,
         enrollments: {
           include: {
             batch: { select: { name: true } },
           },
         },
         attendanceRecords: {
           select: { date: true, status: true, remarks: true },
         },
         examResults: {
           select: {
             marksObtained: true,
             remarks: true,
             subject: { select: { name: true } },
           },
         },
       },
     });
     if (!student) {
       throw new NotFoundException('Student not found or access denied.');
     }
     ```
  4. Replace generic `throw new Error(...)` with typed `NotFoundException`.

### B. Exhaustive Backend Audit for Invalid Composite `findUnique` Queries (`SEC-02`)
An exhaustive audit across all files in `apps/backend/src` identified exactly **5 occurrences** of invalid `findUnique` calls using non-unique `{ id, branchId }` filters:

1. `apps/backend/src/modules/privacy/privacy.service.ts` (L64):
   - `prisma.student.findUnique({ where: { id: studentId, branchId } })`
   - *Fix*: `prisma.student.findFirst({ where: { id: studentId, branchId, deletedAt: null } })`
2. `apps/backend/src/modules/exams/exams.service.ts` (L136):
   - `prisma.student.findUnique({ where: { id: studentId, branchId } })`
   - *Fix*: `prisma.student.findFirst({ where: { id: studentId, branchId, deletedAt: null } })`
3. `apps/backend/src/modules/exams/exams.service.ts` (L139):
   - `prisma.exam.findUnique({ where: { id: examId, branchId }, include: { subjects: true } })`
   - *Fix*: `prisma.exam.findFirst({ where: { id: examId, branchId }, include: { subjects: true } })`
   - *Note on Deletion Model*: `Exam` has **no** `deletedAt` field; it uses `status: ExamStatus` (`SCHEDULED`, `MARKING`, `PUBLISHED`). Filtering `deletedAt` on `Exam` would be invalid Prisma and must **not** be added.
4. `apps/backend/src/modules/exams/exams.service.ts` (L243):
   - `prisma.exam.findUnique({ where: { id: examId, branchId }, include: { batch: true, subjects: true } })`
   - *Fix*: `prisma.exam.findFirst({ where: { id: examId, branchId }, include: { batch: true, subjects: true } })`
5. `apps/backend/src/modules/operations/id-card.service.ts` (L90):
   - `prisma.student.findUnique({ where: { id: studentId, branchId }, include: { enrollments: ... } })`
   - *Fix*: `prisma.student.findFirst({ where: { id: studentId, branchId, deletedAt: null }, include: { enrollments: ... } })`

All other 33 `findUnique` calls in the backend correctly target `@id` primary keys, `@unique` columns (e.g. `User.email`, `Role.name`, `Branch.code`), or valid composite unique constraints (`enrollment.studentId_batchId`, `payrollRecord.teacherId_month_year`).

### C. SuperAdmin Global Access for System Roles (`SEC-03`)
- **Current State**:
  - `GET /users/roles` in `apps/backend/src/modules/users/users.controller.ts` calls `this.usersService.getRoles()`, which queries `prisma.role.findMany`.
  - `Role` represents institute-wide roles (`SUPER_ADMIN`, `BRANCH_ADMIN`, `TEACHER`, `STAFF`) and has no `branchId` column.
  - When `SUPER_ADMIN` hits `/users/roles` without an `x-branch-id` header, `TenantInterceptor` evaluates whether global access is authorized:
    ```typescript
    const isGlobalAllowed = this.reflector.getAllAndOverride<boolean>(
      ALLOW_GLOBAL_BRANCH_ACCESS_KEY,
      [context.getHandler(), context.getClass()]
    ) === true;
    ```
  - Because `UsersController.getRoles` currently lacks `@AllowGlobalBranchAccess()`, `TenantInterceptor` throws `BadRequestException` (`"SUPER_ADMIN must explicitly provide an active branch for this operation via x-branch-id header or request context"`).
- **Tenant Context & ALS Security Invariants**:
  1. For `SUPER_ADMIN` on routes with `@AllowGlobalBranchAccess()`:
     - If no branch is supplied: sets `request.activeBranchId = undefined`, runs `tenantAls` with `{ branchId: undefined, bypassRls: true, requestId }`.
     - If an active branch is supplied: validates branch, sets `request.activeBranchId = requestedBranchId`, runs `tenantAls` with `{ branchId: requestedBranchId, bypassRls: false, requestId }`.
  2. For **non-SuperAdmin** staff on routes with `@AllowGlobalBranchAccess()`:
     - `TenantInterceptor` **never** grants `bypassRls: true`.
     - Non-SuperAdmin requests always run under `{ branchId: user.branchId, bypassRls: false, requestId }`.
     - CASL `PoliciesGuard` independently checks `@CheckPolicies((ability) => ability.can(Action.Read, 'Role'))`.
  3. **Context Leak Isolation**:
     - `tenantAls` uses Node.js `AsyncLocalStorage`. The context is strictly bound to the asynchronous call tree of that specific request. It cannot leak into concurrent or subsequent requests.

### D. User `last_login_at` Atomic Tracking (`SEC-04`)
- **Current State**:
  - `apps/backend/prisma/schema.prisma` line 274 defines `lastLoginAt DateTime? @map("last_login_at") @db.Timestamptz`.
  - In `apps/backend/src/auth/auth.service.ts`, neither `login()` nor `verifyMfa()` updates `lastLoginAt`.
- **Authentication Lifecycle Boundaries**:
  - **Direct Password Login (No MFA)**: User provides valid credentials and has no `mfaSecret`. Authentication is complete. `lastLoginAt` must be updated atomically before issuing tokens.
  - **Direct Password Login (With MFA Required)**: User provides valid password, but `user.mfaSecret` is set. System returns `{ mfa_required: true, userId: user.id }`. Authentication is **incomplete**. `lastLoginAt` must **NOT** be updated.
  - **MFA Verification (`verifyMfa`)**: User provides valid 6-digit TOTP token or 8-character backup code. Authentication completes. `lastLoginAt` must be included in `prisma.user.update` with `new Date()`.
  - **Failed Authentication**: Bad password, invalid MFA token, or account lockout must **NOT** update `lastLoginAt`.
  - **Token Refresh (`refreshTokens`)**: Silent background token renewal must **NOT** update `lastLoginAt` (only interactive user authentication qualifies).

---

## 2. Invariants & Safety Constraints

1. **Non-Negotiable Rule #2 (Branch Isolation)**: Multi-tenancy isolation remains strict. Non-superadmin staff cannot access cross-branch PII or system resources.
2. **Non-Negotiable Rule #4 (Soft Deletes)**: All student lookups enforce `deletedAt: null`. Soft-deleted students must return `404 Not Found`.
3. **Database Schema Stability**: Zero schema migrations required. All required fields (`users.last_login_at`, `students.deleted_at`) already exist in PostgreSQL.
4. **Zero Regression Safety**: Retain 100% green pass rate across the 78 existing backend tests and 0 TypeScript compilation errors.
