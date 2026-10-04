# PHASE 7 BACKEND MODERNIZATION BLUEPRINT

## 1. Executive Summary
This blueprint defines the strategic and technical modernization plan for the NKC IMS backend. The objective is to harden the existing NestJS and Prisma architecture into a production-grade, secure, multi-tenant system while preserving existing business workflows and frontend-backend contracts wherever possible. Critical focus areas include resolving data integrity bugs, securing document uploads, standardizing API pagination, enforcing strict branch isolation, and preparing the system for scalability.

## 2. Verified Architecture
- **Framework:** NestJS + Fastify
- **Database:** PostgreSQL via Prisma ORM
- **Cache & Rate Limiting:** Redis via `ioredis`
- **Background Jobs:** BullMQ
- **Authentication:** JWT with HttpOnly cookies, Redis-backed refresh token rotation
- **Authorization:** `@casl/prisma` integration mapped over a Role-Permission database model
- **Storage:** Hybrid (S3/R2 presigned URLs + Direct Supabase client uploads)

## 3. Module Inventory
- **Core:** `AppModule`, `PrismaModule`, `RedisModule`, `HealthModule`, `StorageModule`
- **Security:** `AuthModule`, `CaslModule`, `UsersModule`
- **Domain:** `StudentsModule`, `AdmissionsModule`, `FeesModule`, `TimetableModule`, `AttendanceModule`, `ExamsModule`, `HrModule`, `OperationsModule`, `BranchesModule`, `MaintenanceModule`
- **Jobs/Outputs:** `NotificationsModule`, `ReportsModule`, `AlertsModule`

## 4. Authentication Architecture
- Relies on HttpOnly `accessToken` (15m) and `refreshToken` (7d) cookies.
- Refresh tokens are verified against Redis (`refresh_token:${userId}:${jti}`) for revocation and replay protection.
- MFA (TOTP) is implemented and verified but lacks a recovery code flow.
- Login rate-limiting is set at 5 attempts/min/IP which is susceptible to institutional NAT blockages.

## 5. Authorization Architecture
- Action/Resource policies managed by `@casl/prisma`.
- Policies dynamically resolved via `RolePermission` records.
- Guard enforcement via `@CheckPolicies` decorator.

## 6. Branch Isolation Matrix
- `branchId` is the fundamental tenant key attached to almost all entities.
- **Vulnerability:** `SUPER_ADMIN` bypasses branch checks completely (`can('manage', 'all')`). Any UI or API list request fetching records without explicitly defining the branch context will leak multi-tenant data to a `SUPER_ADMIN`.

## 7. Database Model Review
- **Tenancy:** Centralized on `Branch`.
- **People:** `Student`, `Guardian`, `Lead`, `TeacherProfile`, `User`.
- **Academics:** `Batch`, `Course`, `Subject`, `AttendanceRecord`, `TimetableSession`.
- **Exams:** `Exam`, `ExamSubject`, `ExamResult`.
- **Finance:** `FeeStructure`, `FeeInvoice`, `FeeInstallment`, `PaymentTransaction`, `Receipt`.

## 8. Critical Data Integrity Findings
- **ExamResult Uniqueness:** The Prisma constraint `@@unique([studentId, subjectId])` silently overwrites results if a student takes the same subject across different exams.
- **Conversion Hardcoding:** `AdmissionsService.convertLeadToStudent` creates student records with hardcoded `DOB = 2000-01-01` and `Gender = OTHER`, and creates a `Parent Placeholder`.

## 9. Storage Security Review
- **Direct Supabase Uploads (IDOR Risk):** `StudentsController.addDocument` trusts a frontend-provided `fileUrl` and `fileKey`. Malicious actors can upload malware or forge keys pointing to other students' documents.
- **Inconsistent Storage:** Reports use backend-generated S3/R2 presigned URLs, while Student documents bypass the backend entirely for upload.

## 10. API Contract Review
- **Pagination:** `GET /students` accepts cursor parameters but returns a flat `Student[]` array, violating the `{ data, meta }` contract expected by React Query on the frontend.
- **Data Export:** The `POST /reports/export` endpoint enqueues a mock BullMQ job that returns placeholder rows instead of actual database exports.

## 11. Performance Findings
- **Exams Rankings Cache:** `exam_rankings:<branchId>:<examId>` is set with no TTL, leading to stale data indefinitely unless the server is restarted or keys are manually cleared.
- **Dashboard KPIs:** Fallback calculations require 8 heavy parallel aggregation queries if materialized views are missing.
- **Exam Calculations:** Full in-memory reduction for `average`/`median` calculations will block the Node.js event loop for large institutes.

## 12. Redis Review
- Atomic sequence generation (`seq:student:*`, `seq:receipt:*`) uses fallback to DB counts if the Redis key expires, presenting a race-condition risk if a record is deleted right before key expiration.

## 13. BullMQ Review
- Jobs do not have strict TTL or lifecycle management, risking Redis memory bloat.
- `DataExportProcessor` writes mock CSV data.
- `SmsProvider` inside `fee-reminders` is a no-op stub.

## 14. WebSocket Review
- `AttendanceGateway` and `NotificationsGateway` parse JWTs from the socket handshake. Because the frontend relies entirely on HttpOnly cookies, WebSockets are broken/disabled in production.

## 15. Audit Logging Review
- Uses `tx.auditLog.create(...)` manually scattered throughout services. High risk of omitting logs for new mutations. Requires an abstract Interceptor or Prisma Middleware strategy.

## 16. Financial Integrity Review
- Explicit rejection of partial payments.
- Idempotency wrapped in Prisma transaction serialization retries (`P2034`).
- Secure architecture, though lacks refund capabilities.

## 17. Module-by-Module Backend Capability Matrix
- **Auth:** Complete minus MFA Recovery.
- **Students:** Complete minus Secure Storage and Cursor Meta Wrapper.
- **Admissions:** Functional but generates fake data upon conversion.
- **Exams:** Functional but suffers from data-integrity overwrite bugs.
- **Fees:** Functional, strict integrity.
- **Reports:** Stubbed exports.
- **Attendance:** Functional but timezone dependent.

## 18. Confirmed Bugs
| ID | Severity | Evidence | Recommended Solution |
|---|---|---|---|
| BUG-001 | CRITICAL | `schema.prisma` `ExamResult` | Change unique constraint to `@@unique([examId, studentId, subjectId])`. Requires careful data migration. |
| BUG-002 | MEDIUM | `exams.service.ts` | Add 300s TTL or aggressive cache invalidation hook on mark mutation. |
| BUG-009 | MEDIUM | `students.service.ts` | Refactor `findAll` to return `{ data, meta: { hasMore, nextCursor } }`. |
| BUG-011 | MEDIUM | `attendance.service.ts` | Extract server-local `toTimeString()` and enforce explicit timezone parsing via `date-fns-tz`. |
| BUG-012 | MEDIUM | `admissions.service.ts` | Expose required student fields on the Lead Conversion DTO; reject request if data is missing. |

## 19. Security Vulnerabilities
| ID | Severity | Evidence | Recommended Solution |
|---|---|---|---|
| SEC-001 | CRITICAL | `students.controller.ts` `addDocument` | Refactor to backend-authorized S3/R2 presigned upload URLs. Validate MIME types strictly. |
| SEC-002 | HIGH | `casl-ability.factory.ts` | Scrutinize `SUPER_ADMIN` views or inject a mandatory `actingBranchId` constraint into the factory context. |

## 20. Missing Features
- Real CSV/Excel exports.
- MFA Recovery Codes.
- SMS Gateway Integration.

## 21. Frontend/Backend Contract Mismatches
- **Students Cursor:** Frontend expects `{ data, meta }`, Backend returns `Student[]`.
- **WebSocket Auth:** Frontend hides JWT in cookie, Backend requires JWT in socket handshake.

## 22. Migration Risks
- Fixing `ExamResult` (BUG-001) will require dropping the old unique index, scrubbing/resolving duplicate records (if any exist), and adding the new index `(examId, studentId, subjectId)`.
- Disabling direct Supabase file uploads (SEC-001) will require mapping old Supabase files while generating new presigned URLs via R2/S3.

## 23. Recommended Implementation Phases
**PHASE 7.1:** Backend correctness and baseline verification *(COMPLETE)*
**PHASE 7.2:** Critical database/data-integrity fixes (ExamResult unique constraint, Student cursor pagination wrapper)
**PHASE 7.3:** Secure document/storage architecture (S3/R2 presigned uploads)
**PHASE 7.4:** Admissions and attendance reliability (Remove fake data conversion, fix timezones)
**PHASE 7.5:** Reports/exports (Implement real CSV stream worker)
**PHASE 7.6:** Authentication and authorization hardening (MFA recovery, robust Audit middleware, CASL Super Admin scoping)
**PHASE 7.7:** Performance/index/query optimization (Redis TTLs, DB indexes)

## 24. Testing Strategy
- **Unit Tests:** Service-level logic, state machines (`LeadStateMachine`), date/timezone utilities.
- **Integration Tests:** Prisma transactions (fee payments, exam upserts, audit logs).
- **Security E2E:** Test IDOR explicitly on document uploads; test cross-tenant branch isolation explicitly.

## 25. Rollback Strategy
- For schema changes (`ExamResult`), perform zero-downtime additive migrations (add new index before removing old, backfill data, transition application logic, drop old index).

## 26. Open Human Decisions
- **WebSockets:** Should we transition to cookie-parsing for websockets, or generate short-lived "ticket" tokens over HTTP for socket auth?
- **Supabase Migration:** Should we run a script to copy all old Supabase files to R2, or just support a multi-provider fallback strategy moving forward?

## 27. Definition of Done
The backend modernization is considered complete when:
1. All Tier 1 critical bugs and vulnerabilities (ExamResult, Storage IDOR, Pagination) are resolved.
2. 100% of the existing frontend application continues to function securely without contract breakages (except where pagination is explicitly migrated).
3. The BullMQ data export queue produces real CSV files.
4. Security hardening passes Playwright/E2E regression testing.
