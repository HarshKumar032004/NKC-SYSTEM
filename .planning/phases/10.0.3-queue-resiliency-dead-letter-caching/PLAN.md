# Phase 10.0.3 Execution Plan: Queue Resiliency, Failed-Job Retention Strategy & Caching (Revised)

This phase implements Milestone v4.0 ("Production Readiness & Operational Reliability"). It equips all BullMQ queues with standard retry backoffs, 7-day failed-job retention (BullMQ failed set preservation), and validated Redis connection parameters (`maxRetriesPerRequest: null`). It fixes notification delivery status tracking, ambiguous timeout handling, and retry deduplication in background processors, and introduces a 15-minute Redis cache for `ReportsService.getDashboardKpis` (`GAP-001`) with transaction-safe event-driven and cron-driven cursor-based invalidation.

---

## Step 1: BullMQ Queue Resiliency & Connection Hardening

1. **Standardize Default Job Options**:
   - Define a shared constant for default job options across all BullMQ queues in `apps/backend/src/modules/notifications/notifications.module.ts`:
     ```ts
     export const DEFAULT_BULLMQ_JOB_OPTIONS = {
       attempts: 3,
       backoff: {
         type: 'exponential' as const,
         delay: 1000,
       },
       removeOnComplete: {
         count: 1000,
         age: 86400, // 24 hours
       },
       removeOnFail: {
         count: 5000,
         age: 604800, // 7 days failed-job retention in BullMQ failed state
       },
     };
     ```
   - Note on BullMQ terminology: In BullMQ, `removeOnFail` retains failed jobs in the queue's Redis failed set (`bull:<queue>:failed`). It does not create a separate dead-letter queue (DLQ). Failed jobs are retained for 7 days (or up to 5000 jobs) for triage and manual replay.

2. **Harden BullMQ Redis Connection (`apps/backend/src/modules/notifications/notifications.module.ts`)**:
   - In `BullModule.forRootAsync`:
     - BullMQ mandates `maxRetriesPerRequest: null`.
     - Ensure `maxRetriesPerRequest: null` is passed unconditionally in BOTH the `REDIS_URL` branch and the `{ host, port }` fallback branch.
     - Attach `defaultJobOptions: DEFAULT_BULLMQ_JOB_OPTIONS`.
   - Explicitly configure `defaultJobOptions` across all 3 queues in `NotificationsModule`:
     - `attendance-alerts`
     - `fee-reminders`
     - `report-generation`

3. **Harden Reports Queue Registration (`apps/backend/src/modules/reports/reports.module.ts`)**:
   - In `ReportsModule`, configure `BullModule.registerQueue({ name: 'data-export', defaultJobOptions: DEFAULT_BULLMQ_JOB_OPTIONS })`.
   - Import `RedisModule` in `ReportsModule` to ensure `REDIS_CLIENT` injection is explicit and robust.

---

## Step 2: Notification Status Tracking, Deduplication & Retry Propagation

1. **Fix `FeeRemindersProcessor` (`apps/backend/src/modules/notifications/processors/fee-reminders.processor.ts`)**:
   - Provider Contract: `smsProvider.send(...)` returns `Promise<boolean>` and catches errors internally, returning `false`. However, external caller must also guard with `try/catch` against unhandled or thrown network exceptions.
   - Ambiguous Timeouts & Partial Success Deduplication:
     - On each attempt (initial or BullMQ retry), check if an existing `Notification` record for this `(branchId, recipientId, job.id)` already exists.
     - If an existing record has `status: 'DELIVERED'`, **do NOT re-send SMS to this guardian**. This prevents duplicate external SMS messages when retrying a job where one guardian succeeded but another timed out.
   - Failure Tracking:
     - If `send()` returns `false` or throws:
       - If an existing notification record is found, update it to `status: 'FAILED'`, increment `attemptsMade`, and record `lastAttemptAt`.
       - If no record exists yet, create one with `status: 'FAILED'`, `metadata: { jobId: String(job.id), attemptsMade: job.attemptsMade + 1 }`.
       - Increment `failedCount` and record error.
     - If `send()` returns `true`:
       - If existing record was previously `FAILED`, update it to `status: 'DELIVERED'`.
       - If no record exists, create one with `status: 'DELIVERED'`.
   - Error Propagation for BullMQ Retries:
     - If `failedCount > 0`, throw an error (`throw new Error(...)`) so BullMQ catches it, registers the attempt failure, and schedules exponential retry (1s, 2s).
     - If all 3 attempts fail, BullMQ retains the job in failed state for 7 days (`removeOnFail`), while the database record remains accurately marked as `FAILED`.

2. **Fix `AttendanceAlertsProcessor` (`apps/backend/src/modules/notifications/processors/attendance-alerts.processor.ts`)**:
   - Implement the identical check, deduplication, and retry logic for WhatsApp absence alerts:
     - Check `whatsappProvider.send(...)` return value and guard against thrown errors.
     - Skip guardians already marked `DELIVERED` for this `job.id` to prevent duplicate WhatsApp dispatches.
     - Set `status: 'DELIVERED'` only on confirmed delivery; set `status: 'FAILED'` on failure.
     - Update existing notification on retry or create with `metadata: { jobId: String(job.id), attemptsMade: job.attemptsMade + 1 }`.
     - Throw an error on failure so BullMQ's exponential retry and failed-job retention execute as designed.

---

## Step 3: Dashboard KPI Caching & Invalidation Architecture (`GAP-001`)

1. **Implement Caching in `ReportsService` (`apps/backend/src/modules/reports/reports.service.ts`)**:
   - Inject `@Inject(REDIS_CLIENT) private readonly redis: Redis`.
   - Cache Key Strategy: `dashboard:kpis:${branchId}` with a 15-minute TTL (`EX 900`).
   - Query Flow in `getDashboardKpis(branchId: string)`:
     1. Check Redis: `const cached = await this.redis.get(cacheKey)`.
     2. On Cache HIT: Parse and return cached JSON immediately, bypassing all 11 parallel database queries.
     3. On Cache MISS: Execute the 11 parallel queries (with existing fallback resilience), serialize the result, write to Redis with `EX 900`, and return the fresh data.
     4. Fault Tolerance: Wrap all Redis `get` and `set` operations in `try/catch` blocks. If Redis is temporarily down or errors, log a warning and seamlessly execute live database queries without breaking client requests.

2. **Transaction-Safe Invalidation with Safe Cursor Iteration**:
   - Safe Global Invalidation (`invalidateDashboardKpis` in `ReportsService`):
     - If `branchId` is provided: Delete the single key `await this.redis.del('dashboard:kpis:' + branchId)`.
     - If `branchId` is omitted: Use a `do...while` loop with `redis.scan(cursor, 'MATCH', 'dashboard:kpis:*', 'COUNT', 100)` until `cursor === '0'`. Never assume a single scan returns all keys.
   - Event Listener in `ReportsService`:
     ```ts
     @OnEvent('dashboard.kpis.invalidate', { async: true })
     async handleKpisInvalidateEvent(payload?: { branchId?: string }): Promise<void> {
       await this.invalidateDashboardKpis(payload?.branchId);
     }
     ```
   - Transaction-Safe Invalidation Timing:
     - Events must be emitted **AFTER** database transactions have successfully committed. Emitting inside an uncommitted transaction callback risks invalidating the cache while the database write is still pending, causing subsequent reads to fetch and cache stale data.
     - In `StudentsService.createStudent`: Emit `dashboard.kpis.invalidate` after `prisma.$transaction` returns.
     - In `AdmissionsService.convertLeadToStudent`: Emit `dashboard.kpis.invalidate` after `prisma.$transaction` returns.
     - In `FeesService.processPayment`: Emit `dashboard.kpis.invalidate` after `prisma.$transaction` returns.
     - In `ReportsService.refreshMaterializedViews()`: Call `await this.invalidateDashboardKpis()` after `REFRESH MATERIALIZED VIEW CONCURRENTLY` completes.
     - Wrap all event emission calls in `try/catch` so event dispatch or Redis hiccups can never crash or fail student enrollment or payment processing.

---

## Step 4: Documentation & Gap Resolution

1. **Update `docs/known-issues.md`**:
   - Mark `GAP-001 — Dashboard KPI queries are not cached` as `FIXED 2026-10-15`.
   - Document the 15-minute Redis caching mechanism, TTL, transaction-safe invalidation, and cursor scanning.
2. **Update `docs/docs.md` & `docs/decisions.md`**:
   - Document BullMQ retry policies and 7-day failed-job retention.
   - Document the dashboard KPI caching and invalidation architecture.
   - Update the "Last verified against codebase" date.

---

## Step 5: Verification & Regression Gate

1. **Processor Unit Tests (`fee-reminders.processor.spec.ts`)**:
   - Test 1: Delivery success sets `status: 'DELIVERED'` and job completes.
   - Test 2: Provider returns `false` sets `status: 'FAILED'` and throws error to trigger BullMQ retry.
   - Test 3: Provider throws exception sets `status: 'FAILED'` and throws error.
   - Test 4: Deduplication on retry — does not re-send to guardian already marked `DELIVERED`, updates previously `FAILED` record on successful retry.
2. **Reports Service Caching Unit Tests (`reports.service.spec.ts`)**:
   - Test 1: Cache HIT returns cached data without calling Prisma.
   - Test 2: Cache MISS queries Prisma and sets Redis key with 900s TTL.
   - Test 3: Invalidation by `branchId` deletes specific key.
   - Test 4: Global invalidation loops cursor with `redis.scan` until cursor is '0'.
   - Test 5: Redis errors do not throw; service falls back to DB queries gracefully.
3. **Backend Compilation & Type Check**:
   - `pnpm --filter @nkc/backend build` -> Verify 0 errors.
4. **Full Playwright Regression Suite**:
   - Run complete v3.0 Playwright E2E suite against existing test database:
     `KEEP_TEST_DB=true npx playwright test --workers=1 --project=chromium`
   - Assert all 6 suites pass 100% green (`exit code 0`).
