# PHASE 7.2.0 BACKEND PREFLIGHT REPORT

## 1. Complete Module Inventory
The NestJS backend architecture (inside `apps/backend/src`) is composed of the following modules:
- **Core/Infrastructure:** `AppModule`, `PrismaModule`, `RedisModule`, `StorageModule`, `HealthModule`.
- **Security:** `AuthModule`, `CaslModule`, `UsersModule`.
- **Domain/Business:** `StudentsModule`, `AdmissionsModule`, `FeesModule`, `TimetableModule`, `AttendanceModule`, `ExamsModule`, `HrModule`, `OperationsModule`, `BranchesModule`, `MaintenanceModule`.
- **Jobs/Events/Outputs:** `NotificationsModule`, `ReportsModule`, `AlertsModule`.
- **Unverified/Stubs:** `PrivacyModule` (present but exact scope unverified).

## 2. Architecture Map
- **Framework:** NestJS + Fastify.
- **Data Access:** Prisma ORM connected to PostgreSQL.
- **Cache & Rate Limiting:** Redis via `ioredis` and `@nestjs/throttler`.
- **Background Jobs:** BullMQ backed by Redis for data exports and notifications.
- **Realtime:** `@nestjs/websockets` / Socket.IO (Attendance/Notifications Gateways).
- **Global Pipes/Interceptors:** `ValidationPipe` (with Zod schemas in some places), `TenantInterceptor` (extracts contextual branch), `SanitizeUserInterceptor`.
- **Email:** `@nestjs-modules/mailer` utilizing SMTP.

## 3. Database Model Map
- **Tenancy:** `Branch` serves as the tenant root.
- **Users & Auth:** `User`, `Role`, `Permission`, `RolePermission`.
- **People:** `Student`, `Guardian`, `Lead`, `TeacherProfile`.
- **Academics:** `Course`, `Batch`, `Subject`, `Enrollment`, `TimetableSession`, `AttendanceRecord`.
- **Exams:** `Exam`, `ExamSubject`, `ExamResult`, `GradeScale`.
- **Finance:** `FeeStructure`, `FeeInvoice`, `FeeInstallment`, `PaymentTransaction`, `Receipt`, `PayrollRecord`.
- **Operations:** `Room`, `InventoryItem`, `StockTransaction`, `MaterialIssue`.
- **System:** `Notice`, `Notification`, `NotificationTemplate`, `AuditLog`, `Document`.

## 4. API Inventory
- **Auth:** `POST /auth/login`, `POST /auth/refresh`, `POST /auth/logout`, `POST /auth/mfa/setup`, `POST /auth/mfa/verify`, `POST /auth/forgot-password`, `POST /auth/reset-password`, `POST /auth/change-password`.
- **Students:** CRUD endpoints, `POST /students/:id/documents`, `GET /students/:id/documents/:documentId/download-url`, `GET /students/enrollments/batch/:batchId`.
- **Exams:** CRUD endpoints, `POST /exams/:examId/marks`, `GET /exams/:examId/rankings`, `GET /exams/:examId/report-cards/:studentId/pdf`.
- **Fees:** `GET /fees/structures`, `POST /fees/structures`, `GET /fees/ledger`, `GET /fees/ledger/:studentId`, `POST /fees/payments`.
- **Attendance:** `POST /attendance/bulk`, `GET /attendance/batch/:batchId`.
- **Admissions:** `POST /admissions/leads`, `GET /admissions/leads`, `PATCH /admissions/leads/:id/status`, `POST /admissions/leads/:id/convert`.
- **Reports:** `GET /reports/dashboard`, `POST /reports/export`.

## 5. Authentication Flow
- **Mechanism:** JWT authentication utilizing HttpOnly cookies.
- **Tokens:** Access token (15 mins TTL) and Refresh token (7 days TTL).
- **Rotation:** Refresh tokens are rotated per request and tracked in Redis (`refresh_token:${userId}:${jti}`) for revocation and replay protection.
- **Cookie Security:** Cookies are strictly `httpOnly`, `secure` (in production), `sameSite: 'lax'`, with `path: '/'`.

## 6. Authorization Flow
- **Framework:** `@casl/prisma` integration via `CaslAbilityFactory`.
- **Guards:** Endpoints are protected by `JwtAuthGuard` and `PoliciesGuard`.
- **Decorators:** `@CheckPolicies((ability) => ability.can(Action.X, 'Resource'))`.
- **Dynamic Rules:** Permissions are fetched from the database (`RolePermission`).

## 7. Branch Isolation Model
- **Tenant ID:** `branchId` is tied to almost every operational entity in the database.
- **CASL Enforcement:** For standard users, `CaslAbilityFactory` automatically scopes resources: `can(action, resource, { branchId: user.branchId })`.
- **SuperAdmin Bypass:** `SUPER_ADMIN` receives `can('manage', 'all')` completely bypassing branch isolation at the policy level. 

## 8. Storage Architecture
- **S3 / Cloudflare R2:** Configured via `StorageModule`. Used for generated PDFs (Receipts, Report Cards, Exports) stored in `nkc-ims-vault`.
- **Supabase (Public Bucket):** Referenced directly in `students.service.ts` for student documents, utilizing `NEXT_PUBLIC_SUPABASE_URL`.
- **Presigned URLs:** Used correctly for R2 file access, but bypassed during client document uploads to Supabase.

## 9. Redis Architecture
- **Connection:** Single shared `ioredis` client.
- **Namespaces:** 
  - `login_attempts:*`, `device:*`, `mfa_attempts:*` (Auth/Security)
  - `refresh_token:*` (Session)
  - `reset_token:*` (Password recovery)
  - `seq:student:*`, `seq:receipt:*` (Atomic counters for generation)
  - `exam_rankings:*`, `attendance_rollup:*` (Data caching)

## 10. BullMQ Architecture
- **Queues:** `data-export` (Reports), `fee-reminders`, `attendance-alerts` (Notifications).
- **Processing:** Processors execute jobs asynchronously.
- **Deficiencies:** No strict TTL or cleanup logic for completed/failed jobs. The data export processor uses mocked rows instead of DB streams.

## 11. WebSocket Architecture
- **Gateways:** `AttendanceGateway`, `NotificationsGateway`.
- **Auth Compatibility:** Gateways historically expect JWTs over the handshake. Since the frontend shifted to HttpOnly cookies, WebSockets are effectively disabled in practice.
- **Scaling:** No Redis adapter is currently configured; broadcasting is limited to a single server instance.

## 12. Audit Logging Architecture
- **Current Approach:** Manual injection of `tx.auditLog.create(...)` within business logic transactions (e.g., `students.service.ts`, `fees.service.ts`).
- **Deficiencies:** Tight coupling, highly redundant, and easy to miss in new modules.

## 13. Payment Architecture
- **Integrations:** Currently handles manual payment processing. 
- **Security Policy:** Partial payments are explicitly rejected (`amount !== remainingDue`).
- **Serialization Safety:** Wrapped in a Prisma transaction with `Serializable` isolation level and a 3-retry loop to handle `P2034` (Serialization Failure).

## 14. Exam Architecture
- **Integrations:** `saveMarks` utilizes `upsert` mapped by `studentId` and `subjectId`.
- **Analytics:** Caches rankings (`highest`, `lowest`, `average`, `median`) in Redis.

## 15. Student Architecture
- **Creation:** Atomic sequence for enrollment numbers (`seq:student:*`). Instantiates guardians and enrollments dynamically.
- **Pagination:** Implements cursor parameters but returns a flat array instead of `{ data, meta }`.

## 16. Fees Architecture
- **Generation:** Installments are automatically divided based on `paymentType` (LUMP_SUM vs INSTALLMENT) during student admission.
- **Ledger:** Pulls deep relational graphs for students, their installments, and payment histories.

## 17. Admissions Architecture
- **Lead Pipeline:** State machine (`LeadStateMachine`) validates transition logic.
- **Conversion:** Generates a Student automatically. Currently bypasses form collection by hardcoding `DOB = 2000-01-01` and `Gender = OTHER`.

## 18. Reports / Export Architecture
- **Dashboard:** Uses Materialized views (`mv_branch_financial_summary`, etc.) refreshed hourly by a Cron job using `CONCURRENTLY`.
- **Export Jobs:** Offloaded to BullMQ (`DataExportProcessor`), which notifies users via websockets upon completion. 

## 19. Performance Hotspots
- **Dashboard KPIs:** If materialized views are empty, the fallback executes 8 parallel aggregations/queries across the database.
- **Exams Ranking Calculation:** Fetches and groups all `ExamResult` entities into application memory before calculating median/average. Will slow down significantly for large institutes.

## 20. Security Vulnerabilities
- **Insecure File Uploads (IDOR & Malware Risk):** `addDocument` inherently trusts frontend-provided `fileUrl` and `fileKey`.
- **Cross-Tenant Leakage Risk:** `SUPER_ADMIN` policies omit `branchId` filters, meaning UI components rendering data without explicitly passing `branchId` into queries will leak branch data.
- **Device Fingerprinting Noise:** Rate limiting and device checks (`IP|User-Agent`) will false-trigger under institutional NAT environments.

## 21. Data-Integrity Risks
- **ExamResult Unique Constraint:** `@@unique([studentId, subjectId])` silently overwrites a student's previous exam results if they take the same subject across different exams (e.g., Term 1 vs Term 2).

## 22. Frontend/Backend Contract Mismatches
- **Pagination:** Frontend React Query relies on `{ data, meta }` standard, but `StudentsService` breaks this.
- **Exports:** Frontend expects an actual exported CSV, but the backend produces `{ id: 1, name: 'Mock Data Row 1' }`.

## 23. Migration Risks
- Fixing `ExamResult` requires migrating existing database records. If duplicate `subjectId` and `studentId` exist across different `examId`s, the current data is already corrupted (overwritten).
- Moving from Supabase to R2 for student documents will require a data migration script or a dual-provider fallback approach for historical documents.

## 24. Recommended Implementation Order (Roadmap)
1. **Tier 1 (Critical DB & Data Integrity):** Fix `ExamResult` unique constraint. Fix Cursor Pagination wrapper.
2. **Tier 1 (Storage Security):** Rewrite file upload endpoints to securely generate and validate S3/R2 presigned URLs. Eliminate direct Supabase client pushes.
3. **Tier 2 (Queue & Core Business Logic):** Implement real FastCSV data streams in `DataExportProcessor`. Remove hardcoded Lead conversion fields. Fix Attendance timezone vulnerabilities.
4. **Tier 3 (Hardening):** Add MFA Recovery logic, tweak Throttler for NAT environments, implement robust AuditLog middleware, and fix Websocket auth handshakes.
