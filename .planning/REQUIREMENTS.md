# Requirements: NKC IMS (v6.0)

**Defined:** 2026-10-16  
**Milestone:** v6.0 — Production Completeness & Business Workflow Integrity  
**Core Value:** Multi-branch, multi-tenant coaching institute management system with strict CASL branch isolation, integer currency, zero-downtime operations, and verified zero regressions.

---

## v1 Requirements

### 1. Security & Tenant Correctness
- [x] **SEC-01**: Protect student PII export endpoint `GET /privacy/export/:studentId` with CASL policies guard (`@CheckPolicies((ability) => ability.can(Action.Read, 'Student'))`) and verify caller branch authorization or SuperAdmin role.
- [x] **SEC-02**: Fix invalid Prisma `findUnique` queries using non-unique composite filters `{ id, branchId }` across `privacy.service.ts` (`exportStudentPii`) and `exams.service.ts` (`generateReportCardPdf`, `getExam`), replacing them with `findFirst({ where: { id, branchId, deletedAt: null } })`.
- [x] **SEC-03**: Annotate `GET /users/roles` in `UsersController` with `@AllowGlobalBranchAccess()`, permitting SuperAdmin to retrieve global system roles without an active branch context.
- [x] **SEC-04**: Update `users.last_login_at` in PostgreSQL only upon successful full authentication (direct password login when MFA is not required, and successful TOTP / backup code verification in `verifyMfa()`).

### 2. Attendance Workflow Integrity (STUB-005)
- [ ] **ATT-01**: In `AttendanceService.markBulkAttendance`, detect student records marked with `status: 'ABSENT'` within committed database transactions and enqueue corresponding branch-scoped jobs to BullMQ `attendance-alerts` queue.
- [ ] **ATT-02**: Resolve student primary and secondary guardians with verified phone numbers, deduplicating recipients to prevent duplicate notifications for multi-session absences on the same date.
- [ ] **ATT-03**: Hardened `AttendanceAlertsProcessor` records truthful delivery statuses in `Notification` records (`DELIVERED` only on actual provider delivery, `FAILED` on provider failure, `SIMULATED` on mock adapter) and enforces safe retry behavior without re-dispatching already-delivered messages.

### 3. Financial Integrity & Boarding Fees (GAP-003)
- [ ] **FEE-01**: When a student is created or enrolled with `isHosteler: true`, automatically calculate and generate hostel and mess fee installments based on `branch.hostelFee` and `branch.messFee`.
- [ ] **FEE-02**: Store all hostel and mess amounts as integer paise (`Int`), enforce branch isolation, preserve historical financial records, and prevent duplicate installment generation on student updates or batch transfers.

### 4. Report-Card PDF Verification & Scoping
- [ ] **REP-01**: Enforce multi-tenant branch scoping on `generateReportCardPdf` via `findFirst` queries ensuring student and exam belong to the active branch and active student status (`deletedAt: null`).
- [ ] **REP-02**: Harden report-card PDF generation and R2 storage upload against storage connection/signing failures, returning clear structured error responses when object storage is unreachable.

### 5. Conditional SMS Readiness & Regression Quality Gate (STUB-002)
- [ ] **SMS-01**: Provide a pluggable SMS provider interface with strict phone number normalization (E.164 / Indian 10-digit mobile validation) and an explicitly labeled `MockSmsProvider` adapter for development/test environments.
- [ ] **SMS-02**: Live external SMS telecom delivery is strictly conditional upon configured provider credentials in `env.schema.ts`; simulated or mock dispatches must never be reported as real telecom delivery (`status: 'SIMULATED'`).
- [ ] **REG-01**: Retain 100% green pass rate across the 78-test backend baseline and add focused unit tests for all new behaviors (PII guard, `findFirst` queries, `lastLoginAt` update, attendance alerts producer, hostel fee installment calculation, and mock SMS adapter).
- [ ] **REG-02**: Retain 0 TypeScript compilation errors across frontend (`tsc -p tsconfig.json --noEmit`) and add `**/*.spec.ts` exclusion to backend `tsconfig.json` so backend `tsc --noEmit` passes cleanly.
- [ ] **REG-03**: Retain 100% green pass rate across all 15 existing Playwright tests in 9 suites, adding dedicated E2E tests for attendance alerts, roles global loading, and student boarding fee calculations.

---

## Out of Scope

| Feature | Reason |
|---------|--------|
| Live External SMS Gateway Provider Registration | Deferred until live provider credentials (Twilio/MSG91/Fast2SMS) and DLT registration are confirmed by institute administration. |
| Automatic WhatsApp Cloud API Key Provisioning | Deferred; WhatsApp provider runs mock/dev mode until Meta Cloud API credentials are provided. |
| Hard Database Drops / Table Drops | Strictly prohibited; all schema fields, historical ledgers, and existing migrations must remain intact. |
| Retroactive Boarding Fee Invoicing for Existing Students | Prohibited; historical student fee ledgers are immutable. Hostel/mess installments apply only to newly enrolled or explicitly configured boarding students. |

---

## Traceability

| Requirement | Phase | Status |
|-------------|-------|--------|
| SEC-01 | Phase 12.0.1 | Complete |
| SEC-02 | Phase 12.0.1 | Complete |
| SEC-03 | Phase 12.0.1 | Complete |
| SEC-04 | Phase 12.0.1 | Complete |
| ATT-01 | Phase 12.0.2 | Pending |
| ATT-02 | Phase 12.0.2 | Pending |
| ATT-03 | Phase 12.0.2 | Pending |
| FEE-01 | Phase 12.0.3 | Pending |
| FEE-02 | Phase 12.0.3 | Pending |
| REP-01 | Phase 12.0.3 | Pending |
| REP-02 | Phase 12.0.3 | Pending |
| SMS-01 | Phase 12.0.4 | Pending |
| SMS-02 | Phase 12.0.4 | Pending |
| REG-01 | Phase 12.0.4 | Pending |
| REG-02 | Phase 12.0.4 | Pending |
| REG-03 | Phase 12.0.4 | Pending |

**Coverage:**
- v1 requirements: 16 total
- Mapped to phases: 16
- Unmapped: 0 ✓
