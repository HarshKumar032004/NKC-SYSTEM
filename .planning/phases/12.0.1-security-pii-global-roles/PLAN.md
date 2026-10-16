# Phase 12.0.1 Execution Plan: Security, PII Protection & Global Role Route Authorization

**Phase**: `12.0.1`  
**Milestone**: `v6.0 (Production Completeness & Business Workflow Integrity)`  
**Requirements Addressed**: `SEC-01`, `SEC-02`, `SEC-03`, `SEC-04`  
**Dependencies**: None  

---

## 1. Architectural Invariants & Security Boundaries

### A. Student PII Protection & CASL Gating (`SEC-01`)
- `GET /privacy/export/:studentId` exports sensitive PII (date of birth, blood group, address, guardian contacts, attendance, and exam marks).
- Must be guarded by both `JwtAuthGuard` and `PoliciesGuard`.
- Must check CASL policy `@CheckPolicies((ability) => ability.can(Action.Read, 'Student'))`.
- Must validate `studentId` as a valid UUID via `new ParseUUIDPipe()`.
- Must consume `@ActiveBranch() branchId: string` and pass to `PrivacyService.exportStudentPii(studentId, branchId)`.
- If the requested student belongs to another branch, does not exist, or has been soft-deleted (`deletedAt !== null`), the service must throw `NotFoundException('Student not found')`.

### B. Prisma Query Correctness (`SEC-02`)
- In Prisma Client, `findUnique` queries require a unique constraint on the fields provided in `where`.
- Neither `Student` nor `Exam` possesses a composite unique constraint on `[id, branchId]`.
- All queries filtering by both `id` and `branchId` must use `findFirst`:
  1. `PrivacyService.exportStudentPii`: `prisma.student.findFirst({ where: { id: studentId, branchId, deletedAt: null }, ... })`
  2. `ExamsService.generateReportCardPdf`:
     - `prisma.student.findFirst({ where: { id: studentId, branchId, deletedAt: null } })`
     - `prisma.exam.findFirst({ where: { id: examId, branchId }, include: { subjects: true } })`
  3. `ExamsService.getExam`: `prisma.exam.findFirst({ where: { id: examId, branchId }, include: { batch: true, subjects: true } })`
- Soft-delete rule (`docs/brain.md` Rule #4) must be strictly enforced: all student queries must include `deletedAt: null`.

### C. SuperAdmin Global Access for System Roles (`SEC-03`)
- `GET /users/roles` retrieves global institute roles (`prisma.role.findMany()`).
- Roles are system-wide metadata without branch tenancy (`branchId` does not exist on `Role`).
- Must be annotated with `@AllowGlobalBranchAccess()`.
- When `SUPER_ADMIN` requests `/users/roles` without an `x-branch-id` header, `TenantInterceptor` sets `isGlobalAllowed = true`, sets `request.activeBranchId = undefined`, and runs `tenantAls` with `bypassRls: true`.
- Non-SuperAdmin staff requesting `/users/roles` remain scoped to `user.branchId` without bypass, while CASL checks `can(Action.Read, 'Role')`.

### D. User `last_login_at` Atomic Tracking (`SEC-04`)
- `users.last_login_at` in PostgreSQL tracks when a user actively authenticated.
- Must be updated only upon **successful, complete authentication**:
  1. In `AuthService.login()`: If `user.mfaSecret` is NOT configured, update `users.last_login_at = new Date()` before returning JWT tokens.
  2. In `AuthService.login()`: If `user.mfaSecret` IS configured, return `{ mfa_required: true, userId: user.id }` without updating `last_login_at` (authentication is incomplete).
  3. In `AuthService.verifyMfa()`: Include `lastLoginAt: new Date()` in the user update transaction upon successful TOTP or backup code verification.
  4. Token refresh (`refreshTokens`) must **NOT** update `last_login_at`.
  5. Failed authentication attempts must **NOT** update `last_login_at`.

---

## 2. Affected Files

| File | Change Type | Description |
|---|---|---|
| `apps/backend/src/modules/privacy/privacy.controller.ts` | **MODIFIED** | Add `PoliciesGuard`, `@CheckPolicies`, and `ParseUUIDPipe` to `GET /privacy/export/:studentId`. |
| `apps/backend/src/modules/privacy/privacy.service.ts` | **MODIFIED** | Refactor `student.findUnique` to `findFirst({ where: { id, branchId, deletedAt: null } })` and throw `NotFoundException`. |
| `apps/backend/src/modules/exams/exams.service.ts` | **MODIFIED** | Refactor 3 invalid `findUnique` composite queries in `generateReportCardPdf` and `getExam` to `findFirst`. |
| `apps/backend/src/modules/users/users.controller.ts` | **MODIFIED** | Decorate `getRoles` with `@AllowGlobalBranchAccess()`. |
| `apps/backend/src/auth/auth.service.ts` | **MODIFIED** | Update `lastLoginAt` on password login (non-MFA) and on successful MFA verification in `verifyMfa()`. |
| `apps/backend/src/modules/privacy/privacy.service.spec.ts` | **NEW** | Unit tests for PII export authorization, branch scoping, and soft-delete filtering. |
| `apps/backend/src/auth/auth.service.spec.ts` | **MODIFIED / NEW** | Unit tests verifying `lastLoginAt` update behavior on login and MFA verification. |
| `apps/backend/src/modules/exams/exams.service.spec.ts` | **MODIFIED / NEW** | Unit tests verifying `getExam` and `generateReportCardPdf` branch scoping and `findFirst` query execution. |
| `docs/docs.md` | **MODIFIED** | Document the Privacy PII export endpoint contract and role route global access. |
| `docs/known-issues.md` | **MODIFIED** | Mark `BUG-005` (`last_login_at`) and `STUB-004` (Privacy module PII export) as resolved. |

---

## 3. Step-by-Step Implementation Tasks

### Task 1: Protect `PrivacyController` with CASL & UUID Validation (`SEC-01`)
**File**: `apps/backend/src/modules/privacy/privacy.controller.ts`
- Import `PoliciesGuard`, `CheckPolicies`, `Action`, `AppAbility`, and `ParseUUIDPipe`.
- Apply `@UseGuards(JwtAuthGuard, PoliciesGuard)` to `PrivacyController`.
- Decorate `exportPii` with:
  ```typescript
  @Get('export/:studentId')
  @CheckPolicies((ability: AppAbility) => ability.can(Action.Read, 'Student'))
  async exportPii(
    @Param('studentId', new ParseUUIDPipe()) studentId: string,
    @ActiveBranch() branchId: string,
  ) {
    return this.privacyService.exportStudentPii(studentId, branchId);
  }
  ```

### Task 2: Refactor Invalid Composite `findUnique` Queries to `findFirst` (`SEC-02`)
**Files**:
- `apps/backend/src/modules/privacy/privacy.service.ts`
- `apps/backend/src/modules/exams/exams.service.ts`
1. In `privacy.service.ts`:
   - Import `NotFoundException`.
   - In `exportStudentPii(studentId: string, branchId: string)`:
     Replace `this.prisma.student.findUnique({ where: { id: studentId, branchId } })` with:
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
2. In `exams.service.ts`:
   - In `generateReportCardPdf(branchId: string, examId: string, studentId: string)`:
     Replace line 136:
     ```typescript
     const student = await this.prisma.student.findFirst({
       where: { id: studentId, branchId, deletedAt: null },
     });
     ```
     Replace line 139:
     ```typescript
     const exam = await this.prisma.exam.findFirst({
       where: { id: examId, branchId },
       include: { subjects: true },
     });
     ```
   - In `getExam(branchId: string, examId: string)`:
     Replace line 243:
     ```typescript
     const exam = await this.prisma.exam.findFirst({
       where: { id: examId, branchId },
       include: { batch: true, subjects: true },
     });
     ```

### Task 3: Authorize SuperAdmin Global Branch Access on `GET /users/roles` (`SEC-03`)
**File**: `apps/backend/src/modules/users/users.controller.ts`
- Import `AllowGlobalBranchAccess` from `../../common/decorators/allow-global-branch-access.decorator`.
- Decorate `getRoles`:
  ```typescript
  @Get('roles')
  @AllowGlobalBranchAccess()
  @CheckPolicies((ability) => ability.can(Action.Read, 'Role'))
  async getRoles() {
    return this.usersService.getRoles();
  }
  ```

### Task 4: Atomically Update `users.last_login_at` upon Successful Authentication (`SEC-04`)
**File**: `apps/backend/src/auth/auth.service.ts`
1. In `login(user: any, ip?: string, userAgent?: string)`:
   - If `user.mfaSecret` is present:
     Return `{ mfa_required: true, userId: user.id }` without touching `lastLoginAt`.
   - If `user.mfaSecret` is NOT present (password-only full login):
     ```typescript
     await this.prisma.user.update({
       where: { id: user.id },
       data: { lastLoginAt: new Date() },
     });
     return this.generateTokens(user);
     ```
2. In `verifyMfa(userId: string, token: string)`:
   - When MFA token verification succeeds, include `lastLoginAt: new Date()` in the update object:
     ```typescript
     const updateData: any = {
       lastLoginAt: new Date(),
     };
     if (user.mfaPendingSecret) {
       updateData.mfaSecret = user.mfaPendingSecret;
       updateData.mfaPendingSecret = null;
     }
     if (isBackupCode) {
       updateData.backupCodes = user.backupCodes.filter((_, i) => i !== matchedHashIndex);
     }
     await this.prisma.user.update({
       where: { id: userId },
       data: updateData,
     });
     ```

### Task 5: Unit Test Suite Implementation
- Create `apps/backend/src/modules/privacy/privacy.service.spec.ts`:
  - Validates `exportStudentPii` uses `findFirst` with branch filter and `deletedAt: null`.
  - Asserts `NotFoundException` when student is in another branch or soft-deleted.
  - Verifies exported JSON structure includes sanitized personal info, guardians, enrollments, attendance, and exam results.
- Add test cases in `apps/backend/src/common/tenant/tenant.interceptor.spec.ts` or `users.controller.spec.ts`:
  - Verifies SuperAdmin can invoke `/users/roles` without an `x-branch-id` header when decorated with `@AllowGlobalBranchAccess()`.
- Add test cases in `apps/backend/src/modules/exams/exams.service.spec.ts`:
  - Verifies `getExam` and `generateReportCardPdf` execute `findFirst` queries with branch scoping and return 404 if not found.
- Add test cases in `apps/backend/src/auth/auth.service.spec.ts`:
  - Verifies password login updates `lastLoginAt`.
  - Verifies login with MFA returns `mfa_required: true` and defers `lastLoginAt` update.
  - Verifies `verifyMfa` updates `lastLoginAt`.

### Task 6: Quality Gate & Test Baseline Verification
- Run backend test runner:
  ```bash
  pnpm --filter backend test
  ```
  Ensure all 78 baseline tests + all new tests pass 100% green.
- Run frontend type check:
  ```bash
  pnpm --filter frontend exec tsc -p tsconfig.json --noEmit
  ```
  Ensure 0 errors.

---

## 4. Verification & Acceptance Criteria

- [ ] `GET /privacy/export/:studentId` throws `401 Unauthorized` without a token and `403 Forbidden` if user lacks `Read Student` ability.
- [ ] `GET /privacy/export/:studentId` rejects cross-branch and soft-deleted student IDs with `404 Not Found`.
- [ ] No occurrences of `findUnique({ where: { id, branchId } })` remain in the codebase.
- [ ] SuperAdmin can access `GET /users/roles` without providing an `x-branch-id` header.
- [ ] User's `last_login_at` in PostgreSQL is updated to current timestamp upon successful password login (no MFA) or successful MFA verification.
- [ ] All 78 baseline backend tests + new tests pass 100% green.
- [ ] Frontend TypeScript type check passes with 0 errors.
