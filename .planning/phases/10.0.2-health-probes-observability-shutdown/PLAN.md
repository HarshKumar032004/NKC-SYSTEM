# Phase 10.0.2 Execution Plan: Deep Health Probes, Observability & Graceful Shutdown (Revised)

This phase implements Milestone v4.0 ("Production Readiness & Operational Reliability"). It equips NKC IMS with container-grade dual health probes (`/health/live` and `/health/ready`), enables NestJS graceful shutdown hooks for zero-downtime container terminations, and integrates request correlation ID propagation (`x-request-id`) across the entire request/response lifecycle.

---

## Step 1: Health Probe Routing & Dependency Indicators
1. **Extend Shared Types (`packages/shared-types/src/index.ts`)**:
   - Export typed interfaces:
     ```ts
     export interface DependencyCheckResult {
       status: 'up' | 'down';
       latencyMs?: number;
       error?: string;
     }

     export interface ReadinessCheckResponse {
       status: HealthStatus;
       timestamp: string;
       service: string;
       checks: {
         database: DependencyCheckResult;
         redis: DependencyCheckResult;
       };
     }
     ```
   - Retain `HealthCheckResponse` and `HealthStatus` for backward compatibility.

2. **Clean NestJS Dual-Path Route Configuration**:
   - Rather than mutating `req.raw.url` in Fastify hooks (which can introduce subtle Fastify lifecycle and routing bugs), configure `HealthController` with dual prefix routes natively:
     ```ts
     @Controller(['health', 'api/v1/health'])
     export class HealthController { ... }
     ```
   - In `apps/backend/src/main.ts`, exclude these route paths from the global prefix:
     ```ts
     app.setGlobalPrefix(prefix, {
       exclude: [
         'health',
         'health/live',
         'health/ready',
         'api/v1/health',
         'api/v1/health/live',
         'api/v1/health/ready',
       ],
     });
     ```
   - This cleanly registers both root orchestrator paths (`/health`, `/health/live`, `/health/ready`) and API-prefixed paths (`/api/v1/health`, `/api/v1/health/live`, `/api/v1/health/ready`) without route conflicts or low-level URL mutations.

3. **Refactor `HealthController` (`apps/backend/src/health/health.controller.ts`)**:
   - Inject `PrismaService` and `REDIS_CLIENT` (`Redis` from `ioredis`).
   - Implement `GET live`:
     - Fast, non-blocking liveness check.
     - Confirms process is running and the NestJS event loop is responsive.
     - Returns HTTP `200 OK` with `HealthCheckResponse`.
   - Implement `GET ready`:
     - Probes PostgreSQL and Redis with a strict 2-second timeout per dependency.
     - Uses `withTimeout` helper:
       - Attaches a `.catch(() => {})` handler to the underlying promise to prevent unhandled promise rejections if the underlying database or Redis operation settles after the 2-second timeout.
       - Clears timers promptly on completion.
       - Documents that a Node.js timeout does not cancel the underlying query or socket in PostgreSQL/Redis; it simply stops waiting for the result.
     - PostgreSQL check: Run `SELECT 1` via `this.prisma.$queryRaw`.
     - Redis check: Run `this.redis.ping()`, expecting `'PONG'`.
     - If both dependencies are `up`: Return HTTP `200 OK` with `ReadinessCheckResponse`.
     - If either dependency fails or times out: Set HTTP status to `503 Service Unavailable` using `@Res({ passthrough: true }) reply: FastifyReply` and return `ReadinessCheckResponse` with `status: 'error'` and diagnostic error messages.
   - Implement `GET /`:
     - Retains exact backward compatibility for existing monitoring and curl commands (`curl http://localhost:3001/api/v1/health`).
     - Returns HTTP `200 OK` with `HealthCheckResponse`.

4. **Update `HealthModule` (`apps/backend/src/health/health.module.ts`)**:
   - Ensure `PrismaModule` and `RedisModule` are accessible for dependency injection.

---

## Step 2: Request ID Trust & Canonical Correlation
1. **Validate and Sanitize Incoming `x-request-id` (`apps/backend/src/main.ts`)**:
   - Untrusted client headers must be strictly validated before acceptance.
   - Enforce pattern `/^[a-zA-Z0-9\-_.:]{1,128}$/`. If absent, invalid, or exceeding 128 characters, fall back to `crypto.randomUUID()`.
   - FastifyAdapter configuration:
     ```ts
     const REQUEST_ID_REGEX = /^[a-zA-Z0-9\-_.:]{1,128}$/;

     const adapter = new FastifyAdapter({
       logger: {
         level: process.env.NODE_ENV === 'production' ? 'info' : 'debug',
         serializers: {
           req(req) {
             return {
               id: req.id,
               method: req.method,
               url: req.url,
               remoteAddress: req.ip,
             };
           },
           res(res) {
             return {
               statusCode: res.statusCode,
             };
           },
         },
       },
       trustProxy,
       requestIdHeader: 'x-request-id',
       genReqId: (req) => {
         const incoming = req.headers['x-request-id'];
         if (typeof incoming === 'string' && REQUEST_ID_REGEX.test(incoming.trim())) {
           return incoming.trim();
         }
         return crypto.randomUUID();
       },
     });
     ```
   - Notice: Custom serializers log only `id`, `method`, `url`, `ip`, and `statusCode`. No headers, tokens, passwords, or request bodies are logged.
2. **Canonical Correlation Across the System**:
   - Use `request.id` as the single canonical correlation ID across all layers:
     - **Response Header**: Fastify `onSend` hook sets `reply.header('x-request-id', request.id)`.
     - **Tenant Context**: `tenantAls.run({ ..., requestId: request.id })`.
     - **Exception Filter**: In `AllExceptionsFilter`, set `requestId: request.id` on all error payloads.
     - **Logging**: Fastify's structured logger automatically associates logs by `reqId: request.id`. No duplicate interceptor logging.

---

## Step 3: Graceful Shutdown & Connection Draining
1. **Enable Shutdown Hooks in `apps/backend/src/main.ts`**:
   - Call `app.enableShutdownHooks();` prior to `await app.listen(...)`.
2. **Module Shutdown Order & Redis Connection Handling (`apps/backend/src/redis/redis.module.ts`)**:
   - BullMQ workers manage their own Redis connection pool initialized in `BullModule.forRootAsync`.
   - `RedisModule` provides the shared `REDIS_CLIENT` for application services.
   - Implement `OnApplicationShutdown` in `RedisModule`:
     ```ts
     export class RedisModule implements OnApplicationShutdown {
       constructor(@Inject(REDIS_CLIENT) private readonly redis: Redis) {}

       async onApplicationShutdown(signal?: string): Promise<void> {
         try {
           if (this.redis.status === 'ready' || this.redis.status === 'connecting') {
             await this.redis.quit();
           }
         } catch {
           this.redis.disconnect();
         }
       }
     }
     ```
   - Sequence on `SIGTERM` / `SIGINT`:
     1. Fastify stops accepting new connections; in-flight requests drain.
     2. BullMQ `WorkerHost` handles `onApplicationShutdown` and pauses/drains active background jobs.
     3. `PrismaService` executes `await this.$disconnect()`.
     4. `RedisModule` executes `await this.redis.quit()`.

---

## Step 4: Verification & Regression Gate
1. **Health Probes Verification**:
   - Test both root and prefixed paths:
     - `GET /health` and `GET /api/v1/health` -> 200 OK
     - `GET /health/live` and `GET /api/v1/health/live` -> 200 OK
     - `GET /health/ready` and `GET /api/v1/health/ready` -> 200 OK (`checks.database.status = "up"`, `checks.redis.status = "up"`)
   - Simulate degraded readiness probe -> 503 Service Unavailable with `"down"` status.
2. **Request ID Validation & Tracing**:
   - Send valid custom `x-request-id`: Verify response header and error payload use this exact ID.
   - Send invalid / excessively long `x-request-id`: Verify backend rejects untrusted string and returns a freshly generated UUID.
   - Send request without `x-request-id`: Verify auto-generated UUID in response header and error payload.
3. **Build & Graceful Shutdown**:
   - Build backend with `pnpm --filter @nkc/backend build`.
   - Confirm clean compilation without lint or type errors.
4. **Full Playwright Regression Suite**:
   - Run complete v3.0 Playwright E2E suite against existing test database:
     `KEEP_TEST_DB=true npx playwright test --workers=1 --project=chromium`
   - Assert all 6 suites pass 100% green (`exit code 0`).
