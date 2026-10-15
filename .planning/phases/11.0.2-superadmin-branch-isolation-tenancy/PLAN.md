# Phase 11.0.2 Execution Plan: SuperAdmin Active-Branch Isolation & Tenancy Context (REVISED)

**Phase**: `11.0.2`  
**Milestone**: `v5.0 (Security, Student Lifecycle Integrity & Multi-Branch Correctness)`  
**Directives Addressed**: `GAP-006`  
**Requirements Addressed**: `BR-01`, `BR-02`, `BR-03`, `BR-04`, `BR-05`, `BR-06`  
**Dependencies**: `11.0.1`  

---

## 1. Architectural Invariants & Security Boundaries

### A. RLS Bypass & Global-Mode Authorization (`BR-01`, `BR-02`)
- **No Inferred Global Access**: The backend will **NEVER** infer global mode or set `bypassRls: true` simply because a `SUPER_ADMIN` omitted an active branch.
- **Explicit Global Authorization**: Only routes explicitly annotated with `@AllowGlobalBranchAccess()` (backed by NestJS `Reflector` metadata `allow_global_branch_access: true`) or belonging to an explicit route allowlist are permitted to run in global mode without an active branch.
- **Approved Global Routes**:
  1. `BranchesController` (`GET /branches`, `POST /branches`, `GET /branches/:id`, `PATCH /branches/:id`, `DELETE /branches/:id`) — global branch network administration.
  2. `OperationsController.getBatches` (`GET /operations/batches`) — read-only batch directory when querying across branches.
  3. `StudentsController.findAll` (`GET /students`) — read-only network-wide student directory for SuperAdmin.
  4. Global unauthenticated / session routes (`/health/*`, `/auth/*`).
- **Strict Rejection on Branch-Scoped Routes**: Any request by `SUPER_ADMIN` on a branch-scoped route (all mutations and branch-scoped queries) that lacks an active branch is immediately rejected with `400 Bad Request` (`"SUPER_ADMIN must explicitly provide an active branch for this operation via x-branch-id header or request context"`).
- **Untrusted Parameter Hardening**: Untrusted request headers, query parameters, or body payloads can never trigger or enable `bypassRls`.

### B. Single Authoritative Branch Context & Conflict Rejection (`BR-03`, `BR-04`)
- **Source Inspection**: The system inspects `request.headers['x-branch-id']`, `request.query.branchId`, `request.body.branchId`, and `request.params.branchId`.
- **Zero Silent Precedence / Conflict Rejection**: If multiple sources provide branch identifiers, they are trimmed and compared. If there are conflicting (non-matching) branch IDs, the request is immediately rejected with `400 Bad Request` (`"Conflicting branch identifiers supplied in request"`).
- **Format & Database Validation**:
  - The single resolved branch ID must match UUID v4 regex: `/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i`. Invalid formats throw `400 Bad Request`.
  - For `SUPER_ADMIN`, `TenantInterceptor` queries `prisma.branch.findUnique({ where: { id: branchId }, select: { id: true } })`. If the branch does not exist, it throws `400 Bad Request` (`"Active branch does not exist"`).
- **Non-SuperAdmin Branch Isolation (`BR-04`)**: If a non-superadmin provides an `x-branch-id` or branch parameter differing from their assigned `user.branchId`, the request is immediately rejected with `403 Forbidden` (`"You cannot access data outside your assigned branch"`). Untrusted branch inputs are never forwarded to the query layer.

### C. Tenant ALS Context & Transaction-Scoped RLS (`BR-05`)
- When `SUPER_ADMIN` provides a validated active branch:
  `tenantAls.run({ branchId: activeBranchId, bypassRls: false, requestId }, ...)`
  `PrismaService` executes `SELECT set_config('app.current_branch_id', activeBranchId, true)` within transactions, enforcing PostgreSQL Row-Level Security.
- When `SUPER_ADMIN` accesses an approved global route without a branch:
  `tenantAls.run({ branchId: undefined, bypassRls: true, requestId }, ...)`
  `PrismaService` executes `SELECT set_config('app.bypass_rls', 'true', true)`.
- For non-superadmin staff:
  `tenantAls.run({ branchId: user.branchId, bypassRls: false, requestId }, ...)`.

### D. Frontend TanStack Query Cache Isolation (`BR-06`)
- **SSR-Safe Singleton**: `apps/frontend/lib/query-client.ts` exports `getQueryClient()`. On the server it creates a fresh `QueryClient` per request; in the browser it preserves a single persistent instance that is shared directly with `QueryClientProvider`.
- **In-Flight Cancellation & Cache Eviction**: `useAuthStore.setBranchId(branchId)` invokes `queryClient.cancelQueries()` (aborting in-flight requests so late responses from the previous branch are dropped) followed by `queryClient.clear()` (evicting all cached queries across the application).
- **Header Injection**: `apps/frontend/lib/api/client.ts` sets `config.headers.set('x-branch-id', activeBranchId)` across all HTTP methods (GET, POST, PUT, PATCH, DELETE) exclusively when the user is `SUPER_ADMIN` and an `activeBranchId` is present in the store. Non-superadmin requests never attach `x-branch-id`.

### E. Domain Mutation Safety (Fees & Admissions)
- **Payment Processing (`POST /fees/.../pay`)**:
  - `FeesController.processPayment` injects `@ActiveBranch() activeBranchId: string` and passes it to `FeesService.processPayment`.
  - Installment lookup queries `student: { branchId: activeBranchId }`. If the student/installment belongs to another branch, it returns 404.
  - Payment transaction, receipt number (`REC/<BRANCH>/<YEAR>/<SEQ>`), and audit log are explicitly scoped to `activeBranchId`, preventing undefined/null branch failures for SuperAdmin.
- **Lead Conversion (`POST /admissions/leads/:id/convert`)**:
  - `AdmissionsController.convertLead` injects `@ActiveBranch() activeBranchId: string` and passes it to `AdmissionsService.convertLeadToStudent`.
  - Lead verification enforces `where: { id: leadId, branchId: activeBranchId }`.
  - Student creation, enrollment number (`NKC-<BRANCH>-<YEAR>-<SEQ>`), and audit log are explicitly scoped to `activeBranchId`. Leads cannot be converted into another branch.
- **Lead Status & Follow-Ups (`PATCH /admissions/leads/:id/status`, `POST /admissions/leads/:id/follow-up`)**:
  - Validates lead belongs to `activeBranchId`.

---

## 2. Affected Files

| File | Change Type | Description |
|---|---|---|
| `apps/backend/src/common/decorators/allow-global-branch-access.decorator.ts` | **NEW** | Custom route metadata decorator (`@AllowGlobalBranchAccess()`) authorizing global mode for SuperAdmin. |
| `apps/backend/src/common/tenant/tenant.interceptor.ts` | **MODIFIED** | Injects `PrismaService` and `Reflector`. Validates single branch context, detects conflicts, validates UUID and DB existence, enforces global-mode allowlist, rejects non-superadmin spoofing, and binds `tenantAls`. |
| `apps/backend/src/main.ts` | **MODIFIED** | Instantiates `new TenantInterceptor(app.get(PrismaService), app.get(Reflector))` without duplicate registration. |
| `apps/backend/src/common/decorators/active-branch.decorator.ts` | **MODIFIED** | Reads the authoritative `request.activeBranchId` set by `TenantInterceptor`, enforcing required context for mutations. |
| `apps/backend/src/modules/branches/branches.controller.ts` | **MODIFIED** | Applies `@AllowGlobalBranchAccess()` across global branch administration routes. |
| `apps/backend/src/modules/operations/operations.controller.ts` | **MODIFIED** | Applies `@AllowGlobalBranchAccess()` to `getBatches` cross-branch read route. |
| `apps/backend/src/modules/students/students.controller.ts` | **MODIFIED** | Applies `@AllowGlobalBranchAccess()` to `findAll` cross-branch student directory route. |
| `apps/backend/src/modules/fees/fees.controller.ts` | **MODIFIED** | Adds `@ActiveBranch() activeBranchId: string` to `processPayment`. |
| `apps/backend/src/modules/fees/fees.service.ts` | **MODIFIED** | Uses validated `activeBranchId` for installment verification, payment record, receipt number generation, and audit logging. |
| `apps/backend/src/modules/admissions/admissions.controller.ts` | **MODIFIED** | Adds `@ActiveBranch() activeBranchId: string` to `convertLead`, `updateStatus`, and `logFollowUp`. |
| `apps/backend/src/modules/admissions/admissions.service.ts` | **MODIFIED** | Scopes lead verification, student creation, enrollment numbers, and follow-ups to validated `activeBranchId`. |
| `apps/frontend/lib/query-client.ts` | **NEW** | SSR-safe singleton accessor `getQueryClient()` returning browser singleton and server per-request instance. |
| `apps/frontend/app/providers.tsx` | **MODIFIED** | Consumes `getQueryClient()`. |
| `apps/frontend/store/auth-store.ts` | **MODIFIED** | In `setBranchId`, calls `queryClient.cancelQueries()` and `queryClient.clear()` to eliminate cross-tenant data flashes. |
| `apps/frontend/lib/api/client.ts` | **MODIFIED** | Request interceptor attaches `x-branch-id` across all HTTP verbs for `SUPER_ADMIN` when `activeBranchId` is present. |
| `apps/backend/src/common/decorators/active-branch.decorator.spec.ts` | **NEW** | Unit tests for decorator source resolution, required active branch enforcement, and non-superadmin protection. |
| `apps/backend/src/common/tenant/tenant.interceptor.spec.ts` | **NEW** | Unit tests for conflict rejection, UUID syntax check, DB existence check, global-mode authorization, non-superadmin spoofing rejection, and `tenantAls` RLS context propagation. |
| `docs/docs.md` | **MODIFIED** | Documents the SuperAdmin active branch architecture, `x-branch-id` header contract, and global route allowlist. |
| `docs/decisions.md` | **MODIFIED** | Documents Architectural Decision #17: Explicit SuperAdmin Active-Branch Isolation and TanStack Query Cache Eviction. |

---

## 3. Detailed Implementation Steps

### Step 1: Route Metadata Decorator for Global Branch Access
**File**: `apps/backend/src/common/decorators/allow-global-branch-access.decorator.ts`

```ts
import { SetMetadata } from '@nestjs/common';

export const ALLOW_GLOBAL_BRANCH_ACCESS_KEY = 'allow_global_branch_access';
export const AllowGlobalBranchAccess = () => SetMetadata(ALLOW_GLOBAL_BRANCH_ACCESS_KEY, true);
```

Decorate approved global routes:
1. `BranchesController`: Class-level `@AllowGlobalBranchAccess()`.
2. `OperationsController.getBatches`: Method-level `@AllowGlobalBranchAccess()`.
3. `StudentsController.findAll`: Method-level `@AllowGlobalBranchAccess()`.

---

### Step 2: Refactor `TenantInterceptor` for Single Authoritative Context
**File**: `apps/backend/src/common/tenant/tenant.interceptor.ts`

1. **Constructor Dependency Injection**:
   ```ts
   @Injectable()
   export class TenantInterceptor implements NestInterceptor {
     constructor(
       private readonly prisma?: PrismaService,
       private readonly reflector?: Reflector,
     ) {}
   ```
2. **Conflict Detection & Candidate Gathering**:
   - Collect candidate branch IDs from:
     - `headerBranchId = request.headers['x-branch-id']`
     - `queryBranchId = request.query?.branchId`
     - `bodyBranchId = request.body?.branchId`
     - `paramBranchId = request.params?.branchId`
   - Filter candidates for defined, non-empty string values and trim whitespace.
   - If candidates have distinct values (`new Set(candidates).size > 1`):
     Throw `BadRequestException('Conflicting branch identifiers supplied in request (header, query, body, or params)')`.
   - If `candidates.length > 0`: `requestedBranchId = candidates[0]`.
3. **Format & Database Validation**:
   - If `requestedBranchId`:
     - Validate against UUID regex `/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i`.
     - If invalid: throw `BadRequestException('Invalid branch ID format: must be a valid UUID')`.
4. **Role Evaluation & ALS Binding**:
   - **Case A: `user.role === 'SUPER_ADMIN'`**:
     - If `requestedBranchId`:
       - If `this.prisma`: query `await this.prisma.branch.findUnique({ where: { id: requestedBranchId }, select: { id: true } })`.
       - If branch does not exist: throw `BadRequestException('Active branch does not exist')`.
       - Assign `request.activeBranchId = requestedBranchId`.
       - Bind `tenantAls.run({ branchId: requestedBranchId, bypassRls: false, requestId }, () => next.handle())`.
     - If no `requestedBranchId`:
       - Check route metadata:
         `const isGlobalAllowed = this.reflector?.getAllAndOverride<boolean>(ALLOW_GLOBAL_BRANCH_ACCESS_KEY, [context.getHandler(), context.getClass()]) === true;`
       - If `isGlobalAllowed`:
         Assign `request.activeBranchId = undefined`.
         Bind `tenantAls.run({ branchId: undefined, bypassRls: true, requestId }, () => next.handle())`.
       - Else:
         Throw `BadRequestException('SUPER_ADMIN must explicitly provide an active branch for this operation via x-branch-id header or request context')`.
   - **Case B: `user.role !== 'SUPER_ADMIN'`**:
     - If `requestedBranchId && requestedBranchId !== user.branchId`:
       Throw `ForbiddenException('You cannot access data outside your assigned branch')`.
     - Assign `request.activeBranchId = user.branchId`.
     - Bind `tenantAls.run({ branchId: user.branchId, bypassRls: false, requestId }, () => next.handle())`.

---

### Step 3: Global Interceptor Registration in `main.ts`
**File**: `apps/backend/src/main.ts`

- In `bootstrap()`:
  ```ts
  const prisma = app.get(PrismaService);
  const reflector = app.get(Reflector);
  app.useGlobalInterceptors(
    new TenantInterceptor(prisma, reflector),
    new SanitizeUserInterceptor()
  );
  ```

---

### Step 4: Refactor `@ActiveBranch()` Parameter Decorator
**File**: `apps/backend/src/common/decorators/active-branch.decorator.ts`

1. Read `request.activeBranchId`.
2. If `user.role === 'SUPER_ADMIN'`:
   - If `!request.activeBranchId && data?.requiredForSuperAdmin !== false`:
     Throw `BadRequestException('SUPER_ADMIN must explicitly provide an active branch via x-branch-id header or request context')`.
   - Return `request.activeBranchId`.
3. If `user.role !== 'SUPER_ADMIN'`:
   - Return `user.branchId`.

---

### Step 5: Domain Mutation Hardening (Fees & Admissions)
**Files**:
- `apps/backend/src/modules/fees/fees.controller.ts` & `fees.service.ts`
- `apps/backend/src/modules/admissions/admissions.controller.ts` & `admissions.service.ts`

1. **Fees Controller & Service**:
   - `FeesController.processPayment`: Add `@ActiveBranch() activeBranchId: string` parameter and forward to `feesService.processPayment(...)`.
   - `FeesService.processPayment`:
     - Update signature to accept `activeBranchId: string`.
     - Installment verification:
       ```ts
       const installment = await tx.feeInstallment.findFirst({
         where: { id: installmentId, studentId, student: { branchId: activeBranchId, deletedAt: null } }
       });
       if (!installment) throw new NotFoundException('Fee Installment not found');
       ```
     - Transaction creation: `branchId: activeBranchId`.
     - Receipt counter: `seq:receipt:${activeBranchId}:${currentYear}`.
     - Receipt number: `REC/${activeBranchId.substring(0, 4).toUpperCase()}/${currentYear}/${seq}`.
     - Audit log: `branchId: activeBranchId`.
2. **Admissions Controller & Service**:
   - `AdmissionsController.convertLead`: Add `@ActiveBranch() activeBranchId: string` parameter and forward to `admissionsService.convertLeadToStudent(...)`.
   - `AdmissionsController.updateStatus`: Add `@ActiveBranch() activeBranchId: string` and forward.
   - `AdmissionsController.logFollowUp`: Add `@ActiveBranch() activeBranchId: string` and forward.
   - `AdmissionsService.convertLeadToStudent`:
     - Update signature to accept `activeBranchId: string`.
     - Lead verification:
       ```ts
       const lead = await this.prisma.lead.findFirst({
         where: { id: leadId, branchId: activeBranchId }
       });
       if (!lead) throw new NotFoundException('Lead not found');
       ```
     - Student creation: `branchId: activeBranchId`.
     - Enrollment counter: `seq:student:${activeBranchId}`.
     - Enrollment number: `NKC-${activeBranchId.substring(0, 4)}-${new Date().getFullYear()}-${seqNumber}`.
     - Audit log: `branchId: activeBranchId`.
   - `AdmissionsService.updateLeadStatus` & `logFollowUp`:
     - Enforce `where: { id: leadId, branchId: activeBranchId }`.

---

### Step 6: Frontend QueryClient Centralization & Cache Isolation
**Files**:
- `apps/frontend/lib/query-client.ts`
- `apps/frontend/app/providers.tsx`
- `apps/frontend/store/auth-store.ts`
- `apps/frontend/lib/api/client.ts`

1. **Centralized QueryClient (`apps/frontend/lib/query-client.ts`)**:
   ```ts
   import { QueryClient } from '@tanstack/react-query';

   function makeQueryClient(): QueryClient {
     return new QueryClient({
       defaultOptions: {
         queries: {
           staleTime: 5 * 60 * 1000,
           retry: 1,
           refetchOnWindowFocus: false,
         },
       },
     });
   }

   let browserQueryClient: QueryClient | undefined = undefined;

   export function getQueryClient(): QueryClient {
     if (typeof window === 'undefined') {
       return makeQueryClient();
     } else {
       if (!browserQueryClient) browserQueryClient = makeQueryClient();
       return browserQueryClient;
     }
   }
   ```
2. **Providers Integration (`apps/frontend/app/providers.tsx`)**:
   ```tsx
   export function Providers({ children }: { children: ReactNode }) {
     const queryClient = getQueryClient();
     return (
       <QueryClientProvider client={queryClient}>
         {children}
         <ReactQueryDevtools initialIsOpen={false} />
       </QueryClientProvider>
     );
   }
   ```
3. **Zustand Cache Eviction (`apps/frontend/store/auth-store.ts`)**:
   ```ts
   setBranchId: (branchId: string) => {
     set({ activeBranchId: branchId });
     if (typeof window !== 'undefined') {
       const qc = getQueryClient();
       qc.cancelQueries();
       qc.clear();
     }
   },
   ```
4. **Axios Interceptor (`apps/frontend/lib/api/client.ts`)**:
   ```ts
   apiClient.interceptors.request.use((config: InternalAxiosRequestConfig) => {
     const state = useAuthStore.getState();
     const isSuperAdmin = state.user?.role === 'SUPER_ADMIN';
     const activeBranchId = state.activeBranchId;

     if (isSuperAdmin && activeBranchId) {
       config.headers.set('x-branch-id', activeBranchId);

       if (!config.params) config.params = {};
       if (!config.params.branchId && (!config.url || !config.url.includes('branchId='))) {
         config.params.branchId = activeBranchId;
       }
     }
     return config;
   });
   ```

---

### Step 7: Comprehensive Unit & Integration Test Suites

1. **`apps/backend/src/common/tenant/tenant.interceptor.spec.ts` (NEW)**:
   - Rejects conflicting branch IDs (`x-branch-id` vs `query.branchId`) with `400 Bad Request`.
   - Rejects invalid UUID syntax in branch parameter with `400 Bad Request`.
   - Rejects SuperAdmin request when branch does not exist in DB with `400 Bad Request`.
   - Attaches `request.activeBranchId` and runs `tenantAls` with `{ branchId, bypassRls: false }` for SuperAdmin with valid branch.
   - Populates `tenantAls` with `{ branchId: undefined, bypassRls: true }` for SuperAdmin on `@AllowGlobalBranchAccess()` route.
   - Rejects SuperAdmin with `400 Bad Request` on branch-scoped route without `@AllowGlobalBranchAccess()` when branch is omitted.
   - Rejects non-superadmin with mismatched `x-branch-id` with `403 Forbidden`.
   - Sets `{ branchId: user.branchId, bypassRls: false }` for non-superadmin regardless of omitted query/header.
2. **`apps/backend/src/common/decorators/active-branch.decorator.spec.ts` (NEW)**:
   - Returns `request.activeBranchId` for SuperAdmin.
   - Throws `BadRequestException` when SuperAdmin has no active branch and `requiredForSuperAdmin` is true.
   - Returns undefined when SuperAdmin has no active branch and `requiredForSuperAdmin: false`.
   - Returns `user.branchId` for non-superadmin.
   - Rejects non-superadmin attempting cross-branch access with `403 Forbidden`.
3. **`apps/backend/src/modules/fees/fees.service.spec.ts` & `admissions.service.spec.ts` Updates**:
   - Verifies `processPayment` uses `activeBranchId` for receipt generation and rejects student from another branch.
   - Verifies `convertLeadToStudent` uses `activeBranchId` for student creation, enrollment numbers, and rejects cross-branch lead conversion.
4. **`apps/frontend/lib/query-client.spec.ts` & `auth-store.spec.ts` (NEW)**:
   - Verifies `getQueryClient()` returns browser singleton and new server instance.
   - Verifies `setBranchId` triggers `cancelQueries()` and `clear()`.
   - Verifies `apiClient` attaches `x-branch-id` for SuperAdmin only.

---

### Step 8: Documentation & Decisions Updates
- Update `docs/decisions.md` with **Architectural Decision #17**: Explicit SuperAdmin Active-Branch Isolation, Conflict Rejection, and TanStack Query Cache Eviction.
- Update `docs/docs.md` with `x-branch-id` header contract, tenant context resolution, and global route rules.

---

## 4. Verification Commands & Acceptance Criteria

1. **Run All Backend Unit & Integration Tests**:
   ```bash
   pnpm --filter @nkc/backend test
   ```
   - Must pass all 38 existing tests + all new `tenant.interceptor.spec.ts`, `active-branch.decorator.spec.ts`, and updated service tests (50+ tests total, 0 failures).
2. **Run Frontend E2E Regression**:
   ```bash
   KEEP_TEST_DB=true npx playwright test apps/frontend/e2e/sanity.spec.ts --project=chromium
   ```
   - Must pass 100% green without test flakiness.
3. **Verify Dev Server Health Probes**:
   ```bash
   curl -I http://localhost:3001/health/live
   curl -I http://localhost:3000/login
   ```
   - Both return HTTP 200 OK.
