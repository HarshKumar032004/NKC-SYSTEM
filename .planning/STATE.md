---
gsd_state_version: 1.0
milestone: v5.0
milestone_name: Phase 11.0 Security, Student Lifecycle Integrity & Multi-Branch Correctness
status: in_progress
last_updated: "2026-10-15T20:23:00.000Z"
progress:
  total_phases: 4
  completed_phases: 0
  total_plans: 0
  completed_plans: 0
  percent: 0
---

# NKC IMS - State

## Project Reference
See: `.planning/PROJECT.md` (updated 2026-10-15)

**Core value:** Multi-branch, multi-tenant coaching institute management system with strict CASL branch isolation, integer currency, zero-downtime operations, and verified zero regressions.  
**Current focus:** Ready to plan and execute Phase 11.0.1 (`/gsd-plan-phase 11.0.1`).

## Active Milestone v5.0 Overview
- **Phase 11.0.1 (WebSocket Security & Fastify HttpOnly-Cookie Authentication - STUB-006)**: PENDING
  - Scope: RFC-compliant cookie extraction in Socket.IO handshake, JWT verification, strict origin CORS with `credentials: true`, close code `4001` on rejection, user/branch room authorization.
- **Phase 11.0.2 (SuperAdmin Active-Branch Isolation & Tenancy Context - GAP-006)**: PENDING
  - Scope: Active branch required for SuperAdmin mutations, "All Branches" restricted to approved read-only aggregate views, `x-branch-id` header support in `@ActiveBranch()`, `tenantAls` RLS propagation, frontend cache isolation on switch.
- **Phase 11.0.3 (Student Lifecycle Integrity, Dedicated Endpoints & Guardian Upserts - BUG-006)**: PENDING
  - Scope: `POST /students/:id/transfer-batch` with branch validation and `@@unique([studentId, batchId])` upsert, `PATCH /students/:id/status` with enrollment cascade, non-destructive guardian updates, invoice/ledger immutability, UI controls.
- **Phase 11.0.4 (End-to-End Verification & Zero-Regression Safety)**: PENDING
  - Scope: Unit tests for WebSocket auth and student lifecycle, 100% green existing 17 backend unit tests + 6 Playwright E2E tests, new Playwright E2E suites for cookie WebSockets, SuperAdmin branch switching, and student batch/status updates.

## Next Steps
Run `/gsd-plan-phase 11.0.1` to generate the execution plan for Phase 11.0.1.
