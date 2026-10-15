# Phase 10.0.2 Execution Plan: Deep Health Probes, Observability & Graceful Shutdown

This phase continues Milestone v4.0 ("Production Readiness & Operational Reliability"). It equips NKC IMS with container-grade dual health probes (`/health/live` and `/health/ready`), enables NestJS graceful shutdown hooks for zero-downtime terminations, and integrates request correlation ID propagation (`x-request-id`) across the entire request/response lifecycle.

---

## Step 1: Typed Health Probes & Dependency Indicators
1. **Extend Shared Types (`packages/shared-types/src/index.ts`)**:
   - Define and export interfaces for dependency checks and readiness responses:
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

2. **Refactor `HealthController` (`apps/backend/src/health/health.controller.ts`)**:
   - Inject `PrismaService` and `REDIS_CLIENT` (`Redis` from `ioredis`).
   - Implement `GET /health/live`:
     - Fast, non-blocking liveness check.
     - Confirms NestJS event loop is active and responsive.
     - Returns HTTP `200 OK` with `HealthCheckResponse` (service, version, uptime, timestamp).
   - Implement `GET /health/ready`:
     - Readiness check actively probing PostgreSQL and Redis with a strict 2-second timeout per check.
     - PostgreSQL check: Run `SELECT 1` via `PrismaService.$queryRaw` wrapped in a 2000ms timeout helper (`withTimeout`).
     - Redis check: Run `redis.ping()` returning `'PONG'` wrapped in a 2000ms timeout helper.
     - Measure roundtrip latency for each dependency.
     - If both dependencies are `up`: Return HTTP `200 OK` with `ReadinessCheckResponse`.
     - If either dependency fails or exceeds 2000ms: Set HTTP status to `503 Service Unavailable` using `@Res({ passthrough: true }) reply: FastifyReply` and return `ReadinessCheckResponse` with `status: 'error'` and diagnostic details.
   - Implement `GET /health`:
     - Retain backward compatibility for existing monitoring and curl commands (`curl http://localhost:3001/api/v1/health`).
     - Return HTTP `200 OK` with `HealthCheckResponse`.

3. **Update `HealthModule` (`apps/backend/src/health/health.module.ts`)**:
   - Ensure `PrismaModule` and `RedisModule` are accessible to `HealthController` for dependency injection.

---

## Step 2: Graceful Shutdown Hooks & Connection Draining
1. **Enable Shutdown Hooks in `apps/backend/src/main.ts`**:
   - Call `app.enableShutdownHooks();` prior to `await app.listen(...)`.
   - On `SIGTERM` / `SIGINT` (e.g. Docker container stop or Kubernetes pod eviction):
     - NestJS triggers `onApplicationShutdown` and `onModuleDestroy` lifecycle hooks across all providers.
     - Fastify stops accepting new HTTP connections and allows in-flight requests to complete.
     - `PrismaService.onModuleDestroy()` executes `await this.$disconnect()`, releasing Postgres connections cleanly.
     - BullMQ workers stop accepting new jobs and finish active tasks.
2. **Implement Graceful Teardown in `RedisModule` (`apps/backend/src/redis/redis.module.ts`)**:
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
   - This ensures Redis client connections drain pending commands before closing rather than abruptly dropping sockets.

---

## Step 3: Fastify Correlation ID Propagation (`x-request-id`) & Logging
1. **Configure Fastify Request ID Handling (`apps/backend/src/main.ts`)**:
   - Configure `FastifyAdapter`:
     ```ts
     const adapter = new FastifyAdapter({
       logger: true,
       trustProxy,
       requestIdHeader: 'x-request-id',
       genReqId: (req) => {
         const incoming = req.headers['x-request-id'];
         if (incoming && typeof incoming === 'string' && incoming.trim().length > 0) {
           return incoming.trim();
         }
         return crypto.randomUUID();
       },
     });
     ```
   - Add Fastify `onRequest` hook to route root `/health` probes (`/health`, `/health/live`, `/health/ready`) to the prefixed routes (`/${prefix}/health*`), ensuring both root Kubernetes probes and API-prefixed calls resolve cleanly without redirects:
     ```ts
     const fastifyInstance = app.getHttpAdapter().getInstance();
     fastifyInstance.addHook('onRequest', async (req: FastifyRequest) => {
       if (req.url === '/health' || req.url.startsWith('/health/')) {
         req.raw.url = `/${prefix}${req.url}`;
       }
     });
     ```
   - Add Fastify `onSend` hook to attach `x-request-id` to every outgoing HTTP response:
     ```ts
     fastifyInstance.addHook('onSend', (request: FastifyRequest, reply: FastifyReply, payload: any, done: () => void) => {
       reply.header('x-request-id', request.id);
       done();
     });
     ```
2. **Propagate Request ID into `TenantContext` (`apps/backend/src/common/tenant/`)**:
   - In `tenant.context.ts`, add `requestId?: string` to `TenantContext`.
   - In `tenant.interceptor.ts`, extract `requestId = (request.headers['x-request-id'] as string) || request.id` and pass it into `tenantAls.run(...)`.
3. **Include Correlation ID in `AllExceptionsFilter` (`apps/backend/src/common/filters/all-exceptions.filter.ts`)**:
   - Attach `requestId: (request.headers['x-request-id'] as string) || request.id` to the error response payload:
     ```ts
     const errorResponse = {
       statusCode: status,
       timestamp: new Date().toISOString(),
       path: request.url,
       requestId: (request.headers['x-request-id'] as string) || request.id,
       message: ...
     };
     ```
4. **Update `LoggingInterceptor` (`apps/backend/src/common/interceptors/logging.interceptor.ts`)**:
   - Include `[${request.id}]` in the log output:
     `this.logger.log(`[${request.id}] ${method} ${url} — ${ms}ms`);`
   - Register `LoggingInterceptor` in `main.ts`.

---

## Step 4: Verification & Regression Gate
1. **Endpoint Probes Verification**:
   - Verify `GET /api/v1/health/live` and `GET /health/live` return `200 OK` with status `ok` and uptime.
   - Verify `GET /api/v1/health/ready` and `GET /health/ready` return `200 OK` with:
     - `checks.database.status = "up"` (latency < 100ms)
     - `checks.redis.status = "up"` (latency < 100ms)
   - Verify `GET /api/v1/health` and `GET /health` return `200 OK`.
2. **Correlation ID Verification**:
   - Send `curl -i -H "x-request-id: trace-abc-123" http://localhost:3001/api/v1/health`.
   - Verify response header `x-request-id: trace-abc-123` is returned.
   - Send request triggering an error (e.g. `GET /api/v1/invalid-route`), verify JSON response body includes `"requestId": "trace-abc-123"`.
   - Send request without `x-request-id`, verify a valid UUID is returned in the header and error body.
3. **Graceful Shutdown & Resilience**:
   - Verify app builds cleanly (`pnpm --filter @nkc/backend build`).
   - Verify dev server reloads cleanly with `app.enableShutdownHooks()`.
4. **Playwright E2E Regression Suite**:
   - Run the complete 6-suite E2E test run against the running test DB:
     `KEEP_TEST_DB=true npx playwright test --workers=1 --project=chromium`
   - Assert all 6 suites pass 100% green (`exit code 0`).
