> Last verified against codebase: 2026-12-08
> Update this file when: a significant architectural choice is made or changed.

# NKC IMS — Architectural Decisions

---

## 1. Why Two Storage Backends?
- **Decision:** Use Supabase Storage for student documents and Cloudflare R2 for system-generated PDFs.
- **Reason:** Supabase Storage is configured with a public bucket and called directly from the frontend (`lib/supabase.ts`) to offload file upload bandwidth from the NestJS server. Cloudflare R2 is used purely server-side for private, system-generated PDFs (receipts, report cards) using the AWS S3 SDK, generating short-lived presigned URLs for secure access.

## 2. Why JTI-based Refresh Token Rotation?
- **Decision:** Refresh tokens use a JWT ID (`jti`) stored in Redis and are invalidated on every use.
- **Reason:** Prevents replay attacks and handles token theft. When a refresh token is used, it is deleted from Redis and a new pair is issued. A stateless approach would not allow revoking specific sessions.

## 3. Why Integer Paise/Cents for Money?
- **Decision:** All monetary values are `Int` in Prisma representing paise/cents.
- **Reason:** Prevents floating-point math errors (e.g., `0.1 + 0.2 = 0.30000000000000004`) which are unacceptable in financial systems. The display logic divides by 100 on the frontend.

## 4. Why PgBouncer in Transaction Mode?
- **Decision:** Postgres connections run through PgBouncer on port 6432 in transaction mode instead of direct connections.
- **Reason:** NestJS/Prisma applications create many short-lived connections, especially in serverless or scaled environments. PgBouncer pools these efficiently. However, transaction mode breaks prepared statements with Prisma unless `pgBouncer=true` is in the connection string, and it breaks schema migrations entirely (which is why `DIRECT_URL` exists for `prisma migrate`).

## 5. Why CASL over Simple RBAC?
- **Decision:** Authorization uses `@casl/ability` dynamically checking `branchId`.
- **Reason:** Simple RBAC ("Is Admin?") cannot express multi-tenant rules ("Is Admin of Branch A"). CASL allows defining attribute-based access control (ABAC) policies dynamically generated per-request based on the user's `branchId`.

## 6. Why Serializable Isolation Level for Payments?
- **Decision:** `POST /fees/.../pay` uses `Prisma.TransactionIsolationLevel.Serializable`.
- **Reason:** Prevents concurrent double-spending or race conditions when two requests try to pay the same installment simultaneously. Serializable ensures the transactions execute sequentially, failing one if a conflict occurs (which is then retried).

## 7. Why Redis for Idempotency?
- **Decision:** Payment endpoints require an `Idempotency-Key` checked against Redis `SETNX`.
- **Reason:** Network drops can cause clients (or frontend interceptors) to retry requests. Idempotency guarantees the user isn't charged twice. Redis provides a fast, atomic lock (`PROCESSING`) and a place to cache the final response without hitting the database again.

## 8. Why Materialized Views for Reports?
- **Decision:** Dashboard KPIs read from `mv_branch_financial_summary` instead of raw tables.
- **Reason:** Aggregating thousands of rows of attendance and payment data on every dashboard load would crash the database under load. Materialized views pre-compute these aggregations, updated hourly in the background.

## 9. Why Append-Only Audit Logs?
- **Decision:** The `audit_logs` table has no `updated_at` column and no endpoints for updating/deleting records.
- **Reason:** To serve as a legally compliant, tamper-evident trail of who did what. If a log could be updated, its utility as an audit trail would be compromised.

## 10. Why HttpOnly Access Tokens over In-Memory?
- **Decision:** The `accessToken` is stored in an `HttpOnly` cookie and extracted by the backend, rather than being stored in memory (Zustand) and attached via `Authorization` header.
- **Reason:** Storing access tokens in memory requires sending them over the wire in JS payloads or keeping them accessible to JS during the session, making them vulnerable to XSS. Moving them to `HttpOnly` cookies eliminates XSS exfiltration risks while `SameSite=Lax` mitigates CSRF.

## 11. Why Explicit Prisma Selects over Interceptor DTOs?
- **Decision:** Sensitive fields (like `aadharNumber`, full `guardians` profiles) are stripped at the Prisma `select` or `map` level in backend services, rather than using NestJS Serialization Interceptors.
- **Reason:** Explicitly defining exactly which fields are sent over the wire prevents accidental data leaks on Next.js Server-to-Client boundaries (where `__NEXT_DATA__` embeds the full JSON). Doing it at the query level is faster and saves database bandwidth compared to fetching everything and stripping it later.

## 12. Why Parameterized $queryRaw with Transaction-Scoped set_config for RLS?
- **Decision:** In `PrismaService`, tenant context (`app.current_branch_id` and `app.bypass_rls`) is passed via parameterized `SELECT set_config(..., true)` using `$queryRaw` executed within the active transaction scope.
- **Reason:** `set_config` is a SELECT expression returning the configured scalar value (not an UPDATE/INSERT row count). Specifying `is_local = true` ensures the GUC parameter is scoped strictly to the current transaction, preventing configuration leakage across pooled PgBouncer connections. Using `$queryRaw` template literals ensures parameterized inputs and closes SQL injection surfaces without altering existing CASL branch isolation or multi-tenancy policies.

## 13. Why Dual-Path Native NestJS Health Probes and Canonical Correlation IDs?
- **Decision:** Health routes (`/health`, `/health/live`, `/health/ready`) are registered natively using `@Controller(['health', 'api/v1/health'])` and excluded from `setGlobalPrefix`. Incoming `x-request-id` headers are validated against `/^[a-zA-Z0-9\-_.:]{1,128}$/` via Fastify `genReqId` (with `requestIdHeader: false`), and `request.id` serves as the single canonical correlation ID across response headers, ALS tenant context, exception payloads, and structured logs.
- **Reason:** Mutating `req.raw.url` in Fastify hooks introduces subtle framework lifecycle side effects. Native multi-prefix routing ensures both Kubernetes container orchestrators (hitting root `/health/*`) and API clients (hitting `/api/v1/health/*`) resolve without HTTP redirects. Enforcing strict character and length validation on incoming `x-request-id` prevents log injection while preserving distributed tracing. The readiness check isolates Postgres and Redis pings with 2000ms timeouts and no-op rejection listeners, preventing unhandled promise rejections and thread blocking during downstream latency spikes.

## 14. Why Standardized BullMQ Job Options and Branch-Scoped Dashboard KPI Caching?
- **Decision:** All BullMQ queues (`attendance-alerts`, `fee-reminders`, `report-generation`, `data-export`) enforce `attempts: 3`, exponential backoff (`delay: 1000`), completed pruning (`count: 1000, age: 86400`), and 7-day failed-job retention (`removeOnFail: { count: 5000, age: 604800 }`), with `maxRetriesPerRequest: null` on all Redis connection branches. Dashboard KPIs in `ReportsService` are cached in Redis for 60 seconds (`EX 60`) scoped by `dashboard:kpis:${branchId}`, with transaction-safe event-driven invalidation and safe multi-page cursor scanning (`redis.scan`) on cron materialized view refresh.
- **Reason:** BullMQ mandates `maxRetriesPerRequest: null` to avoid crash loops on connection recovery. Retaining failed jobs for 7 days allows operational triage without unbounded memory consumption. Notification processors verify delivery before setting `DELIVERED`, update records on retry to prevent row explosion, and avoid duplicate external dispatches if a recipient was already delivered on a previous attempt. Branch-scoped 60s caching resolves `GAP-001` (11 parallel queries per dashboard view) while keeping dashboard metrics fresh and aligned with the frontend 60s revalidation window; emitting invalidation events *after* transactions commit prevents race conditions where stale data could be cached before commits settle.

## 15. Why Node 20 LTS Containers, Hardened Production CSP, and Direct-Port Disaster Recovery Scripts?
- **Decision:** Upgrade backend and frontend Dockerfiles to `node:20-alpine`, align exposed API port to `EXPOSE 3001` (matching `PORT=3001`), restrict production CSP `connect-src` to `'self' https://* wss://*` (stripping dev-only localhost/127.0.0.1 origins in `NODE_ENV=production`), and implement automated disaster recovery scripts (`scripts/backup-db.sh`, `scripts/restore-db.sh`) targeting direct PostgreSQL connections (port 5432) with credential masking, materialized view pre-cleaning, and Redis cursor invalidation.
- **Reason:** Node 20 LTS provides long-term active stability, security patches, and full compatibility with pnpm workspaces, Fastify, Next.js 15 standalone builds, and Prisma. Correcting the exposed container port eliminates port mapping mismatches in container orchestrators. Enforcing environment-differentiated CSP prevents localhost connection exposure in production without breaking development HMR or automated E2E tests. Targeting direct PostgreSQL connections bypasses PgBouncer transaction pooling limitations for utility scripts, pre-cleaning dependent materialized views prevents table drop cascade errors during restore, and credential masking prevents sensitive secrets from leaking into execution logs.

## 16. Why Socket.IO Namespace Middleware Authentication with HttpOnly Cookies?
- **Decision:** Authenticate WebSocket connections across all namespaces (`/notifications`, `/attendance`) exclusively using the Fastify HttpOnly `accessToken` cookie parsed via namespace middleware (`server.use(createWsAuthMiddleware(...))`), rejecting unauthenticated handshakes with Socket.IO close code `4001` before connection acceptance. Non-cookie handshake fallbacks (`handshake.auth.token` or `Authorization` header) are strictly rejected.
- **Reason:** In single-page applications, storing access tokens in memory or JavaScript variables exposes them to exfiltration via Cross-Site Scripting (XSS). HttpOnly cookies guarantee that JavaScript running in the browser cannot read or exfiltrate credentials. Socket.IO v4.8+ establishes that namespace middleware calling `next(err)` with attached `{ code: 4001, reason: '...' }` transmits a `CONNECT_ERROR` packet (`type: 44`) before handshake acceptance, triggering client-side `socket.on('connect_error')` and avoiding race conditions or transport mismatches inherent to calling `client.conn.close()`. Validating token signature, expiry, and typed claims (`sub`, `email`, `role`, `branchId`) prevents forged or unverified payloads from establishing persistent socket sessions.

## 17. Why Explicit SuperAdmin Active-Branch Scoping, `bypassRls: true` Execution, Conflict Rejection, and TanStack Query Cache Eviction?
- **Decision:** Require `SUPER_ADMIN` users to explicitly provide a single, validated active branch for all branch-scoped mutations and queries. `TenantInterceptor` gathers branch candidates across `x-branch-id` headers, query parameters, body payloads, and route params; rejects conflicting branch identifiers with `400 Bad Request`; validates UUID syntax and database existence; rejects non-superadmin cross-branch access with `403 Forbidden`; establishes `tenantAls` with `{ branchId: activeBranchId, bypassRls: true }` for `SUPER_ADMIN` (preserving UI/service `activeBranchId` scoping while guaranteeing unrestricted database CRUD across all tables and cross-branch relations); and locks non-`SUPER_ADMIN` roles strictly to `{ branchId: user.branchId, bypassRls: false }`. `PrismaService.$extends` sets both `app.current_branch_id` and `app.bypass_rls` atomically per transaction (`Map<string, Promise<void>>`). Global branchless mode is permitted exclusively on routes annotated with `@AllowGlobalBranchAccess()`. On the frontend, `useAuthStore.setBranchId` invokes `queryClient.cancelQueries()` and `queryClient.clear()` to abort in-flight requests and clear cached data, while `apiClient` attaches `x-branch-id` on all HTTP methods for SuperAdmin.
- **Reason:** In multi-tenant systems where SuperAdmins hold universal permissions (`can('manage', 'all')`), relying on silent parameter precedence or defaulting to global mode when a branch identifier is omitted causes cross-tenant data leaks (`GAP-006`), database pollution with null branch foreign keys, and UI cache flashes when switching branches. Validating single authoritative branch context before route execution prevents conflicting parameters from executing under unintended tenant scopes. Canceling in-flight queries and clearing client-side query cache guarantees that delayed responses from previously selected branches never render in the UI of the newly active branch.

## 18. Why Student Lifecycle Integrity, Composite Upserts & Decoupled Queue Cancellation?
- **Decision:**
  1. Student batch transfers (`POST /students/:id/transfer-batch`) validate that the target batch belongs to the student's active branch, reject inactive or previously completed batches, mark the old enrollment as `TRANSFERRED`, and re-activate or create the target enrollment under the PostgreSQL `@@unique([studentId, batchId])` constraint while preserving the original `enrolledAt` timestamp.
  2. Student status transitions (`PATCH /students/:id/status`) validate permissible transitions (`ENROLLED`, `SUSPENDED`, `ALUMNI`, `WITHDRAWN`), cascade active enrollments non-destructively (`WITHDRAWN` -> `DROPPED`, `ALUMNI` -> `COMPLETED`, `SUSPENDED` -> untouched), safely support re-admission to `ENROLLED` without silently reactivating historical enrollments, and preserve all historical invoices, installments, and payment transactions immutably.
  3. Fee reminder queue cleanup on student suspension/withdrawal is decoupled from PostgreSQL transactions in a standalone `try/catch` block (queue scan/removal failures log warnings and cannot abort the committed database status transition), while the fee reminder worker performs a just-in-time check on the student's current status and soft-delete state immediately prior to external notification dispatch.
  4. Guardian updates in `PATCH /students/:id` validate that supplied guardian IDs belong to the target student (rejecting foreign IDs with `400 Bad Request`), enforce a single primary guardian invariant, update existing records in-place to preserve database UUIDs, create new guardians without client-supplied IDs, and atomically remove omitted guardians within a single transaction.
- **Reason:**
  Overwriting or deleting historical enrollments corrupts academic progression audits and violates the database `@@unique([studentId, batchId])` constraint if a student returns to a previous batch. Financial immutability is legally mandated: suspending or withdrawing a student must never delete or mutate fee invoices, installments, or ledger payments. Coupling asynchronous BullMQ/Redis queue operations directly inside ACID PostgreSQL transactions creates distributed failure modes where transient Redis latency or connection blips roll back critical student database state changes. Just-in-time status verification at the worker level closes the distributed race window between database status changes and queued reminder dispatches. Preserving guardian UUIDs prevents breaking foreign key references in communication and emergency contact subsystems.

## 19. Why Browser Session Cookies with Multi-Tab Sync, Async-Awaited ALS Tenant Boundaries, Structured `fieldErrors`, Strict Staff RBAC, and `<NumericInput />`?
- **Decision:**
  1. **Browser-session authentication cookies & multi-tab guard:** Auth cookies (`accessToken`, `refreshToken`, `activeBranchId`) omit persistent `maxAge`/`expires` attributes so browsers clear them upon full browser shutdown, paired with `lib/session-guard.ts` (`sessionStorage` per-tab ID, `localStorage` heartbeats, and `BroadcastChannel('nkc_session_sync')` PING/PONG) so same-tab refreshes and duplicate tabs remain signed in while reopening after closing all tabs triggers a clean `POST /auth/logout`.
  2. **Async-awaited `tenantAls.run` + Branch-creation transaction scoping:** Every `tenantAls.run(...)` callback executing Prisma queries uses `async () => await ...`, and `BranchesService.create` wraps branch creation + `'2026-27'` `AcademicSession` creation inside global bypass ALS context while applying `SET LOCAL app.current_branch_id = <newBranchId>` inside the transaction.
  3. **Strict staff RBAC & `STUDENT` exclusion:** `User` adds staff profile columns (`name`, `phone`, `designation`), `STUDENT` is excluded from portal login, refresh, `/users/roles`, and staff UI, `SUPER_ADMIN` cross-branch staff assignment uses `@AllowTargetBranchOverride()`, and `lib/rbac.ts` mirrors backend CASL rules across middleware, sidebar nav, `⌘K` palette, and client route guards.
  4. **Human-readable `fieldErrors` contract:** `AllExceptionsFilter`, `ValidationPipe`, `ZodValidationPipe`, and frontend `getApiErrorMessage()` standardize `{ statusCode, error, message, fieldErrors? }` across Prisma (`P2002`, `P2003`, `P2025`) and PostgreSQL RLS (`42501`) failures.
  5. **Universal `<NumericInput />` primitive:** Replaced all `<Input type="number">` controls with `components/ui/numeric-input.tsx` (`type="text"`, `inputMode="decimal" | "numeric"`).
- **Reason:**
  1. Persistent `maxAge` cookies keep staff logged in across closed browser windows on shared reception/admin desktops; `sessionStorage` alone survives `F5` refreshes, and `BroadcastChannel` + heartbeats distinguish new sibling tabs from reopening after full close.
  2. Prisma model queries return lazy `PrismaPromise` thenables; returning a `PrismaPromise` synchronously from `tenantAls.run` exits the `AsyncLocalStorage` context before `.then()` executes, causing silent `undefined` ALS stores (`ctx === undefined`) under real PostgreSQL `nkc_app` RLS. Using `async () => await ...` guarantees `.then()` runs inside the ALS boundary.
## 20. Why Unified Integer-Paise Fee Plans, Atomic Inventory-to-Fee Billing & R2-Photo PDFKit ID Cards?
- **Decision:**
  1. Extended existing `FeeStructure` and `FeeInstallment` tables (keeping all amounts in integer paise) with Tuition/Hostel/Mess/Other breakdown, percentage-only discounts, installment splitting (`1..12` tranches with final-tranche remainder absorption), dynamic `OVERDUE` evaluation, and partial/full payment collection (`0 < amount <= remainingDue`).
  2. Added `InventoryIssuance` (`inventory_issuances`) with strict PostgreSQL `tenant_isolation` RLS and `nkc_app` grants; `InventoryService.issueInventory` atomically decrements stock (`stockQuantity: { gte: quantity }`), logs `StockTransaction` + `InventoryIssuance`, and — when `isPaid` — uses an advisory-locked `'Inventory & Materials'` `FeeStructure` to insert a linked `INVENTORY_ITEM` `FeeInstallment` in the same database transaction.
  3. Upgraded `IdCardService` with `@Optional()` `STORAGE_CLIENT` injection to embed JPEG/PNG student portraits fetched from R2 (`GetObjectCommand`) with initials monogram fallback, branch contact headers, `qrcode` PNG verification badges, and multi-filter bulk `2×2` A4 PDF generation (`sessionId`, `courseId`, `batchId`, `studentIds`).
- **Reason:** Keeping fees on `FeeInstallment` avoids fragmenting receipts, payment idempotency, and BullMQ reminders across legacy `fee_invoices`, while atomic inventory-to-fee transactions prevent stock leaks or unbilled paid material issues, and `@Optional()` S3 injection preserves fast standalone unit testing without disabling R2 portrait embedding at runtime.

## 21. Why Unified Employees Synced with TeacherProfile & Payroll, Expense Payment State Machines, Institute Branding Defaults, and Secret-Sanitizing Multi-Branch Audit Logs?
- **Decision:**
  1. Introduced `employees` (`Employee`) and `employee_documents` (`EmployeeDocument`) under `ENABLE/FORCE ROW LEVEL SECURITY` covering all 17 `EmployeeCategory` roles (`TEACHER`/`LAB_ASSISTANT` -> `TEACHING`; 15 campus/office support categories -> `NON_TEACHING`), with transactional two-way synchronization between `TEACHER` `Employee` rows and `TeacherProfile`, plus unified monthly `PayrollRecord` generation (`teacherId` + `employeeId` FKs).
  2. Extended `MaintenanceExpense` with `UNPAID`/`PARTIAL`/`PAID` billing states, `paidAmount` (paise), vendor/invoice metadata, `workStatus`, and event-driven `'dashboard.kpis.invalidate'` sync into `ReportsService.getDashboardKpis` (`realtime.financialSnapshot` + 6-month inflow/outflow trend).
  3. Added per-branch `InstituteSettings` (`institute_settings` with RLS, restricted to `SUPER_ADMIN` / scoped `BRANCH_ADMIN`) reused as PDF branding defaults across `IdCardService`, `FeesService` receipts, and `ExamsService` report cards.
  4. Added branch-scoped `AuditLog` filtering & CSV export (`/audit-logs`, `/audit-logs/export` using `?targetBranchId=` alongside `@AllowGlobalBranchAccess()` to avoid `TenantInterceptor` header conflict), plus global `ActivityAuditInterceptor` with recursive secret masking (`audit.sanitizer.ts`).
- **Reason:** Unifying teaching and support staff on `Employee` preserves existing `TeacherProfile` FKs (`TimetableSession`, `TeacherSubject`, `Exam`) without duplication while bringing guards, cooks, drivers, and office staff into R2 onboarding and monthly payroll runs; `BRANCH_ADMIN` audit isolation via both service assertions and PostgreSQL RLS prevents cross-branch log leakage while allowing `SUPER_ADMIN` global compliance oversight.


