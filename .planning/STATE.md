---
gsd_state_version: 1.0
milestone: v6.0
milestone_name: Phase 12.0 Production Completeness & Business Workflow Integrity
status: in-progress
last_updated: "2026-10-16T12:05:00.000Z"
progress:
  total_phases: 4
  completed_phases: 0
  total_plans: 4
  completed_plans: 0
  percent: 0
---

# NKC IMS - State

## Project Reference
See: `.planning/PROJECT.md` (updated 2026-10-16)

**Core value:** Multi-branch, multi-tenant coaching institute management system with strict CASL branch isolation, integer currency, zero-downtime operations, and verified zero regressions.  
**Current focus:** Milestone v6.0 initialized. Awaiting user review and approval before planning Phase 12.0.1.

## Active Milestone v6.0 Overview
- **Phase 12.0.1 (Security, PII Protection & Global Role Route Authorization)**: PENDING
  - Scope: CASL authorization on `GET /privacy/export/:studentId`, refactor invalid `findUnique` on composite `(id, branchId)` to `findFirst({ where: { id, branchId, deletedAt: null } })` in privacy and exams services, `@AllowGlobalBranchAccess()` on `GET /users/roles`, and atomic `users.last_login_at` update on successful authentication.
- **Phase 12.0.2 (Attendance Workflow Integrity & Absent Alert Coupling - STUB-005)**: PENDING
  - Scope: Connect committed `ABSENT` attendance records in `markBulkAttendance` to the BullMQ `attendance-alerts` queue with branch-scoped jobs, primary/secondary guardian resolution with phone validation, multi-session date deduplication, and truthful delivery status recording in `AttendanceAlertsProcessor`.
- **Phase 12.0.3 (Financial Integrity, Boarding Fees & Report-Card PDF Scoping - GAP-003)**: PENDING
  - Scope: Automatically calculate and generate integer paise installments for hostel and mess fees when students are enrolled with `isHosteler: true` using `branch.hostelFee` and `branch.messFee`. Preserve historical ledger immutability and prevent duplicate charges on updates or transfers. Verify and enforce branch-scoped `findFirst` queries and resilient R2 presigned URL handling in `generateReportCardPdf`.
- **Phase 12.0.4 (Conditional SMS Architecture & End-to-End Zero Regression - STUB-002)**: PENDING
  - Scope: Pluggable SMS provider interface with strict phone number normalization (E.164 / Indian 10-digit mobile validation) and an explicitly labeled `MockSmsProvider` adapter for development/test environments, keeping live telecom dispatch conditional upon provider credentials. Add `**/*.spec.ts` exclusion to backend `tsconfig.json`. Execute the complete regression quality gate: retaining all 78 baseline backend tests plus new unit tests, 0 frontend/backend TypeScript errors, and all 15 Playwright E2E tests passing.

## Next Steps
Review and approve the Milestone v6.0 initialization, then proceed with `/gsd-plan-phase 12.0.1`.
