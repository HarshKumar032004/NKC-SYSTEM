# NKC IMS - Roadmap

## Archived Milestones
- [v1.0 (Phase 7.2 Backend Modernization)](./milestones/v1.0-ROADMAP.md)
- [v2.0 (Phase 8.0 Frontend Completeness & E2E Verification)](./milestones/v2.0-ROADMAP.md)
- [v3.0 (Phase 9.0 Production Stability & E2E Reliability)](./milestones/v3.0-ROADMAP.md)

## Phase 10.0: Production Readiness & Operational Reliability

**Status**: Active

### 10.0.1: Security & Exception Architecture Hardening
**Goal**: Wire a structured global exception filter mapping Prisma error codes to clean HTTP responses, sanitize unhandled errors, parameterize raw database context statements in `PrismaService`, and expand CORS allowed headers for `Idempotency-Key`.

### 10.0.2: Deep Health Probes, Observability & Graceful Shutdown
**Goal**: Implement dual `/health/live` and `/health/ready` endpoints with live PostgreSQL and Redis pings, enable NestJS shutdown hooks for zero-downtime container termination, and integrate request correlation IDs (`x-request-id`).

### 10.0.3: Queue Resiliency, Dead-Letter Strategy & Caching
**Goal**: Equip all BullMQ queues with default retry backoffs, failed job retention, and clean Redis connection parameters (`maxRetriesPerRequest: null`). Correct notification status tracking and introduce a 15-minute Redis cache for `ReportsService.getDashboardKpis` (`GAP-001`).

### 10.0.4: Container Hardening, Disaster Recovery & Regression Safety
**Goal**: Upgrade Dockerfiles to Node 20 LTS, fix container port mapping, refine production CSP headers, create automated backup/restore scripts (`scripts/backup-db.sh`), and execute the full verified v3.0 Playwright E2E suite to prove zero regressions.
