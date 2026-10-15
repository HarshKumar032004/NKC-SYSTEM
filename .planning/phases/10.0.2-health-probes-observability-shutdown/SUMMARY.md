# Phase 10.0.2 Summary: Deep Health Probes, Observability & Graceful Shutdown

## Status: COMPLETE ✅
**Milestone:** v4.0 (Production Readiness & Operational Reliability)  
**Executed At:** 2026-10-15  

---

## 1. Overview of Changes

### A. Health Probe Routing & Dual-Path Architecture
- **Root & Prefixed Native Routes**:
  - Registered `HealthController` at `@Controller(['health', 'api/v1/health'])` and excluded all 6 health paths (`health`, `health/live`, `health/ready`, `api/v1/health`, `api/v1/health/live`, `api/v1/health/ready`) from `setGlobalPrefix` in `main.ts`.
  - Avoided mutating `req.raw.url` in hooks, eliminating framework lifecycle risks and duplicate route registration collisions.
- **Liveness Probe (`GET /health/live`, `GET /api/v1/health/live`)**:
  - Returns `200 OK` with `{ status: "ok", service: "nkc-backend", uptimeSeconds, timestamp, version }` confirming the NestJS event loop is active.
- **Readiness Probe (`GET /health/ready`, `GET /api/v1/health/ready`)**:
  - Actively probes PostgreSQL (`SELECT 1`) via `PrismaService.$queryRaw` and Redis (`ping()`) with a strict 2-second timeout per dependency.
  - Built with `checkWithTimeout` that attaches no-op catch listeners to prevent unhandled promise rejections if queries settle after the timeout window.
  - Documented that a Node.js timeout does not cancel the underlying socket/query in Postgres or Redis.
  - Returns `200 OK` with measured latency when healthy; sets status to `503 Service Unavailable` via `@Res({ passthrough: true })` with error diagnostics if either probe fails or times out.
- **Legacy Compatibility (`GET /health`, `GET /api/v1/health`)**:
  - Retains backward-compatible `HealthCheckResponse` payload for existing monitors and scripts.

### B. Request Correlation ID Propagation (`x-request-id`)
- **Untrusted Header Validation**:
  - Configured `requestIdHeader: false` and custom `genReqId` in `FastifyAdapter`. Validates incoming `x-request-id` headers against regex `/^[a-zA-Z0-9\-_.:]{1,128}$/`. Rejects malformed or oversized headers and generates a clean `crypto.randomUUID()` fallback.
- **Canonical Correlation ID (`request.id`)**:
  - Propagated `request.id` consistently across:
    - Outgoing response headers via Fastify `onSend` hook (`reply.header('x-request-id', request.id)`).
    - `TenantContext` in AsyncLocalStorage via `TenantInterceptor`.
    - `AllExceptionsFilter` error response bodies (`{ statusCode, timestamp, path, requestId, message }`).
    - Structured request logging with custom Fastify serializers redacting headers, tokens, and bodies.
    - `LoggingInterceptor` with `[${request.id}]` formatting.

### C. Graceful Shutdown & Lifecycle Draining
- Enabled `app.enableShutdownHooks()` in `main.ts`.
- Implemented `OnApplicationShutdown` in `RedisModule`:
  - Closes shared `REDIS_CLIENT` via `await this.redis.quit()` gracefully on `SIGTERM` / `SIGINT`.
  - Ensured BullMQ workers (which manage independent connection pools in `BullModule.forRootAsync`) drain active jobs cleanly.
  - Triggered `PrismaService.onModuleDestroy()` to disconnect PostgreSQL connection pools.

### D. Admissions Funnel Test Flakiness Resolution
- Stabilized `apps/frontend/e2e/admissions-funnel.spec.ts`:
  - Added timestamp + random suffix to `uniqueId` to eliminate lead name collisions across frequent test runs.
  - Added stable selector `id="complete-admission-btn"` on the submission button in `apps/frontend/app/(dashboard)/students/new/page.tsx`.
  - Used `{ noWaitAfter: true }` on Playwright click to prevent retry loops when the button transitions to `disabled` during submit.

---

## 2. Verification Results

### Unit & Degraded Health Probes
```
--- Testing HealthController Unit & Degraded States ---
Healthy status code: 200
Healthy result: { status: 'ok', checks: { database: { status: 'up' }, redis: { status: 'up' } } }
DB Failure status code: 503
DB Failure result: { status: 'error', checks: { database: { status: 'down', error: 'DB connection refused' }, redis: { status: 'up' } } }
Redis Failure status code: 503
Redis Failure result: { status: 'error', checks: { database: { status: 'up' }, redis: { status: 'down', error: 'Redis ECONNREFUSED' } } }
Timeout status code: 503
Timeout result: { status: 'error', checks: { database: { status: 'down', error: 'PostgreSQL health probe timed out after 2000ms' }, redis: { status: 'up' } } }
✅ ALL HEALTH CONTROLLER TESTS PASSED!
```

### Full E2E Playwright Regression Suite
```
KEEP_TEST_DB=true npx playwright test --workers=1 --project=chromium

[1/6] Admissions Funnel E2E › Complete Lead to Student Conversion
[2/6] Grading Boundary Verification › Backend strictly rejects marks exceeding maxMarks
[3/6] HR & Payroll E2E › Create teacher with past join date and generate payroll
[4/6] e2e/sanity.spec.ts:3:5 › has title
[5/6] Student Guardians E2E › Existing guardians retain their IDs when edited, and new ones are added correctly
[6/6] Timetable Conflict E2E › Backend strictly rejects overlapping timetable sessions

  6 passed (58.9s)
```

---

## 3. Files Changed

| File | Status | Description |
|---|---|---|
| `packages/shared-types/src/index.ts` | Modified | Exported `DependencyCheckResult` and `ReadinessCheckResponse` |
| `apps/backend/src/health/health.controller.ts` | Modified | Implemented dual-path liveness, readiness with 2s timeouts, and legacy health |
| `apps/backend/src/health/health.module.ts` | Modified | Explicitly imported `PrismaModule` and `RedisModule` |
| `apps/backend/src/health/health.controller.spec.ts` | Added | Unit test suite for health controller healthy, degraded, and timeout states |
| `apps/backend/src/main.ts` | Modified | Enabled shutdown hooks, validated request ID with FastifyAdapter, registered dual-path health exclusions |
| `apps/backend/src/redis/redis.module.ts` | Modified | Implemented `OnApplicationShutdown` with `redis.quit()` |
| `apps/backend/src/common/tenant/tenant.context.ts` | Modified | Added `requestId` to `TenantContext` |
| `apps/backend/src/common/tenant/tenant.interceptor.ts` | Modified | Passed canonical `request.id` into `tenantAls` context |
| `apps/backend/src/common/filters/all-exceptions.filter.ts` | Modified | Attached `requestId: request.id` to all error payloads |
| `apps/backend/src/common/interceptors/logging.interceptor.ts` | Modified | Formatted logs with `[${request.id}]` without leaking payloads |
| `apps/frontend/app/(dashboard)/students/new/page.tsx` | Modified | Added `id="complete-admission-btn"` to prevent submit button instability |
| `apps/frontend/e2e/admissions-funnel.spec.ts` | Modified | Improved unique ID uniqueness and added `{ noWaitAfter: true }` |
| `docs/docs.md` | Modified | Documented Part 3: Health Probes, Observability, and Shutdown |
| `docs/decisions.md` | Modified | Documented Architectural Decision #13 |
| `.planning/REQUIREMENTS.md` | Modified | Checked off Phase 10.0.1 and 10.0.2 requirements |
| `.planning/phases/10.0.2-health-probes-observability-shutdown/PLAN.md` | Modified | Revised plan incorporating risk reviews and feedback |
