# Phase 11.0.2 Execution Summary: SuperAdmin Branch Isolation, Context Propagation & TanStack Query Cache Eviction

**Phase**: `11.0.2`  
**Milestone**: `v5.0 (Security, Student Lifecycle Integrity & Multi-Branch Correctness)`  
**Directives Completed**: `GAP-006` (`BR-01`, `BR-02`, `BR-03`, `BR-04`, `BR-05`, `BR-06`)  
**Status**: Completed  
**Date**: 2026-10-15  

---

## 1. Overview & Objectives

Phase 11.0.2 resolved **GAP-006**, establishing a rigorous, authoritative multi-branch tenancy architecture for the NKC IMS platform (Architectural Decision #17). Previously, SuperAdmin users could execute branch-scoped mutations without active branch context, leading to runtime null-pointer crashes or inadvertent cross-tenant data pollution. Furthermore, frontend branch switching left in-flight requests running and old data cached in TanStack Query memory.

Key goals completed:
1. **Zero-Inference Global Mode (`BR-01`)**: RLS bypass is strictly gated behind `@AllowGlobalBranchAccess()`. Omitting active branch context on any branch-scoped route without this decorator throws `400 Bad Request`.
2. **Single Authoritative Branch Context & Conflict Detection (`BR-02`)**: Aggregates candidate branch IDs across headers, query, body, and params. If candidates conflict, immediately rejects with `400 Bad Request`. Validates branch UUID syntax and database existence.
3. **Non-SuperAdmin Cross-Branch Defense (`BR-03`)**: Enforces that non-SuperAdmin users remain locked to their assigned `user.branchId`. Any header or parameter spoofing attempt throws `403 Forbidden`.
4. **PostgreSQL RLS Context Binding (`BR-04`)**: `tenantAls` establishes `{ branchId: activeBranchId, bypassRls: false }` for SuperAdmin with active branch, enforcing PostgreSQL Row-Level Security (`set_config('app.current_branch_id', ..., true)`).
5. **Domain Mutation Hardening (`BR-05`)**: Enforced explicit `activeBranchId` in `FeesController.processPayment` and `AdmissionsController.convertLead`, guaranteeing student creation, receipt generation, and installment allocation are scoped to the active branch and preventing SuperAdmin null-branch runtime crashes.
6. **Frontend Query Cache Eviction & SSR-Safe Singleton (`BR-06`)**: Created SSR-safe `getQueryClient()` helper. Updated `useAuthStore.setBranchId` and `logout` to cancel in-flight queries (`cancelQueries()`) and clear the TanStack Query cache (`clear()`). Attached `x-branch-id` across all HTTP verbs in `apiClient`.
7. **Comprehensive Verification**: 100% green test pass rate across 57 backend tests, frontend type check, and Playwright E2E suites.

---

## 2. Key Changes Delivered

### Backend Components
- **`apps/backend/src/common/decorators/allow-global-branch-access.decorator.ts`**:
  - Defines `@AllowGlobalBranchAccess()` using NestJS `SetMetadata(ALLOW_GLOBAL_BRANCH_ACCESS_KEY, true)`.
- **`apps/backend/src/modules/branches/branches.controller.ts`**:
  - Decorated controller with `@AllowGlobalBranchAccess()`.
- **`apps/backend/src/modules/operations/operations.controller.ts`**:
  - Decorated `getBranches`, `getCourses`, and `getBatches` with `@AllowGlobalBranchAccess()`.
- **`apps/backend/src/modules/students/students.controller.ts`**:
  - Decorated `findAll` with `@AllowGlobalBranchAccess()`.
- **`apps/backend/src/common/tenant/tenant.interceptor.ts`**:
  - Injected `PrismaService` and `Reflector`.
  - Collects all candidate branch IDs across `x-branch-id`, query, body, and params.
  - Rejects conflicting candidate IDs with `400 Bad Request`.
  - Validates UUID syntax and database existence via `prisma.branch.findUnique`.
  - Rejects non-superadmin cross-branch spoofing with `403 Forbidden`.
  - Binds `tenantAls` context and sets `request.activeBranchId`.
- **`apps/backend/src/main.ts`**:
  - Injected `app.get(PrismaService)` and `app.get(Reflector)` into global `TenantInterceptor`.
- **`apps/backend/src/common/decorators/active-branch.decorator.ts`**:
  - Refactored to read `request.activeBranchId` pre-populated by `TenantInterceptor`.
  - Enforces required branch for SuperAdmin by default (`requiredForSuperAdmin: true`).
  - Exported `getActiveBranchFromContext` for direct unit testing.
- **`apps/backend/src/modules/fees/fees.controller.ts` & `fees.service.ts`**:
  - Added `@ActiveBranch() activeBranchId: string` to `processPayment`.
  - Scoped payment transaction, receipt number (`REC/<BRANCH>/<YEAR>/<SEQ>`), and Redis KPI cache invalidation to `effectiveBranchId`.
- **`apps/backend/src/modules/admissions/admissions.controller.ts` & `admissions.service.ts`**:
  - Added `@ActiveBranch() branchId: string` to `updateStatus`, `logFollowUp`, and `convertLead`.
  - Scoped lead verification, student creation, batch assignment, and enrollment number (`ADM/<BRANCH>/<YEAR>/<SEQ>`) to `effectiveBranchId`.
- **`apps/backend/src/common/tenant/tenant.interceptor.spec.ts`**:
  - 9 unit tests covering all branch resolution, conflict rejection, UUID validation, DB validation, and role scoping branches.
- **`apps/backend/src/common/decorators/active-branch.decorator.spec.ts`**:
  - 10 unit tests covering parameter resolution, fallbacks, conflict detection, SuperAdmin enforcement, and non-superadmin isolation.
- **`apps/backend/package.json`**:
  - Updated `test` script to include `tenant.interceptor.spec.ts` and `active-branch.decorator.spec.ts`.

### Frontend Components
- **`apps/frontend/lib/query-client.ts`**:
  - Created SSR-safe `getQueryClient()` helper returning browser singleton and server per-request instance.
- **`apps/frontend/app/providers.tsx`**:
  - Updated to consume `getQueryClient()`.
- **`apps/frontend/store/auth-store.ts`**:
  - Updated `setBranchId` and `logout` to execute `queryClient.cancelQueries()` and `queryClient.clear()`.
- **`apps/frontend/lib/api/client.ts`**:
  - Attaches `x-branch-id: activeBranchId` header across all HTTP verbs for `SUPER_ADMIN`.

### Documentation Pack
- **`docs/decisions.md`**: Added Architectural Decision #17 (Explicit SuperAdmin Active-Branch Isolation, Conflict Rejection, and TanStack Query Cache Eviction).
- **`docs/docs.md`**: Added Part 5 documenting Multi-Branch Tenancy, Row-Level Security & SuperAdmin Context, and updated frontend data flow.
- **`docs/known-issues.md`**: Marked `GAP-006` as `FIXED 2026-10-15` with full verification details.

---

## 3. Test & Verification Results

1. **Backend Unit Suites**:
   - `TenantInterceptor & Multi-Branch Tenancy Context`: 9 / 9 passed.
   - `ActiveBranch Decorator & Context Resolution`: 10 / 10 passed.
   - `NotificationsGateway & WebSocket Cookie Authentication`: 11 / 11 passed.
   - `AttendanceGateway & Branch Room Authorization`: 6 / 6 passed.
   - `Socket.IO Integration Tests`: 4 / 4 passed.
   - `ReportsService Dashboard KPI Caching`: 7 / 7 passed.
   - `FeeRemindersProcessor`: 6 / 6 passed.
   - `BullMQ Queue Configuration`: 4 / 4 passed.
   - **Total Backend Tests Passed**: 57 / 57 passed (0 failures).
2. **Frontend TypeScript Check**:
   - `tsc -p tsconfig.json --noEmit`: 0 errors (clean compile).
3. **Playwright E2E Regression**:
   - `sanity.spec.ts`: Passed (1 / 1 green, 3.8s).
4. **Application Health Probes**:
   - Backend `GET /health/live`: HTTP 200 OK (`service: "nkc-backend"`).
   - Frontend `GET /login`: HTTP 200 OK.

---

## 4. Next Phase Readiness

- **Next Phase**: Phase 11.0.3 (`BUG-006` Student Lifecycle & Enrollment Management).
- **Prerequisites**: Unblocked and ready for planning (`/gsd-plan-phase 11.0.3`).
