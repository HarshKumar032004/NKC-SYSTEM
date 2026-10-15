# NKC IMS - Roadmap

## Archived Milestones
- [v1.0 (Phase 7.2 Backend Modernization)](./milestones/v1.0-ROADMAP.md)
- [v2.0 (Phase 8.0 Frontend Completeness & E2E Verification)](./milestones/v2.0-ROADMAP.md)
- [v3.0 (Phase 9.0 Production Stability & E2E Reliability)](./milestones/v3.0-ROADMAP.md)
- [v4.0 (Phase 10.0 Production Readiness & Operational Reliability)](./milestones/v4.0-ROADMAP.md)

---

## Phase 11.0: Security, Student Lifecycle Integrity & Multi-Branch Correctness
 
**Status**: Completed (2026-10-15)  
**Milestone**: v5.0
 
### 11.0.1: WebSocket Security & Fastify HttpOnly-Cookie Authentication (STUB-006)
- **Status**: Completed (2026-10-15)
- **Goal**: Enforce RFC-compliant WebSocket authentication extracting `accessToken` from Fastify HttpOnly cookies in Socket.IO handshake headers. Ban client-readable token fallbacks, configure strict origin CORS with `credentials: true`, reject unauthorized attempts with close code `4001`, and scope room subscriptions to authenticated user rooms and authorized branch rooms.  
- **Requirements**: `WS-01`, `WS-02`, `WS-03`, `WS-04`, `WS-05`  
- **Dependencies**: None (builds directly on Fastify cookie authentication)

### 11.0.2: SuperAdmin Active-Branch Isolation & Tenancy Context (GAP-006)
- **Status**: Completed (2026-10-15)
- **Goal**: Require explicit, validated active-branch context for all SuperAdmin mutations while restricting "All Branches" mode to approved read-only aggregate views. Support `x-branch-id` in `@ActiveBranch()`, populate `tenantAls` with transaction-scoped RLS for SuperAdmin in `TenantInterceptor`, propagate `x-branch-id` in frontend `apiClient` across all HTTP verbs, and invalidate React Query caches on branch switch to eliminate cross-tenant data flashes.  
- **Requirements**: `BR-01`, `BR-02`, `BR-03`, `BR-04`, `BR-05`, `BR-06`  
- **Dependencies**: 11.0.1

### 11.0.3: Student Lifecycle Integrity, Dedicated Endpoints & Guardian Upserts (BUG-006)
- **Status**: Completed (2026-10-15)
- **Goal**: Implement dedicated endpoints for student batch transfers (`POST /students/:id/transfer-batch`) with branch validation and `@@unique([studentId, batchId])` upsert logic, and student status transitions (`PATCH /students/:id/status`) with enrollment cascades. Preserve all historical financial invoices and ledger records, cancel only eligible pending fee reminder jobs safely, enforce non-destructive guardian updates in `PATCH /students/:id`, and deliver comprehensive UI controls on student edit and detail pages.  
- **Requirements**: `STU-01`, `STU-02`, `STU-03`, `STU-04`, `STU-05`  
- **Dependencies**: 11.0.2

### 11.0.4: End-to-End Verification & Zero-Regression Safety
- **Status**: Completed (2026-10-15)
- **Goal**: Execute comprehensive unit tests for WebSocket auth, branch isolation, batch transfers, and student status changes. Retain 100% green status across all 17 existing backend unit tests and 6 existing Playwright E2E suites, and implement new Playwright E2E test specs verifying WebSocket HttpOnly cookie connection, SuperAdmin branch switching with query cache isolation, and student batch/status updates.  
- **Requirements**: `REG-01`, `REG-02`, `REG-03`  
- **Dependencies**: 11.0.1, 11.0.2, 11.0.3
