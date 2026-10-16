# Phase 12.0.1 Execution Plan: Security, PII Protection & Global Role Route Authorization (REVISED)

**Phase**: `12.0.1`  
**Milestone**: `v6.0 (Production Completeness & Business Workflow Integrity)`  
**Requirements Addressed**: `SEC-01`, `SEC-02`, `SEC-03`, `SEC-04`  
**Dependencies**: None  

---

## 1. Architectural Invariants & Security Boundaries

### A. Student PII Protection & CASL Gating (`SEC-01`)
- **Sensitive PII Scope**: `GET /privacy/export/:studentId` exports sensitive personal data: full name, DOB, gender, blood group, home address, phone numbers, full guardian contact records, attendance history, and exam results with grades.
- **Guard Layer**:
  - `PrivacyController` must apply both `@UseGuards(JwtAuthGuard, PoliciesGuard)`.
  - Endpoint must require CASL ability: `@CheckPolicies((ability: AppAbility) => ability.can(Action.Read, 'Student'))`.
  - Caller must provide a valid UUID: `@Param('studentId', new ParseUUIDPipe())`.
  - Authoritative branch context must be injected: `@ActiveBranch() branchId: string`.
- **Negative Authorization & Error Handling**:
  - Unauthenticated requests must receive `401 Unauthorized`.
  - Authenticated callers lacking `can(Action.Read, 'Student')` must receive `403 Forbidden`.
  - Non-existent students, students belonging to another branch, or soft-deleted students (`deletedAt !== null`) must throw `NotFoundException('Student not found or access denied.')`, returning `404 Not Found`.

### B. Prisma Query Correctness & Deletion Models (`SEC-02`)
- **Composite Unique Invariant**: In Prisma Client, `findUnique` requires fields defined under `@id` or `@@unique`. Passing non-unique fields in `where` is invalid Prisma and causes runtime errors.
- **Model Deletion Model Differences**:
  - **`Student` Model**: Implements soft deletes via `deletedAt DateTime? @map("deleted_at") @db.Timestamptz`. Every student lookup must explicitly filter `{ deletedAt: null }` (Non-Negotiable Rule #4, `docs/brain.md`).
  - **`Exam` Model**: Has **no** `deletedAt` column. Deletion lifecycle is modeled via `status: ExamStatus` (`SCHEDULED`, `MARKING`, `PUBLISHED`). Filtering `deletedAt` on `Exam` is invalid and must **not** be attempted.
- **Exhaustive Resolution of Confirmed `findUnique` Invalids (5 Total)**:
  1. `apps/backend/src/modules/privacy/privacy.service.ts` (L64):
     - `prisma.student.findUnique({ where: { id: studentId, branchId } })`
     - **Fix**: `prisma.student.findFirst({ where: { id: studentId, branchId, deletedAt: null }, ... })`
  2. `apps/backend/src/modules/exams/exams.service.ts` (L136):
     - `prisma.student.findUnique({ where: { id: studentId, branchId } })`
     - **Fix**: `prisma.student.findFirst({ where: { id: studentId, branchId, deletedAt: null } })`
  3. `apps/backend/src/modules/exams/exams.service.ts` (L139):
     - `prisma.exam.findUnique({ where: { id: examId, branchId }, include: { subjects: true } })`
     - **Fix**: `prisma.exam.findFirst({ where: { id: examId, branchId }, include: { subjects: true } })`
  4. `apps/backend/src/modules/exams/exams.service.ts` (L243):
     - `prisma.exam.findUnique({ where: { id: examId, branchId }, include: { batch: true, subjects: true } })`
     - **Fix**: `prisma.exam.findFirst({ where: { id: examId, branchId }, include: { batch: true, subjects: true } })`
  5. `apps/backend/src/modules/operations/id-card.service.ts` (L90):
     - `prisma.student.findUnique({ where: { id: studentId, branchId }, include: { enrollments: ... } })`
     - **Fix**: `prisma.student.findFirst({ where: { id: studentId, branchId, deletedAt: null }, include: { enrollments: ... } })`

### C. SuperAdmin Global Access & Tenancy Interception (`SEC-03`)
- **System Roles Context**: `GET /users/roles` retrieves system-wide roles (`Role` has no `branchId`).
- **Decorator Application**: `UsersController.getRoles` must be decorated with `@AllowGlobalBranchAccess()`.
- **TenantInterceptor Routing Behavior**:
  - **SuperAdmin without `x-branch-id`**: `isGlobalAllowed = true` -> sets `request.activeBranchId = undefined` and runs `tenantAls` with `{ branchId: undefined, bypassRls: true, requestId }`.
  - **SuperAdmin with `x-branch-id`**: Validates branch existence in DB -> sets `request.activeBranchId = requestedBranchId` and runs `tenantAls` with `{ branchId: requestedBranchId, bypassRls: false, requestId }`.
  - **Non-SuperAdmin Staff**: `bypassRls` is **always** `false`. Runs under `{ branchId: user.branchId, bypassRls: false, requestId }`. CASL evaluates permissions dynamically.
  - **Context Isolation Guarantee**: `tenantAls` uses Node.js `AsyncLocalStorage`. The execution context is strictly isolated to the asynchronous call tree of the active request, preventing global RLS bypass from leaking into concurrent or subsequent requests.

### D. User `last_login_at` Atomic Tracking (`SEC-04`)
- **Database Target**: `users.last_login_at` (`Timestamptz?` in PostgreSQL).
- **Authentication Lifecycle Invariants**:
  1. **Direct Password Login (No MFA)**: User provides valid credentials and has no `mfaSecret`. Authentication is complete. `lastLoginAt = new Date()` is written in `prisma.user.update` immediately before returning tokens.
  2. **Direct Password Login (With MFA Required)**: User provides valid password, but `mfaSecret` exists. System returns `{ mfa_required: true, userId: user.id }`. Authentication is **incomplete**. `lastLoginAt` must **NOT** be updated.
  3. **MFA Verification (`verifyMfa`)**: User submits valid 6-digit TOTP or backup code. Authentication completes. `lastLoginAt = new Date()` is included in the user update transaction.
  4. **Failed Logins & Lockouts**: Bad password, invalid TOTP token, or rate-limited attempt must **NOT** update `lastLoginAt`.
  5. **Token Refresh (`refreshTokens`)**: Silent background token renewal must **NOT** update `lastLoginAt`. Only interactive user authentication qualifies.

---

## 2. Affected Files

| File | Change Type | Description |
|---|---|---|
| `apps/backend/src/modules/privacy/privacy.controller.ts` | **MODIFIED** | Add `PoliciesGuard`, `@CheckPolicies`, and `ParseUUIDPipe` to `GET /privacy/export/:studentId`. |
| `apps/backend/src/modules/privacy/privacy.service.ts` | **MODIFIED** | Refactor `student.findUnique` to `findFirst({ where: { id, branchId, deletedAt: null } })` and throw `NotFoundException`. |
| `apps/backend/src/modules/exams/exams.service.ts` | **MODIFIED** | Refactor 3 invalid `findUnique` composite queries in `generateReportCardPdf` and `getExam` to `findFirst`. |
| `apps/backend/src/modules/operations/id-card.service.ts` | **MODIFIED** | Refactor invalid `student.findUnique` composite query in `generateIdCard` to `findFirst({ where: { id, branchId, deletedAt: null } })`. |
| `apps/backend/src/modules/users/users.controller.ts` | **MODIFIED** | Decorate `getRoles` with `@AllowGlobalBranchAccess()`. |
| `apps/backend/src/auth/auth.service.ts` | **MODIFIED** | Update `lastLoginAt` on password login (non-MFA) and on successful MFA verification in `verifyMfa()`. |
| `apps/backend/src/modules/privacy/privacy.controller.spec.ts` | **NEW** | Controller/guard-level unit tests: 401 unauthenticated, 403 insufficient CASL permission, 404 cross-branch / soft-deleted student, 200 sanitized output. |
| `apps/backend/src/modules/privacy/privacy.service.spec.ts` | **NEW** | Service-level unit tests: query scoping, `deletedAt: null` filtering, and sanitized output data mapping. |
| `apps/backend/src/modules/operations/id-card.service.spec.ts` | **NEW** | Unit test verifying `generateIdCard` uses `findFirst` with `deletedAt: null` and branch scoping. |
| `apps/backend/src/common/tenant/tenant.interceptor.spec.ts` | **MODIFIED** | Add tests verifying `@AllowGlobalBranchAccess()` with SuperAdmin (omitted vs provided branch) and non-SuperAdmin. |
| `apps/backend/src/auth/auth.service.spec.ts` | **MODIFIED** | Add 5 distinct tests verifying `lastLoginAt` update rules across password login, MFA pending, MFA verification, failed login, and token refresh. |
| `apps/backend/src/modules/exams/exams.service.spec.ts` | **MODIFIED** | Add tests verifying `getExam` and `generateReportCardPdf` execute `findFirst` branch queries without `deletedAt` on Exam. |
| `docs/docs.md` | **MODIFIED** | Document Privacy PII export endpoint contract, CASL guard, and global roles access. |
| `docs/known-issues.md` | **MODIFIED** | Mark `BUG-005` (`last_login_at`) and `STUB-004` (Privacy module PII export) as resolved. |

---

## 3. Step-by-Step Implementation Tasks

### Task 1: Protect `PrivacyController` with CASL & UUID Validation (`SEC-01`)
**File**: `apps/backend/src/modules/privacy/privacy.controller.ts`
1. Import `PoliciesGuard` from `../../casl/policies.guard`, `CheckPolicies` from `../../casl/check-policies.decorator`, `Action` from `../../casl/action.enum`, `AppAbility` from `../../casl/casl-ability.factory`, and `ParseUUIDPipe` from `@nestjs/common`.
2. Apply `@UseGuards(JwtAuthGuard, PoliciesGuard)` at controller level.
3. Decorate `exportPii`:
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

### Task 2: Refactor All 5 Invalid Composite `findUnique` Queries to `findFirst` (`SEC-02`)
**Files**:
- `apps/backend/src/modules/privacy/privacy.service.ts`
- `apps/backend/src/modules/exams/exams.service.ts`
- `apps/backend/src/modules/operations/id-card.service.ts`

1. In `privacy.service.ts`:
   - Import `NotFoundException` from `@nestjs/common`.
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
     - Replace line 136:
       ```typescript
       const student = await this.prisma.student.findFirst({
         where: { id: studentId, branchId, deletedAt: null },
       });
       ```
     - Replace line 139 (note: `Exam` has no `deletedAt` field):
       ```typescript
       const exam = await this.prisma.exam.findFirst({
         where: { id: examId, branchId },
         include: { subjects: true },
       });
       ```
   - In `getExam(branchId: string, examId: string)`:
     - Replace line 243:
       ```typescript
       const exam = await this.prisma.exam.findFirst({
         where: { id: examId, branchId },
         include: { batch: true, subjects: true },
       });
       ```
3. In `id-card.service.ts`:
   - In `generateIdCard(branchId: string, studentId: string)`:
     - Replace line 90:
       ```typescript
       const student = await this.prisma.student.findFirst({
         where: { id: studentId, branchId, deletedAt: null },
         include: {
           enrollments: {
             include: { batch: true },
             where: { status: 'ACTIVE' },
             take: 1,
           },
         },
       });
       ```

### Task 3: Authorize SuperAdmin Global Branch Access on `GET /users/roles` (`SEC-03`)
**File**: `apps/backend/src/modules/users/users.controller.ts`
1. Import `AllowGlobalBranchAccess` from `../../common/decorators/allow-global-branch-access.decorator`.
2. Decorate `getRoles`:
   ```typescript
   @Get('roles')
   @AllowGlobalBranchAccess()
   @CheckPolicies((ability) => ability.can(Action.Read, 'Role'))
   async getRoles() {
     return this.usersService.getRoles();
   }
   ```

### Task 4: Atomically Update `users.last_login_at` upon Successful Full Authentication (`SEC-04`)
**File**: `apps/backend/src/auth/auth.service.ts`
1. In `login(user: any, ip?: string, userAgent?: string)`:
   - If `user.mfaSecret` is present:
     Return `{ mfa_required: true, userId: user.id }` without modifying `lastLoginAt`.
   - If `user.mfaSecret` is NOT present (password-only full login):
     ```typescript
     await this.prisma.user.update({
       where: { id: user.id },
       data: { lastLoginAt: new Date() },
     });
     return this.generateTokens(user);
     ```
2. In `verifyMfa(userId: string, token: string)`:
   - Upon successful verification of TOTP token or backup code, include `lastLoginAt: new Date()` in `updateData`:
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
3. Confirm that `refreshTokens()` does NOT update `lastLoginAt`.

### Task 5: Comprehensive Unit & Controller Test Suites
1. **`privacy.controller.spec.ts` (Controller / Guard Tests)**:
   - Unauthenticated caller throws `UnauthorizedException` (401).
   - Authenticated caller with ability unable to `Read Student` throws `ForbiddenException` (403).
   - Cross-branch or soft-deleted student ID throws `NotFoundException` (404).
   - Authorized caller with valid student ID returns `200 OK` with sanitized PII payload.
2. **`privacy.service.spec.ts` (Service Query Tests)**:
   - Verifies `findFirst` is called with `{ id: studentId, branchId, deletedAt: null }`.
   - Verifies soft-deleted student returns `NotFoundException`.
   - Verifies returned JSON structure contains personal info, guardians, enrollments, attendance, and exam results.
3. **`tenant.interceptor.spec.ts` (Global Route & Tenancy Tests)**:
   - SuperAdmin accessing `@AllowGlobalBranchAccess()` route without branch -> sets `bypassRls: true`, `branchId: undefined`.
   - SuperAdmin accessing `@AllowGlobalBranchAccess()` route with valid branch -> sets `bypassRls: false`, `branchId: activeBranchId`.
   - Non-SuperAdmin accessing `@AllowGlobalBranchAccess()` route -> sets `bypassRls: false`, `branchId: user.branchId`.
   - Non-SuperAdmin attempting header spoofing on `@AllowGlobalBranchAccess()` route -> throws `403 Forbidden`.
4. **`auth.service.spec.ts` (`last_login_at` Authentication Tests)**:
   - Test 1: Successful password login without MFA calls `prisma.user.update` with `lastLoginAt`.
   - Test 2: Password login with MFA configured returns `mfa_required: true` and does **not** call `prisma.user.update` for `lastLoginAt`.
   - Test 3: Successful `verifyMfa` calls `prisma.user.update` with `lastLoginAt: new Date()`.
   - Test 4: Failed `verifyMfa` (bad token) throws `UnauthorizedException` and does **not** update `lastLoginAt`.
   - Test 5: Token refresh via `refreshTokens` does **not** call `prisma.user.update` for `lastLoginAt`.
5. **`exams.service.spec.ts` (`findFirst` Tests)**:
   - Verifies `getExam` calls `prisma.exam.findFirst` with `{ id: examId, branchId }` (no `deletedAt`).
   - Verifies `generateReportCardPdf` calls `prisma.student.findFirst` with `{ id: studentId, branchId, deletedAt: null }`.
6. **`id-card.service.spec.ts` (`findFirst` Tests)**:
   - Verifies `generateIdCard` calls `prisma.student.findFirst` with `{ id: studentId, branchId, deletedAt: null }`.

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

- [ ] `GET /privacy/export/:studentId` is guarded by `JwtAuthGuard` and `PoliciesGuard`.
- [ ] Calling privacy export unauthenticated yields `401 Unauthorized`.
- [ ] Calling privacy export with a user lacking `Read Student` ability yields `403 Forbidden`.
- [ ] Calling privacy export for a student in another branch or a soft-deleted student yields `404 Not Found`.
- [ ] Zero instances of `findUnique({ where: { id, branchId } })` remain in the backend codebase (all 5 occurrences across privacy, exams, and id-card services refactored to `findFirst`).
- [ ] `Exam` queries in `exams.service.ts` filter by `{ id, branchId }` without invalid `deletedAt` references.
- [ ] SuperAdmin can query `GET /users/roles` without an `x-branch-id` header and receives all system roles.
- [ ] Non-SuperAdmin staff requesting `GET /users/roles` execute strictly with `bypassRls: false` under `user.branchId`.
- [ ] `users.last_login_at` is updated only upon successful complete authentication (password login when MFA is not required, or verified MFA code). Failed logins, pending MFA, and token refreshes do not alter the timestamp.
- [ ] 78 baseline backend tests + all new unit and controller tests pass 100% green.
- [ ] Frontend TypeScript type check passes with 0 errors.
