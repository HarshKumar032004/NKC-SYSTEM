# Phase 11.0.4 Research: End-to-End Verification & Zero-Regression Safety (REVISED)

**Phase**: `11.0.4`  
**Milestone**: `v5.0 (Security, Student Lifecycle Integrity & Multi-Branch Correctness)`  
**Directives Addressed**: `REG-01`, `REG-02`, `REG-03`  
**Research Date**: 2026-10-15  
**Review Status**: Revised to address all user review findings & safeguards  

---

## 1. Domain Context & Verification Scope

Milestone v5.0 introduced three major architectural and security capabilities into the NKC IMS platform:
1. **Phase 11.0.1 (STUB-006)**: WebSocket authentication hardened exclusively to RFC-compliant Fastify HttpOnly `accessToken` cookies across `/notifications` and `/attendance` Socket.IO namespaces, with strict CORS, close code `4001` handshake rejection, and user/branch room authorization.
2. **Phase 11.0.2 (GAP-006)**: Multi-branch tenancy and SuperAdmin active branch isolation via `TenantInterceptor`, zero-silent-precedence conflict rejection (`400 Bad Request`), PostgreSQL transaction-scoped RLS context binding (`set_config('app.current_branch_id', ..., true)`), frontend `apiClient` header propagation (`x-branch-id`), and TanStack Query cache eviction on branch switch.
3. **Phase 11.0.3 (BUG-006)**: Student lifecycle integrity with batch transfers (`POST /students/:id/transfer-batch`) handling `@@unique([studentId, batchId])` safely and preserving original `enrolledAt` timestamps, status transitions (`PATCH /students/:id/status`) with non-destructive cascades, complete financial record immutability, BullMQ queue cancellation error isolation, pre-dispatch worker verification, and in-place atomic guardian upserts.

Phase 11.0.4 serves as the milestone convergence and safety gate:
- **`REG-01`**: Retain 100% green status across all 78 backend unit and integration tests across 9 test suites.
- **`REG-02`**: Retain 100% green status across all six existing Playwright E2E test suites (`sanity.spec.ts`, `student-lifecycle.spec.ts`, `admissions-funnel.spec.ts`, `exams.spec.ts`, `timetable.spec.ts`, `hr-payroll.spec.ts`).
- **`REG-03`**: Implement dedicated, end-to-end Playwright E2E test coverage in `apps/frontend/e2e/`:
  1. `websocket-cookie-auth.spec.ts`: Validates WebSocket HttpOnly cookie connection, rejection of unauthenticated socket connections with code 4001, rejection of token fallbacks, and private user room delivery.
  2. `superadmin-branch-isolation.spec.ts`: Validates SuperAdmin active branch switching in the UI header dropdown, real branch-scoped API responses, TanStack Query cache eviction, `x-branch-id` header transmission, cross-branch data isolation, and negative authorization assertions.
  3. `student-lifecycle-transitions.spec.ts`: Validates Transfer Batch modal (`POST /students/:id/transfer-batch`) and Change Status modal (`PATCH /students/:id/status`) in the student detail UI, timeline badge updates (including `TRANSFERRED`), non-destructive cascades (`DROPPED`), safe re-admission without silent reactivation, guardian UUID preservation, and financial immutability.

---

## 2. Deep Inspection of Existing Test Infrastructure & Existing E2E Suites

### A. Test Database & Playwright Environment
- **Docker Compose Setup (`docker-compose.test.yml`)**:
  - Image: `postgres:15-alpine`
  - Container: `nkcsystem-db-test-1`
  - Database: `nkc_test` on `127.0.0.1:5432`
- **Global Setup (`apps/frontend/e2e/global.setup.ts`)**:
  - Validates `DATABASE_URL` contains `localhost` or `127.0.0.1`.
  - Runs `npx prisma db push --skip-generate` on `nkc_test`.
  - Runs `npx tsx prisma/seed.ts` on `nkc_test`.
- **Global Teardown (`apps/frontend/e2e/global.teardown.ts`)**:
  - **CRITICAL RISK**: If `process.env.KEEP_TEST_DB !== 'true'`, teardown executes `docker compose -f docker-compose.test.yml down -v`, destroying the running test container and cutting off active backend instances.
  - **Guard**: All test execution must explicitly pass `KEEP_TEST_DB=true`.
- **Playwright Configuration (`apps/frontend/playwright.config.ts`)**:
  - `baseURL: 'http://localhost:3000'`
  - `timeout: 60000ms`
  - `fullyParallel: true`
  - `workers: process.env.CI ? 1 : undefined`
  - **CRITICAL RISK**: When running locally without CI, Playwright executes files in parallel across multiple worker processes sharing the same `nkc_test` database. Tests mutating shared singleton rows (like sample student `Aarav Sharma` or timetable sessions in `NKC Main Campus`) can induce race conditions.

### B. Fixture Assumptions in All Six Existing E2E Suites
1. **`sanity.spec.ts`**:
   - Assumes root page `/` redirects to login or loads title matching `/NKC Institute Management System/i`.
   - Has zero row-count or state dependencies.
2. **`student-lifecycle.spec.ts`**:
   - Creates a new student via the 5-step admission wizard at `/students/new`.
   - Step 3 (Academic & Allocation) clicks `#batchId` and selects the first option (`page.getByRole('option').first().click()`).
   - Assumes at least one active batch exists in the active branch.
   - Tests guardian ID retention and secondary guardian addition on `/students/[id]/edit`.
3. **`admissions-funnel.spec.ts`**:
   - Creates a lead with a unique name `Automation Lead User ${uniqueId}`.
   - Reads `activeBranchId` from `localStorage` (`auth-storage`).
   - Converts lead to student and assigns the first batch option.
   - Assumes the default active branch has at least one course and batch.
4. **`exams.spec.ts`**:
   - Hardcodes `batchId: 'a0000000-0000-4000-a000-000000000001'` (`CLS-07-2025-A`).
   - Assumes this specific UUID exists and belongs to the active branch.
5. **`timetable.spec.ts`**:
   - Calls `GET /operations/branches`, takes `branches[0]?.id`.
   - **CRITICAL FIXTURE ASSUMPTION**: Assumes `branches[0]` has at least one batch, teacher, and room.
   - Deletes all existing timetable sessions for `branches[0]` before creating a new session.
   - In `branches.service.ts`, `findAll` orders branches by `name: 'asc'`. `NKC Main Campus` starts with `NKC M...`. If any new branch is created with a name sorting before `NKC Main Campus` (e.g. `Alpha Campus`), `branches[0]` would become that empty branch, causing `timetable.spec.ts` to crash!
6. **`hr-payroll.spec.ts`**:
   - Creates a teacher in `/hr` with join date `2020-01-01` and triggers payroll generation in `/hr/payroll`.
   - Assumes the active branch allows teacher and payroll creation.

### C. Seed Count & State Conflict Findings
- **Base Seed (`prisma/seed.ts`)**:
  - Seeds exactly 1 branch: `NKC Main Campus` (`code: 'NKC-MAIN'`).
  - Seeds exactly 1 batch: `CLS-07-2025-A` (`id: 'a0000000-0000-4000-a000-000000000001'`).
  - Seeds exactly 1 student: `Aarav Sharma` (`enrollmentNumber: 'NKC-2025-0001'`) without any initial `Enrollment` row.
- **Risk Analysis of Modifying Base `prisma/seed.ts`**:
  - Directly modifying `prisma/seed.ts` risks breaking existing tests that assume a single branch, or that rely on `branches[0]` having specific entities.
  - Mutating `Aarav Sharma` in `student-lifecycle-transitions.spec.ts` while other tests run in parallel risks test inter-dependency.
- **Resolution (Safeguard 2)**:
  - Do NOT modify global `prisma/seed.ts`.
  - Prefer dedicated, deterministic, idempotent Playwright fixtures created in a dedicated module (`apps/frontend/e2e/fixtures/test-fixtures.ts` / `apps/backend/prisma/e2e-fixtures.ts`).
  - Restrict fixture creation and targeted cleanup strictly to the isolated `nkc_test` database.
  - Never execute destructive resets (`TRUNCATE`, `migrate reset`, or unbounded `deleteMany`).

---

## 3. Dedicated Fixture Architecture & Database Safety

### A. Environment Guardrails
All fixture setup and teardown code must enforce a strict safety guard before executing any query:
```typescript
function assertTestDatabase() {
  const dbUrl = process.env.DATABASE_URL || '';
  const isTestDb = dbUrl.includes('nkc_test');
  const isLocal = dbUrl.includes('localhost') || dbUrl.includes('127.0.0.1');
  if (!isTestDb || !isLocal) {
    throw new Error(`CRITICAL: E2E fixtures can only run against local test database (nkc_test). Blocked execution against: ${dbUrl}`);
  }
}
```

### B. Dedicated Fixture Entities
1. **Secondary Branch Fixture (`NKC North Campus`)**:
   - `id: 'f0000000-0000-4000-b000-000000000001'`
   - `code: 'NKC-NORTH'`
   - `name: 'NKC North Campus'` (alphabetically sorts AFTER `NKC Main Campus`, preserving `branches[0]` as `NKC Main Campus`).
   - Dedicated Course: `CLS-08` in `NKC North Campus`.
   - Dedicated Batch: `CLS-08-2025-A` in `NKC North Campus`.
   - Dedicated Student: `Dev Sharma` (`enrollmentNumber: 'NKC-NORTH-0001'`).
2. **Secondary Batch Fixture in `NKC Main Campus`**:
   - `id: 'a0000000-0000-4000-a000-000000000002'`
   - `name: 'CLS-07-2025-B'` under existing course `CLS-07`.
3. **Dedicated Student Fixture for Lifecycle Transitions**:
   - To avoid mutating the shared `Aarav Sharma` student across parallel tests, create a dedicated test student:
   - `id: 'e0000000-0000-4000-a000-000000000099'`
   - `enrollmentNumber: 'NKC-TEST-0099'`
   - `firstName: 'Rohan'`, `lastName: 'Verma'`
   - Primary Guardian: `Vikram Verma` (`id: 'c0000000-0000-4000-a000-000000000099'`)
   - Initial Active Enrollment: `CLS-07-2025-A` (`id: 'e0000000-0000-4000-e000-000000000099'`, `status: ACTIVE`)
   - Fee Invoice: Invoice for 50,000 paise with pending status, proving financial immutability.
4. **Idempotent Cleanup**:
   - Cleanup functions target ONLY these specific deterministic UUIDs.
   - Zero cascading deletions of base seeded records.

---

## 4. Test Specifications Design

### A. `websocket-cookie-auth.spec.ts` (`REG-03`)
- **Direct Real Socket.IO Verification**:
  1. *Unauthenticated Handshake Rejection*:
     - In an unauthenticated browser context (no cookies), client attempts connection to `http://localhost:3001/notifications` with `{ transports: ['websocket'], withCredentials: true }`.
     - Listens for `connect_error`.
     - Asserts `err.data?.code === 4001` or `err.message === 'Authentication cookie missing'`.
     - Asserts `socket.connected === false`.
  2. *Rejection of Token / Authorization Fallbacks*:
     - Unauthenticated context attempts connection with `{ auth: { token: 'valid-or-dummy-jwt' } }`.
     - Asserts handshake is strictly rejected (no fallback accepted).
  3. *Invalid / Expired Cookie Rejection*:
     - Attaches malformed `accessToken` cookie.
     - Asserts handshake is rejected with code `4001`.
  4. *Authenticated Connection Success*:
     - Logs in as SuperAdmin via `loginAsSuperAdmin(page)`.
     - Browser cookie jar contains Fastify HttpOnly `accessToken` cookie.
     - Within browser context (`page.evaluate`), connects to `http://localhost:3001/notifications` with `withCredentials: true`.
     - Asserts `connect` event fires and `socket.connected === true`.
  5. *Private User Room Verification*:
     - Verifies gateway auto-joins private room `user_${user.sub}`.
  6. *Attendance Gateway Branch Room Authorization*:
     - Connects to `/attendance` namespace with credentials.
     - Joins authorized branch room `branch_<branchId>`.

### B. `superadmin-branch-isolation.spec.ts` (`REG-03`)
- **Real Branch-Scoped API & Cache Verification**:
  1. *Default Branch & Header Propagation*:
     - SuperAdmin logs in, defaults to `NKC Main Campus` (ID: `branchMainId`).
     - Navigates to `/students`.
     - Intercepts requests to `/api/v1/students*`.
     - Asserts request header `x-branch-id === branchMainId`.
     - Asserts API response returns Main Campus students and does NOT contain `Dev Sharma` (`NKC-NORTH-0001`).
     - Asserts UI displays Main Campus students.
  2. *Active Branch Switching & Query Cache Eviction*:
     - Clicks branch switcher in header (`#branch-switcher-btn`).
     - Selects `NKC North Campus` (ID: `branchNorthId`).
     - Asserts UI header label updates to `NKC North Campus`.
     - Verifies `useAuthStore.getState().activeBranchId === branchNorthId`.
     - Asserts in-flight queries for `branchMainId` are canceled (`cancelQueries()`).
     - Asserts TanStack Query cache is purged (`queryClient.clear()`).
     - Intercepts subsequent request to `/api/v1/students*`.
     - Asserts request header `x-branch-id === branchNorthId`.
     - Asserts API response returns `Dev Sharma` and does NOT contain Main Campus students.
     - Asserts UI displays `Dev Sharma` with zero cross-branch data leakage.
  3. *Negative Authorization Assertions*:
     - Logs in as `branchadmin@nkc.edu.in` (assigned to `NKC Main Campus`, non-SuperAdmin).
     - Issues API request to `/api/v1/students` with header `x-branch-id: <branchNorthId>`.
     - Asserts backend rejects with `403 Forbidden` (`Cross-branch access forbidden for non-SUPER_ADMIN users`).

### C. `student-lifecycle-transitions.spec.ts` (`REG-03`)
- **Lifecycle, Timeline & Immutability Verification**:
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
     - Asserts active enrollment in `CLS-07-2025-B` remains intact.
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
     - Edits guardian phone number.
     - Submits form. Intercepts `PATCH /api/v1/students/:id` verifying 200.
     - Verifies database guardian UUID is identical to original UUID (`c0000000-0000-4000-a000-000000000099`).

---

## 5. Risk Assessment & Environmental Safeguards

| Risk | Impact | Mitigation Strategy |
|---|---|---|
| Parallel test worker collisions | Flaky tests due to shared state in `nkc_test` | Use dedicated test student `Rohan Verma` for lifecycle tests. Ensure secondary branch fixture is isolated. Run full regression with `--workers=1` if worker race occurs. |
| Accidental test DB container teardown | Dev backend disconnection | Mandate `KEEP_TEST_DB=true` on all Playwright CLI invocations. |
| Branch sort order breaking `timetable.spec.ts` | `branches[0]` selection crash | Ensure secondary branch name is `NKC North Campus` (lexicographically after `NKC Main Campus`). |
| WebSocket origin/cookie isolation | Sockets failing in browser context | Execute socket connections inside `page.evaluate()` after `loginAsSuperAdmin(page)` so browser cookie jar automatically attaches `accessToken`. |
