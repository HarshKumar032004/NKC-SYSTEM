# Phase 11.0.2 Research: SuperAdmin Active-Branch Isolation & Tenancy Context

**Phase**: `11.0.2`  
**Milestone**: `v5.0 (Security, Student Lifecycle Integrity & Multi-Branch Correctness)`  
**Directives Addressed**: `GAP-006`, Requirements `BR-01` through `BR-06`  
**Research Date**: 2026-10-15  

---

## 1. Domain Context & Architectural Problem

In a multi-tenant coaching institute management system, `SUPER_ADMIN` users have network-wide permissions (`can('manage', 'all')` in CASL). However, without strict active-branch context enforcement:
1. **Accidental Cross-Tenant Leaks (`GAP-006`)**: If a SuperAdmin triggers an operation without an active branch, operations risk polluting database records with `null` or mismatched branch identifiers, or returning cross-branch aggregates in branch-scoped views.
2. **Missing `x-branch-id` Header**: Existing client interceptors only append `branchId` to query parameters (`config.params.branchId`), leaving POST/PUT/PATCH/DELETE mutations and headers devoid of tenant context.
3. **Bypassed PostgreSQL RLS**: `TenantInterceptor` currently defaults `bypassRls: user?.role === 'SUPER_ADMIN'`, disabling Row-Level Security for SuperAdmin even when operating on a single branch.
4. **Cross-Branch UI Cache Flashes**: Switching active branches in the frontend UI without immediate React Query cache eviction risks flashing stale data from the previously viewed branch before new network queries settle.

---

## 2. Technical Findings & Exploration

### A. Lifecycle of `@ActiveBranch()` vs `TenantInterceptor` in NestJS
- **Parameter Decorators Are Synchronous**: NestJS `createParamDecorator` executes synchronously during argument resolution. It cannot natively await asynchronous database queries unless backed by an explicit Pipe or executed inside an Interceptor/Guard.
- **`TenantInterceptor` as the Async Verification Gate**:
  - `TenantInterceptor` is an `@Injectable()` NestInterceptor executing *before* controller route handlers.
  - Injecting `PrismaService` into `TenantInterceptor` allows asynchronous database verification (`prisma.branch.findUnique({ where: { id: branchId } })`) and UUID syntax validation before route execution.
  - Validated branch IDs are attached to `request.activeBranchId`, where `@ActiveBranch()` can synchronously retrieve them.
  - `TenantInterceptor` establishes the `tenantAls` context:
    - If `SUPER_ADMIN` provides an active branch: `branchId: activeBranchId, bypassRls: false`. This triggers PostgreSQL RLS `set_config('app.current_branch_id', branchId, true)`.
    - If `SUPER_ADMIN` accesses an approved global view without a branch: `branchId: undefined, bypassRls: true`.
    - Non-superadmin: `branchId: user.branchId, bypassRls: false`. Any attempt to pass an `x-branch-id` differing from `user.branchId` throws `ForbiddenException`.

### B. Header Source Precedence
When extracting requested branch IDs from incoming HTTP requests, standard priority must be:
1. `request.headers['x-branch-id']`
2. `request.query.branchId`
3. `request.body.branchId`
4. `request.params.branchId`

All values must be sanitized (`trim()`) and validated against UUID v4 regex:
`/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i`.

### C. Mutations vs Approved Read-Only Global Views
- **Mutations (POST / PUT / PATCH / DELETE)** on branch-scoped resources (students, timetable sessions, batches, rooms, exams, attendance, fee structures, maintenance expenses, staff users) must strictly require an active branch for `SUPER_ADMIN`.
- **Approved Read-Only Global Views**:
  - `GET /branches` (listing branches to switch between them or administer branches)
  - `POST /branches`, `PATCH /branches/:id`, `DELETE /branches/:id` (global branch management)
  - `GET /students` with `{ requiredForSuperAdmin: false }` (network-wide student directory)
  - `GET /operations/batches` with `{ requiredForSuperAdmin: false }`
  - `/health/*` and `/auth/*`

### D. Frontend TanStack React Query Cache Isolation
- In `apps/frontend/store/auth-store.ts`, `setBranchId` updates `activeBranchId`.
- Centralizing `QueryClient` via `apps/frontend/lib/query-client.ts` (`getQueryClient()`) enables `setBranchId` to invoke `getQueryClient().clear()`.
- `queryClient.clear()` aborts active in-flight queries and clears all cached query data across the entire application, eliminating cross-tenant UI flashes.
- In `apps/frontend/lib/api/client.ts`, the Axios request interceptor must set `config.headers.set('x-branch-id', activeBranchId)` across all HTTP methods for `SUPER_ADMIN`.

---

## 3. Risks & Mitigations

| Risk | Mitigation |
|---|---|
| Database lookup on every request in `TenantInterceptor` causing latency | Only execute `prisma.branch.findUnique` when `user.role === 'SUPER_ADMIN'` and a branch ID is actually provided. Non-superadmin uses `user.branchId` directly. |
| Non-superadmin attempting privilege escalation via `x-branch-id` header | Strict check: if `user.role !== 'SUPER_ADMIN'` and provided branch differs from `user.branchId`, immediately throw `ForbiddenException`. |
| QueryClient singleton mismatch in Next.js App Router | Use standard `getQueryClient()` pattern caching the instance on the client while preserving SSR safety. |
| Existing unit tests breaking due to `PrismaService` injection in `TenantInterceptor` | Support optional constructor injection `constructor(private readonly prisma?: PrismaService)` with mock-friendly interfaces. |
