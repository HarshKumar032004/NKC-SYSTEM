# Phase 12.0.1 Research: Security, PII Protection & Global Role Route Authorization

**Phase**: `12.0.1`  
**Milestone**: `v6.0 (Production Completeness & Business Workflow Integrity)`  
**Requirements**: `SEC-01`, `SEC-02`, `SEC-03`, `SEC-04`  
**Status**: Completed  
**Date**: 2026-10-16  

---

## 1. Domain & Codebase Analysis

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
  - **Prisma Schema Constraint**: In `apps/backend/prisma/schema.prisma`, `Student` has primary key `@id id String @default(uuid()) @db.Uuid`. There is **no** composite unique constraint `@@unique([id, branchId])`.
  - In Prisma Client, passing extra non-unique fields to `findUnique` is a TypeScript and runtime error (`PrismaClientValidationError`).
  - Furthermore, soft-deleted students (`deletedAt: not null`) are not excluded in the query, violating Non-Negotiable Rule #4 (`docs/brain.md`).
- **Remediation**:
  1. Add `PoliciesGuard` to `PrivacyController` and decorate `exportPii` with `@CheckPolicies((ability) => ability.can(Action.Read, 'Student'))`.
  2. Add `Param('studentId', new ParseUUIDPipe())` for UUID format validation.
  3. In `PrivacyService.exportStudentPii`, replace `this.prisma.student.findUnique` with:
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
       throw new NotFoundException('Student not found');
     }
     ```
  4. Replace generic `throw new Error(...)` with typed `NotFoundException`.

### B. Exams Service Invalid Composite `findUnique` (`SEC-02`)
- **Current State**:
  - In `apps/backend/src/modules/exams/exams.service.ts`:
    - Line 136: `prisma.student.findUnique({ where: { id: studentId, branchId } })`
    - Line 139: `prisma.exam.findUnique({ where: { id: examId, branchId }, include: { subjects: true } })`
    - Line 243: `prisma.exam.findUnique({ where: { id: examId, branchId }, include: { batch: true, subjects: true } })`
  - Neither `Student` nor `Exam` has a composite unique constraint on `(id, branchId)`.
- **Remediation**:
  - Refactor all three queries to `findFirst`:
    - Student: `findFirst({ where: { id: studentId, branchId, deletedAt: null } })`
    - Exam in `generateReportCardPdf`: `findFirst({ where: { id: examId, branchId }, include: { subjects: true } })`
    - Exam in `getExam`: `findFirst({ where: { id: examId, branchId }, include: { batch: true, subjects: true } })`

### C. SuperAdmin Global Access for System Roles (`SEC-03`)
- **Current State**:
  - `GET /users/roles` in `apps/backend/src/modules/users/users.controller.ts` retrieves global roles from `prisma.role.findMany`.
  - Roles are institute-wide system definitions without a `branchId` column.
  - When `SUPER_ADMIN` accesses `/users/roles` without an `x-branch-id` header, `TenantInterceptor` checks if the route has `@AllowGlobalBranchAccess()`.
  - Because `UsersController.getRoles` currently lacks `@AllowGlobalBranchAccess()`, `TenantInterceptor` line 106 throws `400 Bad Request` (`"SUPER_ADMIN must explicitly provide an active branch for this operation via x-branch-id header or request context"`).
- **Remediation**:
  - Annotate `getRoles` with `@AllowGlobalBranchAccess()`.
  - `TenantInterceptor` will recognize `isGlobalAllowed = true`, set `request.activeBranchId = undefined`, and run `tenantAls` with `bypassRls: true`.
  - Non-SuperAdmin staff can also read roles as permitted by CASL (`Action.Read, 'Role'`).

### D. User `last_login_at` Tracking (`SEC-04`)
- **Current State**:
  - In `apps/backend/prisma/schema.prisma` line 274: `lastLoginAt DateTime? @map("last_login_at") @db.Timestamptz`.
  - In `apps/backend/src/auth/auth.service.ts`:
    - `login()` validates credentials, performs device tracking, and issues tokens (or returns `mfa_required: true`), but never writes `lastLoginAt`.
    - `verifyMfa()` validates TOTP or backup codes, updates MFA secrets, but never writes `lastLoginAt`.
- **Remediation**:
  1. In `AuthService.login()`:
     - When `user.mfaSecret` is present, return `{ mfa_required: true, userId: user.id }` **without** updating `lastLoginAt` (authentication is still incomplete).
     - When `user.mfaSecret` is null/empty, update `prisma.user.update({ where: { id: user.id }, data: { lastLoginAt: new Date() } })` immediately before returning `generateTokens(user)`.
  2. In `AuthService.verifyMfa()`:
     - Include `lastLoginAt: new Date()` in `updateData` passed to `prisma.user.update`.
  3. Failed logins, lockout increments, and token refreshes (`refreshTokens`) do NOT update `lastLoginAt`.

---

## 2. Invariants & Safety Rules

1. **Non-Negotiable Rule #2 (Branch Isolation)**: Non-SuperAdmin staff remain strictly locked to `user.branchId`. `PrivacyService` must never export student PII from another branch.
2. **Non-Negotiable Rule #4 (Soft Deletes)**: All student lookups in `privacy.service.ts` and `exams.service.ts` must include `deletedAt: null`.
3. **Database Schema Immutability**: No database schema migrations or column modifications are required. `lastLoginAt` already exists on the `User` model in `schema.prisma`.
4. **Zero Regression Safety**: Retain 100% green pass rate across the 78 existing backend tests and 0 TypeScript errors on frontend.

---

## 3. Verification Strategy

1. **`privacy.controller.spec.ts` / `privacy.service.spec.ts`**:
   - Rejects unauthenticated caller (401).
   - Rejects caller without `Read Student` ability (403).
   - Rejects cross-branch student ID with 404 Not Found.
   - Rejects soft-deleted student ID with 404 Not Found.
   - Successfully returns sanitized PII payload for active student in caller's branch.
2. **`exams.service.spec.ts`**:
   - `getExam` uses `findFirst` with branch scoping.
   - `generateReportCardPdf` queries student with `deletedAt: null` and branch scoping.
3. **`users.controller.spec.ts` / `tenant.interceptor.spec.ts`**:
   - SuperAdmin calling `GET /users/roles` without `x-branch-id` succeeds and receives global roles.
4. **`auth.service.spec.ts`**:
   - Direct password login updates `lastLoginAt` to current timestamp.
   - Login with MFA required does not update `lastLoginAt`.
   - Successful MFA verification updates `lastLoginAt`.
