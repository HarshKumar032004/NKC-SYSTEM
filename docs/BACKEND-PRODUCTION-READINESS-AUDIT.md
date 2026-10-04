# NKC IMS Backend Production Readiness Audit

## 1. Executive Summary
This document is a comprehensive, read-only functional and technical audit of the NKC IMS backend architecture. The application is built on a modern stack (NestJS, Fastify, Prisma, PostgreSQL, Redis, BullMQ) and employs a robust multi-tenant authorization model using CASL and JWTs. 

However, deep investigation reveals that while the core architectural skeleton is production-grade, several domain workflows are prototypes, lacking pagination metadata, deep relation updates, true file authorization, and complete real-world business logic. Document storage relies on public buckets, representing a P0 security risk. Error handling, auditing, and observability are mostly manual, making scaling challenging. This document maps out these gaps and provides a phased modernization roadmap to achieve true production readiness.

## 2. Current Backend Architecture
The backend is a NestJS application (running on Fastify) structured around modular domains (`apps/backend/src/modules/`). 
- **Database**: PostgreSQL 16 accessed via Prisma ORM.
- **Cache/Queueing**: Redis handles throttling, idempotency locks, JWT JTI tracking, and atomic sequence generation. BullMQ handles background jobs (Notifications, Exports).
- **Authentication**: JWT access (15 min) and refresh tokens (7 days) served securely via `HttpOnly`, `SameSite=Lax` cookies, guarded by Argon2 password hashing.
- **Authorization**: `@casl/ability` is used to enforce role-based access control (RBAC).
- **Multi-Tenancy**: Branch isolation is baked directly into Prisma schemas via a `branchId` foreign key on all core domain models. 

## 3. Complete Module Inventory
- **Auth**: `AuthController`, `AuthService`. Handles JWT lifecycle, Argon2 hashing, MFA (TOTP), password resets, and IP lockouts.
- **Casl**: `CaslAbilityFactory`, `PoliciesGuard`. Injects rules into requests dynamically mapping DB permissions to CASL primitives.
- **Users**: `UsersController`, `UsersService`. Role retrieval, User CRUD.
- **Branches**: `BranchesController`. Tenant root management.
- **Students**: `StudentsController`, `StudentsService`. Manages the Student lifecycle, guardians, enrollments, and document metadata tracking.
- **Admissions**: `AdmissionsController`, `AdmissionsService`. Lead tracking, follow-ups, state-machine conversion to Student.
- **Fees**: `FeesController`, `FeesService`. Fee structures, student ledgers, transaction processing (with Redis SETNX idempotency locks), and PDF receipt generation.
- **Attendance**: `AttendanceController`, `AttendanceService`. Bulk attendance marking and rollup calculations.
- **Exams**: `ExamsController`, `ExamsService`. Exam scheduling, bulk marks, ranking calculations (cache invalidation problems identified).
- **Timetable**: `TimetableController`, `TimetableService`. Session management mapping batches to teachers/rooms.
- **Operations**: `OperationsController`, `InventoryService`, `IdCardService`. Room management, Batch management, Inventory tracking, stock transactions, and ID card generation.
- **Hr**: `HrController`, `HrService`. Teacher profile tracking, workload counting, payroll processing.
- **Reports**: `ReportsController`, `ReportsService`. Dashboard KPIs and asynchronous CSV export triggering.
- **Notifications**: `NotificationsGateway`, Processors. WebSocket pushing and BullMQ routing for WhatsApp/email.
- **Alerts**: `AlertsService`. Security anomaly alerting (new devices, MFA spam).
- **Storage**: Provides S3 client (`@aws-sdk/client-s3`) integration.

## 4. Complete Feature Inventory
**CORE (Implemented):**
- Secure Auth (JWT Rotation, MFA, Lockout, Argon2)
- Student Creation (Atomic Enrollment No., Fee Splitting, Nested Guardians)
- Lead to Student Conversion
- Fee Payment (Redis Idempotency)
- Batch/Course/Room/Inventory CRUD

**PROTOTYPES/INCOMPLETE (Implemented but weak):**
- Data Export (Hardcoded mock CSV rows)
- Student Edit (Strips nested relational fields)
- Document Upload (Frontend uploads directly to public Supabase bucket)
- Students List (Lacks pagination metadata `nextCursor`, `hasMore` for the UI)
- Exam Rankings (Cache behavior is prototype-level)

## 5. Business Workflow Map
- **Student Admission**: TRIGGER (Controller) → VALIDATE (Zod) → AUTH (CASL: Create Student) → DB (Transaction: Create Student, Guardian, Enrollment, FeeInstallment) → AUDIT (Manual Log) → RESPONSE. 
  - *Status*: PARTIALLY COMPLETE (Lacks rollback logic for document upload failures).
- **Fee Payment**: TRIGGER (Controller) → VALIDATE (Zod + Idempotency-Key Header) → AUTH (CASL: Update FeeInstallment) → LOCK (Redis SETNX) → DB (Transaction: Verify Amount exactly matches, Create Transaction, Update Installment, Increment Receipt sequence, Create Receipt, Audit) → GENERATE (PDF Receipt via S3) → CACHE (Response for 24h) → RESPONSE. 
  - *Status*: COMPLETE (Highly robust, though PDF generation is synchronously awaited which could timeout).
- **Document Upload**: TRIGGER (Frontend direct to Supabase) → CALLBACK (Controller `POST /documents`) → AUTH (CASL) → DB (Store fileKey) → RESPONSE. 
  - *Status*: BROKEN / PROTOTYPE (Supabase bucket is public).
- **Data Export**: TRIGGER (Controller) → AUTH (CASL) → QUEUE (BullMQ) → WORKER (Generates mock CSV, uploads to S3, fires WS event). 
  - *Status*: PLACEHOLDER (Mock data).

## 6. Database/Data Model Audit
- **Models**: Heavily reliant on UUID primary keys. All domain tables have `branchId` FK referencing `Branch`.
- **Soft Deletes**: `deletedAt` exists on `Student`, `Enrollment`, `FeeInvoice`.
- **Cascades**: `Student` has `onDelete: Cascade` to `Guardian`, `Document`, `ExamResult`.
- **Risks**: Soft-deleting a `Student` does *not* soft-delete the `Guardian` (there is no `deletedAt` on Guardian). If you hard delete a Student, Guardians disappear. If you soft delete a Student, Guardians remain queryable but functionally orphaned unless strictly filtered.
- **Finance**: Monetary fields (`totalAmount`, `amount`, `amountDue`) correctly utilize `Int` representing paise/cents.
- **Indexes**: Efficiently indexed on foreign keys (`branchId`, `studentId`, `batchId`).
- **Audit Fields**: `createdAt`, `updatedAt` on all major models. `AuditLog` model is properly append-only (no `updatedAt`).

## 7. Authentication Security Audit
- **Strengths**: Implements Argon2id. Refresh tokens are hashed in Redis preventing DB-theft replay. JTI token rotation detects reuse. Device tracking warns on new IPs. Fastify Throttle limits login/password-resets.
- **Cookies**: `HttpOnly`, `secure` (in production), `SameSite=Lax`. Access token (15m), Refresh token (7d).
- **MFA**: TOTP based.
- **Weaknesses**: The frontend might have trouble navigating across subdomains if `SameSite` isn't fully aligned with the infrastructure domain structure, though `Lax` is generally safe.

## 8. Authorization/CASL Audit
- **Mechanism**: `casl-ability.factory.ts` generates rules by joining `Role` -> `RolePermission` -> `Permission`.
- **Enforcement**: `@CheckPolicies((ability) => ability.can(Action.X, 'Model'))`.
- **Branch Isolation**: The factory injects `{ branchId: user.branchId }` into the `can` definition.
- **Weaknesses**: While CASL conditions exist, the service layer often manually applies `where: { branchId: activeBranchId }` instead of utilizing Prisma's CASL integration (`accessibleBy(ability)`). This risks human error if a developer forgets to manually append the branch check to a new `findMany` query.

## 9. Branch Isolation Audit
- **Source of Truth**: `user.branchId` derived from the decoded JWT.
- **SUPER_ADMIN**: `activeBranchId = isSuperAdmin && query.branchId ? query.branchId : user.branchId;` allows SuperAdmins to impersonate branch views.
- **Cross-Branch IDOR Risk**: Nested entities like `Guardian` or `FeeInstallment` sometimes assume the `studentId` belongs to the branch, but if an attacker provides a valid `studentId` from Branch B while logged into Branch A, the API might expose it if the manual `student: { branchId: activeBranchId }` check is omitted. Most existing services correctly check this, but the manual nature of the checks is risky.

## 10. Financial Integrity Audit
- **Idempotency**: `FeesController` utilizes `Idempotency-Key` headers coupled with Redis `SETNX` locking. Excellent.
- **Transactions**: Payment creation, installment updating, and receipt creation are wrapped in a `Prisma.TransactionIsolationLevel.Serializable` transaction. Excellent.
- **Validation**: Enforces strict full payments (`amount !== remainingDue` throws an anomaly alert).
- **Risks**: 
  - `generateAndUploadReceiptPdf` happens sequentially *after* the DB transaction commits. If S3 is down, the DB is updated, but the request fails and the user gets a 500 without a receipt URL.
  - Partial payments are blocked entirely at the API layer, which may conflict with real-world administrative needs (parents paying 50% of an installment).

## 11. Storage/Document Security Audit
- **Current State**: The frontend uses a Supabase URL (`https://dctnbaxvjwolehmqmkdx.supabase.co`) to upload directly to a `documents` bucket. The backend then records the metadata. 
- **The Risk**: The Supabase bucket is public (`/storage/v1/object/public/documents/`). Generating a backend presigned URL (`generatePresignedDownloadUrl`) points to this public URL.
- **Conclusion**: This is a **P0 security vulnerability**. Any user who can guess or enumerate the `fileKey` can access PII/documents. Storage must be transitioned to a private bucket using `aws-sdk/s3-request-presigner` for both PUT and GET.

## 12. Queue/BullMQ Audit
- **Queues**: `attendance-alerts`, `data-export`.
- **Workers**: `AttendanceAlertsProcessor`, `DataExportProcessor`.
- **Mocking**: The `DataExportProcessor` writes `{ id: '1', name: 'Mock Data Row 1', type }` directly to the CSV stream. It does not query the database.
- **Execution**: Jobs are dispatched correctly but the workers need actual business logic implementation.

## 13. Notification Audit
- **Channels**: Uses a unified `NotificationsGateway` for WebSocket (in-app). 
- **WhatsApp**: `AttendanceAlertsProcessor` attempts to call `whatsappProvider.send()`.
- **Gaps**: There is no UI for notification templates. Fallbacks (SMS if WhatsApp fails) are missing.

## 14. Reporting/Export Audit
- **Dashboards**: `ReportsController.getDashboardKpis` exists.
- **Exports**: Triggered asynchronously via BullMQ, notifying the user via WebSocket when done. 
- **Gaps**: Actual SQL/Prisma streaming for the exports is missing. The infrastructure is there, the logic is missing.

## 15. Performance Audit
- **Pagination**: Endpoints use `take` and `cursor`, but fail to wrap the response in a `{ data, meta }` payload. Clients do not know if `hasMore` is true.
- **Atomic Sequences**: Utilizing Redis `INCR` for enrollment and receipt numbers is highly performant and avoids DB table-locking bottlenecks.
- **N+1**: Generally avoided due to Prisma `include`, but deep includes (e.g. `student` -> `enrollments` -> `batch` -> `course`) in `findOne` fetch large object trees synchronously.

## 16. API Quality Audit
- **Consistency**: High. Most endpoints use standard `ZodValidationPipe` DTOs.
- **Exposures**: Internal database IDs (UUIDs) are exposed, which is standard, but `deletedAt` and other raw timestamps are sometimes leaked to clients.
- **Gaps**: A unified Response Interceptor is missing to standardize success payloads.

## 17. Error Handling Audit
- NestJS HTTP exceptions are used correctly.
- However, Prisma errors (`P2002` unique constraint violations) in non-transactional controllers sometimes bubble up as raw 500s instead of clean 409 Conflicts. The `AdmissionsService` properly catches `P2002` for sequences, but generic constraints (like duplicate emails) might leak Prisma errors.

## 18. Audit/Observability Audit
- `AuditLog` table tracks `oldData` and `newData`.
- **Gaps**: It is implemented manually via `this.logAudit(tx, ...)` in individual services. This guarantees omissions. An automated Prisma Middleware or NestJS Interceptor is required for robust immutability tracking.

## 19. Testing Audit
- **Current**: Heavy E2E Playwright coverage exists for UI.
- **Gaps**: Backend integration tests (especially checking Redis locking and CASL branch isolation) are completely missing.
- **Strategy**: Vitest/Jest with Testcontainers (Postgres, Redis) must be implemented for the service layer.

## 20. Business Logic Gaps
- **Students**: No batch-transfer or withdrawal workflow. If a student leaves, they must be manually soft-deleted rather than marked "WITHDRAWN" with a transition workflow.
- **Fees**: Partial payments are hard-blocked by an anomaly alert, but real institutes require partial fee collection. No automated late-fee calculation exists.
- **Exams**: Retest and absent handling in ranking calculations is undefined.
- **Inventory**: No workflow for damaged/lost stock reconciliation.
- **Operations**: Hardcoded standard batches (`"7th", "8th"...`) are generated dynamically if missing. This is rigid and restricts custom branch setups.

## 21. Security Risk Register
1. **[P0]** Document Storage is completely public.
2. **[P2]** Manual `branchId` filtering risks accidental cross-branch data exposure on new endpoints.

## 22. Data Integrity Risk Register
1. **[P1]** Soft deleting a student orphans their hard-linked Guardians and Enrollments functionally.
2. **[P2]** PDF generation timeouts after successful payment DB transactions create disjointed UX states.

## 23. Performance Risk Register
1. **[P2]** Missing pagination metadata requires the frontend to over-fetch or guess limits.
2. **[P2]** Data exports (when implemented) will OOM the Node process if not streamed directly via Prisma cursors to `fast-csv`.

## 24. Architecture Risk Register
1. **[P2]** Over-reliance on manual Audit logging means compliance tracking is developer-dependent.

## 25. Feature Maturity Matrix
| Module | Feature | Maturity | Recommended Next Step |
| :--- | :--- | :--- | :--- |
| Auth | Authentication | PRODUCTION-READY | Monitor |
| Fees | Payments & Ledger | FUNCTIONAL | Handle partial payments, decouple PDF sync |
| Students | Creation & Listing | FUNCTIONAL | Add pagination wrapper, fix soft deletes |
| Students | Editing (PATCH) | INCOMPLETE | Implement relational nested updates |
| Storage | Documents | BROKEN | Pivot to private S3 presigned URLs |
| Reports | Data Exports | PLACEHOLDER | Implement Prisma streams in BullMQ worker |
| Exams | Rankings | PROTOTYPE | Formalize cache invalidation logic |

## 26. Production Readiness Checklist
- [ ] **Security**: Migrate Supabase storage to private R2/S3. -> **MISSING**
- [ ] **Multi-tenancy**: Switch to `@casl/prisma` `accessibleBy`. -> **NEEDS HARDENING**
- [ ] **Database**: Standardize Soft Delete cascades. -> **INCOMPLETE**
- [ ] **Payments**: Move PDF generation to async queue or allow DB rollback on failure. -> **NEEDS HARDENING**
- [ ] **Testing**: Testcontainers integration suite. -> **MISSING**
- [ ] **Audit**: Global Prisma Audit Middleware. -> **MISSING**

## 27. Prioritized P0/P1/P2/P3 Issues
- **P0**: Secure Document Storage (Private buckets + Presigned PUT).
- **P1**: Implement Pagination Wrapper (`{ data, meta: { nextCursor } }`) to unblock frontend.
- **P1**: Enable nested relational updates in `PATCH /students`.
- **P2**: Automate Audit Logging via Middleware.
- **P3**: Move PDF generation to BullMQ worker to speed up payment endpoint response.

## 28. Backend Modernization Roadmap

**PHASE A — Critical security**
- **Objective**: Lock down document storage.
- **Impact**: `storage.module.ts`, `students.service.ts`, `students.controller.ts`. Frontend upload components.
- **Risk**: High (Breaks frontend file upload until frontend adopts Presigned PUT).

**PHASE B — Authorization and branch isolation**
- **Objective**: Automate CASL enforcement via Prisma extensions (`accessibleBy`).
- **Impact**: All service `findMany` and `findFirst` calls.
- **Risk**: Medium.

**PHASE C — Data integrity and transactions**
- **Objective**: Implement unified soft-delete middleware. Decouple PDF generation from the payment transaction.
- **Impact**: `fees.service.ts`, Prisma middleware.

**PHASE D — API contract normalization**
- **Objective**: Create `ResponseInterceptor` and inject pagination metadata globally.
- **Impact**: All controllers. Frontend API parsers.

**PHASE E — Core business workflow completion**
- **Objective**: Implement deep relational updates for Students (Guardians). Handle partial payments.

**PHASE F — Queues/notifications/exports**
- **Objective**: Replace mock data in `DataExportProcessor` with actual Prisma streams.

## 29. Frontend/Backend Dependency Map
- **Frontend File Uploader** depends on -> **Backend Phase A** (Presigned PUT URLs).
- **Frontend Student Table** depends on -> **Backend Phase D** (Pagination Metadata).
- **Frontend Student Edit Form** depends on -> **Backend Phase E** (Nested relation PATCH support).

## 30. Database Migration Candidates
- None immediately required structurally. Data integrity issues can be solved via Prisma middleware (cascading soft deletes application-side).

## 31. API Contract Improvement Candidates
- Standardize all 200/201 responses to `{ data: T, meta?: any }`.
- Throw consistent 409 Conflicts instead of 500s for Prisma `P2002` unique constraint violations globally via an Exception Filter.

## 32. Testing Strategy
- **Framework**: Vitest.
- **Environment**: Docker Testcontainers (PostgreSQL + Redis).
- **Scope**: E2E integration tests against the API layer, bypassing auth via a mock strategy, specifically asserting that Branch A cannot query Branch B's UUIDs.

## 33. Rollback/Safety Strategy
- Use feature flags for Phase D (API Normalization) so the frontend can opt-in to the new pagination shape without breaking production immediately.

## 34. Questions requiring explicit product decisions
- Are partial payments strictly forbidden, or is the current anomaly alert an overly aggressive limitation?
- Should deleted students be physically scrubbed after 30 days for compliance, or retained indefinitely via `deletedAt`?

---

### A. Top 10 confirmed production risks
1. Supabase storage bucket is fully public.
2. Manual branchId filtering is susceptible to human omission.
3. PDF generation failure could orphan a valid payment transaction from its receipt URL.
4. Soft deleting a student orphans active guardians in the DB.
5. Export worker produces fake CSV data.
6. Rate limiting is only IP-based; large NATs (like schools) might get blackholed.
7. Nested entity updates in `PATCH` requests are silently dropped.
8. Prisma `P2002` errors leak as 500 Internal Server errors on generic endpoints.
9. Audit logs are manually invoked; omissions are guaranteed.
10. `activeBranchId` fallback logic heavily trusts `SUPER_ADMIN` not to accidentally mutate data in the wrong tenant context.

### B. Top 10 missing business capabilities
1. Student withdrawal/transfer workflows.
2. Real Data Exports.
3. Partial fee payments and late-fee automation.
4. UI/API for role and permission management.
5. Notification templates configuration API.
6. Exam absent/retest handling.
7. Inventory lost/damaged reconciliation.
8. Document expiry tracking.
9. Duplicate student detection algorithms.
10. Sibling linking (sharing Guardian records).

### C. Top 10 backend improvements
1. Implement Private S3 Presigned PUT/GET URLs.
2. Implement Global Pagination Interceptor.
3. Implement Prisma CASL `accessibleBy` extension.
4. Implement Global Prisma Audit Extension.
5. Implement Prisma Exception Filter for 409s.
6. Move Receipt PDF generation to BullMQ.
7. Implement Prisma Soft Delete Extension.
8. Implement real Prisma cursor streams for Exports.
9. Support deep relational updates in `ZodValidationPipe`.
10. Formalize cache invalidation strategies for Exams.

### D. Top 10 tests we must add
1. Cross-branch IDOR assertion suite.
2. Concurrent payment idempotency assertion suite.
3. CASL ability generation unit tests.
4. Token rotation and lockout verification suite.
5. Soft-delete cascade integration tests.
6. Exam ranking calculation boundary tests.
7. CSV stream memory leak tests.
8. BullMQ notification retry assertion tests.
9. Atomic sequence generation race-condition tests.
10. Pagination metadata correctness tests.

### E. Recommended implementation order
1. Phase A (Security Storage)
2. Phase D (API Pagination Normalization)
3. Phase B (CASL Prisma Extension)
4. Phase E (Nested Updates / Workflows)
5. Phase C (Audit & Soft Delete Middleware)
6. Phase F (Real Background Workers)

### F. Which changes require database migrations
- None required. All current issues are application-layer logic, middleware, or storage provider configurations.

### G. Which changes require frontend changes
- Transitioning to Presigned PUT URLs for document uploads.
- Adopting the `{ data, meta }` response shape for tables.
- Sending deep nested objects during `PATCH /students/:id`.

### H. Which changes can be backend-only
- Implementing CASL `accessibleBy`.
- Automating Audit logs via middleware.
- Exception filtering for 409s.
- Moving PDF generation to BullMQ.

### I. Which decisions require product/human approval
- Changing the strict "No Partial Payments" rule.
- Determining the data retention and physical scrubbing policy for soft-deleted entities.
