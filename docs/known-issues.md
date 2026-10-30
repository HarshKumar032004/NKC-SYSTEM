> Last verified against codebase: 2026-10-30
> Update this file when: a bug is fixed (mark it fixed + date), a new bug is found, or a stub is completed.

# NKC IMS — Known Issues & Gaps

---

## Legend

- **Severity:** `HIGH` (data integrity / security risk), `MEDIUM` (wrong behavior users can hit), `LOW` (cosmetic / minor)
- **Status:** `OPEN`, `FIXED <date>`, `DEFERRED`

---

## A. Known Bugs


### BUG-002 — Exam ranking cache never expires
- **Severity:** MEDIUM
- **Status:** FIXED 2026-09-29
- **File:** `apps/backend/src/modules/exams/exams.service.ts` (rankings method)
- **Detail:** Redis key `exam_rankings:<branchId>:<examId>` is set with no TTL. After a teacher re-enters marks via `POST /exams/:examId/marks`, the ranking endpoint continues returning stale data until the server restarts or the key is manually deleted.
- **Verification:** The marks-save handler (`saveMarks`) now explicitly deletes the Redis cache key for the updated exam's rankings.

### BUG-003 — Notice board query has no branch filter
- **Severity:** MEDIUM
- **Status:** FIXED 2026-09-26
- **File:** `apps/backend/src/modules/reports/reports.service.ts` (KPI query, query #10)
- **Detail:** The dashboard KPI queries now filter notices through `createdBy.branchId`. Non-SUPER_ADMIN report requests also ignore arbitrary query branch IDs and use the authenticated user's branch.
- **Verification:** The selected branch is passed through the dashboard/report request, while the backend preserves authenticated branch isolation.

### BUG-004 — Student document download URL uses a frontend env var from backend code
- **Severity:** MEDIUM
- **Status:** FIXED 2026-09-29
- **File:** `apps/backend/src/modules/students/students.service.ts` (download-url handler)
- **Detail:** The download URL is constructed using `process.env.NEXT_PUBLIC_SUPABASE_URL` — a frontend-only environment variable — from within the NestJS backend process. This variable is not part of the backend `.env` schema and may be `undefined` in backend containers, producing a broken URL.
- **Verification:** Refactored download URL to use S3 presigned URLs natively. Only relies on a fallback logic for legacy URLs during migration, which handles undefined cleanly.
- **Fix direction:** Add a `SUPABASE_URL` backend env var (not `NEXT_PUBLIC_`) to `env.schema.ts` and the backend `.env`.

### BUG-005 — `last_login_at` column is never populated
- **Severity:** LOW
- **Status:** FIXED 2026-10-16
- **File:** `apps/backend/src/auth/auth.service.ts` (`login` and `verifyMfa` methods)
- **Detail:** Previously, the `users.last_login_at` column was never written to. In Phase 12.0.1, `last_login_at` is atomically updated upon complete authentication: on direct password login (when MFA is not required) and on successful TOTP/backup-code MFA verification in `verifyMfa()`. Failed attempts, pending MFA states, and background token refreshes (`refreshTokens`) never update `last_login_at`.
- **Verification:** Verified by 5 comprehensive unit tests in `auth.service.spec.ts`.

### BUG-006 — Student guardian / enrollment / batch cannot be updated via PATCH
- **Severity:** MEDIUM
- **Status:** FIXED 2026-10-15
- **File:** `apps/backend/src/modules/students/students.service.ts`, `students.controller.ts`, `apps/frontend/app/(dashboard)/students/[id]/page.tsx`, `apps/frontend/app/(dashboard)/students/[id]/edit/page.tsx`
- **Detail:** Previously, the update service stripped `guardians`, `enrollments`, and `batchId` from the DTO, silently ignoring changes. In Phase 11.0.3, guardian updates are fully supported via in-place upsert preserving existing UUIDs and enforcing a single primary guardian; batch transfers are handled via dedicated `POST /students/:id/transfer-batch` with cross-branch defense, `@@unique([studentId, batchId])` safe reactivation, and `enrolledAt` timestamp preservation; and student lifecycle transitions are handled via `PATCH /students/:id/status` with non-destructive enrollment cascades and safe re-admission.
- **Verification:** Verified by 21 unit tests in `students.service.spec.ts`, Playwright E2E test `student-lifecycle.spec.ts` (guardian UUID preservation and update), and frontend TypeScript check.

### BUG-007 — `reset_token_hash` / `reset_token_expires` columns are unused
- **Severity:** LOW
- **Status:** OPEN
- **File:** `apps/backend/prisma/schema.prisma`, `apps/backend/src/auth/auth.service.ts`
- **Detail:** The `users` table has `reset_token_hash` and `reset_token_expires` columns. The actual reset token is stored in Redis (`reset_token:<token>`). The DB columns are never written and should either be removed or the implementation should be switched to use them.

### BUG-008 — `COOKIE_SECRET` is configured but has no effect
- **Severity:** LOW
- **Status:** OPEN
- **File:** `apps/backend/src/main.ts`, `apps/backend/src/config/env.schema.ts`
- **Detail:** The env schema validates `COOKIE_SECRET`, but a comment in `main.ts` explains that cookie double-signing was disabled because it breaks the Next.js Edge middleware token verification. The variable is validated but never used.


### BUG-010 — Direct Client File Uploads Security Risk
- **Severity:** HIGH
- **Status:** FIXED 2026-09-29
- **File:** `apps/backend/src/modules/students/students.controller.ts`
- **Detail:** The `addDocument` endpoint blindly trusts `fileUrl` and `fileKey` from the client POST body. A user can upload malware to a random bucket and inject the URL into the database, or link to a file they don't own. 
- **Verification:** Replaced direct frontend upload to Supabase with secure backend-authorized R2 upload flow (`upload-intent` and `confirm`). File keys are now randomly generated backend UUIDs and uploads are checked via S3 `HeadObject` before DB persistence.

### BUG-011 — Timezone Dependencies in Business Logic
- **Severity:** MEDIUM
- **Status:** FIXED 2026-10-04
- **File:** `apps/backend/src/modules/attendance/attendance.service.ts`
- **Detail:** Attendance marking window relies on `new Date().toTimeString().substring(0, 5)` which uses the backend server's local timezone. If the server is in UTC and the school in IST, attendance marking completely breaks.
- **Verification:** Refactored to rigorously enforce Asia/Kolkata (IST) timezone using `Intl.DateTimeFormat` across all attendance date and time boundary checks.

### BUG-012 — Incomplete Lead Conversion Logic
- **Severity:** LOW
- **Status:** FIXED 2026-10-04
- **File:** `apps/backend/src/modules/admissions/admissions.service.ts`
- **Detail:** `convertLeadToStudent` hardcodes `dob: new Date('2000-01-01')` and `gender: 'OTHER'`, and creates a generic `Parent Placeholder`. This creates dirty database records.
- **Verification:** Replaced with a strictly validated `ConvertLeadDto`. Removed orphaned quick-convert button from the UI to push users through the correct multi-step enrollment flow. Direct status updates to CONVERTED are now explicitly blocked.

---

## B. Intentionally Incomplete Features

> These are stubs / deferred work. Do NOT treat them as bugs to fix without confirming the business decision.

### STUB-001 — MFA login UI is not built
- **Status:** FIXED 2026-10-15
- **File:** `apps/frontend/app/login/page.tsx`, `apps/frontend/app/login/mfa/page.tsx`
- **Detail:** When initial authentication returns `mfa_required: true`, the user is redirected to `/login/mfa` with a 6-digit TOTP code entry input. Submitting verifies via `POST /auth/mfa/verify` with cookies and updates Zustand auth state.
- **Verification:** Verified end-to-end via Playwright suite across all test specifications using real `otplib` generated TOTP codes.

### STUB-002 — SMS channel removed; WhatsApp is sole messaging channel
- **Status:** CANCELLED / SUPERSEDED (Product decision: SMS channel abandoned in favor of WhatsApp-only messaging)
- **File:** `apps/backend/src/modules/notifications/providers/whatsapp.provider.ts`, `apps/backend/src/modules/notifications/processors/fee-reminders.processor.ts`
- **Detail:** Per definitive product requirements, SMS messaging is permanently removed from project scope. NKC IMS standardizes exclusively on WhatsApp (`NotificationChannel.WHATSAPP`) for parent and guardian communication (both attendance absent alerts and fee payment reminders). `FeeRemindersProcessor` has been decoupled from SMS and unified under `WhatsAppProvider`.
- **Outstanding Integration Note:** The current WhatsApp implementation operates via a simulated development adapter (`WhatsAppProvider`). Real WhatsApp API integration (Meta Cloud API / WhatsApp Business API) is documented as outstanding and deferred until approved Meta Cloud API credentials and registered message templates are provided. Simulated dispatches are strictly recorded as `status: SENT` with `metadata: { deliveryStatus: SIMULATED, isSimulated: true }`, and are never falsely reported as `DELIVERED`.

### STUB-003 — Data export produces mock output
- **Status:** FIXED 2026-10-04
- **File:** `apps/backend/src/modules/reports/processors/data-export.processor.ts`, `apps/backend/src/modules/reports/reports.controller.ts` (`POST /reports/export`)
- **Detail:** A BullMQ processor is registered and consumes the queue, but it writes mock CSV rows and falls back to a localhost download URL when signing fails. The Reports UI now refuses to claim that an export succeeded.
- **Impact:** The export feature remains incomplete for production use.
- **What exists:** A registered processor, R2 upload/signing path, and in-app notification attempt.
- **Verification:** Replaced mock outputs with a scalable, cursor-paginated Prisma loop piping to `fast-csv` concurrently with AWS SDK uploads. Memory leak risks from unbound streams are handled safely.

### STUB-006 — WebSocket gateways require a client-readable JWT
- **Status:** FIXED 2026-10-15
- **File:** `apps/backend/src/modules/notifications/notifications.gateway.ts`, `apps/backend/src/modules/attendance/attendance.gateway.ts`, `apps/backend/src/common/websockets/ws-cookie-auth.util.ts`
- **Detail:** Socket.IO gateways authenticate exclusively using Fastify's HttpOnly `accessToken` cookie parsed via namespace middleware (`server.use(createWsAuthMiddleware(...))`). Unauthenticated handshakes (missing cookie, missing token, expired token, malformed claims) are rejected before connection acceptance with error data `{ code: 4001, reason: '...' }`. Non-cookie fallbacks (`handshake.auth.token` or `Authorization` header) are strictly rejected.
- **Verification:** Verified via unit tests (`notifications.gateway.spec.ts`, `attendance.gateway.spec.ts`) and live integration tests using real `socket.io-client` (`ws-gateway.integration.spec.ts`), testing `connect_error` rejection with code `4001`, absence of fallback, expired token rejection, user room isolation (`user_${sub}`), and branch-scoped attendance room authorization (`branch_${branchId}`).


### STUB-004 — Privacy module is present but unread/unexplored
- **Status:** FIXED 2026-10-16
- **File:** `apps/backend/src/modules/privacy/privacy.controller.ts`, `apps/backend/src/modules/privacy/privacy.service.ts`
- **Detail:** The privacy module implements DPDP data portability (`GET /privacy/export/:studentId`) and scheduled retention cleanup. In Phase 12.0.1, `exportPii` was fully secured with `JwtAuthGuard`, `PoliciesGuard` requiring `can(Action.Read, 'Student')`, and `ParseUUIDPipe`. The underlying query was refactored to `student.findFirst` scoped by `{ id, branchId, deletedAt: null }` and throws `NotFoundException` (404) for missing, cross-branch, or soft-deleted records.
- **Verification:** Verified by unit tests in `privacy.controller.spec.ts` (7 tests) and `privacy.service.spec.ts` (3 tests).

### STUB-005 — Attendance-alerts BullMQ processor exists but trigger is unknown
- **Status:** FIXED 2026-10-18
- **File:** `apps/backend/src/modules/attendance/attendance.service.ts`, `apps/backend/src/modules/attendance/attendance.controller.ts`, `apps/backend/src/modules/notifications/processors/attendance-alerts.processor.ts`
- **Detail:** In Phase 12.0.2, absent attendance records trigger BullMQ alert jobs post-commit via `attendance_alert__${branchId}__${studentId}__${date}` deterministic IDs. Outbox reconciliation is established via administrative endpoint `POST /attendance/reconcile-alerts` and twice-daily cron (`0 15,18 * * *` IST) with hardened Redis mutex locking. The processor implements guardian phone canonicalization (+91), primary phone deduplication, PostgreSQL advisory locking, token-conditional persistence, and truthful mock status (`SENT` with `metadata.deliveryStatus = 'SIMULATED'`).
- **Verification:** Verified at Phase 12.0.2 baseline by 20 unit tests in `attendance.service.spec.ts` and 34 unit tests in `attendance-alerts.processor.spec.ts` (157 total backend tests); later reported state: 36 processor tests and 181 total backend tests.

---

## C. Design Gaps (Not Bugs, But Worth Knowing)

### GAP-001 — Dashboard KPI queries are not cached
- **Status:** FIXED 2026-10-15
- **File:** `apps/backend/src/modules/reports/reports.service.ts`
- **Detail:** `ReportsService.getDashboardKpis` now caches calculated metrics in Redis with a 15-minute TTL (`EX 900`) strictly scoped by branch (`dashboard:kpis:${branchId}`). Cache invalidation is event-driven via `@OnEvent('dashboard.kpis.invalidate')` fired after database transactions commit in student creation, lead conversion, and fee payment, and through safe multi-page `redis.scan` cursor iteration during hourly materialized view refreshes.
- **Verification:** Unit tests in `reports.service.spec.ts` verify cache HITs bypass Prisma, cache MISSes serialize with 900s TTL, branch keys remain isolated, and cursor scans iterate cleanly to completion.

### GAP-002 — `GET /operations/batches` has write side effects
- **Status:** FIXED 2026-10-16
- **File:** `apps/backend/src/modules/operations/operations.controller.ts`
- **Detail:** Previously, calling `GET /operations/batches` auto-created missing batches as a side effect. This was decoupled: `GET /operations/batches` now executes purely as a read query via `prisma.batch.findMany`, while explicit batch initialization is encapsulated under `POST /operations/batches/init`.
- **Verification:** Verified in `operations.controller.ts` (L58-77); `getBatches` contains no write operations.

### GAP-003 — Hostel/mess fees are informational only
- **Status:** FIXED 2026-10-18
- **File:** `apps/backend/src/modules/students/students.service.ts`
- **Detail:** In Phase 12.0.3, hostel and mess fees defined on the Branch (`hostelFee`, `messFee` in rupees) are automatically converted to integer paise (`Math.round(val * 100)`) and generated as `FeeInstallment` records when `isHosteler: true` upon student admission or status update (day-scholar to hosteler). Uses system FeeStructures ('Hostel Fee', 'Mess Fee') per branch, respects student's `paymentType` (1 installment in 15 days for `LUMP_SUM`; 2 installments in 1 month and 4 months for `INSTALLMENT`), excludes tuition `discountPercent`, guarantees idempotency via PostgreSQL transaction-level advisory locks (`pg_advisory_xact_lock`), preserves ledger immutability (switching back to day-scholar never deletes installments), and leaves batch transfers untouched.
- **Verification:** Verified by 11 unit tests in `students.service.spec.ts` (32/32 suite passing, 172/172 full backend test suite passing).

### GAP-004 — No global Prisma error filter
- **Status:** FIXED 2026-10-15
- **File:** `apps/backend/src/common/filters/all-exceptions.filter.ts`, `apps/backend/src/main.ts`
- **Detail:** Resolved in Milestone v4.0 (Phase 10.0.1). A centralized global `AllExceptionsFilter` catches all Prisma exceptions, mapping `P2002` (Conflict), `P2025` (Not Found), `P2003` (Bad Request), `P2034` (Conflict / Serializable retry), and `PrismaClientValidationError` (Bad Request), while sanitizing unhandled 500 exceptions in production.
- **Verification:** Verified via `AllExceptionsFilter` implementation and registration in `main.ts`.

### GAP-005 — Batch sort order in auto-creation relies on JS array ordering
- **Detail:** The standard batch order (`7th, 8th, 9th, 10th, 11th, 12th, NEET, JEE`) is defined in a JS array and used to sort the response, not enforced at DB level. Adding non-standard batches may cause ordering surprises.

### GAP-006 — CASL SUPER_ADMIN Isolation Bypass
- **Status:** FIXED 2026-10-15
- **File:** `apps/backend/src/casl/casl-ability.factory.ts`, `apps/backend/src/common/tenant/tenant.interceptor.ts`, `apps/backend/src/common/decorators/active-branch.decorator.ts`
- **Detail:** Resolved by establishing authoritative active-branch tenancy enforcement. SuperAdmin is strictly required to provide an explicit, validated active branch for all branch-scoped mutations and queries. `TenantInterceptor` validates UUID syntax, verifies branch existence in PostgreSQL, rejects conflicting branch identifiers across headers/query/body/params with 400 Bad Request, rejects non-superadmin cross-branch spoofing with 403 Forbidden, and binds `tenantAls` with `bypassRls: false` and `branchId: activeBranchId` to enforce database Row-Level Security. Global branchless mode is permitted exclusively on explicitly approved routes decorated with `@AllowGlobalBranchAccess()`. On the frontend, `useAuthStore.setBranchId` cancels in-flight queries and clears the TanStack Query cache, while `apiClient` sends `x-branch-id` on all HTTP methods for SuperAdmin.
- **Verification:** Verified by 19 unit tests in `tenant.interceptor.spec.ts` and `active-branch.decorator.spec.ts`, and Playwright E2E test `superadmin-branch-isolation.spec.ts` verifying header propagation, cache eviction, zero cross-branch leaks, and 403 Forbidden negative authorization.

### GAP-007 — Month-end date overflow in fee installment scheduling
- **Status:** FIXED 2026-10-30
- **File:** `apps/backend/src/modules/students/students.service.ts`
- **Detail:** When students are admitted or enrolled under the `INSTALLMENT` payment cadence on month-end dates (specifically the 29th, 30th, or 31st), standard JavaScript `Date.prototype.setMonth()` arithmetic causes the target date to overflow into the subsequent month (e.g. Jan 31 + 1 month advances into March 2/3 instead of clamping to Feb 28/29; March 31 + 1 month advances into May 1 instead of April 30). This affected both tuition fee generation and boarding fee generation. Resolved via helper `addMonthsClamped(date, months)` which sets the day to 1 before month addition, computes the target month's maximum valid calendar day (`new Date(year, month + 1, 0).getDate()`), and clamps the result to `Math.min(originalDay, maxDaysInTargetMonth)`. Preserves caller Date immutability and time components.
- **Verification:** Verified by 13 unit tests in `students.service.spec.ts` covering Jan 31 + 1m/4m leap and non-leap years, March 31, August 31, leap day Feb 29 + 12m, time component preservation, non-mutation of input, validation error rejection, and integration tests across tuition and boarding fee generation (45/45 suite passing).
