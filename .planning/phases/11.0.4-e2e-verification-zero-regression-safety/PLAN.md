# Phase 11.0.4 Execution Plan: End-to-End Verification & Zero-Regression Safety (REVISED)

**Phase**: `11.0.4`  
**Milestone**: `v5.0 (Security, Student Lifecycle Integrity & Multi-Branch Correctness)`  
**Directives Addressed**: `REG-01`, `REG-02`, `REG-03`  
**Plan Date**: 2026-10-15  
**Review Status**: Revised to address all user review findings & safeguards  
**Status**: Ready for Human Review (Awaiting Explicit Approval Before Execution)  

---

## 1. Executive Summary & Verification Gates

Phase 11.0.4 is the final convergence phase of Milestone v5.0. Its purpose is to deliver rigorous, automated end-to-end proofs across all systems implemented in Phases 11.0.1, 11.0.2, and 11.0.3 without disrupting existing test suites, database fixtures, or multi-tenant security policies.

### Required Quality Gates (Zero Regression Policy):
1. **`REG-01` (Backend Unit & Integration Gate)**:
   - Retain 100% green pass rate across all 78 existing backend tests in 9 test suites:
     - `students.service.spec.ts` (21 tests)
     - `tenant.interceptor.spec.ts` (9 tests)
     - `active-branch.decorator.spec.ts` (10 tests)
     - `notifications.gateway.spec.ts` (11 tests)
     - `attendance.gateway.spec.ts` (6 tests)
     - `ws-gateway.integration.spec.ts` (4 tests)
     - `reports.service.spec.ts` (7 tests)
     - `fee-reminders.processor.spec.ts` (6 tests)
     - `bullmq-config.spec.ts` (4 tests)
2. **`REG-02` (Existing Playwright Suites Regression Gate)**:
   - Zero regressions across all six existing Playwright E2E suites:
     - `sanity.spec.ts`
     - `student-lifecycle.spec.ts`
     - `admissions-funnel.spec.ts`
     - `exams.spec.ts`
     - `timetable.spec.ts`
     - `hr-payroll.spec.ts`
3. **`REG-03` (New Dedicated Playwright E2E Suites)**:
   - `websocket-cookie-auth.spec.ts`: Validates that browser Socket.IO connections authenticate strictly using Fastify HttpOnly `accessToken` cookies, reject unauthenticated handshakes with close code `4001`, reject token/Authorization fallbacks, and enforce private user and branch rooms.
   - `superadmin-branch-isolation.spec.ts`: Validates that SuperAdmin branch switching in the header dropdown cancels in-flight queries, evicts the TanStack Query cache, transmits `x-branch-id: activeBranchId` across requests, displays real branch-scoped data with zero cross-branch leakage, and enforces negative authorization for non-superadmins (`403 Forbidden`).
   - `student-lifecycle-transitions.spec.ts`: Validates Transfer Batch and Change Status modals on `/students/[id]`, verifies non-destructive enrollment cascades (`TRANSFERRED`, `DROPPED`), checks safe re-admission without reactivating historical records, and verifies guardian UUID and financial record immutability.
4. **Frontend Type Check Gate**: `tsc -p tsconfig.json --noEmit` exits with code 0 (clean compile).
5. **Milestone v5.0 Final Sign-Off**: All documentation updated, milestone summary generated.

*Important distinction*: Individual test suite runs executed during development are classified as **targeted verification**. The phase cannot be marked complete without executing the **full regression gate** containing all 9 Playwright suites and 78 backend tests.

---

## 2. Work Breakdown & Implementation Tasks

### Wave 1: Dedicated Idempotent Test Fixtures (Safe & Non-Destructive)

#### Task 1.1: Create Dedicated E2E Fixture Helper (`apps/backend/prisma/e2e-fixtures.ts`)
- **File**: `apps/backend/prisma/e2e-fixtures.ts`
- **Purpose**: Provide deterministic, idempotent fixtures for Phase 11.0.4 tests without modifying global `prisma/seed.ts` or risking existing test state.
- **Implementation**:
  1. **Strict Test Database Guard**:
     ```typescript
     function assertTestDatabase() {
       const dbUrl = process.env.DATABASE_URL || '';
       if (!dbUrl.includes('nkc_test') || (!dbUrl.includes('localhost') && !dbUrl.includes('127.0.0.1'))) {
         throw new Error(`CRITICAL: E2E fixtures blocked from non-test database: ${dbUrl}`);
       }
     }
     ```
  2. **Deterministic Entity Upserts**:
     - **Secondary Branch**: `id: 'f0000000-0000-4000-b000-000000000001'`, `code: 'NKC-NORTH'`, `name: 'NKC North Campus'`.
       *(Note: Named lexicographically after `NKC Main Campus`, preserving `branches[0]` as `NKC Main Campus` for `timetable.spec.ts`)*.
     - **Secondary Course & Batch**: In `NKC North Campus`, create course `CLS-08` and batch `CLS-08-2025-A` (`id: 'a0000000-0000-4000-b000-000000000001'`).
     - **Secondary Student**: In `NKC North Campus`, create student `Dev Sharma` (`id: 'e0000000-0000-4000-b000-000000000001'`, `enrollmentNumber: 'NKC-NORTH-0001'`).
     - **Second Batch in Main Campus**: Under course `CLS-07` in `NKC Main Campus`, create batch `CLS-07-2025-B` (`id: 'a0000000-0000-4000-a000-000000000002'`).
     - **Dedicated Lifecycle Student in Main Campus**: Create dedicated test student `Rohan Verma` (`id: 'e0000000-0000-4000-a000-000000000099'`, `enrollmentNumber: 'NKC-TEST-0099'`) with:
       - Guardian: `Vikram Verma` (`id: 'c0000000-0000-4000-a000-000000000099'`, `isPrimary: true`).
       - Active Enrollment: in `CLS-07-2025-A` (`id: 'e0000000-0000-4000-e000-000000000099'`).
       - Fee Invoice: Pending invoice for 50,000 paise with installment (`id: 'd0000000-0000-4000-a000-000000000099'`).
  3. **Targeted Non-Destructive Teardown**:
     - Deletes strictly by the explicit UUIDs above.
     - Never truncates tables, never resets database, and never deletes base seeded entities (`NKC-MAIN`, `Aarav Sharma`, etc.).
- **Integration**:
  - Expose CLI commands (`--setup`, `--teardown`) callable via `npx tsx prisma/e2e-fixtures.ts`.
  - Create `apps/frontend/e2e/fixtures/test-fixtures.ts` to execute setup in `test.beforeAll` and teardown in `test.afterAll`.

---

### Wave 2: Dedicated Playwright E2E Test Suites (`REG-03`)

#### Task 2.1: Implement `apps/frontend/e2e/websocket-cookie-auth.spec.ts`
- **File**: `apps/frontend/e2e/websocket-cookie-auth.spec.ts`
- **Purpose**: Verify RFC-compliant WebSocket authentication and room authorization in the browser.
- **Scenarios**:
  1. *Unauthenticated Connection Rejection*:
     - In an unauthenticated browser context (no cookies), script initiates Socket.IO connection to `http://localhost:3001/notifications` with `{ transports: ['websocket'], withCredentials: true }`.
     - Asserts `connect_error` is emitted with error message `'Authentication cookie missing'` and `err.data?.code === 4001`.
     - Asserts `socket.connected === false`.
  2. *Rejection of Token / Authorization Fallbacks*:
     - Unauthenticated context initiates connection with `{ auth: { token: 'sample.jwt.token' } }`.
     - Asserts handshake is strictly rejected (no token fallback accepted).
  3. *Invalid / Expired Cookie Rejection*:
     - Injects malformed cookie `accessToken=invalid.token.here`.
     - Asserts handshake is rejected with code `4001`.
  4. *Authenticated Connection Success*:
     - Logs in as SuperAdmin via `loginAsSuperAdmin(page)`.
     - Browser cookie jar contains valid Fastify HttpOnly `accessToken` cookie.
     - Within browser context (`page.evaluate`), connects to `http://localhost:3001/notifications` with `withCredentials: true`.
     - Asserts `connect` event fires and `socket.connected === true`.
  5. *Private User Room Verification*:
     - Verifies gateway auto-joins private room `user_${user.sub}`.
  6. *Attendance Gateway Branch Room Authorization*:
     - Connects to `/attendance` namespace with credentials.
     - Joins authorized branch room `branch_<branchId>`.

#### Task 2.2: Implement `apps/frontend/e2e/superadmin-branch-isolation.spec.ts`
- **File**: `apps/frontend/e2e/superadmin-branch-isolation.spec.ts`
- **Purpose**: Verify SuperAdmin active branch resolution, header transmission, query cache eviction, and cross-branch data isolation.
- **Scenarios**:
  1. *Default Branch & Header Propagation*:
     - SuperAdmin logs in, defaults to `NKC Main Campus` (ID: `branchMainId`).
     - Navigates to `/students`.
     - Intercepts requests to `/api/v1/students*`.
     - Asserts request header `x-branch-id === branchMainId`.
     - Asserts API response returns Main Campus student (`Rohan Verma`) and does NOT contain North Campus student (`Dev Sharma`).
     - Asserts UI renders `Rohan Verma`.
  2. *Active Branch Switching & Query Cache Eviction*:
     - Clicks branch switcher in header (`#branch-switcher-btn`).
     - Selects `NKC North Campus` (ID: `branchNorthId`).
     - Asserts UI header label updates to `NKC North Campus`.
     - Verifies `useAuthStore.getState().activeBranchId === branchNorthId`.
     - Asserts in-flight queries for `branchMainId` are canceled (`cancelQueries()`).
     - Asserts TanStack Query cache is purged (`queryClient.clear()`).
     - Intercepts subsequent request to `/api/v1/students*`.
     - Asserts request header `x-branch-id === branchNorthId`.
     - Asserts API response returns `Dev Sharma` and does NOT contain `Rohan Verma`.
     - Asserts UI renders `Dev Sharma` with zero cross-branch data leakage.
  3. *Negative Authorization Assertions*:
     - Logs in as `branchadmin@nkc.edu.in` (assigned to `NKC Main Campus`, non-SuperAdmin).
     - Issues API request to `/api/v1/students` with header `x-branch-id: <branchNorthId>`.
     - Asserts backend rejects with `403 Forbidden` (`Cross-branch access forbidden for non-SUPER_ADMIN users`).

#### Task 2.3: Implement `apps/frontend/e2e/student-lifecycle-transitions.spec.ts`
- **File**: `apps/frontend/e2e/student-lifecycle-transitions.spec.ts`
- **Purpose**: Verify student batch transfer, status transitions, timeline badges, re-admission, and immutability.
- **Scenarios**:
  1. *Batch Transfer Flow*:
     - SuperAdmin logs in, navigates to `/students/[rohanId]`.
     - Verifies initial state: `ENROLLED`, active in `CLS-07-2025-A`.
     - Records initial guardian UUID (`c0000000-0000-4000-a000-000000000099`) and invoice ID.
     - Clicks "Transfer Batch" in header.
     - Selects target batch `CLS-07-2025-B`, enters reason "Section B transfer".
     - Submits transfer. Intercepts `POST /api/v1/students/:id/transfer-batch` verifying 201/200.
     - Asserts modal closes, toast appears.
     - In Enrollments timeline tab:
       - `CLS-07-2025-A` displays `TRANSFERRED` badge.
       - `CLS-07-2025-B` displays `ACTIVE` badge.
  2. *Status Transition to Suspended*:
     - Clicks "Change Status", selects `SUSPENDED`, enters reason "Disciplinary hold", submits.
     - Intercepts `PATCH /api/v1/students/:id/status` verifying 200.
     - Asserts header badge displays `Suspended`.
     - Asserts active enrollment in `CLS-07-2025-B` remains intact (`ACTIVE`).
     - Asserts fee invoice and installments remain 100% intact.
  3. *Status Transition to Withdrawn*:
     - Clicks "Change Status", selects `WITHDRAWN`, enters reason "Relocation", submits.
     - Intercepts `PATCH /api/v1/students/:id/status` verifying 200.
     - Asserts header badge displays `Withdrawn`.
     - Asserts active enrollment cascades to `DROPPED` badge in timeline.
     - Asserts financial records remain 100% intact.
  4. *Safe Re-Admission*:
     - Clicks "Change Status", selects `ENROLLED`, enters reason "Re-admission", submits.
     - Intercepts `PATCH /api/v1/students/:id/status` verifying 200.
     - Asserts header badge updates to `Enrolled`.
     - Asserts in timeline and database: historical enrollments remain `DROPPED` and `TRANSFERRED`; neither is silently reactivated!
  5. *Guardian UUID Preservation*:
     - Navigates to `/students/[rohanId]/edit`.
     - Edits guardian phone number to `+91-9811234568`.
     - Submits form. Intercepts `PATCH /api/v1/students/:id` verifying 200.
     - Verifies database guardian UUID is identical to original UUID (`c0000000-0000-4000-a000-000000000099`).

---

### Wave 3: Execution, Verification Gates & Zero Regression Proof

#### Task 3.1: Targeted Test Validation (Development Iteration)
- Run new suites individually during development:
  ```bash
  KEEP_TEST_DB=true npx playwright test e2e/websocket-cookie-auth.spec.ts --project=chromium
  KEEP_TEST_DB=true npx playwright test e2e/superadmin-branch-isolation.spec.ts --project=chromium
  KEEP_TEST_DB=true npx playwright test e2e/student-lifecycle-transitions.spec.ts --project=chromium
  ```
- *Reported as targeted test results, not full regression.*

#### Task 3.2: Full Regression Quality Gate
- **Backend Test Gate (`REG-01`)**:
  ```bash
  pnpm --filter backend test
  ```
  *Requirement: All 78 tests across 9 test suites must pass 100% green with exit code 0.*
- **Frontend Type Check Gate**:
  ```bash
  pnpm --filter frontend exec tsc -p tsconfig.json --noEmit
  ```
  *Requirement: 0 TypeScript errors.*
- **Complete Playwright E2E Regression Gate (`REG-02`, `REG-03`)**:
  ```bash
  KEEP_TEST_DB=true npx playwright test --project=chromium
  ```
  *Requirement: All 9 test suites must pass 100% green:*
  1. `sanity.spec.ts`
  2. `student-lifecycle.spec.ts`
  3. `admissions-funnel.spec.ts`
  4. `exams.spec.ts`
  5. `timetable.spec.ts`
  6. `hr-payroll.spec.ts`
  7. `websocket-cookie-auth.spec.ts`
  8. `superadmin-branch-isolation.spec.ts`
  9. `student-lifecycle-transitions.spec.ts`

---

### Wave 4: Documentation Pack & Milestone v5.0 Sign-Off

#### Task 4.1: Documentation Pack Updates
- **`docs/known-issues.md`**: Verify all fixed items (`STUB-006`, `GAP-006`, `BUG-006`) are documented with resolution dates.
- **`docs/docs.md`**: Review and verify complete documentation of WebSocket cookies, active branch isolation, and student lifecycle.
- **`docs/decisions.md`**: Review Architectural Decisions #16, #17, #18.
- Update "Last verified against codebase: 2026-10-15" at top of touched files.

#### Task 4.2: Milestone v5.0 Completion Artifacts
- Generate `.planning/phases/11.0.4-e2e-verification-zero-regression-safety/11.0.4-REVIEW.md`.
- Generate `.planning/phases/11.0.4-e2e-verification-zero-regression-safety/SUMMARY.md`.
- Update `.planning/STATE.md` (4/4 phases complete, 100%).
- Update `.planning/ROADMAP.md` (Milestone v5.0 completed).
- Generate `.planning/milestones/v5.0-SUMMARY.md`.

---

## 3. Human Review Checklist & Safeguard Traceability

| Safeguard | How It Is Handled in Revised Plan | Status |
|---|---|---|
| 1. Inspect existing seeds, config, and 6 suites | Detailed inspection completed in `RESEARCH.md` Section 2. Identified `timetable.spec.ts` branch sort dependency and shared-state risks. | Addressed |
| 2. Dedicated idempotent fixtures, isolated to `nkc_test`, zero destructive resets | Created `apps/backend/prisma/e2e-fixtures.ts` with strict `DATABASE_URL` test guard. Base `prisma/seed.ts` is left untouched. Cleanup deletes only test UUIDs. | Addressed |
| 3. Test WebSocket through actual Socket.IO connections (cookie, 4001, no fallbacks) | `websocket-cookie-auth.spec.ts` connects via real Socket.IO in browser, checks 4001 on missing/invalid cookie, rejects token fallbacks, and verifies private room. | Addressed |
| 4. Test SuperAdmin branch switching with real API responses & negative assertions | `superadmin-branch-isolation.spec.ts` verifies real `/api/v1/students` responses, header propagation, query cancellation, cache eviction, zero data leaks, and `403` for non-superadmin. | Addressed |
| 5. Test student transfer, cascades, re-admission, guardian UUID & financial immutability | `student-lifecycle-transitions.spec.ts` uses dedicated student `Rohan Verma`, verifies timeline badges, preserves dropped status on re-admission, verifies guardian UUID and invoices. | Addressed |
| 6. 78 backend tests, tsc, all 6 existing + 3 new suites as required gates | Explicitly separated targeted development tests from the required full regression gate in Wave 3. | Addressed |
| 7. Preserve auth, CASL, RLS, queues, payments, business logic | No changes to business logic; assertions strictly uphold system security and integrity contracts. | Addressed |
| 8. Report test-environment and fixture risks | Documented in `RESEARCH.md` Section 5: parallel execution race, container teardown risk, branch ordering, and cookie scoping. | Addressed |
