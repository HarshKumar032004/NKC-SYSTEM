# NKC IMS - Phase 7.1 Backend Discovery & Architecture Audit

## Overview
This document serves as the authoritative, read-only audit of the current NestJS/Prisma/PostgreSQL backend for the NKC IMS platform. It establishes the ground truth of the backend architecture, identifying implemented features, partially implemented contracts, architectural weaknesses, security vulnerabilities, and critical bugs. No code changes have been made during this discovery phase.

---

## Comprehensive 26-Point Backend Audit

### Architecture & Infrastructure
**1. Monolithic NestJS Architecture**
The backend follows a standard NestJS modular monolith structure using Fastify. Modules are logically separated (Auth, Users, Students, Fees, Exams, Reports, etc.), which is healthy for the current team size, but module boundaries are sometimes blurred (e.g., `students.service.ts` fetching `batch` and `course` directly rather than through dedicated services).

**2. Fragmented Storage Strategy**
The system currently suffers from split-brain storage configurations. `students.service.ts` references public Supabase buckets (`documents`) with direct client uploads, while `fees.service.ts` and `reports.service.ts` use an S3/R2 client (`nkc-ims-vault`) with presigned URLs for secure PDF generation. This needs consolidation to R2 for consistency and security.

**3. Caching & Stale Data Risks**
Redis is integrated, but cache invalidation is severely lacking. For instance, `exams.service.ts` caches rankings for 1 hour (`exam_rankings:${branchId}:${examId}`), but the `saveMarks` mutation does not invalidate this cache, leading to stale leaderboards for up to an hour after a teacher updates grades.

**4. Materialized Views Strategy**
`ReportsService` relies on materialized views (e.g., `mv_branch_financial_summary`) refreshed hourly via `@Cron`. While performant for analytics, the fallback logic (when views aren't populated) returns zeroes for historical data. The cron job refresh uses `CONCURRENTLY`, which is good, but relies on a unique index that must be strictly maintained in Prisma migrations.

**5. Timezone Dependencies in Business Logic**
`attendance.service.ts` restricts teachers from marking attendance outside a 30-minute window of their scheduled class. However, this relies on `new Date().toTimeString()` which uses the server's local timezone. If the backend server (e.g., AWS us-east-1) runs in UTC, attendance marking in IST will completely break.

### Data Model & Database Integrity
**6. Critical Bug: ExamResult Unique Constraint**
The `schema.prisma` defines a unique constraint on `ExamResult` as `@@unique([studentId, subjectId])`. This is a catastrophic architectural flaw for an IMS. It means a student can only ever have ONE mark for a specific subject, regardless of the exam (e.g., Mid-term Math overwrites Final Math). It MUST be `@@unique([studentId, subjectId, examId])`.

**7. Multi-Tenant Branch Isolation Gaps**
While `branchId` is passed in most queries, composite foreign keys are not enforced at the database level for deep relations. A malicious API call could theoretically link a `Student` from Branch A to a `FeeStructure` from Branch B if the application logic fails to check both branch IDs.

**8. Transaction Timeouts**
Heavy operations like `createStudent` use Prisma `$transaction` with a hardcoded `timeout: 15000`. If third-party integrations (like email or SMS alerts added later) are placed inside these transactions, they will cause frequent rollback timeouts under load.

**9. Atomic Sequences (Race Conditions)**
Generation of `enrollmentNumber` and `receiptNumber` uses Redis `incr`. This is an excellent approach for avoiding DB lock contention, but if Redis is flushed or lost, the sequence falls back to `dbCount + 1`. If records were ever deleted, `dbCount + 1` could result in duplicate sequence generation.

### API Contracts & Frontend Alignment
**10. Broken Cursor Pagination Contract**
`students.controller.ts` receives `cursor` and `take` from the frontend, but `students.service.ts`'s `findAll` returns a flat array (`return students;`). This directly violates the React Query Infinite Scroll contract expected by the frontend (which needs `{ data, meta: { nextCursor } }`).

**11. Over-fetching and DTO Leaks**
In `students.service.ts` `update` method, nested relational data (like `guardians`, `enrollments`) sent by a malicious client might break the update call. The service manually strips fields (`delete dataToUpdate.guardians;`), which is brittle. DTOs should strictly sanitize payloads before they reach the service layer.

**12. Mock Data in Export Queues**
`ReportsService` queues a `data-export` job in BullMQ. However, `data-export.processor.ts` writes exactly two lines of hardcoded mock CSV data (`{ id: '1', name: 'Mock Data Row 1' }`) instead of streaming real database records.

**13. Incomplete Lead Conversion Logic**
In `admissions.service.ts`, when converting a Lead to a Student, the system hardcodes `dob: new Date('2000-01-01')` and `gender: 'OTHER'`, and creates a generic `Parent Placeholder`. This creates dirty database records that require manual cleanup by staff.

**14. Finance: Disabled Partial Payments**
`fees.service.ts` strictly blocks partial payments (`amount !== remainingDue`). While intended as a security feature against underpayment vulnerabilities, the UI must accurately reflect this limitation, or the API should be updated to properly handle multi-stage partial payments.

### Security, Auth & Authorization
**15. Insecure Direct Client Uploads**
The `addDocument` endpoint in `students.controller.ts` blindly accepts `fileUrl` and `fileKey` from the client POST body. A user can upload malware to a random bucket and inject the URL into the database, or link to a file they don't own. The backend must generate upload presigned URLs and verify them.

**16. CASL SUPER_ADMIN Isolation Bypass**
In `casl-ability.factory.ts`, `SUPER_ADMIN` is granted `can('manage', 'all')` without any branch conditions. While super admins *should* see everything, building queries without branch conditions can lead to massive cross-tenant data leaks in the UI if not carefully segregated by a "currently acting as branch" context.

**17. Double HttpOnly Token Storage**
`auth.controller.ts` stores BOTH the `refreshToken` and `accessToken` in HttpOnly cookies with `path: '/'`. This is highly secure against XSS, but it means the frontend cannot read the `accessToken` payload directly to determine user roles or UI state without querying a `/me` endpoint.

**18. IDOR in File Downloads**
`generatePresignedDownloadUrl` relies heavily on ensuring the `documentId` belongs to the `studentId`. While basic checks exist, nested IDOR (Insecure Direct Object Reference) is possible if the `studentId` belongs to another branch and the user is not validated against that specific branch hierarchy properly.

**19. Unrecognized Device False Positives**
Device fingerprinting uses `IP|User-Agent`. In environments like corporate networks, mobile networks, or schools, IPs rotate constantly (NAT/DHCP). This will generate massive amounts of false-positive "Security Alert Email Queued" warnings for legitimate users.

**20. Dummy Hash Timing Protection**
`auth.service.ts` implements a dummy Argon2 hash (`DUMMY_HASH`) for non-existent users to prevent timing attacks. This is an excellent security posture that should be maintained.

**21. Missing MFA Recovery**
MFA setup (`setupMfa`) and verification work via TOTP apps, but there is zero implementation of MFA Recovery Codes. If a teacher loses their phone, they are permanently locked out until manual database intervention.

**22. Rate Limiting Limits**
The Throttler is set to 5 login attempts per minute per IP. Due to NAT in large institutes, 50 teachers logging in simultaneously from the same school WiFi IP might trigger the rate limit and lock out the entire staff.

### Events, Background Jobs & Integrations
**23. WebSockets Scalability**
`attendance.gateway.ts` and `notifications.gateway.ts` emit live updates successfully. However, if the backend scales horizontally to multiple pods, WebSockets will break unless the `@nestjs/platform-ws` or Socket.io Redis adapter is properly configured.

**24. Email Alert Blocking**
In `auth.service.ts`, background alerts like `alertsService.sendSecurityAlert` use `.catch()` to avoid blocking the main thread. However, NestJS doesn't guarantee the promise will resolve if the server shuts down before the SMTP call completes. A persistent queue (BullMQ) should be used for emails.

**25. Audit Log Redundancy**
`students.service.ts` and `fees.service.ts` manually construct and insert `AuditLog` records into the Prisma transaction. This is tightly coupled. An interceptor or Prisma middleware/extension would provide a more robust, system-wide audit trail.

**26. BullMQ Job Cleanup**
Completed or failed jobs in BullMQ (like exports or notifications) do not have strict TTLs or cleanup logic defined in the modules, leading to Redis memory bloat over time as dead jobs accumulate.

---

## Phase 7.2 Implementation Roadmap

Based on the discovery audit, the following prioritized roadmap dictates the order of execution for backend changes:

### Tier 1: Critical Architecture & Security Fixes (Immediate)
1. **Database Schema Fix:** Alter `schema.prisma` to change `ExamResult` unique constraint to `[studentId, subjectId, examId]`. Run database migration.
2. **Pagination Contracts:** Fix `students.service.ts` to return `{ data, meta: { nextCursor } }` instead of flat arrays.
3. **Storage Consolidation & Security:** Remove direct Supabase client uploads. Implement secure presigned S3/R2 upload URLs generated by the backend, followed by a webhook/confirmation endpoint to save `fileKey` to the DB.
4. **Cache Invalidation:** Implement `redis.del(cacheKey)` for Exam Rankings upon `saveMarks` mutation.

### Tier 2: Core Business Logic Completion
5. **Real Exports:** Rewrite `data-export.processor.ts` to stream real Prisma data to FastCSV instead of using hardcoded mock rows.
6. **Timezone Safety:** Refactor `attendance.service.ts` time window validation to utilize timezone-aware dates (e.g., using `date-fns-tz` or explicitly parsing UTC).
7. **Admissions Accuracy:** Remove hardcoded DOB/Gender in `convertLeadToStudent`. Make these fields required during the conversion API call.

### Tier 3: Hardening & Scalability
8. **MFA Recovery Codes:** Implement backup codes generation and validation for TOTP.
9. **Throttler & NAT Mitigation:** Whitelist internal network IPs or increase the Throttler limits to prevent mass lockouts of staff sharing an IP.
10. **Background Jobs for Alerts:** Move `sendSecurityAlert` from floating promises to the BullMQ notifications queue to guarantee delivery.
11. **Prisma Audit Middleware:** Abstract manual `tx.auditLog.create` calls into a generic Prisma extension.

*End of Document. Handoff ready for Phase 7.2 Implementation.*
