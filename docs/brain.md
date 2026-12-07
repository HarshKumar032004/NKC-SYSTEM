> Last verified against codebase: 2026-12-07
> Update this file when: the fundamental architecture changes, a new non-negotiable rule is added, or the vocabulary shifts.

# NKC IMS — Brain (AI Entry Point)

## What This Is

NKC IMS (NKC Institute Management System) is a multi-branch, multi-tenant SaaS platform for coaching institutes (K-12 + IIT-JEE/NEET). It manages the full student lifecycle: admissions (lead CRM), enrolment, fees, attendance, exams, timetable, HR/payroll, inventory, and maintenance — across multiple institute branches from a single installation. Staff at each branch see only their branch's data; a SUPER_ADMIN sees everything.

## Tech Stack

| Layer | Technology |
|---|---|
| Frontend | Next.js 15 (App Router), TypeScript, Tailwind CSS, shadcn/ui |
| State | Zustand (auth), TanStack React Query v5 (server state) |
| HTTP client | Axios + interceptors (auto token refresh) |
| Backend | NestJS v10, Fastify, TypeScript |
| Database | PostgreSQL 16 via PgBouncer (port 6432) |
| ORM | Prisma |
| Cache / queues | Redis 7 (ioredis), BullMQ |
| Authorization | CASL (`@casl/ability` + `@casl/prisma`) |
| File storage | Cloudflare R2 (system PDFs) + Supabase Storage (student docs) |
| Email | Resend API via `EmailService` |
| Monorepo | Turborepo + pnpm workspaces |

---

## Non-Negotiable Rules

> These must NEVER be changed silently. Any refactor touching these requires explicit human approval.

1. **All monetary values are stored as integers (paise/cents).** ₹500 = `50000`. Never float. Display by dividing by 100. All `salary`, `amount`, `fee`, `price` DB columns are `Int`.

2. **Every domain query must include a `branchId` filter.** Non-SUPER_ADMIN users are strictly scoped to their branch. CASL enforces `{ branchId: user.branchId }` AND services add it explicitly (defense-in-depth). Removing either layer is a data-isolation breach.

3. **SUPER_ADMIN has `can('manage', 'all')` — no branch restrictions.** Code that checks role must handle this case; do not add branch filters that apply to SUPER_ADMIN.

4. **Soft-delete tables must never be hard-deleted.** Tables with `deleted_at`: `students`, `enrollments`, `fee_invoices`. All queries on these must add `deletedAt: null`. Use `update({ deletedAt: now() })`, never `delete()`.

5. **Payment processing requires an `Idempotency-Key` header** (UUID). Redis `SETNX` enforces deduplication. Never remove this from the pay endpoint.

6. **Payment amounts must not exceed remaining due (`0 < amount <= remainingDue`).** Partial and full installment settlements (`PARTIALLY_PAID` / `PAID`) are supported with `Serializable` transaction isolation and Redis idempotency; overpayments (`amount > remainingDue`) trigger a security alert email + 400 error.

7. **Refresh token rotation is JTI-based.** Each refresh DELetes the old Redis key and issues a new pair. The `jti` claim must stay in all refresh tokens.

8. **All new passwords must pass the HIBP check** via `utils/pwned-password.util.ts`. Never bypass.

9. **Materialized views are NOT managed by Prisma migrations.** Created manually via `prisma/migrations/materialized_views.sql`. Code gracefully falls back if they don't exist yet.

10. **`audit_logs` is append-only.** Never add UPDATE/DELETE against it. No `updated_at` by design.

---

## Vocabulary

| Term | Definition |
|---|---|
| **Branch** | A physical institute location; top-level multi-tenant isolation unit |
| **Student** | Enrolled person; auto-generated enrollment number: `NKC-<branchPrefix>-<year>-<seq4>` |
| **Lead** | Prospective student in CRM pipeline; moves through a strict state machine |
| **Enrollment** | Junction: Student ↔ Batch; soft-deletable |
| **Batch** | A class group tied to a Course (e.g. "10th", "NEET") |
| **Fee Structure** | Named fee template with integer paise breakdown (`tuitionAmount`, `hostelAmount`, `messAmount`, `otherAmount`, `totalAmount`, `defaultInstallments`); optionally linked to Course/Batch/Session |
| **Installment** | A slice of a Fee Structure (or `INVENTORY_ITEM` charge) owed by a specific student; dynamically evaluates overdue status |
| **InventoryIssuance** | Atomic log of stock movements (`STUDENT_ISSUE`, `INTERNAL_USE`, `RESTOCK`, `ADJUSTMENT`); paid student issues auto-create a linked `FeeInstallment` |
| **PaymentTransaction** | A single payment event; always `SUCCESS` when created |
| **Receipt** | Document for a transaction; number format: `REC/<BRANCH_CODE>/<YEAR>/<SEQ4>` |
| **TeacherProfile** | HR record for a teacher; `userId` is nullable (can exist without login) |
| **PayrollRecord** | Monthly pay record; unique on `(teacherId, month, year)` |
| **SUPER_ADMIN** | Role with unrestricted access; bypasses all branch isolation |
| **Enrollment number** | `NKC-<first4charsOfBranchUUID>-<year>-<4digitSeq>` |
| **Receipt number** | `REC/<BRANCHCODE_UPPER>/<YEAR>/<SEQ4>` |

---

## File Index

| File | Open when you need to… |
|---|---|
| [`schema.md`](schema.md) | Understand DB tables, columns, relationships, enums, constraints |
| [`docs.md`](docs.md) | Understand a specific page, API endpoint, or business logic rule |
| [`runbook.md`](runbook.md) | Set up locally, run migrations, debug environment issues |
| [`known-issues.md`](known-issues.md) | Check if a bug is known; see what is intentionally incomplete |
| [`conventions.md`](conventions.md) | Understand naming, folder structure, or how to add new code |
| [`decisions.md`](decisions.md) | Understand *why* a design choice was made before changing it |
