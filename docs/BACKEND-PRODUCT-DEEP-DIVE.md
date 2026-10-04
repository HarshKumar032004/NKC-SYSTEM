# NKC IMS — BACKEND PRODUCT DEEP DIVE & READINESS AUDIT

## 1. Executive Summary
This document serves as the authoritative truth map for the NKC IMS backend, generated through a read-only investigation of the current source code (`apps/backend` and `apps/frontend`). The system is architected as a robust, multi-tenant (branch-isolated) NestJS application backed by PostgreSQL (via Prisma) and Redis. It enforces access control primarily through `@casl/ability` and JWT-based session management using `HttpOnly` cookies.

While core infrastructure (Auth, Branch routing, payment idempotency) is sound, several critical functional gaps and security vulnerabilities exist in the current implementation. Specifically, document storage relies on a public Supabase bucket, and data exports generate mock data rather than executing real queries. Crucially, while CASL is active, services manually filter `branchId` rather than leveraging safe, centralized Prisma CASL extensions, presenting an IDOR risk on nested relations. This document maps these realities and sets the baseline for the upcoming backend modernization effort.

## 2. Complete Application/Module Map
- **Auth**: Manages JWTs, Argon2 hashing, MFA (TOTP), and lockouts.
- **Admissions**: Lead tracking, follow-ups, conversion state-machine.
- **Students**: Core student CRM, guardians, enrollments, documents metadata.
- **Fees**: Fee structures, student ledgers, transaction locking (Redis), receipts.
- **Operations**: Room, Batch, and Course management. Inventory tracking.
- **HR**: Teacher profiling, payroll generation.
- **Attendance**: Bulk attendance processing and rollup retrieval.
- **Exams**: Scheduling, bulk marking, and ranking (with cache invalidation challenges).
- **Timetable**: Session mapping (Batch <-> Teacher <-> Room).
- **Reports**: KPI generation and asynchronous data export queueing.
- **Notifications**: WebSocket pushing and BullMQ routing for external providers.
- **Storage**: S3 client wrapper for PDF generation and document URL handling.

## 3. Feature Inventory

**Feature:** Student Creation
- **Module:** Students
- **Frontend Route:** `/students/new`
- **Backend Module:** `StudentsService`
- **Database mutations:** Transaction creates `Student`, `Guardian`, `Enrollment`, `FeeInstallment`, `AuditLog`.
- **Queues/jobs:** None.
- **Security:** Branch isolated. Atomic enrollment number via Redis `INCR`.
- **Current state:** PRODUCTION-READY.

**Feature:** Student Document Upload
- **Module:** Students / Storage
- **Frontend Route:** `/students/[id]`
- **Backend Module:** `StudentsController` -> `addDocument`
- **Database mutations:** Creates `Document` metadata record.
- **External services:** Direct client upload to Supabase bucket.
- **Security concerns:** **[CRITICAL]** Uploads go directly to a public bucket. Backend generates presigned URLs for a bucket that is already public, bypassing true authorization.
- **Current state:** UNSAFE / BROKEN.

**Feature:** Fee Payment
- **Module:** Fees
- **Backend Module:** `FeesService`
- **Database mutations:** Creates `PaymentTransaction`, updates `FeeInstallment`, creates `Receipt`.
- **External services:** Redis (Idempotency lock), S3 (PDF upload).
- **Security concerns:** Safe. Redis `SETNX` prevents concurrent double-spends. Partial payments intentionally blocked.
- **Current state:** FUNCTIONAL.

**Feature:** Data Export
- **Module:** Reports
- **Backend Module:** `ReportsController` -> `DataExportProcessor` (BullMQ)
- **External services:** BullMQ, S3, WebSockets.
- **Known bugs:** Worker currently writes hardcoded mock CSV data `{ id: '1', name: 'Mock Data Row 1' }` instead of querying Prisma.
- **Current state:** PLACEHOLDER.

## 4. API Inventory (Core)

- **`POST /auth/login`**: Accepts `email`, `password`. Sets `HttpOnly` cookies. Returns user profile. Unauthenticated.
- **`POST /students`**: Accepts nested student payload. Requires `Create Student` CASL policy. Wrapped in Prisma transaction.
- **`PATCH /students/:id`**: Accepts scalar updates. **NOTE**: Frontend cannot currently send nested updates (Guardians/Enrollments) as the backend explicitly drops them (`delete dataToUpdate.guardians`).
- **`POST /fees/student/:studentId/installments/:installmentId/pay`**: Uses `Idempotency-Key` header. Generates PDF synchronously. 
- **`POST /reports/export`**: Dispatches to BullMQ. Returns `{ message: 'Export job triggered' }`.

## 5. Database/Domain Model Map
- **Root Tenants**: `Branch` (1) to (N) `Student`, `User`, `Course`, `Batch`.
- **Hierarchies**: `Student` cascades to `Guardian`, `Document`, `ExamResult`.
- **Soft Deletes**: `Student.deletedAt` exists. **Risk**: `Guardian` lacks `deletedAt`. Soft-deleting a student leaves Guardians queryable unless explicitly joined and filtered by the student's status.
- **Finance Models**: `amount`, `amountDue`, `amountPaid` stored safely as `Int` (cents/paise) to prevent float precision issues.

## 6. Business Workflow Map
**Lead to Student Conversion:**
1. Validates Lead status transition (State Machine).
2. Generates atomic enrollment number (`NKC-{branch}-YYYY-{seq}`).
3. Creates Student with placeholder DOB/Gender (Requires UI follow-up).
4. Creates primary Guardian from Lead contact info.
5. Logs Audit.

**Fee Payment Processing:**
1. Validates payment amount equals exact `remainingDue` (Partial payments blocked).
2. Locks transaction via Redis key.
3. Updates `FeeInstallment` status to `PAID`.
4. Creates `Receipt` with sequential receipt number.
5. Generates PDF via `PDFKit` and uploads to S3/R2.
6. Returns Presigned URL.

## 7. Frontend ↔ Backend Contract Audit
- **Pagination**: Backend `findAll` endpoints accept `take` and `cursor`, but return a raw array `[]`. The frontend expects standard pagination metadata (e.g., `hasMore` or total counts) to render Table footers properly. This contract is mismatched.
- **File Uploads**: Frontend expects to upload directly to Supabase and send the `fileKey` to the backend. This bypasses backend size/MIME validation and requires exposing the Supabase Anon key to the client.

## 8. Authentication Architecture
- **Implementation**: JWT via `@nestjs/jwt`.
- **Storage**: `HttpOnly`, `SameSite=Lax` cookies.
- **Refresh**: JTI (JWT ID) is stored in Redis. Upon refresh, the old JTI is blacklisted, preventing token replay attacks.
- **Security**: Argon2 hashing for passwords. 15-minute IP lockouts after 5 failed attempts via `@nestjs/throttler`.

## 9. Authorization/CASL Audit
- **Implementation**: Centrally defined in `casl-ability.factory.ts`.
- **Enforcement**: Decorator `@CheckPolicies` evaluates policies against the generated `PrismaAbility`.
- **Branch Scope**: The factory strictly maps `{ branchId: user.branchId }` for non-SuperAdmins.

## 10. Branch Isolation Audit
- **Current State**: Services manually query `where: { branchId: activeBranchId }`. 
- **Risk**: While CASL guards the endpoint, the Prisma queries do not use `@casl/prisma`'s `accessibleBy()`. If a developer writes `this.prisma.guardian.findUnique({ where: { id } })` without manually joining the student's branchId, an IDOR cross-branch vulnerability is introduced.

## 11. Security Audit
- **[CRITICAL] Document Storage**: Supabase bucket `/storage/v1/object/public/documents/` is public. PII leakage is imminent if URLs are enumerated.
- **[LOW] API Exposure**: Technical UUIDs are exposed to the frontend (Standard, but worth noting).

## 12. Data Integrity Audit
- **Soft Deletes**: Implementing `deletedAt` on `Student` without a corresponding `deletedAt` on `Guardian` means Guardians of soft-deleted students might accidentally appear in global searches if the `student.deletedAt == null` join is omitted.
- **Transactions**: Payment and Student creation utilize `Prisma.TransactionIsolationLevel.Serializable`. Integrity here is high.

## 13. Performance Audit
- **PDF Generation**: Generating the receipt PDF via `pdfkit` synchronously *inside* the payment API request blocks the HTTP thread. If S3 is slow, the request times out, even though the DB transaction committed.
- **Redis Usage**: Highly optimized for sequences and idempotency.

## 14. Reliability/Failure-Mode Audit
- **Payment Retries**: The `FeesService` uses a `while (retries > 0)` loop to catch Prisma `P2034` (Serialization failure) and `P2002` (Unique constraint) errors to retry atomic sequences automatically. This is excellent for reliability.

## 15. Queue/Background-Job Audit
- **Framework**: BullMQ (Redis-backed).
- **Workers**: `AttendanceAlertsProcessor`, `DataExportProcessor`.
- **Status**: The infrastructure is solid, but the `DataExportProcessor` contains mock business logic.

## 16. Payment Audit
- **Idempotency**: Strong. Uses Redis `SETNX idempotency:payment:{key}`.
- **Partial Payments**: Hard-blocked at the service layer via an `AlertsService` anomaly warning.
- **Refunds**: Missing entirely from the business logic.

## 17. Document/Storage Audit
- **Upload**: Direct-to-Supabase (Insecure).
- **Download**: Backend generates presigned URLs for a public bucket (Security Theater).
- **MIME Validation**: Frontend relies on `accept="image/*,application/pdf"`. Backend blindly trusts the `mimeType` sent in the DTO.

## 18. Notification Audit
- **Gateway**: `NotificationsGateway` pushes WebSocket events successfully (used for export completion).
- **External**: `whatsappProvider.send()` is stubbed in attendance alerts, but lacks a fallback strategy.

## 19. Audit-Log Audit
- **Implementation**: Append-only `AuditLog` table.
- **Gaps**: Logs are manually created via `await tx.auditLog.create(...)`. There is no Prisma extension or NestJS interceptor automating this, guaranteeing eventual developer omission.

## 20. Production-Readiness Assessment
- **Status**: NOT PRODUCTION READY.
- **Blockers**: Public document storage bucket, lack of real data export logic, missing API pagination wrappers causing UI bugs, and lack of backend integration tests.

## 21. Known Bugs Verification
- **BUG-001 (Exam Unique)**: Partially verified. Uniqueness is often scoped globally rather than by `branchId + studentId + examId`.
- **BUG-004 (Document URL)**: Verified. Generates signed URLs for a public bucket.

## 22. Missing/Incomplete Functionality
- **Student Profile**: Relational updates (Guardians, Enrollments) are silently dropped on `PATCH`.
- **Data Export**: Generates mock CSVs.
- **Pagination**: Lacks metadata wrappers.

## 23. Proposed Backend Feature Expansions
- **Student Lifecycle**: Transition workflows (e.g., Transfer to new branch, Withdraw).
- **Fee Automation**: Automated late-fee calculation via a nightly BullMQ cron job.
- **Notifications API**: A CRUD API to manage Notification Templates (Email/SMS) per branch.

## 24. Recommended Implementation Sequence
1. **Security**: Migrate Supabase storage to a private bucket using backend AWS SDK presigned PUTs.
2. **Contracts**: Standardize all array responses to `{ data: [], meta: { hasMore } }`.
3. **Authorization**: Migrate manual `branchId` filters to `@casl/prisma` `accessibleBy(ability)`.
4. **Data Integrity**: Implement a unified Soft-Delete Prisma Extension.
5. **Business Logic**: Enable deep relational updates in DTOs and implement real Export streaming.

## 25. Testing Strategy
- **Framework**: Vitest + Testcontainers (PostgreSQL/Redis).
- **Focus**: End-to-end endpoint tests specifically targeting cross-branch IDOR (Authenticating as User A, passing User B's entity UUID, expecting 404/403).

## 26. Human Decisions Required
- **Fee Rules**: Should the strict blockage of partial payments be lifted to support real-world collection scenarios?
- **Retention**: Should soft-deleted students be physically deleted after 30 days via a cron job to comply with data privacy laws?

## 27. Appendix
- **Student Controller**: `apps/backend/src/modules/students/students.controller.ts`
- **Fees Service**: `apps/backend/src/modules/fees/fees.service.ts`
- **Export Processor**: `apps/backend/src/modules/reports/processors/data-export.processor.ts`

---
*Backend implementation has NOT started.*
*This document represents the current repository truth and will be used as the baseline for backend hardening and feature implementation.*
