> Last verified against codebase: 2026-09-13
> Update this file when: a bug is fixed (mark it fixed + date), a new bug is found, or a stub is completed.

# NKC IMS — Known Issues & Gaps

---

## Legend

- **Severity:** `HIGH` (data integrity / security risk), `MEDIUM` (wrong behavior users can hit), `LOW` (cosmetic / minor)
- **Status:** `OPEN`, `FIXED <date>`, `DEFERRED`

---

## A. Known Bugs

### BUG-001 — ExamResult unique constraint is global, not per-exam
- **Severity:** HIGH
- **Status:** OPEN
- **File:** `apps/backend/prisma/schema.prisma` — `exam_results` table
- **Detail:** `@@unique([studentId, subjectId])` applies across ALL exams, not just within one exam. If the same subject name exists in two different exams, entering marks for exam B will silently overwrite exam A's results for every student. There is no `examId` in the unique constraint.
- **Do NOT assume:** That marks history across multiple exams is preserved if any subjects share a name.
- **Fix direction:** Change unique to `@@unique([examId, studentId, subjectId])` and add `exam_id` column to the model.

### BUG-002 — Exam ranking cache never expires
- **Severity:** MEDIUM
- **Status:** OPEN
- **File:** `apps/backend/src/modules/exams/exams.service.ts` (rankings method)
- **Detail:** Redis key `exam_rankings:<branchId>:<examId>` is set with no TTL. After a teacher re-enters marks via `POST /exams/:examId/marks`, the ranking endpoint continues returning stale data until the server restarts or the key is manually deleted.
- **Do NOT assume:** Rankings are live. After mark re-entry, rankings require a manual Redis key deletion or server restart.
- **Fix direction:** Add `EX 300` (5-minute TTL) when setting the ranking cache, or delete the key in the marks-save handler.

### BUG-003 — Notice board query has no branch filter
- **Severity:** MEDIUM
- **Status:** OPEN
- **File:** `apps/backend/src/modules/reports/reports.service.ts` (KPI query, query #10)
- **Detail:** `prisma.notice.findMany({ orderBy: { publishedAt: 'desc' }, take: 3 })` has no `branchId` where clause. Every branch's dashboard shows the same 3 most recent notices globally, leaking cross-branch content.
- **Do NOT assume:** Notices are branch-scoped in the dashboard widget.
- **Fix direction:** Add `where: { createdBy: { branchId } }` or add a `branchId` column directly to the `notices` table.

### BUG-004 — Student document download URL uses a frontend env var from backend code
- **Severity:** MEDIUM
- **Status:** OPEN
- **File:** `apps/backend/src/modules/students/students.service.ts` (download-url handler)
- **Detail:** The download URL is constructed using `process.env.NEXT_PUBLIC_SUPABASE_URL` — a frontend-only environment variable — from within the NestJS backend process. This variable is not part of the backend `.env` schema and may be `undefined` in backend containers, producing a broken URL.
- **Do NOT assume:** Document download works in a containerized backend environment without explicit env setup.
- **Fix direction:** Add a `SUPABASE_URL` backend env var (not `NEXT_PUBLIC_`) to `env.schema.ts` and the backend `.env`.

### BUG-005 — `last_login_at` column is never populated
- **Severity:** LOW
- **Status:** OPEN
- **File:** `apps/backend/src/auth/auth.service.ts` (`generateTokens` method)
- **Detail:** The `users` table has a `last_login_at Timestamptz?` column, but no code ever writes to it — not on login, not on token refresh.
- **Do NOT assume:** `last_login_at` reflects when a user last logged in.

### BUG-006 — Student guardian / enrollment / batch cannot be updated via PATCH
- **Severity:** MEDIUM
- **Status:** OPEN
- **File:** `apps/backend/src/modules/students/students.service.ts` (`update` method ~L275)
- **Detail:** The update service strips `guardians`, `enrollments`, and `batchId` from the DTO before running the Prisma update. These fields are silently ignored if sent. No endpoint exists to update guardians or change a student's batch.
- **Do NOT assume:** PATCH /students/:id can change a student's batch or guardian info.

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

---

## B. Intentionally Incomplete Features

> These are stubs / deferred work. Do NOT treat them as bugs to fix without confirming the business decision.

### STUB-001 — MFA login UI is not built
- **Status:** DEFERRED
- **File:** `apps/frontend/app/login/page.tsx` (line ~34)
- **Detail:** The login page handles `mfa_required: true` in the API response by showing an error message: _"MFA is required but not yet implemented in UI."_ The backend fully implements MFA setup and verification. The frontend needs a second-step token entry screen.
- **What exists:** `POST /auth/mfa/setup`, `POST /auth/mfa/verify` on the backend are complete.
- **What's missing:** The UI screen for the user to enter their 6-digit TOTP code after initial login.

### STUB-002 — SMS provider is a stub
- **Status:** DEFERRED
- **File:** `apps/backend/src/modules/notifications/providers/sms.provider.ts`
- **Detail:** The SMS provider class exists and is called from the `fee-reminders` BullMQ processor, but the actual SMS gateway (Twilio, MSG91, etc.) is not integrated. The `send()` method is a no-op or stub.
- **Impact:** Fee reminder SMS messages to guardians are never actually sent, even when the BullMQ job fires.

### STUB-003 — Data export queue has no consumer
- **Status:** DEFERRED
- **File:** `apps/backend/src/modules/reports/reports.controller.ts` (`POST /reports/export`)
- **Detail:** Calling this endpoint enqueues a job to the BullMQ `data-export` queue. No processor/worker for this queue exists anywhere in the codebase. Jobs accumulate in Redis but are never consumed.
- **Impact:** The "Export" feature in the Reports UI is effectively non-functional. Users get the success message but no download is ever generated.
- **What exists:** `fee-reminders.processor.ts` and `attendance-alerts.processor.ts` exist as examples of how to implement a processor.

### STUB-004 — Privacy module is present but unread/unexplored
- **Status:** UNKNOWN
- **File:** `apps/backend/src/modules/privacy/`
- **Detail:** A `privacy` module directory exists in the backend modules. Its controller and service were not read during documentation extraction. Its purpose and completeness are unknown — may be a GDPR data-deletion handler or a PII masking endpoint.
- **Action:** Read `privacy.controller.ts` and `privacy.service.ts` to determine scope.

### STUB-005 — Attendance-alerts BullMQ processor exists but trigger is unknown
- **Status:** UNKNOWN
- **File:** `apps/backend/src/modules/notifications/processors/attendance-alerts.processor.ts`
- **Detail:** The processor file exists but nothing in the explored codebase was found to enqueue jobs to the `attendance-alerts` queue. The queue may be enqueued from the attendance gateway or a cron — not confirmed.

---

## C. Design Gaps (Not Bugs, But Worth Knowing)

### GAP-001 — Dashboard KPI queries are not cached
- **File:** `apps/backend/src/modules/reports/reports.service.ts`
- **Detail:** A TODO comment in the service says "Ideally use Redis to cache these results for 15 minutes." Every dashboard page load fires 11 parallel Prisma queries. Under load this will be noticeable.

### GAP-002 — `GET /operations/batches` has write side effects
- **File:** `apps/backend/src/modules/operations/operations.service.ts`
- **Detail:** Calling `GET /operations/batches?branchId=<id>` auto-creates any missing standard batches. This is a non-idempotent GET — calling it multiple times is safe (idempotent in outcome), but the side effect on a GET is architecturally unusual and may cause surprises in tests or monitoring.

### GAP-003 — Hostel/mess fees are informational only
- **Detail:** `branches.hostel_fee` and `branches.mess_fee` are stored on the Branch model but are never automatically included in student installment calculations. They appear to be for display/reference only.

### GAP-004 — No global Prisma error filter
- **Detail:** Only Prisma error codes `P2034` (serialization failure) and `P2002` (unique violation) are explicitly caught in the payment service. Other Prisma runtime errors bubble up as raw 500 responses without structured error messages.

### GAP-005 — Batch sort order in auto-creation relies on JS array ordering
- **Detail:** The standard batch order (`7th, 8th, 9th, 10th, 11th, 12th, NEET, JEE`) is defined in a JS array and used to sort the response, not enforced at DB level. Adding non-standard batches may cause ordering surprises.
