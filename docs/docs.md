> Last verified against codebase: 2026-12-15
> Update this file when: a new page is added, an endpoint is added/changed, or a business rule changes.

# NKC IMS — Frontend & Backend Reference

For DB details referenced here, see [schema.md](schema.md). For non-negotiable constraints, see [brain.md](brain.md).

---

## Part 1 — Frontend Pages

All authenticated pages live under `apps/frontend/app/(dashboard)/`. The shared layout (`layout.tsx`) provides the sidebar, header, branch-switcher, and notification bell. Public pages: `/login`, `/login/mfa`, `/forgot-password`, `/reset-password`.

**Global data flow pattern:**

- API calls go through `lib/api/client.ts` (Axios) — always use this, not raw fetch. Errors are normalized cleanly via `lib/api-error.ts` (`getApiErrorMessage`, `extractApiFieldErrors`) surfacing structured `{ statusCode, error, message, fieldErrors? }` responses into Sonner toasts without raw status codes.
- Auth tokens are held in HttpOnly browser-session cookies (omitting `maxAge`/`expires`), coordinated across tabs by `lib/session-guard.ts` (`sessionStorage` tab ID + `localStorage` heartbeat + `BroadcastChannel('nkc_session_sync')`) so refreshes and sibling tabs remain authenticated while reopening after all browser tabs closed invokes `POST /auth/logout` cleanly.
- Numeric form fields use `<NumericInput />` (`components/ui/numeric-input.tsx`, text input with `inputMode="decimal" | "numeric"`) everywhere — `<Input type="number">` is eliminated across the frontend.
- Auth token automatically attached via request interceptor.
- For `SUPER_ADMIN`, `x-branch-id` header is automatically attached across all HTTP requests (GET, POST, PUT, PATCH, DELETE) when `activeBranchId` is set.
- On 401: interceptor calls `POST /auth/refresh`, updates Zustand store, retries original request.
- Branch switching via `useAuthStore.setBranchId()` cancels in-flight queries (`cancelQueries()`) and purges the TanStack Query cache (`clear()`) before updating the store, preventing cross-tenant data leakage. Query keys including `activeBranchId` re-fetch fresh tenant data.
- Shared reference hooks (`lib/hooks/use-batches.ts`, `lib/hooks/use-rooms.ts`) normalize query keys (`['batches', effectiveBranchId]` and `['rooms', effectiveBranchId]`) with a 5-minute `staleTime`; secondary tabs and create/edit modals gate fetches (`enabled: isOpen` or active tab match) and isolate form keystroke state inside extracted modal components rendered over non-blurring GPU overlays.

---

### `/login` & `/login/mfa`

**Files:** `app/login/page.tsx`, `app/login/mfa/page.tsx`  
**Purpose:** Staff authentication with multi-factor TOTP support.  
**Calls:** `POST /auth/login` → on success the backend sets HttpOnly access/refresh cookies and the frontend stores user profile in Zustand, then redirects to `/`. If response indicates `mfa_required: true`, user is redirected to `/login/mfa` where entering the 6-digit TOTP code calls `POST /auth/mfa/verify` before redirecting to `/`.  
**Auth:** Public — middleware redirects to `/` if already authenticated.

### `/forgot-password`, `/reset-password`

Standard email-submission / token-consumption pages (`app/forgot-password/page.tsx`, `app/reset-password/page.tsx`). Call `POST /auth/forgot-password` and `POST /auth/reset-password` respectively; `/reset-password` enforces 12+ char password rules client-side and redirects cleanly to `/login` after reset.

---

### `/` — Dashboard Home

**File:** `app/(dashboard)/page.tsx`  
**Data:** Server-rendered `GET /reports/kpis?branchId=<activeBranchId>` with a 60-second Next.js revalidation tag scoped to the active branch.  
**Sections rendered:** Total Students, Active Leads, Revenue This Month, Today's Classes (4 KPI cards); Operating Expenses & Cashflow Snapshot (Fee Inflow, Maintenance Outflow + pending payables, Payroll Settled, Net Surplus); 6-month Inflow vs Operating Outflow chart + Attendance Pulse (`DashboardTrends`); Today's Schedule; Outstanding Fees; Recent Admissions; Upcoming Exams; Notice Board.  
**Loading:** Suspense fallback with deterministic KPI and section skeletons. **Error:** shared dashboard error state. **Empty:** shared empty states for each data section and for missing branch context.  
**Notice Board:** Notices are filtered through their creating user's branch; SUPER_ADMIN branch selection is honored and non-SUPER_ADMIN requests remain restricted to the authenticated user's branch.

### `(dashboard)/layout.tsx` & `layout-client.tsx` — Sidebar Shell

**Branch switcher & Role Shell:** `GET /branches` via React Query (`staleTime: 5m`, enabled only for `SUPER_ADMIN`); non-`SUPER_ADMIN` staff see a locked read-only branch pill (`user.branchName`). Navigation groups (`SIDEBAR_MODULE_SPECS`, `getVisibleSidebarGroups`), Command Palette (`⌘K`) items, and fail-closed client/middleware route guards follow `lib/rbac.ts` (`canAccessRoute` granting unconditional full portal access to `SUPER_ADMIN`, `getDefaultRouteForRole`, excluding `STUDENT`). Changing branch for `SUPER_ADMIN` calls `setBranchId()` → React Query clears and refetches branch-scoped queries. Includes `<RouteProgress />` (with `startRouteProgress()` triggered on `<a>` clicks, `popstate`, and programmatic `router.push` calls), App Router `loading.tsx` skeletons across dashboard routes, and `<AccountMenu />` with a `Signing out…` transition state calling `POST /auth/logout` once cleanly.  
**Sidebar nav groups:** Overview (Dashboard, Reports) / Academics (Admissions, Students, Attendance, Exams, Batches, Academic Sessions) / Finance (Fees, Cash Ledger, Bank Accounts, Payroll Runs for Accountants) / Operations (Timetable, Rooms, Inventory + ID Cards child, WhatsApp Alerts, Branches) / Human Resources (Staff & Access, Employees, HR & Payroll, Maintenance) / System (Settings). `ACCOUNTANT` role additionally has RBAC access to `/admissions`, `/admission` (redirecting to `/admissions`), `/students/new`, `/students/:id/edit`, `/hr`, `/hr/payroll`, `/staff`, `/employees`, `/cash-ledger`, and `/bank-accounts`.  
**Logout:** `POST /auth/logout` → clear Zustand → `window.location.href = '/login'`.

### `/settings`

**Files:** `app/(dashboard)/settings/page.tsx`, `components/settings/institute-settings-tab.tsx`, `components/settings/audit-logs-tab.tsx`  
**Purpose:** 4-tab workspace:
1. **Institute Profile & Operations:** Branch identity, helpline contact, working days, bell & attendance cutoff timings, fee grace days, receipt/enrollment prefixes, currency, and low-stock thresholds (`GET`/`PATCH /settings/institute`, editable by `SUPER_ADMIN`/`BRANCH_ADMIN`; reused on Fee Receipt, ID Card, and Report Card PDFs).
2. **Account & Security:** Profile identity, Workspace Appearance (`light` / `dark` / `system`), Password change (`POST /auth/change-password`), and Google Authenticator 2FA (`SUPER_ADMIN` only).
3. **Activity Audit Logs (`SUPER_ADMIN` & `BRANCH_ADMIN`):** Filter by branch (`SUPER_ADMIN` All Branches / single branch; `BRANCH_ADMIN` strictly locked to assigned branch via RLS), module, action, date range, and search; inspect sanitized metadata/diff modals; export formula-safe CSV (`GET /audit-logs`, `GET /audit-logs/export`).
4. **Admin Tools:** Shortcuts to Notification Templates, Employees, Payroll, Branches, and Staff RBAC.

### `/settings/notifications`

**File:** `app/(dashboard)/settings/notifications/page.tsx`  
**Purpose:** Branch-scoped notification template management (`WHATSAPP`, `EMAIL`, `IN_APP`).  
**Calls:** `GET/POST/PATCH/DELETE /notifications/templates` via TanStack React Query (`SUPER_ADMIN` / `BRANCH_ADMIN` only).

### `NotificationBell` Component

**File:** `components/notifications/NotificationBell.tsx`  
**Calls:** `GET /notifications` (30s polling + Socket.IO `/notifications` `notification.received` invalidation), `PATCH /notifications/:id/read`, and `PATCH /notifications/read-all`.

---

### `/sessions` — Academic Sessions

**Files:** `app/(dashboard)/sessions/page.tsx`, `app/(dashboard)/sessions/loading.tsx`, `lib/hooks/use-academic-sessions.ts`  
**Data:** `GET /operations/sessions` via shared `useAcademicSessions()` hook (`staleTime: 5m`).  
**Actions:** View total/active/current session KPIs, Create (`POST /operations/sessions`), Edit (`PATCH /operations/sessions/:id`), toggle active/current (`setAsCurrent`), and Delete (`DELETE /operations/sessions/:id`, surfacing `409` reference protection errors).

---

### `/admissions`

**Files:** `app/(dashboard)/admissions/page.tsx`, `app/(dashboard)/admissions/loading.tsx`  
**Data:** `GET /admissions/leads` with search, stage pills (`ALL`, `NEW`, `CONTACTED`, `FOLLOW_UP`, `CONVERTED`, `LOST`), `sessionId`, `batchId`, and `source` filters.  
**Actions:** Simple responsive lead manager (KPI strip + stage filter pills + desktop table + mobile cards) with Create/Edit lead modals (`POST`/`PATCH` — Academic Session required, Target Batch filtered by Session), inline backend-enforced status `<Select>` (`PATCH /admissions/leads/:id/status`), follow-up logging (`POST /admissions/leads/:id/follow-up`), and Convert to Student routing (`/students/new?leadId=...&batchId=...&sessionId=...`).  
**Sub-route:** `/admissions/performance` — lead source/funnel analytics.

### `/students`

**Data:** `GET /students` with cursor pagination + URL-backed filters (`search`, `status`, `sessionId`, `batchId`, `isHosteler`, `feeStatus`).  
**Actions:** Click row → `/students/[id]`; "Add Student" → `/students/new`.
**Phase 5.3 status:** Stages 1–4 are implemented. The typed list architecture now uses URL-backed `search`, `status`, `sessionId`, `batchId`, `isHosteler`, and `feeStatus` filters with debounced search, browser navigation support, invalid-value normalization, active-branch batch validation, a desktop/tablet table, and a semantic mobile list that uses the verified list response fields. Pagination remains a later implementation stage.
**States:** A successful empty response keeps the existing "No results." state; request failures use the shared retryable error state.
**Pagination:** The `GET /students` endpoint supports cursor pagination using deterministic sorting (`createdAt` DESC, `id` ASC) and returns a `{ data, meta: { hasMore, nextCursor } }` wrapper. The frontend correctly consumes this wrapper but does not yet render infinite scroll UX (Phase 7.3).

### `/students/new`

5-step zero-skip validated admission wizard (`Personal`, `Guardians`, `Enrollment & Session`, `Fee Setup` with **Tuition Fee Rebate (%)** strictly on tuition & admission-time totals plus **Admission Kit Issuance** checklist for free Bag/Subject Modules/T-Shirt size/Umbrella allotment, `Review`) → `POST /students` with strict Academic Session (`sessionId`) & Batch Allocation (`batchId`), fee structures filtered by selected session + batch, optional `admissionKitSelections`, and parallel R2 photo/document uploads (`Promise.allSettled`). On completion, displays a prompt offering **Collect Admission Fee Now** (`UnifiedCollectFeeDialog`) or **Go to Student Profile**.

### `/students/[id]`

**Data:** `GET /students/:id` (includes full personal/address/emergency profile, `session`, primary/secondary `guardians`, `tuitionDiscountPercent`/`tuitionDiscountAmount`/`headBreakdown`, enrollments+batch+session, documents, enriched `examResults`, grouped `examHistory`, `performanceSummary`, `issuedInventory`, last 30 audit logs), `GET /students/:id/performance`, and `GET /students/:id/inventory`.  
**Actions:** Direct **Collect Fee** CTA (`UnifiedCollectFeeDialog`), view Tuition Rebate & pending breakdown by head, view demographic details & exam report cards (`ExamsTab`), Hostel Check-In/Leave-to-Day-Scholar timeline (`StudentHostelTab`), Fines & Complaints management (`StudentFinesComplaintsTab`), No-Dues Clearance PDF download (`NoDuesCertificateButton`), Cross-Session Carryover Dues alerts, distributed materials (`IssuedItemsTab`), enriched Student Audit Trail (`StudentAuditTab`), Edit, Transfer Batch, Change Status, upload docs to R2, and link to `/fees/[studentId]`.
**Errors:** Malformed IDs are rejected as `400` by the route validation and valid but missing students return `404`; the profile renders separate controlled messages for each.
**Decimal display:** The frontend formats the Prisma `discountPercent` Decimal representation with the shared lossless decimal formatter before rendering or editing it.
**Lifecycle & Transfer UI:** Action buttons in the header open modals for Transfer Batch and Change Status with live validation, status badge display in `EnrollmentsTab` (including `TRANSFERRED`), and prompt updates.

### `/attendance` → `/attendance/[batchId]`

Select batch → date → mark PRESENT/ABSENT/LATE/EXCUSED per student.
**Reads:** `GET /students/enrollments/batch/:batchId` + `GET /attendance/records?batchId=&date=&branchId=`
**Writes:** `POST /attendance/bulk`
**Branch context:** Attendance schedule, rollup, and record reads accept an optional `branchId` for SUPER_ADMIN branch selection; branch administrators and other users remain scoped to `req.user.branchId`.

### `/exams`

List (filterable by status including `Done` & `?sessionId=`, showing Batch, Session, and optional Room metadata), schedule exam (`batchId` + synced `sessionId` + optional active `roomId` + strict subject validation), pre-joined enrolled marks roster (`GET /exams/:id/marks-roster` with decimal marks & `AB` absent toggle), **Download Roster CSV** (`GET /exams/:id/marks-template.csv`) & **Upload CSV Marks** modal (`POST /exams/:id/marks/upload-csv` with `dryRun` preview & atomic commit), save draft or publish results (`POST /exams/:id/results` / `POST /exams/:id/marks`), view rankings, download report card PDF, plus quick link to **Batch Rank Analytics** (`/reports#batch-exam-analytics`). Past-date `SCHEDULED` exams transition automatically to `DONE` (`IST Asia/Kolkata`).  
**Endpoints used:** `GET /exams`, `POST /exams`, `GET /exams/:id/marks-roster`, `GET /exams/:id/marks-template.csv`, `POST /exams/:id/marks/upload-csv`, `POST /exams/:id/marks`, `PUT /exams/:id/marks`, `POST /exams/:id/results`, `GET /exams/:id/rankings`, `GET /exams/:id/report-card/:studentId`.

### `/fees` + `/fees/[studentId]`

Branch-wide ledger (showing **Branch Jr/Sr**, Roll No, **Tuition Rebate %** badges & quick **Collect Fee** action), **Defaulters** queue (`GET /fees/defaulters`, highlighting both overdue accounts and unpaid prior-session carryover dues), embedded **Cash Ledger** tab (`CashLedgerView`, also at `/cash-ledger` with 4 KPIs, multi-field search, and audited edits requiring `lastEditReason`), **Bank Accounts** tab (`BankAccountsTab`, also at `/bank-accounts`, displaying live reference account balances `...025` Hostel & Mess / `...023` Tuition / `...017` Amenities, manual passbook **Update Balance** modal, and **View Ledger** drawer), and smart fee templates filterable by Academic Session (`?sessionId=`). Create/Edit Fee Structure (`POST /fees/structures`, `PATCH /fees/structures/:id`) with Regular + **Admission-Time Fee** Tuition/Hostel (AC & Non-AC)/Mess/Laundry/Amenities paise breakdowns. Assign customized plans (`POST /fees/assign-plan`) with **Hostel Room Type (`AC`/`NON_AC`) + Laundry** options and **Tuition-Only Rebate %**; inspect **Remaining Hostel/Mess Fee (Till Present Month)** & **Remaining Other Fee (Till Present Month)** on student ledgers (`/fees/[studentId]`), collect unified multi-head split payments (`UnifiedCollectFeeDialog` → `POST /fees/collect-unified`) auto-crediting bank accounts & Cash Ledger with inline 409 UTR feedback, open 2-on-1 A4 Duplicate Print preview (`ReceiptPrintDialog`), edit sequential receipt numbers (`EditReceiptNumberDialog`), stream 2-on-1 NKC Money Receipt PDFs (`/fees/receipts/:id/pdf`), and generate **No-Dues Certificate PDFs**.  
**Payments must include `Idempotency-Key` header** (UUIDv4).

### `/timetable`

Weekly grid with Academic Session filter toolbar (`?sessionId=`, defaulted to `currentSession`), batch/teacher/room filtering, rich room & session badges on calendar cards, and session creation/edit modal filtering batches by selected session & active rooms. Server runs 3-axis conflict check plus active-room & session-match validation.  
**Endpoints:** `GET /timetable?sessionId=`, `POST /timetable`, `PUT /timetable/:id`, `DELETE /timetable/:id`.

### `/employees` & `/hr` — Unified Workforce Directory & Payroll

- `/employees`, `/employees/new`, `/employees/[id]`, `/employees/[id]/edit` (shared `components/employees/employee-form.tsx`) — Unified directory for all 17 `EmployeeCategory` values segmented into **Teaching** vs **Office & Support Staff** (Guards, Cooks, Drivers, Receptionists, Counselors, Wardens, Helpers, Peons, Cleaners, Maintenance), with `EMP-XXX` sequential codes, R2 profile photos & verified R2 document vault (`ID_PROOF`, `RESUME`, `JOINING_LETTER`, `POLICE_VERIFICATION`, `DRIVING_LICENSE`, `EXPERIENCE_CERT`, `OTHER`), bank/UPI/PAN salary setup, status switching, and synced payroll ledger.
- `/hr` & `/hr/[teacherId]` — Synchronized Teaching Faculty & Office/Support tabs (`/hr/overview`, `/hr/teachers`). Creating or editing a teacher (`TEACHER`) automatically creates/updates the corresponding `Employee` record.
- `/hr/payroll` — Unified payroll runs (`/hr/payroll`, `/hr/payroll/generate`, `PUT /hr/payroll/:id`) covering BOTH active Teachers (workload/base salary) and non-teaching `Employee` records, updating dashboard cashflow KPIs on settlement.

### `/operations/inventory` & `/operations/id-cards`

- `/operations/inventory` — Catalog CRUD across 11 `InventoryCategory` values with supplier/invoice/cost purchase tracking (`InventoryPurchase`), real-time financial KPIs (`Total Purchased Amount`, `Inventory Expense`, `Current Stock Value`, `Issued & Settled Value`), **Admission Kits** hierarchical tree tab (Bag, Modules → Subject → Booklets, T-Shirt with sizes, Umbrella), `Purchases & Invoices` ledger tab, atomic stock replenishment & issuance (`STUDENT_ISSUE`, `INTERNAL_USE`, `RESTOCK`, `ADJUSTMENT`), automatic first-time FREE vs repeat-issue billing detection, `SUPER_ADMIN`-only custom discounted price overrides, and full provenance (`Issued By`, `Admission Taken By`, variant size/color).
- `/operations/id-cards` (nested under `Inventory` in sidebar nav for roles with both permissions) — Single & bulk (`2×2` A4 cut-grid) ID Card Studio filtering by Academic Session, Batch, and selective student checkboxes with live R2 photo preview, `InstituteSettings` branding/contact headers, and embedded QR verification PDFs.

### `/branches`, `/staff`, `/maintenance`, `/reports`, `/rooms`, `/batches`

- `/branches` — Multi-branch setup including **Academic Level (`JUNIOR` / `SENIOR`)**, Receipt Display Name, and Jr/Sr badges across listings, admissions, and receipts.
- `/staff` — Provision and edit staff accounts with `RoleSidebarAccessPreview` inside Create & Edit modals, collapsible `Role Permissions Overview` matrix (`getRoleSidebarAccess`), blank non-autofilling Create forms (`autoComplete="off"` + unconditional open/close state reset), `SmartPasswordField` (`RANDOM` / `EMAIL_REFERENCE` CSPRNG password generators + shared `evaluatePasswordStrength` checklist + `sendCredentialsEmail` toggle), and one-time `StaffCredentialsConfirmationDialog` (masked reveal, copy shareable message, live email delivery status). All form dialogs across the portal share responsive wide widths (`w-[95vw] sm:max-w-3xl`/`sm:max-w-4xl`) without backdrop blur, `DataTableFilter` keeps draft search input isolated from URL sync echoes (`isSearchFocusedRef` + 300ms debounce), and `"Other"` category/caste selectors dynamically reveal inline custom text inputs (`customCategory`, `customLabel`, `CLEANING_ITEMS`).
- `/rooms` — Manage classrooms, labs, halls & facilities (`roomType`, `floor`, `building`, facility presets/tags, `description`, `isActive` scheduling status, filter by room type).
- `/batches` — Academic Session filtering and standalone Batch CRUD (`7th`–`12th`, `NEET`, `JEE`, custom cohorts) with automatic start/end date sync from the selected `AcademicSession`.
- `/maintenance` — Rich repair & operating expense ledger (`18` categories, priority, work status, vendor/invoice fields, optional room metadata, `UNPAID`/`PARTIAL`/`PAID` tracking, and `Mark Paid` modal) synced directly to `ReportsService.getDashboardKpis`.
- `/whatsapp` — 3-tab Parent WhatsApp Alerts command center (`Send Alerts` strictly scoped to the 4 non-fee categories `ABSENT`, `EXAM_RESULT`, `FINE`, `COMPLAIN`; `Templates` covering all 6 categories with cursor-inserted variable chips & live WhatsApp bubble preview; `Delivery Logs` with category/status/date filters and failed-message retry). Supports `?tab=send|templates|logs&status=FAILED` deep links.
- `/settings` (WhatsApp API tab for `SUPER_ADMIN` & `BRANCH_ADMIN`) — `WhatsappSettingsTab` displays Meta Cloud API vs `MOCK` sandbox status badge, Test Connection & Sync Templates from Meta actions, Business Account health (`qualityRating`, `messagingLimitTier`, masked Phone/WABA IDs), 5-key server config checklist without exposing raw secrets, copyable webhook callback URL + HMAC status, live BullMQ `whatsapp-dispatch` counts, and IST monthly usage + estimated INR Meta Utility cost (`₹0.14 + 18% GST`) analytics + Recharts daily volume chart (`?tab=whatsapp`).
- `/fees` (Defaulters tab) — Exclusive location for `FEE_DEFAULTER` (Current Fee Defaulters) and `PREVIOUS_FEE_DEFAULTER` (Previous Session Carryover) multi-select bulk & single-row WhatsApp reminders plus an inline Fee Template Editor modal (`WhatsappPreviewModal` + `WhatsappTemplateEditor`).
- `/reports` — Dashboard KPI trends, async CSV exports, live **Exam & Cohort Performance** analytics (`GET /reports/academic-performance`), and **Batch & Session Rank-Wise Comparison** charts & leaderboard (`GET /reports/batch-exam-performance`) comparing cohorts across Academic Sessions (`2025-26` vs `2026-27`).

---

## Part 2 — Backend API Endpoints

**Base path:** All endpoints under `/api/v1`.  
**Auth:** `JwtAuthGuard` + `PoliciesGuard` on all endpoints unless noted.  
**Rate limiting:** 100 req/min per IP globally (Redis-backed).

---

### Auth — `POST /auth/login`

**Rate:** 5 req/min per IP  
**Request:** `{ email, password }`  
**Steps:**

1. Redis lockout: `login_attempts:<email>:<ip>` ≥ 5 OR `login_attempts_acct:<email>` ≥ 5 (using Fastify `req.ip`) → 401 "Account temporarily locked" (TTL 900s)
2. DB: `findUnique({ where: { email }, include: { role } })`
3. If not found or inactive: increment both counters (sets 15-min TTL on first write), run dummy argon2 verify (timing attack prevention), throw 401
4. `argon2.verify(hash, password)` — fail → increment both counters, throw 401; success → DEL both counters
5. Device fingerprint: `device:<userId>` Redis key — if IP+UA changed → `alertsService.sendSecurityAlert()` async
6. SUPER_ADMIN: additional security alert email on every login
7. If `user.role.name === 'SUPER_ADMIN'` AND `user.mfaEnabled === true` AND `user.mfaSecret` set → generate random `mfaChallengeToken`, store `mfa_challenge:<token> → userId` in Redis (TTL 300s), return `{ mfa_required: true, mfaChallengeToken }` (no tokens issued; `last_login_at` remains unchanged). All non-`SUPER_ADMIN` roles (or SuperAdmins with `mfaEnabled === false`) bypass MFA on login and receive tokens directly. Otherwise, atomically update `users.last_login_at = now()`.
8. `generateTokens()` → mint `accessToken` + `refreshToken` (both with `jti`), set HttpOnly **session cookies** (omitting `maxAge`/`expires` so cookies clear on browser exit, `sameSite: lax`, `secure` in prod; `refresh` validates `role !== 'STUDENT'` with `403 Forbidden`)
   **Response:** `{ user: { id, email, name, phone, designation, role, branchId, branchName } }` OR `{ mfa_required: true, mfaChallengeToken }`
   **DB:** `users`, `roles`

### Auth — `POST /auth/refresh`

**Rate:** 10 req/min per IP  
**Request:** No body — reads `refreshToken` HttpOnly cookie  
**Steps:**

1. Cryptographically verify `refreshToken` signature/expiry (`JWT_REFRESH_SECRET`) to extract `sub` (userId), `jti`, and `iat`
2. Check `token_invalid_before:<userId>` against `iat` — if invalidated → 401
3. Redis `GET refresh_token:<userId>:<jti>` — if missing (reuse detection) → revoke all sessions (`revokeAllUserSessions`) and throw 401
4. `argon2.verify(storedHash, refreshToken)` — if mismatch → 401
5. Redis `DEL refresh_token:<userId>:<jti>` — invalidate old token
6. `generateTokens()` → new pair, set new cookies (does NOT modify `last_login_at`)  
   **Response:** `{ user }`

### Auth — `POST /auth/logout` _(JwtAuthGuard)_

Safely parse/verify `refreshToken` cookie, DEL `refresh_token:<userId>:<jti>`, revoke current `accessToken` via `revoked_access:<jti>` (TTL 900s), and always clear `refreshToken` + `accessToken` cookies.  
**Response:** `{ success: true }`

### Auth — `GET /auth/mfa/status` _(JwtAuthGuard, SUPER_ADMIN only)_

Enforces `user.role === 'SUPER_ADMIN'` (`403 Forbidden` otherwise). Returns `{ mfaEnabled: boolean, backupCodesRemaining: number }`.

### Auth — `POST /auth/mfa/setup` _(JwtAuthGuard, SUPER_ADMIN only)_

Enforces `user.role === 'SUPER_ADMIN'` (non-SuperAdmin receives `403 Forbidden`). Generates RFC 6238 SHA1 Base32 secret (`digits=6, period=30`), canonical URI `otpauth://totp/NKC%20IMS:<email>?secret=<BASE32>&issuer=NKC%20IMS&algorithm=SHA1&digits=6&period=30`, and high-contrast PNG QR code (`qrCodeDataUrl`). Saves ONLY `user.mfaPendingSecret` (never enables MFA or overwrites active secret/backup codes until confirmed) → returns `{ qrCodeDataUrl, manualEntryKey, otpauthUrl }`.

### Auth — `POST /auth/mfa/confirm-setup` _(JwtAuthGuard, SUPER_ADMIN only)_

**Rate:** 5 req/min per IP (prod). Enforces `user.role === 'SUPER_ADMIN'` (non-SuperAdmin receives `403 Forbidden`). Redis counter `mfa_attempts:<userId>` — max 5 in 15 min → security alert.  
Verifies 6-digit TOTP against `user.mfaPendingSecret` (`epochTolerance: 30` / ±1 step) with 90s replay guard (`mfa_used_totp:<userId>:<token>`), generates and hashes 10 recovery backup codes, promotes `mfaPendingSecret` to `mfaSecret`, sets `mfaEnabled: true`, clears `mfaPendingSecret`, and returns `{ success: true, backupCodes }`.

### Auth — `POST /auth/mfa/disable` _(JwtAuthGuard, SUPER_ADMIN only)_

**Rate:** 5 req/min per IP (prod). Enforces `user.role === 'SUPER_ADMIN'` (`403 Forbidden` otherwise). Request: `{ password, token }` (current password + current 6-digit TOTP or backup code). Atomically clears `mfaEnabled = false`, `mfaSecret = null`, `mfaPendingSecret = null`, `backupCodes = []`, writes an `AuditLog` entry (`MFA_DISABLED`), and returns `{ success: true }`.

### Auth — `POST /auth/mfa/verify` _(SUPER_ADMIN only)_

**Rate:** 5 req/min per IP (prod). Enforces `user.role.name === 'SUPER_ADMIN'` (non-SuperAdmin receives `403 Forbidden`). Redis counter `mfa_attempts:<userId>` — max 5 in 15 min → security alert.  
Resolve `userId` from `mfa_challenge:<mfaChallengeToken>`, verify `user.isActive` and `user.mfaEnabled`, verify TOTP against `mfaSecret` (`epochTolerance: 30`, with 90s replay guard `mfa_used_totp`) or consume backup code inside a `SELECT ... FOR UPDATE` transaction, consume challenge token, atomically update `users.last_login_at = now()`, set HttpOnly cookies, and return `{ success: true, user }`.

### Auth — `POST /auth/forgot-password`

**Rate:** 3 req/min. Always returns generic success for unknown, inactive, or `STUDENT` accounts (prevents email enumeration).  
Runs user lookup (`email` case-insensitive via `runWithBypassRls`) and persists `sha256(token)` (`randomUUID() + randomUUID()`) in both Redis (`reset_token:<sha256(token)> → userId`, TTL 900s) and `users.reset_token_hash` / `users.reset_token_expires` fallback columns. Resolves reset links from `FRONTEND_URL` (falling back to HTTPS `CORS_ORIGIN`, or `503` in production if unset) and awaits `EmailService.sendEmail` via Resend — rolling back Redis/DB reset tokens and returning `503 ServiceUnavailableException` if delivery fails.

### Auth — `POST /auth/reset-password`

Looks up `userId` via Redis `reset_token:<sha256(token)>` with active `resetTokenHash`/`resetTokenExpires` DB fallback inside `runWithBypassRls`, rejecting inactive or `STUDENT` accounts (`400 Bad Request`). Runs HIBP check on the new password, hashes with `argon2`, updates `passwordHash` while clearing `resetTokenHash`/`resetTokenExpires` + writing an `AUTH` `AuditLog` entry inside an RLS-bypassed transaction, deletes the Redis token, and revokes all user sessions (`refresh_token:<userId>:*` + `token_invalid_before:<userId>`).

### Auth — `POST /auth/change-password` _(JwtAuthGuard)_

Verify current password. HIBP check. Update hash and revoke all user sessions (`refresh_token:<userId>:*` + `token_invalid_before:<userId>`).

---

### Students — `POST /students` & `GET /students/next-identifiers`

**Permission:** `Create` / `Read` on `Student`  
**Request:** `BackendCreateStudentDto` — trimmed `firstName`, `lastName`, `dob`, `gender`, `bloodGroup?`, `category?`, `nationality?`, `academicLevel? (JUNIOR|SENIOR)`, `branchId?` (SUPER_ADMIN only), `courseId?` (optional legacy/deprecated UUID), `sessionId` (required UUID), `enrollmentNumber?`, `rollNumber?`, `photoUrl?`, `address?`, `city?`, `state?`, `pincode?`, `emergencyContactName?`, `emergencyContactPhone?`, `email?`, `phone?`, `aadharNumber?`, `admissionDate?`, `previousSchool?`, `isHosteler`, `hostelRoomType? (AC|NON_AC)`, `hasLaundry?`, `discountPercent`, `paymentType (LUMP_SUM|INSTALLMENT)`, `batchId`, `feeStructureIds[]`, `leadId?`, `guardians[]`  
**Logic:**

1. Branch isolation: non-SUPER_ADMIN forces `branchId = user.branchId`
2. Atomic transaction-scoped advisory locks (`generateNextStudentIdentifiersInTx`) generate 10-digit `enrollmentNumber` (`YYMMCC0001`) and 10-digit `rollNumber` (`YYYYCCOS001`) unless explicitly provided; `GET /students/next-identifiers?batchId=&sessionId=&admissionDate=` previews next available identifiers
3. Validate `batch`, `academicSession`, `branch`, and optional `course` (when provided) exist within `activeBranchId` concurrently (`404 NotFoundException` if session/optional course belong to another branch)
4. DB transaction (15s timeout):
   - Create Student (`sessionId`, optional `courseId`, `academicLevel` defaulting from `Branch.academicLevel`, `hostelRoomType`, `hasLaundry`) + nested Guardian.createMany + Enrollment (`batchId`, `sessionId`, status: ACTIVE)
   - For each feeStructureId: `calculateFeePlan` resolves `hostelAcFee`/`hostelNonAcFee` + `laundryFee` (Amenities `OTHER` head) when `isHosteler: true`, with **Tuition-Only discount** (`discountPercent` never discounts Hostel, Mess, Laundry, or Other)
     - LUMP_SUM → 1 installment, due +15 days
     - INSTALLMENT → equal installments with final-tranche remainder absorption
   - **Boarding fee auto-generation fallback (FEE-01, GAP-003):** If `isHosteler: true` and no selected structure includes boarding, generates `FeeInstallment` records for legacy Branch `hostelFee` and `messFee` (in integer paise) with advisory lock
   - If leadId → update lead status to `CONVERTED`
   - Create audit log  
     **Response:** Student with guardians + enrollments

### Students — `GET /students`

**Permission:** `Read` on `Student`  
**Query params:** `search` (firstName/lastName/enrollmentNumber/rollNumber/phone/city), `status`, `batchId`, `courseId`, `sessionId`, `isHosteler`, `feeStatus` (OVERDUE|PENDING|PAID), `cursor`, `take` (default 100)  
Always scoped to `branchId`; always `deletedAt: null`. Includes `branch` (`academicLevel`), `course`, and `session` summaries.
**Response:** `{ data: Student[], meta: { hasMore: boolean, nextCursor: string | null } }`

### Students — `GET /students/:id`, `GET /students/:id/performance`, `GET /students/:id/exam-performance`

`GET /students/:id` includes full personal/address/emergency fields, `session`, full `guardians` (`id`, `name`, `relationship`, `phone`, `email`, `occupation`, `isPrimary`), enrollments+batch+session, documents, enriched `examResults` (`isAbsent`, `remarks`, session, batch, room), grouped `examHistory` with percentage/grade/pass-fail summary, `performanceSummary`, and last 30 audit logs. `GET /students/:id/performance` returns `{ student, summary, exams }` directly. `GET /students/:id/exam-performance` computes chronological overall improvement (`overallImprovementDelta`, competition `rank`, `batchAveragePercent`) and per-subject improvement trajectories (`subjectBreakdown`) across all exams.

### Students — `PATCH /students/:id`

Updates student scalar fields and performs in-place atomic upsert of `guardians`:
- Validates all provided guardian IDs belong to the target student, rejecting foreign IDs with `400 Bad Request`.
- Enforces single primary guardian invariant.
- Updates existing guardians in-place, preserving their database UUIDs.
- Creates newly added guardians (omitting ID).
- Atomically deletes guardians omitted from the payload within the transaction.
- **Boarding fee transition handling (FEE-01, FEE-02):** When updating `isHosteler` from `false` to `true`, generates boarding installments if none exist. If student is already a hosteler, avoids duplicate installment creation.
- **Ledger immutability (FEE-02):** Transitioning from `isHosteler: true` to `false` (day-scholar) strictly preserves all historical fee installments and payment records without deletion or mutation.
- Omits `enrollments` and `batchId` (which must be modified via `POST /students/:id/transfer-batch`).

### Students — `POST /students/:id/transfer-batch`

Transfers a student from their current active batch to a target batch within the active branch:
- Validates student is currently active (`ENROLLED`).
- Rejects cross-branch transfers (`400 Bad Request`) if target batch belongs to another branch.
- Rejects transfer if target batch was previously `COMPLETED` by the student.
- Deactivates current active enrollment to `TRANSFERRED`.
- If re-entering a previously attended batch (`TRANSFERRED` or `DROPPED`), reactivates enrollment to `ACTIVE` under `@@unique([studentId, batchId])` and **preserves the original `enrolledAt` timestamp**.
- If entering a new batch, creates an `ACTIVE` enrollment record.
- **Ledger immutability (FEE-02):** Batch transfers never recreate, recalculate, or touch existing fee installments or payment transactions.
- Records audit log entry with `action: UPDATE` detailing previous and new batch IDs.

### Students — `PATCH /students/:id/status`

Transitions student status between `ENROLLED`, `SUSPENDED`, `ALUMNI`, and `WITHDRAWN`:
- Validates allowable status transitions (e.g. rejects `SUSPENDED` -> `ALUMNI` or transitioning to current status).
- Cascades active enrollments non-destructively:
  - `WITHDRAWN`: updates active enrollments to `DROPPED`.
  - `ALUMNI`: updates active enrollments to `COMPLETED`.
  - `SUSPENDED`: preserves active enrollments intact.
  - Re-admission (`WITHDRAWN`/`ALUMNI` -> `ENROLLED`): updates status to `ENROLLED` without silently reactivating historical enrollments.
- Financial immutability: all `FeeInvoice`, `FeeInstallment`, and `PaymentTransaction` records remain 100% immutable.
- Cancels pending automated fee-reminder jobs in BullMQ via a standalone `try/catch` block outside the database transaction. Worker checks student status immediately before external provider dispatch.

### Students — Document Management

- **`POST /students/:id/documents/upload-intent`**: Returns `{ uploadUrl, fileKey }` (secure R2 pre-signed PUT URL).
- **`POST /students/:id/documents/confirm`**: Validates upload via `HeadObject` and persists metadata. 
- **`POST /students/:id/photo/upload-intent`**: Returns `{ uploadUrl, fileKey }` for photos; frontend PATCHes `photoUrl` using the `fileKey`.
- **`GET /students/:id/documents/:documentId/download-url`**: Generates a secure short-lived R2 pre-signed download URL (or falls back to legacy Supabase URLs for older files).

### Students — `GET /students/enrollments/batch/:batchId`

Query: `?status`. Returns enrollment list with student name/photo — used by the attendance marking page.

### Students — Hostel History, Fines/Complaints, No-Dues PDF & Audit Trail

- **`GET /students/:id/hostel-history`**, **`POST /students/:id/hostel-history/check-in`**, **`PATCH /students/:id/hostel-history/:stayId/leave`**, **`PATCH /students/:id/hostel-history/:stayId`** — Chronological hostel stay & Day-Scholar transition management updating `student.isHosteler` cleanly with full before/after audit diffs.
- **`GET /students/:id/fines-complaints`**, **`POST /students/:id/fines-complaints`**, **`PATCH /students/:id/fines-complaints/:recordId`** — Disciplinary complaint tracking and monetary fines (`FINE` atomically creates a `FeeInstallment`; `WAIVED` updates the unpaid installment to `WAIVED`; paying in `/fees` auto-marks the fine `PAID`).
- **`GET /students/:id/no-dues-eligibility`**, **`GET /students/:id/no-dues-certificate`** — Evaluates pending dues across ALL academic sessions (tuition, hostel, mess, inventory, fines, other); blocks PDF generation (`400`) when any dues remain or generates a signed-style clearance PDF and records `NO_DUES_CERTIFICATE_GENERATED` in permanent audit logs.
- **`GET /students/:id/audit-logs`** — Paginated student-linked immutable activity log (`?action=&page=&limit=`) returning actor metadata, fee/fine snapshots, and structured field changes.

---

### Admissions — Permanent Retention & Leads API

- Leads and Audit Logs are **permanently retained** (`DELETE /admissions/leads`, `DELETE /admissions/leads/:id`, `DELETE /audit-logs`, `DELETE /audit-logs/:id` return `403 Forbidden`, enforced jointly at database level via `BEFORE DELETE` triggers and service guards, and excluded from `PrivacyService` retention cleanup).

### Admissions — `POST /admissions/leads`

**Permission:** `Create` on `Lead` (`SUPER_ADMIN`, `BRANCH_ADMIN`, `COUNSELOR`, `RECEPTIONIST`, `STAFF`, `ACCOUNTANT`)  
**Request:** `{ name, fatherName?, phone, email?, address?, comments?, source?, sessionId, batchId?, courseId? }` (`sessionId` required; optional `batchId` and optional legacy `courseId` verified against active branch; trimmed strings & phone format enforced).

### Admissions — `GET /admissions/leads`

**Query:** `?search`, `?status`, `?sessionId`, `?batchId`, `?courseId`. Branch-scoped; `search` matches `name`, `fatherName`, `phone`, `email`, `address`, and `comments`. Includes `batch`, `session`, `assignedCounselor`, and `followUps`.

### Admissions — `PATCH /admissions/leads/:id`

**Permission:** `Update` on `Lead`  
**Request:** Partial update `{ name?, fatherName?, phone?, email?, address?, comments?, source?, batchId?, sessionId?, courseId? }`, verifying cross-branch ownership of `batchId`/`sessionId`/`courseId`.

### Admissions — `PATCH /admissions/leads/:id/status`

**Request:** `{ status: LeadStatus }`  
**State machine** (enforced server-side in `lead-state-machine.ts`):

```
NEW          → CONTACTED, LOST
CONTACTED    → DEMO_SCHEDULED, COUNSELED, LOST
DEMO_SCHEDULED → COUNSELED, CONTACTED, LOST
COUNSELED    → ADMISSION_PENDING, LOST, CONTACTED
ADMISSION_PENDING → CONVERTED, LOST, COUNSELED
CONVERTED    → (terminal — no transitions allowed)
LOST         → NEW  (resurrection)
```

Invalid transition → `BadRequestException 400`.

### Admissions — `POST /admissions/leads/:id/follow-up`

**Request:** `{ notes, contactMethod, outcome?, nextFollowUpDate? }` → creates `LeadFollowUp` record.

### Admissions — `POST /admissions/leads/:id/convert`

Reads lead data → creates Student (forwarding/validating `sessionId`, creating `ACTIVE` `Enrollment` for `batchId`, auto-populating `fatherName` into primary guardian & `address` into student profile, and atomically generating 10-digit `enrollmentNumber` + `rollNumber`) → sets lead status `CONVERTED` → audit log.

---

### Fees — `GET /fees/structures`, `POST /fees/structures`, `PATCH /fees/structures/:id`, `POST /fees/assign-plan`

Get/create/update non-archived fee structures (`?sessionId=&batchId=`) with Regular + Admission-Time breakdowns (`tuitionAmount`, `hostelAmount`, `hostelAcFee`, `hostelNonAcFee`, `messAmount`, `laundryFee`, `otherAmount`, `admissionTuitionAmount`, `admissionHostelAmount`, `admissionMessAmount`, `admissionOtherAmount`, `defaultInstallments`, `installmentIntervalDays`, optional `batchId`, required `sessionId`). `POST /fees/assign-plan` runs `calculateFeePlan` (resolving AC/Non-AC hostel fee + Amenities laundry fee when `isHosteler`) + `calculateAdmissionFeeItem` with **Tuition-Only discount** (`1..12` tranches, `includeAdmissionFee`, `replaceUnpaid`).

### Fees — `GET /fees`, `GET /fees/ledger`, `GET /fees/summary`, & `GET /fees/defaulters`

Branch fee ledger (`GET /fees`, `GET /fees/ledger`), aggregate summary (`GET /fees/summary`), and cross-session Defaulters queue (`GET /fees/defaulters`) computing dynamic `OVERDUE` status (`WAIVED` excluded), `tuitionDiscountPercent`, `tuitionDiscountAmount`, `grossTuitionFee`, `netTuitionFee`, `headBreakdown` (`tuitionPending`, `hostelPending`, `messPending`, `otherPending`), **till-present-month dues** (`remainingHostelMessTillPresentMonth`, `remainingOtherFeeTillPresentMonth`), and cross-session carryover dues across prior sessions. Supports `?sessionId=`.

### Fees — `GET /fees/student/:studentId`

Student ledger with `summary` totals, `headBreakdown`, `remainingHostelMessTillPresentMonth`, `remainingOtherFeeTillPresentMonth`, `tuitionDiscountPercent`/`tuitionDiscountAmount`, active batch `enrollments`, `session`, `branch`, `guardians`, itemized `feeInstallments` (including `otherComponent`, `isAdmissionFee`, `paymentSplits`, `inventoryIssuance`), and `paymentTransactions` (+ rich receipt & split details).

### Fees — `POST /fees/collect-unified`, `GET /fees/receipts/next-number`, `PATCH /fees/receipts/:receiptId/number`, `GET /fees/receipts/:receiptId/pdf`

- `GET /fees/receipts/next-number` — returns next continuous global receipt number (`receipt_sequences`).
- `POST /fees/collect-unified` — Global UTR uniqueness validated via `UtrValidationService` (`409` on duplicate), serializable FIFO split collection across `TUITION`, `HOSTEL`, `MESS`, `OTHER`, syncing linked `StudentFineComplaint` (`PAID`), crediting selected `bank_accounts` + recording `CREDIT` ledger transactions, auto-syncing `CASH` mode payments into `cash_transactions`, advancing continuous `receipt_sequences`, persisting consolidated `Receipt` (including till-present-month balances) + `FeePaymentSplit` snapshots, generating NKC Money Receipt PDF, and logging student-linked `AuditLog` + dashboard KPI invalidation.
- `PATCH /fees/receipts/:receiptId/number` — authorized edit of receipt serial number with uniqueness check, sequence auto-advance, stale PDF key clear, and audit entry.
- `GET /fees/receipts/:receiptId/pdf` — streams a crisp **single-page 2-on-1 A4 duplicate NKC MONEY RECEIPT PDF** (`buildNkcMoneyReceiptPdf` — top `PARENT / STUDENT COPY` + dashed cut line + bottom `INSTITUTE / OFFICE COPY` titled `NAVODAYA KNOWLEDGE CITY` / `An Institute of IIT | JEE | NEET`) with Indian Rupees in words, selected branch + Jr/Sr + branch address, dates (`Date` & optional `TX-Date`), mode checkboxes, 4-head checkboxes, UTRs, credited bank account labels, and post-receipt + till-present-month remaining balances. Both `GET /fees` and `GET /fees/defaulters` also include `branch` (`receiptDisplayName`, `academicLevel`), `rollNumber`, `address`/`city`, and till-present-month balances for instant ledger filtering and badges.

### Bank Accounts — `/bank-accounts` & Cash Ledger — `/cash-ledger`

- `GET /bank-accounts` — lists shared institute reference accounts (`...025` Hostel & Mess, `...023` Tuition, `...017` Amenities) + branch accounts with live integer-paise `currentBalance`.
- `POST /bank-accounts` & `PATCH /bank-accounts/:id` — create/edit account metadata.
- `PATCH /bank-accounts/:id/balance` — manual passbook reconciliation updating `currentBalance`, validating global UTR uniqueness, inserting `MANUAL_ADJUSTMENT` transaction row, and logging `AuditLog`.
- `GET /bank-accounts/:id/transactions` — paginated ledger (`CREDIT`, `DEBIT`, `MANUAL_ADJUSTMENT`).
- `GET /cash-ledger`, `POST /cash-ledger`, `PATCH /cash-ledger/:id` — Centralized Editable Cash Ledger (`cash_transactions`) auto-synced inside transactions whenever `CASH` payments/expenses/purchases/payroll occur, filterable by date/direction/entryType/category/search with real-time KPIs (`totalCashReceived`, `totalCashDeposited`, `totalCashPaid`, `netCashInHand`) and audited edits (`lastEditReason` required + before/after diff in permanent `AuditLog`).

### Fees — `POST /fees/student/:studentId/installments/:installmentId/pay`

**Required header:** `Idempotency-Key: <UUIDv4>`  
**Request:** `{ amount: number (paise), paymentMethod, referenceNumber? }`  
**Idempotency & Validation:**

1. `GET idempotency:payment:<branchId>:<studentId>:<installmentId>:<key>` — if `'PROCESSING'` → 400; if cached JSON has mismatched SHA-256 payload hash → 409; if matching → return cached response immediately
2. `SET idempotency:payment:<branchId>:<studentId>:<installmentId>:<key> 'PROCESSING' EX 60 NX`  
   **Transaction (Serializable isolation, 3 retries on P2034/P2002):**
3. Fetch installment — must belong to student + branch
4. Allows partial or full payment: `0 < amount <= (amountDue - amountPaid)`; exceeding remaining due fires a security alert email + 400 error
5. Create `PaymentTransaction` (status: SUCCESS)
6. Update installment: `amountPaid += amount`; status → `PAID` (when `amountPaid >= amountDue`) or `PARTIALLY_PAID`
7. Receipt number: Redis incr `seq:receipt:<branchId>:<year>` → `REC/<CODE>/<YEAR>/<SEQ4>`
8. Create `Receipt` DB record
9. Create `AuditLog`
   **After transaction:** PDFKit → upload to R2 (`receipts/<branchId>/<year>/<receiptNumber>.pdf`) → update `Receipt.documentUrl` (R2 key) → generate 1-hour presigned URL
   **Cache:** Full response stored in Redis for 24 hours under idempotency key
   **Response:** `{ success: true, transaction, receipt: { ...receipt, documentUrl: presignedUrl } }`

---

### Attendance — `POST /attendance/bulk`

**Permission:** `Create` on `AttendanceRecord`  
**Request:** `{ batchId, date, records: [{ studentId, status, remarks? }] }`  
Upserts `AttendanceRecord` (unique: studentId + date + batchId). Post-commit (strictly outside the interactive database transaction), detects `ABSENT` records and enqueues BullMQ jobs to the `attendance-alerts` queue with deterministic, colon-free job IDs: `attendance_alert__${branchId}__${studentId}__${date}`. Enqueue failures are logged with `[ATTENDANCE_ALERT_ENQUEUE_FAILED]` and returned in the response without failing attendance persistence.

### Attendance — `POST /attendance/reconcile-alerts`

**Permission:** `Update` on `AttendanceRecord`  
**Request:** `{ date: string }` (YYYY-MM-DD, validated calendar date within 2000–2099)  
**Header / Branch:** `@ActiveBranch()` branch-scoped.  
Audits PostgreSQL attendance records for absent students and recovers missing or failed alerts. Uses a hardened Redis mutex lock (`lock:attendance_reconciliation:${branchId}:${date}`) with a 30s TTL, non-overlapping heartbeat renewal every 10s, pre-mutation token ownership verification, and safe Lua script release. Evaluates each guardian independently (recipient-aware deduplication) and re-enqueues only if an eligible guardian is uncovered. Scheduled unattended cron (`handleScheduledReconciliation`, twice daily at 15:00 and 18:00 IST) discovers active branches via authorized `tenantAls.run({ bypassRls: true })` using native Prisma `branch.findMany({ where: { isActive: true }, select: { id: true, name: true }, orderBy: { name: 'asc' } })`, and executes reconciliation per branch inside `tenantAls.run({ branchId: branch.id, bypassRls: false })` with per-branch error isolation; real-time session attendance alerts and manual reconciliation (`POST /attendance/reconcile-alerts`) remain fully active and branch-isolated.

### Attendance — `GET /attendance/rollup`

**Query:** `?batchId`, `?date`, optional `?branchId` for SUPER_ADMIN → summary count of PRESENT/ABSENT/LATE for a batch on a date.

### Attendance — `GET /attendance/rollups-batch`

**Query:** `?batchIds` (comma separated), `?date`, optional `?branchId` for SUPER_ADMIN → returns an object mapping `batchId` to its summary count.

### Attendance — `GET /attendance/records`

**Query:** `?batchId`, `?date`, optional `?branchId` for SUPER_ADMIN → raw per-student records.

### Attendance — `GET /attendance/schedule`

Returns timetable sessions for the requesting user (teacher's daily schedule for a given `?date`). Optional `?branchId` is honored only for SUPER_ADMIN; all other users are restricted to their authenticated branch.

---

### Exams — `POST /exams`

**Permission:** `Create` on `Exam`  
**Request:** `{ name, batchId, sessionId?, examDate, totalMarks, invigilatorId?, roomId?, subjects: [{ name, maxMarks, passingMarks }] }`  
Verifies `batch` belongs to `branchId` and optional `roomId` belongs to `branchId` (`isArchived: false`, `isActive: true`); defaults `sessionId` to `batch.sessionId` if omitted (`400 BadRequest` if neither exists; `404 NotFound` if session/room belongs to another branch). Creates Exam + nested ExamSubject records with Status `SCHEDULED`.

### Exams — `GET /exams`, `GET /exams/:examId`, `GET /exams/:examId/marks-roster`

List or get single exam with `batch` (`session` attached), `subjects`, `session`, and `room`. Invokes `syncOverdueScheduledExams(branchId)` (plus hourly + midnight-IST `@Cron` sweep) so past-date `SCHEDULED` exams strictly before today in IST (`Asia/Kolkata`) automatically become `DONE` while today's/future exams remain `SCHEDULED`. `GET /exams` supports `?sessionId=` and `?status=` (`DONE` / `COMPLETED` alias supported). `GET /exams/:examId/marks-roster` returns exam metadata alongside all actively enrolled non-deleted batch students pre-joined with existing `ExamResult` rows (`marksObtained`, `isAbsent`, `remarks`), computed totals, percentage, grade, and pass/fail status.

### Exams — `GET /exams/:examId/marks-template.csv` & `POST /exams/:examId/marks/upload-csv`

- `GET /exams/:examId/marks-template.csv` — Streams a UTF-8 BOM CSV pre-populated with every enrolled batch student (`enrollment_no, roll_no, student_name, [subject], marks_obtained, max_marks, absent, remarks`) with formula-injection protection.
- `POST /exams/:examId/marks/upload-csv` — Accepts `{ csvContent, dryRun?, skipInvalid?, subjectId?, fileName?, publish? }` (up to 2 MB), resolves students strictly against the exam's enrolled batch roster, handles `YES`/`AB`/`TRUE`/`1` absent values and fractional scores within `[0, subject.maxMarks]`, returns per-row validation results without DB writes when `dryRun: true`, and commits atomically via `persistExamEntries` + `AuditAction.EXAM_MARKS_CSV_UPLOADED` log when `dryRun: false`.

### Exams — `POST /exams/:examId/marks`, `PUT /exams/:examId/marks`, `POST /exams/:examId/results`

**Permission:** `Update` on `ExamResult`  
**Requests:**
- Single-subject bulk entry (`POST /marks`): `{ subjectId, marks: [{ studentId, marksObtained, isAbsent?, remarks? }], publish? }`
- Multi-subject full sheet (`PUT /marks` / `POST /results`): `{ entries: [{ studentId, subjectId, marksObtained, isAbsent?, remarks? }], publish? }`
Validates: subject belongs to exam, student belongs to `branchId` (`deletedAt: null`) with an `ACTIVE` enrollment in `exam.batchId`, and `0 <= marksObtained <= subject.maxMarks` (fractional marks supported up to 2 decimal places; `isAbsent: true` stores `marksObtained: 0`). Upserts atomically on `@@unique([examId, studentId, subjectId])`, transitions `ExamStatus` (`SCHEDULED` → `MARKING`, or `PUBLISHED` when `publish: true`), deletes `exam_rankings:<branchId>:<examId>`, and emits `dashboard.kpis.invalidate`.

### Exams — `GET /exams/:examId/rankings`

**Cache:** Redis key `exam_rankings:<branchId>:<examId>` (`EX 3600`, invalidated on every marks save).  
**Algorithm:** Aggregate marks per student across exam subjects → sort descending → returns `highest`, `lowest`, `average`, `median`, and `students` with `{ id, enrollmentNumber, name, rank, total, maxMarks, percentage, grade, passed, absentCount, subjectResults }`.

### Exams — `GET /exams/:examId/report-card/:studentId`

Generates a PDFKit report card for a student in an exam, streams it to Cloudflare R2 object storage, and returns a 1-hour presigned download URL.
- **Scoping (REP-01):** Both the Exam and Student are strictly scoped to the active branch (`@ActiveBranch()`). Student lookup enforces `deletedAt: null`; Exam lookup queries without `deletedAt` (as Exam does not implement soft deletion).
- **Error Handling & Sanitization (REP-02):**
  - Stream / rendering failures: `500 InternalServerErrorException` ("Failed to generate report card PDF").
  - Cloudflare R2 upload failures: `503 ServiceUnavailableException` ("Cloudflare R2 storage service is currently unavailable. Please try again later.").
  - Presigned URL signing failures: `502 BadGatewayException` ("Failed to generate presigned download URL for report card. Please try again later.").
  - Low-level AWS SDK error details and bucket credentials are sanitized and never leaked to clients.

---

### Timetable — `POST /timetable`

**Conflict detection (3 simultaneous queries) — throws 409 on any:**

- Teacher conflict: same `teacherId` on same `dayOfWeek` with overlapping time
- Room conflict: same `roomId` on same `dayOfWeek` with overlapping time
- Batch conflict: same `batchId` on same `dayOfWeek` with overlapping time  
  **Overlap condition:** `existingStart < incomingEnd AND existingEnd > incomingStart` (string comparison on HH:mm)
  **409 message** includes specific teacher/room/batch name and conflicting time range.

### Timetable — `GET /timetable?sessionId=`, `PUT /timetable/:id`, `DELETE /timetable/:id`

List branch sessions (optionally filtered by `?sessionId=` via `batch.sessionId`, ordered day + startTime) with full `batch` (`course` + `session`), `teacher`, and rich `room` metadata. `POST`/`PUT` validate optional `sessionId` against `batch.sessionId` and reject archived or `isActive: false` rooms. Hard-delete on `DELETE`.

---

### HR — `GET /hr/teachers`

Returns TeacherProfiles with linked user account + TeacherSubjects.

### HR — `POST /hr/teachers`

**Permission:** `Manage` on `User`  
**Request:** `{ name, phone?, address?, specialization?, baseSalary (paise), hourlyRate (paise), createAccount: bool, email?, password?, sendCredentialsEmail?: bool (default true) }`  
Transaction: if `createAccount=true` → validates no duplicate email, HIBP check, creates sanitized `User` (argon2 hash, FACULTY role, no `passwordHash` returned) + `TeacherProfile` + `Employee`; non-blockingly invokes `EmailService.sendStaffCredentialsEmail` and writes a redacted `AuditLog` (`credentialEmailSent`) returning `{ user, teacherProfile, employee, credentialEmail? }`. Otherwise `TeacherProfile` + `Employee` (`userId: null`).

### HR — `GET /hr/teachers/:id`

Profile with user, subjects, all payroll records (sorted year/month desc).

### HR — `PATCH /hr/teachers/:id`

Requires `Action.Manage` on `User` (`PoliciesGuard`). Validates `UpdateTeacherDto` (`name`, `phone`, `address`, `specialization`, `baseSalary`, `hourlyRate` as non-negative integer paise), verifies `{ id, branchId }` ownership, and updates allowed fields.

### HR — `GET /hr/teachers/:id/workload?month=&year=`

**Algorithm:**

1. Fetch all timetable sessions for teacher
2. Fetch all distinct `(batchId, date)` attendance records for the month
3. Build Set: `"YYYY-MM-DD_batchId"` for fast lookup
4. For each session × each calendar day in month: if day matches session's `dayOfWeek` AND Set has `"date_batchId"` → add session duration to `totalMinutes`  
   **Returns:** `{ teacherId, totalMinutes, totalHours }`
   **Key point:** Only counts sessions where attendance was actually marked — not just scheduled.

### HR — `POST /hr/payroll/generate`

**Request:** `{ month, year }`  
For each active teacher:

- If `hourlyRate > 0`: `amountPaid = floor((totalMinutes / 60) × hourlyRate)` (calls workload calc)
- Else: `amountPaid = baseSalary`
- Skips if existing record is PROCESSED or PAID (only recalculates PENDING)
- Upserts PayrollRecord  
  **Returns:** `{ processedCount, message }`

### HR — `PUT /hr/payroll/:id`

**Request:** `UpdatePayrollDto` (`{ bonus?, deductions?, status?, bankAccountId? }`) — Rejects updates if record is already `PAID`. If status → `PAID`, sets `paymentDate = now()` and atomically debits `bankAccountId` (`DEBIT` transaction in `bank_account_transactions`) when provided.

---

### Branches — `GET /branches`

No policy check. SUPER_ADMIN: all branches. Others: only their own branch. Cached in Redis (`branches:list:<role>:<branchId>`) for 60s (`EX 60`) with safe DB fallback and cursor-scan invalidation on branch create/update/delete.

### Branches — `POST`, `GET /:id`, `PATCH /:id`, `DELETE /:id`

Standard CRUD with strict trimmed string validation. Creation/mutation requires `Manage` on `Branch`; `POST /branches` checks case-insensitive duplicate `code`/`name` (`409 ConflictException`), binds global bypass RLS via `async () => await ...` inside `tenantAls.run`, sets `SET LOCAL app.current_branch_id = <newBranchId>` inside the transaction, and auto-provisions the default `'2026-27'` (`isCurrent: true`) `AcademicSession` for the new branch.

---

### Operations — Academic Sessions (`/operations/sessions`)

- `GET /operations/sessions` — Lists branch academic sessions (`?activeOnly=true` optional filter), ordered by current, startDate desc.
- `POST /operations/sessions` — Creates a session `{ name, startDate, endDate, isCurrent?, isActive? }`; enforces unique `(branchId, name)` and `startDate < endDate`. Marking `isCurrent: true` transactionally clears `isCurrent` on other sessions in the branch.
- `PATCH /operations/sessions/:id` — Updates dates/name/flags (`{ ..., syncBatchDates?: boolean = true }`) with transactional `isCurrent` switching, propagating date changes inside the same transaction to synced/linked batches (`updatedBatchesCount` returned).
- `DELETE /operations/sessions/:id` — Deletes unused session; refuses with `409 Conflict` if referenced by students, batches, enrollments, exams, leads, fee structures, or fee invoices.

### Operations — `GET /operations/batches`, `GET /operations/batches/:id`, `POST /operations/batches`, `PUT /operations/batches/:id`

Requires active branch (`@ActiveBranch()`). `GET` supports `?sessionId=` filter and returns active enrollment counts (`_count`) plus full `session` (`id`, `name`, `startDate`, `endDate`, `isCurrent`, `isActive`), sorted in standard order (`7th`–`12th`, `NEET`, `JEE`). `POST /operations/batches` accepts `{ name, capacity, sessionId, startDate?, endDate?, courseId? }` (no `courseId` required), defaults `startDate`/`endDate` from the selected `AcademicSession` when omitted, and validates `session.startDate <= startDate < endDate <= session.endDate`. Auto-initialization via `POST /operations/batches/init` attaches missing standard batches directly to the active `AcademicSession`.

### Operations — Rooms

`GET /operations/rooms` — non-archived, branch-scoped; supports `?roomType=` & `?activeOnly=true` filters, ordered by `roomType` then `name`, with scheduling/exam/maintenance counts.  
`POST /operations/rooms` — create with `name`, `capacity`, `roomType`, `floor?`, `building?`, `facilities[]?`, `description?`, `isActive?`.  
`PUT /operations/rooms/:id` — update any room metadata field or `isActive`.  
`DELETE /operations/rooms/:id` — **soft-archive** (sets `isArchived: true`), not hard-delete.

### Operations — Inventory

`GET /operations/inventory` — filterable items (`?category=`, `?issuableOnly=true`, `?lowStockOnly=true`, `?search=`).  
`GET /operations/inventory/kpis` — branch KPI aggregates (`totalItems`, `totalStockUnits`, `lowStockCount`, `totalPurchasedAmount`, `totalInventoryExpense`, `currentStockValue`, `totalIssuedValue`, `freeKitIssuedCount`, `chargedRepeatCount`, `superAdminDiscountCount`, `purchaseEntriesCount`).  
`GET /operations/inventory/purchases` — supplier/invoice/buyer purchase ledger (`?itemId=`).  
`GET /operations/inventory/admission-kits` — nested hierarchical admission kit tree (`parentId` → `children`) with live stock & repeat-issue prices.  
`POST /operations/inventory/admission-kits/bootstrap` — idempotently provisions Bag, Modules (Physics/Chemistry/Biology/Math), T-Shirt, and Umbrella when catalog is empty.  
`POST /operations/inventory/admission-kits` & `PATCH /operations/inventory/admission-kits/:id` — create/edit folder nodes or stocked kit items (auto-creates linked `InventoryItem` when needed).  
`GET /operations/inventory/issuances` — issuance/restock audit trail (`?issueType=`, `?studentId=`, `?itemId=`) with live `feeInstallment` status, kit hierarchy, variant size/color, staff provenance, and settlement badges.  
`POST /operations/inventory` — create item (`isStudentIssuable`, `isPaidForStudent`, `unit`, `price` paise) + optional supplier/invoice/cost `InventoryPurchase` record.  
`PATCH /operations/inventory/:id` — update item metadata, latest purchase info, and student billing settings.  
`POST /operations/inventory/:id/issue` — atomic `STUDENT_ISSUE` / `INTERNAL_USE` / `RESTOCK` / `ADJUSTMENT`: checks prior student issuances to enforce 1st-time free admission kit entitlement vs automatic repeat-issue `INVENTORY_ITEM` (`otherComponent`) `FeeInstallment`, captures `issuedByName` + `admissionTakenByName` & variant size/color, and enforces `SUPER_ADMIN`-only `customUnitPrice` overrides (`403` otherwise; marks `SUPER_ADMIN_SETTLED` with ₹0 ledger debt + audit remark).  
`POST /operations/inventory/issue-kit` — batch issue multiple kit/module selections atomically with live entitlement & optional `SUPER_ADMIN` override.  
`POST /operations/inventory/:id/restock` — restock units with `InventoryIssuance`, `StockTransaction`, and `InventoryPurchase` supplier/invoice entry.  
`POST /operations/inventory/stock` & `POST /operations/inventory/issue` — backward-compatible legacy endpoints.  
`GET /students/:id/inventory` — student-specific issued inventory ledger with live fee status, kit path, and staff/override metadata.  
`GET /students/:id/admission-kit-eligibility` — live per-item entitlement status (`alreadyIssuedCount`, `eligibleForFreeIssue`, `applicableUnitPrice`, `admissionTakenByName`).

### Operations — ID Cards

`GET /operations/id-cards/eligible` — preview active students matching `?sessionId=`, `?batchId=` (plus optional legacy `?courseId=`) with signed R2 photo readiness.  
`GET /operations/id-cards/student/:studentId` — PDFKit single executive card with R2 photo (fallback initials monogram), Branch/Institute branding header, Batch/Session/Blood Group/DOB/Emergency/Address, Valid Thru, and `qrcode` PNG verification → streamed as `application/pdf`.  
`GET /operations/id-cards/batch/:batchId` — backward-compatible batch bulk PDF (`2×2` A4 cut-grid).  
`POST /operations/id-cards/bulk` — `{ sessionId?, batchId?, studentIds?, courseId? }` multi-filter `2×2` A4 cut-grid bulk PDF.

---

### Employees & HR — `/employees`, `/hr`

- `GET /employees`, `POST /employees`, `GET /employees/:id`, `PATCH /employees/:id`, `PATCH /employees/:id/status` — Branch-scoped unified workforce CRUD (`group=ALL|TEACHING|NON_TEACHING`, `category`, `status`, `search`). Creating/updating `TEACHER` syncs `TeacherProfile` cleanly.
- `POST /employees/:id/upload-intent`, `POST /employees/:id/documents/confirm`, `GET /employees/:id/documents/:docId/download`, `DELETE /employees/:id/documents/:docId` — Cloudflare R2 photo & verified document management with `HeadObjectCommand` size (`<=10MB`) & MIME validation.
- `GET /hr/overview`, `GET /hr/payroll`, `GET /hr/teachers`, `POST /hr/payroll/generate`, `PUT /hr/payroll/:id` — Unified payroll generation across active Teachers and Non-Teaching Employees, emitting `dashboard.kpis.invalidate` on updates.

### Maintenance — `/maintenance`

- `GET /maintenance` (`?search=`, `?status=`, `?paymentStatus=`, `?workStatus=`, `?category=`, `?roomId=`), `GET /maintenance/summary`
- `POST /maintenance`, `PATCH /maintenance/:id`, `POST /maintenance/:id/mark-paid`, `PATCH /maintenance/:id/payment`, `PATCH /maintenance/:id/resolve` — optional `bankAccountId` atomically debits only incremental `delta = paidAmount - bankDeductedAmount` (`DEBIT` ledger row), preventing double-deduction across partial settlements and edits.
- Restricted to `SUPER_ADMIN`, `BRANCH_ADMIN`, `ACCOUNTANT`; emits `dashboard.kpis.invalidate` on all mutations.

### Settings & Audit Logs — `/settings/institute`, `/audit-logs`

- `GET /settings/institute` & `PATCH /settings/institute` (updates restricted to `SUPER_ADMIN` & scoped `BRANCH_ADMIN`) — Daily institute defaults and PDF branding metadata (`InstituteSettings`).
- `GET /audit-logs` & `GET /audit-logs/export` (CSV with formula neutralization) — Annotated with `@AllowGlobalBranchAccess()`; `SUPER_ADMIN` can inspect `ALL` or specific `targetBranchId`, while `BRANCH_ADMIN` stays locked to own branch under RLS. Mutating routes & failed auth attempts are recorded via `ActivityAuditInterceptor` with recursive credential redaction (`audit.sanitizer.ts`).

---

### Users — `GET /users`, `GET /users/roles`, `POST /users`, `PATCH /users/:id`, `PATCH /users/:id/status`

Staff directory and management (`name`, `phone`, `designation`, `email`, `roleName`, mandatory `branchId` for non-`SUPER_ADMIN`).
- `GET /users` filters out legacy `STUDENT` accounts; `SUPER_ADMIN` may pass `?allBranches=true` (`?allBranches=true` returns resolved branch summaries across campuses).
- `GET /users/roles` is decorated with `@AllowGlobalBranchAccess()`, permitting `SUPER_ADMIN` to query staff roles (`STUDENT` excluded) without specifying an active branch (`bypassRls: true`), while non-`SUPER_ADMIN` callers stay bound to their assigned branch (`bypassRls: false`).
- `POST /users` and `PATCH /users/:id` are decorated with `@AllowTargetBranchOverride()` so `SUPER_ADMIN` can assign or reassign staff across branches cleanly, whereas `BRANCH_ADMIN` is restricted to their own branch, cannot assign `SUPER_ADMIN` or `STUDENT`, and cannot alter their own role or deactivate themselves (`toggleStatus` / `update`). Duplicate email conflicts return explicit `409 ConflictException`. `POST /users` accepts optional `sendCredentialsEmail` (default `true`), dispatches `EmailService.sendStaffCredentialsEmail` non-blockingly without ever persisting/logging plaintext passwords, writes a redacted `STAFF` `AuditLog` (`credentialEmailAttempted`, `credentialEmailSent`), and returns `{ ...user, branch, credentialEmail }`.

---

### Privacy — `GET /privacy/export/:studentId`

**Permission:** `Read` on `Student` (`PoliciesGuard` + `@CheckPolicies`)  
**Validation:** `ParseUUIDPipe` on `studentId`, branch injected via `@ActiveBranch()`  
**Behavior:** Executes DPDP student data portability export. Queries `student.findFirst` scoped by `{ id: studentId, branchId, deletedAt: null }`. If the student is not found, belongs to a different branch, or is soft-deleted, throws `NotFoundException` (404). Returns sanitized JSON containing personal information, guardian contacts, enrolled batch names, attendance history, and exam results.

---

### Reports — `GET /reports/kpis?branchId=`

**Permission:** `Read` on `Branch`  
11 parallel queries via `Promise.all`:

1. `mv_branch_financial_summary` (materialized view, last 12 months)
2. `mv_academic_funnel` (materialized view)
3. `mv_attendance_trends` (materialized view, last 12 weeks)
4. Enrolled student count
5. NEW + CONTACTED lead count
6. PAID feeInvoices since start of month → `revenueThisMonth = sum(amount)` in API paise units; the frontend formats it for display by dividing by 100
7. Next 3 scheduled exams (with batch)
8. Today's timetable sessions (current DayOfWeek enum, with batch/teacher/room)
9. Top 5 PENDING feeInvoices by amount desc (with student)
10. Last 3 notices created by users in the selected branch
11. Last 5 enrolled students by admissionDate desc (with batch)

**Fallback:** If views don't exist (PG error 42P01) → empty arrays for chart data, real-time queries still run. If real-time queries also fail → all zeros.  
**Caching & Invalidation:** Results are cached in Redis (`dashboard:kpis:<branchId>`) with a 60-second TTL (`EX 60`). The cache is invalidated event-driven via `@OnEvent('dashboard.kpis.invalidate')` emitted asynchronously after transaction commits in `StudentsService.createStudent`, `AdmissionsService.createLead`, `AdmissionsService.updateLeadStatus`, `AdmissionsService.convertLeadToStudent`, and `FeesService.processPayment`, as well as on hourly cron completion in `refreshMaterializedViews()` using non-blocking multi-page `redis.scan` cursor iteration.

### Reports — `GET /reports/academic-performance?sessionId=&batchId=` & `GET /reports/batch-exam-performance`

**Permission:** `Read` on `Branch`, `Report`, or `Exam`  
- `GET /reports/academic-performance`: Live, non-cached branch-scoped analytics aggregating `Exam` and `ExamResult` rows filtered by optional `sessionId` and `batchId`. Returns overall `summary`, per-exam performance breakdowns, and `subjectAverages`.
- `GET /reports/batch-exam-performance?batchName=&batchId=&sessionId=&examId=&subject=`: Groups cohorts across Academic Sessions to compare `sessionComparison` (`averagePercent`, `top10AveragePercent`, `highestPercent`, `passPercent`), chronological `examProgression` (`rankTiers` Top-10 / 11–25 / 26–50 / >50), and top 50 `rankLeaderboard` rows.

### Reports — `POST /reports/export`

Queues a BullMQ `data-export` job. Requests are validated via `ZodValidationPipe(TriggerExportSchema)` to enforce `type` is one of `students`, `leads`, or `feeInvoices`. The background `DataExportProcessor` validates `branchId` (UUID format), executes within `tenantAls.run({ branchId, bypassRls: false })` across all paginated batch queries (including resolved `batch` and `academicSession` columns across `students`, `leads`, and `feeInvoices` CSV rows), streams CSV rows to S3 with formula-injection sanitization, and ensures stream cleanup and error notification on failure. All BullMQ queues (`data-export`, `attendance-alerts`, `fee-reminders`, `report-generation`) are configured with standardized default job options: `attempts: 3`, exponential backoff (`delay: 1000`), completed pruning (`count: 1000, age: 86400`), and 7-day failed-job retention (`removeOnFail: { count: 5000, age: 604800 }`). Connection settings enforce `maxRetriesPerRequest: null`. Notification processors (`fee-reminders`, `attendance-alerts`) execute within `tenantAls.run({ branchId, bypassRls: false })`, verify delivery before marking `DELIVERED`, and dedup already-delivered recipients on retry to avoid duplicate external messages.

---

### Notifications — `/notifications`

- `GET /notifications` — Returns latest 50 notifications for `{ recipientId: user.id, branchId: activeBranchId }` plus `unreadCount` (computed from `metadata.isRead` / `metadata.readAt`).
- `PATCH /notifications/:id/read` — Marks a single notification read in `metadata` (scoped to `id`, `recipientId`, `branchId`).
- `PATCH /notifications/read-all` — Marks all unread notifications for the caller in the active branch as read.
- `GET /notifications/templates`, `POST /notifications/templates`, `PATCH /notifications/templates/:id`, `DELETE /notifications/templates/:id` — Branch-scoped `NotificationTemplate` CRUD restricted to `SUPER_ADMIN` and `BRANCH_ADMIN`.

### WhatsApp Alerts & Cloud API Messaging — `/whatsapp`

- `GET /whatsapp/templates` — Auto-seeds all 6 canonical category templates lazily per branch and returns them (`ABSENT`, `EXAM_RESULT`, `FINE`, `COMPLAIN`, `FEE_DEFAULTER`, `PREVIOUS_FEE_DEFAULTER`).
- `PATCH /whatsapp/templates/:category` & `POST /whatsapp/templates/:category/reset` (Admin/SuperAdmin RBAC) — Validates allowed placeholders (`validateTemplateVariables`), compiles positional `variableOrder`, bumps `version`, and marks `APPROVED` (`MOCK`) or submits UTILITY template to Graph API v21.0 (`PENDING`/`REJECTED` in `CLOUD_API`).
- `GET /whatsapp/candidates/absent`, `GET /whatsapp/candidates/exam-results`, `GET /whatsapp/candidates/fines-complaints` — Hydrates non-fee candidate lists with prioritized Indian parent phone normalization (`Father` -> `Mother` -> `Guardian`).
- `POST /whatsapp/preview` & `POST /whatsapp/dispatch` — Validates up to 500 students per batch, enforces `FeeInstallment` Read CASL check for fee categories, skips missing/invalid phones cleanly, creates `QUEUED` `whatsapp_logs`, writes `AuditAction.WHATSAPP_DISPATCH`, and bulk-enqueues into BullMQ `whatsapp-dispatch` (`concurrency: 5`, rate limiter `{ max: 15, duration: 1000 }`).
- `GET /whatsapp/logs` & `POST /whatsapp/logs/:id/retry` — Paginated audit table + one-click retry on `FAILED` logs.
- `GET /whatsapp/webhook` (`@Public()`) & `POST /whatsapp/webhook` (`@Public()`) — Verifies `hub.verify_token` challenge (`text/plain`), validates `X-Hub-Signature-256` HMAC-SHA256 over raw body bytes (`WHATSAPP_APP_SECRET`), records Redis `whatsapp:last_webhook_at`, and applies delivery status updates (`SENT` -> `DELIVERED` -> `READ` -> `FAILED`) via PostgreSQL `SECURITY DEFINER` function `update_whatsapp_log_status_by_meta_id`.
- `GET /whatsapp/settings/status`, `POST /whatsapp/settings/test-connection`, `POST /whatsapp/settings/sync-templates`, `GET /whatsapp/settings/usage` (`SUPER_ADMIN` & `BRANCH_ADMIN` ONLY) — Returns non-secret config checklist booleans, masked Phone/WABA IDs (`****XXXX`), Redis-cached (5 min) Graph API v21.0 phone health with 5s timeout (or `MOCK_ACTIVE` sandbox health), Meta `message_templates` status sync, webhook diagnostics, BullMQ `whatsapp-dispatch` job counts, and branch-RLS-scoped IST monthly volume + GST utility cost (`₹0.14 * 1.18`) analytics.

---

### Realtime Gateways — Socket.IO WebSockets

**Base Path:** `/socket.io`  
**Transport:** WebSocket (`transports: ['websocket']`; frontend resolves `wss://` via `lib/socket.ts` when on HTTPS or `https://` API URLs and stops auto-reconnect on `401`/`4001` auth rejections)  
**CORS:** Configured with origins from `CORS_ORIGIN` / `FRONTEND_URL` and `credentials: true`.  
**Handshake Authentication:**
- All namespaces enforce HttpOnly cookie authentication via namespace middleware (`server.use(createWsAuthMiddleware(jwtService, logger))`).
- Parses `socket.handshake.headers.cookie` for Fastify's `accessToken`.
- Validates JWT signature and expiry using `JwtService` (`JWT_ACCESS_SECRET`).
- Validates typed claims: `sub` (UUID string), `email` (string), `role` (string), `branchId` (string or optional).
- Fallback rejection: Clients attempting to pass credentials via `handshake.auth.token` or `headers.authorization` without cookies are strictly rejected.
- Rejection behavior: Calls `next(err)` with error data `{ code: 4001, reason: 'MISSING_COOKIE' | 'MISSING_TOKEN' | 'TOKEN_EXPIRED' | 'INVALID_TOKEN' | 'INVALID_CLAIMS' }`. Socket.IO transmits a `CONNECT_ERROR` packet (`type: 44`), triggering client-side `socket.on('connect_error')`. The connection is never established on the server.

#### Namespaces & Room Isolation

1. **Notifications Gateway (`/notifications`)**:
   - Connection automatically binds the socket to private user room `user_${user.sub}`.
   - Outbound events:
     - `notification.received`: Emitted to `user_${recipientUserId}` for in-app alert delivery.

2. **Attendance Gateway (`/attendance`)**:
   - Inbound events:
     - `joinBranch` (`branchId: string`): Validates UUID format (`/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i`). Enforces authorization: allows join if `user.role === 'SUPER_ADMIN' || user.branchId === branchId`. If authorized, joins room `branch_${branchId}` and emits `joinedRoom`. If unauthorized, emits `error` (`code: FORBIDDEN`).
   - Outbound events:
     - `attendance.updated`: Broadcasts real-time attendance status changes to `branch_${branchId}` room subscribers.

---

## Part 3 — Core Business Logic

### Fee Installment Calculation (`fee-calculator.util.ts`)

1. Tuition + Other apply to all students; Hostel & Mess apply ONLY when `isHosteler: true`.
2. **Tuition-Only Rebate:** `discountAmount = Math.round(tuitionTotal × discountPercent / 100)`, `netTotal = Math.max(0, tuitionTotal - discountAmount) + hostelTotal + messTotal + otherTotal` (Hostel, Mess, Other, Inventory, and Fines are NEVER discounted).
3. `calculateAdmissionFeeItem` creates an upfront `isAdmissionFee: true` tranche when `admission*Amount > 0` on the Fee Structure.
4. Splits evenly across `1..12` due-dated installments (`intervalDays` spacing) tracking `tuitionComponent`, `hostelComponent`, `messComponent`, `otherComponent` with final-tranche remainder absorption. `computeInstallmentHeadBalances` tracks exact per-head remaining balances (`TUITION`, `HOSTEL`, `MESS`, `OTHER`) using `FeePaymentSplit` + FIFO legacy fallback so sum of remaining heads always equals `amountDue - amountPaid`.

### Payment Validation

- Accepts `0 < amount <= (installment.amountDue - installment.amountPaid)` on single-installment `processPayment` AND multi-head split allocations (`0 < splitAmount <= remainingHeadPending`) on `collectUnifiedPayment`.
- Overpayments trigger a security alert / 400 validation error.
- Uses `Prisma.TransactionIsolationLevel.Serializable` with 3 retries on `P2034` (serialization failure) or `P2002` (unique violation).

### Enrollment & Roll Number Generation

- `GET /students/next-identifiers?batchId=&sessionId=&admissionDate=` previews and `POST /students` / `POST /admissions/leads/:id/convert` atomically generate both using transaction-scoped PostgreSQL advisory locks (`pg_advisory_xact_lock`):
  1. **Registration / Enrollment No (`YYMMCC0001` — 10 digits):** admission `YY` + `MM` + class/stream `CC` (`06`–`12`, `13` JEE/NEET) + 4-digit bucket serial.
  2. **Roll No (`YYYYCCOS001` — 10 digits):** session `YYYY` (e.g. `2728`) + class `CC` + Olympiad/Target `O` (`0` for 6th–10th, `1` for 11th, `2` for 12th/JEE/NEET) + 3-digit bucket serial.

### Receipt Number Generation

- **Unified split receipts (`POST /fees/collect-unified`):** PostgreSQL row-locked continuous counter in `receipt_sequences` (`scope_key = 'GLOBAL'`, seeded at `1000` → suggests `1001`, `1002`, ...) with authorized editable receipt numbers (`PATCH /fees/receipts/:id/number`) that auto-advance the sequence past higher custom entries.
- **Legacy single-installment (`processPayment`):** `REC/<BRANCH_CODE_UPPER>/<YEAR>/<seq4>`.

### Lead State Machine (enforced in `lead-state-machine.ts`)

See transition table in Admissions section above. Invalid transitions throw 400.

### Timetable Conflict Detection (in `timetable-conflict.service.ts`)

Three independent Prisma queries check teacher/room/batch overlap using:

```
existingStart < incomingEnd  AND  existingEnd > incomingStart
```

Times stored as HH:mm strings — comparison works because string lexicographic order matches time order for zero-padded HH:mm.

### Payroll Calculation

```
if (hourlyRate > 0):
  totalMinutes = count of minutes from timetable sessions where attendance was marked
  amountPaid = floor((totalMinutes / 60) × hourlyRate)
else:
  amountPaid = baseSalary  (flat monthly amount)
```

All values in paise.

### Exam Rankings

```
for each student: sum all marksObtained across all exam subjects
sort descending (rank 1 = highest)
compute: highest, lowest, mean = sum/count, median (sorted middle value)
```

Results cached in Redis `exam_rankings:<branchId>:<examId>` — **no TTL** (bug: stale after re-marking).

### CASL Permission Resolution

```
SUPER_ADMIN → can('manage', 'all') — no conditions
Other roles →
  fetch role.permissions from DB
  for each permission (resource, action):
    map resource string (plural lowercase) → CASL subject (PascalCase)
    if resource === 'Branch': can(action, 'Branch', { id: user.branchId })
    else: can(action, SubjectType, { branchId: user.branchId })
```

### Redis Key Reference

| Key                                 | Purpose                             | TTL                        |
| ----------------------------------- | ----------------------------------- | -------------------------- |
| `login_attempts:<email>:<ip>`       | Per-IP login lockout counter        | 900s                       |
| `login_attempts_acct:<email>`       | Per-account login lockout counter   | 900s                       |
| `device:<userId>`                   | Last seen IP+UA for device tracking | (not explicitly set)       |
| `refresh_token:<userId>:<jti>`      | argon2 hash of refresh token        | 604800s (7d)               |
| `revoked_access:<jti>`              | Logged-out access token blocklist   | 900s (15m)                 |
| `token_invalid_before:<userId>`     | Session cutoff epoch (seconds)      | 604800s (7d)               |
| `reset_token:<sha256>`              | Hashed password reset → userId      | 900s                       |
| `mfa_challenge:<token>`             | Single-use login MFA challenge      | 300s (5m)                  |
| `mfa_used_totp:<userId>:<token>`    | TOTP replay prevention marker       | 90s                        |
| `mfa_attempts:<userId>`             | TOTP attempt counter                | 900s                       |
| `idempotency:payment:<branchId>:<studentId>:<installmentId>:<key>` | Scoped payment dedup lock / payload-hashed cache | 60s (lock), 86400s (cache) |
| `seq:student:<branchId>`            | Enrollment number counter           | No TTL                     |
| `seq:receipt:<branchId>:<year>`     | Receipt number counter              | No TTL                     |
| `dashboard:kpis:<branchId>`         | Cached dashboard metrics            | 60s                        |
| `branches:list:<role>:<branchId>`   | Cached active branch list           | 60s                        |
| `exam_rankings:<branchId>:<examId>` | Ranking cache                       | **No TTL — bug**           |

---

## Part 4 — Health Probes, Observability & Shutdown

### Health Probes
The backend exposes dual-path health endpoints accessible at both root (`/health*`) and API prefix (`/api/v1/health*`):

- **Liveness (`GET /health/live`, `GET /api/v1/health/live`)**:
  - Non-blocking event-loop responsiveness probe for Kubernetes liveness.
  - Returns `200 OK` with `{ status: "ok", service: "nkc-backend", uptimeSeconds, timestamp }`.
- **Readiness (`GET /health/ready`, `GET /api/v1/health/ready`)**:
  - Deep dependency probe testing PostgreSQL (`SELECT 1`) and Redis (`ping()`) with strict 2-second timeout per dependency.
  - Returns `200 OK` when both are healthy with measured latencies: `{ status: "ok", checks: { database: { status: "up", latencyMs }, redis: { status: "up", latencyMs } } }`.
  - Returns `503 Service Unavailable` with detailed error diagnostics if either dependency fails or times out.
- **Legacy Health (`GET /health`, `GET /api/v1/health`)**:
  - Backward-compatible general health status returning `HealthCheckResponse`.

### Request Correlation (`x-request-id`)
- Incoming `x-request-id` headers are validated against `/^[a-zA-Z0-9\-_.:]{1,128}$/` via Fastify `genReqId` (with `requestIdHeader: false`). Untrusted or oversized inputs fall back to `crypto.randomUUID()`.
- The canonical `request.id` is propagated across:
  - Response headers (`x-request-id`).
  - AsyncLocalStorage tenant context (`tenantAls.getStore()?.requestId`).
  - Structured application logs (`[${request.id}]`).
  - Global error responses via `AllExceptionsFilter` and `ZodValidationPipe` (`{ statusCode, message, error, fieldErrors?, timestamp, path, requestId }`), mapping Prisma `P2002` (unique constraint with field targets), `P2003` (foreign key), `P2025` (not found), PostgreSQL `42501` RLS violations (`403 Forbidden`), and DTO/`ValidationPipe` errors into crisp user-facing messages and structured per-field errors.

### Graceful Shutdown
- NestJS shutdown hooks (`app.enableShutdownHooks()`) handle `SIGTERM` / `SIGINT`:
  - Fastify ceases accepting new requests and drains active HTTP traffic.
  - BullMQ workers drain and pause active processors.
  - `PrismaService` disconnects the PostgreSQL connection pool.
  - `RedisModule` gracefully closes client connections via `redis.quit()`.

---

## Part 5 — Multi-Branch Tenancy, Row-Level Security & SuperAdmin Context

### Tenancy Context Architecture
Tenant context is established per-request via `TenantInterceptor` using `AsyncLocalStorage` (`tenantAls`), binding PostgreSQL Row-Level Security (`set_config('app.current_branch_id', ..., true)`).

1. **Authoritative Branch Resolution**:
   - `TenantInterceptor` evaluates candidate branch IDs across all HTTP channels: `x-branch-id` header, `req.query.branchId`, `req.body.branchId`, and `req.params.branchId`.
   - **Conflict Detection (Zero Silent Precedence)**: If multiple candidate branch IDs are provided and differ, the request is immediately rejected with `400 Bad Request`.
   - **Syntax & Database Validation**: Active branch IDs are validated against UUID format regex (`/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i`) and verified to exist in the database via `PrismaService.branch.findUnique`. Malformed or non-existent IDs throw `400 Bad Request`.

2. **Role Scoping & Tenant Isolation**:
   - **Non-SuperAdmin Roles** (Branch Admin, Staff, Counselor, Accountant, etc.):
     - Bound strictly to `req.user.branchId`.
     - Attempting to supply a different branch ID via headers, query, or body is rejected with `403 Forbidden`.
     - `tenantAls` runs with `{ branchId: req.user.branchId, bypassRls: false }`.
   - **SuperAdmin Role**:
     - Can switch context by providing a valid `x-branch-id` header or branch parameters.
     - With active branch: `TenantInterceptor` validates active branch existence and binds `tenantAls` with `{ branchId: activeBranchId, bypassRls: true }`, preserving service-level `activeBranchId` scoping while guaranteeing unrestricted database CRUD for `SUPER_ADMIN` across all modules and tables.
     - **No Inferred Global Mode**: SuperAdmin cannot omit the active branch on branch-scoped endpoints. Missing active branch throws `400 Bad Request`.

3. **Global Branchless Access (`@AllowGlobalBranchAccess`)**:
   - Routes that legitimately require cross-branch visibility or system-wide configuration (e.g. `GET /branches`, `GET /operations/branches`, `GET /operations/courses`, `GET /students`) are explicitly annotated with `@AllowGlobalBranchAccess()`.
   - On these routes, a SuperAdmin is permitted to omit branch context, which runs `tenantAls` with `{ bypassRls: true }`.
   - Untrusted request inputs or general endpoints cannot trigger `bypassRls: true`.

4. **Controller Consumption (`@ActiveBranch`)**:
   - Controllers access the verified branch context via the `@ActiveBranch()` parameter decorator.
   - `@ActiveBranch()` retrieves `request.activeBranchId` pre-populated by `TenantInterceptor` and guarantees non-null branch context for SuperAdmin on branch-scoped operations (`requiredForSuperAdmin: true` by default).


