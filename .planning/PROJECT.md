# NKC Institute Management System (NKC IMS)

## Purpose
NKC IMS is a multi-branch, multi-tenant SaaS platform for coaching institutes (K-12 + IIT-JEE/NEET). It manages the full student lifecycle: admissions (lead CRM), enrolment, fees, attendance, exams, timetable, HR/payroll, inventory, and maintenance — across multiple institute branches from a single installation. 

## Key Actors
- **Staff**: Scoped strictly to their branch's data.
- **SUPER_ADMIN**: Sees everything across all branches.

## Tech Stack
- **Frontend**: Next.js 15 (App Router), TypeScript, Tailwind CSS, shadcn/ui, Zustand, TanStack React Query v5
- **Backend**: NestJS v10, Fastify, TypeScript, Prisma ORM
- **Database**: PostgreSQL 16 via PgBouncer
- **Infrastructure**: Redis 7 (ioredis), BullMQ (Cache/Queues), Cloudflare R2 / Supabase Storage (Files)
- **Monorepo**: Turborepo + pnpm workspaces

## Non-Negotiable Rules
1. **Integer Currency**: All monetary values are stored as integers (paise). ₹500 = `50000`.
2. **Branch Isolation**: Every domain query must include a `branchId` filter for non-super-admins.
3. **Soft Deletes**: Use `deleted_at` for soft-delete tables (`students`, `enrollments`, `fee_invoices`). Never hard-delete.
4. **Payment Idempotency**: Payment processing requires an `Idempotency-Key` header (UUID) deduplicated via Redis.
5. **Exact Payments Only**: Payment amounts must exactly equal remaining due; partial payments are disabled.
6. **Refresh Token Rotation**: JTI-based token rotation; refresh deletes the old Redis key and issues a new pair.

For deep documentation, refer to the `docs/` folder, specifically `docs/brain.md`, `docs/schema.md`, and `docs/known-issues.md`.

## Current State
- **v4.0 (Phase 10.0 Production Readiness & Operational Reliability)**: Shipped and verified. Enterprise operational readiness and reliability achieved: parameterized RLS database context (`$queryRaw` template literals), global Prisma exception mapping (`P2002`, `P2025`, `P2003`) with production error sanitization, expanded Fastify CORS headers, dual `/health/live` and `/health/ready` probes with active PostgreSQL and Redis pings, graceful termination shutdown hooks, standardized BullMQ retry backoffs with 7-day failed retention, 15-minute Redis caching for branch dashboard KPIs (`GAP-001`) with automated invalidation, container modernization to Node 20 LTS, automated disaster recovery scripts (`scripts/backup-db.sh`, `scripts/restore-db.sh`), and 100% green verified Playwright E2E test suite.

<details>
<summary>Archived States</summary>
- **v3.0 (Phase 9.0 Production Stability & E2E Reliability)**: Shipped and verified. Full-suite automated Playwright E2E test coverage across all core domains (Admissions CRM, Student Lifecycle, Timetable Conflicts, HR/Payroll, Exams Grading) running against an isolated PostgreSQL test environment with live TOTP MFA authentication. Non-destructive Guardian upserts with ownership validation enforced.
- **v2.0 (Phase 8.0 Frontend Completeness & E2E Verification)**: Shipped and verified. The frontend is fully connected to the backend API, RBAC/CASL is strictly enforced in the UI, and all hardcoded mocks across Admissions, HR, Timetable, and Exams have been successfully eliminated.
- **v1.0 (Phase 7.2 Backend Modernization)**: Shipped and verified. Critical data integrity constraints, storage security, queue-based data exports, and backend architecture hardening are completed.
</details>

## Next Milestone Goals
- **v5.0 (Phase 11.0 Security, Student Lifecycle Integrity & Multi-Branch Correctness)**: Deliver enterprise-grade WebSocket authentication via HttpOnly cookies (`STUB-006`), non-destructive student guardian/batch/status update lifecycle with dedicated endpoints (`BUG-006`), and strict SuperAdmin active-branch isolation and tenancy context (`GAP-006`), verified by automated unit and Playwright regression suites.
