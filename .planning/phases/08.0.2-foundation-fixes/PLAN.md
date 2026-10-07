# Phase 8.0.2 Plan
**Title**: Foundation & Backend Fixes

## Overview
Based strictly on the deep brownfield audit (`v2.0-AUDIT-FINDINGS.md`), this phase resolves the critical architectural bottlenecks and bugs in the backend that currently prevent the frontend from operating securely and correctly. No frontend UI components will be built in this phase; the focus is exclusively on the API and authorization foundation.

## Step 1: Resolve CASL Resource Mapping Breakages
1. **Target**: `apps/backend/src/casl/casl-ability.factory.ts`
2. **Action**: 
   - Inspect the exact `AppSubjects` type and existing Prisma Subjects in the codebase.
   - Update the `resourceMap` dictionary to correctly map all missing frontend resource strings (e.g., `inventory`, `payroll`, `timetable`, `rooms`, `teachers`, `subjects`) to their verified Prisma `AppSubjects` equivalents without inventing names.
3. **Verification**: Ensure strict typing holds and no resource silently falls back to a raw string that bypasses RBAC.

## Step 2: Systematize SuperAdmin Branch Isolation
1. **Target**: All Backend Controllers and Services handling branch-scoped data.
2. **Action**:
   - Systematically inspect all controllers/services that accept `branchId` or return branch-scoped data (e.g. Students, Fees, Exams, Operations).
   - Ensure SuperAdmin must use an explicit active branch context when operating on branch-scoped data.
   - Prevent accidental mixed-branch responses when `branchId` is omitted.
   - Ensure normal users remain strictly restricted to their assigned branch.
   - Do not weaken CASL authorization.
3. **Testing**: Write unit/integration tests proving a SuperAdmin requesting branch A does not accidentally receive branch B data, and normal users cannot cross branches.

## Step 3: Eliminate `GET /operations/batches` Side-Effects (GAP-002)
1. **Target**: `apps/backend/src/modules/operations/operations.controller.ts`
2. **Action**: Remove the `this.prisma.batch.createMany` side-effect block entirely from the `GET /operations/batches` endpoint.
3. **Migration**: Move the auto-creation logic into a dedicated, idempotent `POST /operations/batches/init` endpoint protected by `Action.Manage, 'Branch'`.
4. **Testing**: Add tests verifying `GET /operations/batches` is completely side-effect free.

## Step 4: Resolve Student Relation Loss on Update (BUG-006)
1. **Target**: `apps/backend/src/modules/students/students.service.ts` (`update` method)
2. **Action**: 
   - Stop discarding `batchId`, `guardians`, and `enrollments` from the incoming DTO.
   - Implement relational updates within an appropriate Prisma transaction.
   - Validate guardian ownership and branch isolation before updating/upserting.
   - Ensure an enrollment cannot accidentally be moved across branches.
   - Ensure failed relational operations roll back the complete student update.
3. **Testing**: Add tests for successful relation updates, unauthorized/cross-branch attempts, and transaction rollback.

## Step 5: Secure WebSocket Authentication (STUB-006)
1. **Targets**: `apps/backend/src/modules/notifications/notifications.gateway.ts` (and any other active gateways)
2. **Action**:
   - Inspect the existing Phase 7.2.4 WebSocket authentication implementation.
   - Verify the exact JWT cookie name used by the existing auth system (e.g., `accessToken`).
   - Parse the `accessToken` directly from the standard HTTP `client.handshake.headers.cookie` string using existing cookie parsing infrastructure (do not introduce duplicate dependencies).
   - Preserve the existing unauthenticated rejection behavior and close code.
   - Do not regress the Phase 7.2.4 security model.
3. **Testing**: Add tests for valid HttpOnly-cookie authentication, missing cookie, invalid/expired JWT, and unauthorized connection.

## Step 6: Final Verification & Tests
1. Run backend typecheck (`tsc --noEmit`).
2. Run linter (`eslint`).
3. Run backend build (`nest build`).
4. Execute all newly added tests:
   - Branch-isolation tests for SuperAdmin and Users.
   - Prisma relation/transaction tests for Student updates (`BUG-006`).
   - WebSocket authentication tests (valid, missing, invalid).
   - Verify `GET /operations/batches` side-effect absence.
