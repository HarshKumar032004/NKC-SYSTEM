# Requirements: NKC IMS (v5.0)

**Defined:** 2026-10-15  
**Core Value:** Multi-branch, multi-tenant coaching institute management system with strict CASL branch isolation, integer currency, zero-downtime operations, and verified zero regressions.

---

## v1 Requirements

### 1. WebSocket Security & Cookie Handshake (STUB-006)
- [ ] **WS-01**: Browser Socket.IO clients authenticate using the existing Fastify HttpOnly `accessToken` cookie from `client.handshake.headers.cookie`. General `handshake.auth.token` fallback is explicitly excluded.
- [ ] **WS-02**: Gateway verifies JWT signature, expiration, and required claims (`sub`, `email`, `role`, `branchId`), attaching verified payload to `client.data.user`.
- [ ] **WS-03**: WebSocket gateways (`NotificationsGateway`, `AttendanceGateway`) configure CORS with explicit origin matching (`FRONTEND_URL` / `http://localhost:3000`) and `credentials: true`.
- [ ] **WS-04**: Gateway rejects unauthorized connections (missing token, malformed signature, expired token) using Socket.IO-supported rejection behavior (close code `4001` Unauthorized).
- [ ] **WS-05**: Gateways enforce room subscription boundaries: `NotificationsGateway` joins private `user_${sub}`; `AttendanceGateway` permits joining `branch_${branchId}` only if `user.branchId === branchId` or `user.role === 'SUPER_ADMIN'`.

### 2. SuperAdmin Branch Isolation & Tenancy Context (GAP-006)
- [ ] **BR-01**: SuperAdmin requires an explicitly selected and validated active branch for student, batch, and operational mutations.
- [ ] **BR-02**: "All Branches" mode is permitted only for explicitly approved read-only aggregate reporting and global branch-administration views.
- [ ] **BR-03**: `@ActiveBranch()` decorator inspects `request.headers['x-branch-id']` alongside query, body, and params, and validates that the requested branch exists in the database.
- [ ] **BR-04**: `x-branch-id` never bypasses server-side role, resource, or branch authorization; non-superadmins attempting cross-branch access are rejected with `403 Forbidden`.
- [ ] **BR-05**: `TenantInterceptor` populates `branchId` in `tenantAls` when `SUPER_ADMIN` provides an active branch, enforcing transaction-scoped PostgreSQL RLS (`set_config('app.current_branch_id', ..., true)`).
- [ ] **BR-06**: Frontend `apiClient` sends `x-branch-id: activeBranchId` across all HTTP methods for `SUPER_ADMIN`, and `useAuthStore.setBranchId` invalidates/isolates query caches to prevent cross-branch data flashes.

### 3. Student Lifecycle & Financial Integrity (BUG-006)
- [ ] **STU-01**: Dedicated endpoint `POST /students/:id/transfer-batch` validates target batch belongs to student's active branch (rejecting cross-branch batch with `400 Bad Request`), marks previous active enrollment as `TRANSFERRED`, and safely upserts target enrollment on `@@unique([studentId, batchId])` without duplicate key errors.
- [ ] **STU-02**: Dedicated endpoint `PATCH /students/:id/status` validates transitions (`ENROLLED`, `SUSPENDED`, `ALUMNI`, `WITHDRAWN`) and cascades status to active enrollments (`DROPPED`, `COMPLETED`) non-destructively.
- [ ] **STU-03**: All historical invoices, installments, payments, and ledger records are preserved during student suspension or withdrawal; cancel only eligible pending automated fee reminder jobs, handling retries safely.
- [ ] **STU-04**: Non-destructive guardian updates in `PATCH /students/:id` preserve guardian database IDs with student ownership validation, without imposing artificial domain rules unsupported by existing schemas.
- [ ] **STU-05**: Frontend student edit and detail pages provide active batch selector, status controls, enrollment history timeline, and guardian management forms.

### 4. Verification & Zero Regressions
- [ ] **REG-01**: Unit tests cover WebSocket cookie authentication (valid, missing, expired, malformed), room access, batch transfer constraints, student status transitions, and guardian updates.
- [ ] **REG-02**: 100% green status is retained across all 17 existing backend unit tests and all 6 existing Playwright E2E tests.
- [ ] **REG-03**: Dedicated Playwright E2E test coverage validates WebSocket authentication with HttpOnly cookies, SuperAdmin branch switching with query cache invalidation, and student batch/status updates.

---

## Out of Scope

| Feature | Reason |
|---------|--------|
| SMS Gateway Provider Integration (`STUB-002`) | Deferred until required provider credentials and operational contracts are confirmed. |
| General Non-Browser WebSocket Auth Token Fallback | Explicitly excluded per user directive; browser clients authenticate strictly via HttpOnly cookies. |
| Altering / Deleting Historical Invoices on Suspension | Prohibited; accounting and financial audit integrity requires immutable invoices and payment ledgers. |
| Hard Database Resets / Schema Resets | Zero destructive resets; schema migrations and constraints must be strictly backwards-compatible. |

---

## Traceability

| Requirement | Phase | Status |
|-------------|-------|--------|
| WS-01 | Phase 11.0.1 | Pending |
| WS-02 | Phase 11.0.1 | Pending |
| WS-03 | Phase 11.0.1 | Pending |
| WS-04 | Phase 11.0.1 | Pending |
| WS-05 | Phase 11.0.1 | Pending |
| BR-01 | Phase 11.0.2 | Pending |
| BR-02 | Phase 11.0.2 | Pending |
| BR-03 | Phase 11.0.2 | Pending |
| BR-04 | Phase 11.0.2 | Pending |
| BR-05 | Phase 11.0.2 | Pending |
| BR-06 | Phase 11.0.2 | Pending |
| STU-01 | Phase 11.0.3 | Pending |
| STU-02 | Phase 11.0.3 | Pending |
| STU-03 | Phase 11.0.3 | Pending |
| STU-04 | Phase 11.0.3 | Pending |
| STU-05 | Phase 11.0.3 | Pending |
| REG-01 | Phase 11.0.4 | Pending |
| REG-02 | Phase 11.0.4 | Pending |
| REG-03 | Phase 11.0.4 | Pending |

**Coverage:**
- v1 requirements: 19 total
- Mapped to phases: 19
- Unmapped: 0 ✓
