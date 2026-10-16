# NKC IMS - Roadmap

## Archived Milestones
- [v1.0 (Phase 7.2 Backend Modernization)](./milestones/v1.0-ROADMAP.md)
- [v2.0 (Phase 8.0 Frontend Completeness & E2E Verification)](./milestones/v2.0-ROADMAP.md)
- [v3.0 (Phase 9.0 Production Stability & E2E Reliability)](./milestones/v3.0-ROADMAP.md)
- [v4.0 (Phase 10.0 Production Readiness & Operational Reliability)](./milestones/v4.0-ROADMAP.md)
- [v5.0 (Phase 11.0 Security, Student Lifecycle Integrity & Multi-Branch Correctness)](./milestones/v5.0-ROADMAP.md)

---

## Phase 12.0: Production Completeness & Business Workflow Integrity
 
**Status**: In Progress  
**Milestone**: v6.0
 
### 12.0.1: Security, PII Protection & Global Role Route Authorization
- **Status**: Completed (2026-10-16)
- **Goal**: Lock down student PII export endpoint `GET /privacy/export/:studentId` with CASL policies guard and branch ownership checks. Refactor invalid Prisma `findUnique` calls using non-unique composite filters `{ id, branchId }` in `privacy.service.ts` and `exams.service.ts` to `findFirst({ where: { id, branchId, deletedAt: null } })`. Annotate `GET /users/roles` with `@AllowGlobalBranchAccess()` to allow SuperAdmin global role retrieval without branch context. Atomically update `users.last_login_at` in PostgreSQL upon successful full authentication (password login and MFA verification).
- **Requirements**: `SEC-01`, `SEC-02`, `SEC-03`, `SEC-04`
- **Dependencies**: None (builds on v5.0 foundations)

### 12.0.2: Attendance Workflow Integrity & Absent Alert Coupling (STUB-005)
- **Status**: Pending
- **Goal**: Connect committed `status: 'ABSENT'` attendance records in `AttendanceService.markBulkAttendance` to the BullMQ `attendance-alerts` queue. Implement branch-scoped job enqueuing, primary/secondary guardian resolution with phone validation, multi-session date deduplication, and truthful delivery status recording (`DELIVERED`, `FAILED`, `SIMULATED`) in `AttendanceAlertsProcessor`.
- **Requirements**: `ATT-01`, `ATT-02`, `ATT-03`
- **Dependencies**: 12.0.1

### 12.0.3: Financial Integrity, Boarding Fees & Report-Card PDF Scoping (GAP-003)
- **Status**: Pending
- **Goal**: Automatically calculate and generate integer paise installments for hostel and mess fees when students are enrolled with `isHosteler: true` using `branch.hostelFee` and `branch.messFee`. Preserve historical ledger immutability and prevent duplicate charges on updates or transfers. Verify and enforce branch-scoped `findFirst` queries and resilient R2 presigned URL handling in `generateReportCardPdf`.
- **Requirements**: `FEE-01`, `FEE-02`, `REP-01`, `REP-02`
- **Dependencies**: 12.0.1

### 12.0.4: Conditional SMS Architecture & End-to-End Zero Regression (STUB-002)
- **Status**: Pending
- **Goal**: Deliver a pluggable SMS provider interface with strict phone number normalization (E.164 / Indian 10-digit mobile validation) and an explicitly labeled `MockSmsProvider` adapter for development/test environments, keeping live telecom dispatch conditional upon provider credentials. Add `**/*.spec.ts` exclusion to backend `tsconfig.json`. Execute the complete regression quality gate: retaining all 78 baseline backend tests plus new unit tests, 0 frontend/backend TypeScript errors, and all 15 Playwright E2E tests passing.
- **Requirements**: `SMS-01`, `SMS-02`, `REG-01`, `REG-02`, `REG-03`
- **Dependencies**: 12.0.1, 12.0.2, 12.0.3
