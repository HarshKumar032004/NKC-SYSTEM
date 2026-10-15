# NKC IMS - Requirements (v4.0)

## Overview
**v4.0: Production Readiness & Operational Reliability**
This milestone transitions NKC IMS from feature-complete development to production-grade operational maturity. It focuses on enterprise security hardening, failure handling, deep observability, resilient background job processing, caching, containerization, and disaster recovery—while preserving all existing CASL multi-tenancy rules and passing the 100% green v3.0 E2E test suite.

---

## 1. Security & Exception Architecture
- [x] Implement and wire a global exception filter mapping Prisma error codes (`P2002` -> 409 Conflict, `P2025` -> 404 Not Found, `P2003` -> 400 Bad Request) and preventing raw database leaks in 500 responses.
- [x] Parameterize raw SQL in `PrismaService` (`SET LOCAL app.current_branch_id`) to eliminate `$executeRawUnsafe` string interpolation.
- [x] Expand Fastify CORS `allowedHeaders` to permit `Idempotency-Key` and branch context headers.
- [x] Disallow default fallback credentials (`changeme`, `nkc_user`) when `NODE_ENV === 'production'` in `env.schema.ts`.

## 2. Health Probes, Observability & Graceful Shutdown
- [x] Upgrade `/health` with dedicated liveness (`/health/live`) and readiness (`/health/ready`) endpoints actively probing PostgreSQL and Redis with 2-second timeouts.
- [x] Enable NestJS shutdown hooks (`app.enableShutdownHooks()`) to cleanly drain Fastify connections, the Prisma pool, and BullMQ workers on `SIGTERM`.
- [x] Add Fastify request correlation ID propagation (`x-request-id`) across all request logs and background worker context.

## 3. Background Jobs, Dead-Letter Queues & Caching
- [ ] Configure standard BullMQ default job options across all queues (`attempts: 3`, exponential backoff, dead-letter retention, completed job pruning).
- [ ] Ensure Redis connection parameters for BullMQ consistently enforce `maxRetriesPerRequest: null`.
- [ ] Fix notification delivery status mapping in `FeeRemindersProcessor` so failed dispatches are marked `FAILED` rather than `DELIVERED`.
- [ ] Implement Redis caching for `ReportsService.getDashboardKpis` (`GAP-001`) with a 15-minute TTL and automated cache invalidation hooks.

## 4. Container Hardening & Disaster Recovery Runbook
- [ ] Modernize backend and frontend Dockerfiles to Node 20 LTS and align exposed ports (3001 for API, 3000 for frontend).
- [ ] Remove dev-only `localhost` connect-src allowances from production Content Security Policy in `next.config.ts`.
- [ ] Implement operational database backup and restore scripts (`scripts/backup-db.sh`, `scripts/restore-db.sh`) with documented recovery runbook.
- [ ] Run full regression verification against the complete v3.0 Playwright E2E suite to prove zero regressions.
