# Phase 10.0.4 Execution Plan: Container Hardening, Disaster Recovery & Regression Safety (Finalized)

This is the final phase of Milestone v4.0 ("Production Readiness & Operational Reliability"). It modernizes container configurations to Node 20 LTS, aligns container port exposures, hardens frontend Content Security Policy (CSP) for production environments, introduces robust database backup and disaster recovery runbooks with automated scripts (`scripts/backup-db.sh`, `scripts/restore-db.sh`), and runs full regression testing across all unit test suites, build outputs, and the verified v3.0 Playwright E2E suite to guarantee zero regressions.

---

## Safety & Operational Guardrails

1. **Database Restore Isolation:**
   - **NEVER** test restoration against development, production, or the active test/E2E database (`nkc_test`, `nkc_ims`).
   - Create and verify against a dedicated, isolated test database (`nkc_restore_test`).
   - Require explicit confirmation (`read -p`) or the `--force` flag before dropping/overwriting any database.
   - Refuse unsafe target database names (e.g., protected strings matching `prod`, `production`, `nkc_ims_prod`).
   - **Never print database credentials** (passwords, tokens) to stdout, stderr, or logs. All connection strings must mask credentials (`postgresql://user:***@host:port/dbname`).

2. **Connection Resolution & PostgreSQL 16 Compatibility:**
   - Read from `$DIRECT_URL` (direct database port, bypassing PgBouncer transaction pooling), falling back to repository environment variables (`DATABASE_HOST`, `DATABASE_PORT`, `DATABASE_USER`, `POSTGRES_PASSWORD`, `DATABASE_NAME`).
   - Do NOT blindly rewrite ports or URLs.
   - Support both native `pg_dump`/`psql` client tools and containerized `docker run --rm --network host postgres:16-alpine` execution to guarantee exact PostgreSQL 16 compatibility across any host environment.

3. **Restore Consistency & Cache Synchronization:**
   - Verify materialized views after restore (`mv_branch_financial_summary`, `mv_academic_funnel`, `mv_attendance_trends`). Ensure safe refresh or application without colliding with existing database objects.
   - Invalidate Redis dashboard KPI caches (`dashboard:kpis:*`) using safe, non-blocking cursor scanning (`redis.scan` with `COUNT 100` until `cursor === '0'`) connected to the repository's configured Redis instance.
   - If Redis is unreachable or cache invalidation encounters an error, report clearly: *"Database restoration succeeded, but cache synchronization remains incomplete."*

4. **Docker & CSP Production Hardening:**
   - Upgrade `apps/backend/Dockerfile` and `apps/frontend/Dockerfile` to `node:20-alpine`.
   - Maintain Next.js `output: 'standalone'` and non-root users (`USER node` for backend, `USER nextjs` for frontend).
   - Align exposed backend port to `EXPOSE 3001` (matching `PORT=3001`).
   - In `apps/frontend/next.config.ts`, build a dynamic CSP: in production (`NODE_ENV === 'production'`), omit dev-only `http://localhost:*`, `ws://localhost:*`, `http://127.0.0.1:*`, and `ws://127.0.0.1:*` while preserving `'self'`, `https://*`, and `wss://*`. Retain localhost/127.0.0.1 origins for local dev and Playwright tests.

---

## Execution Steps

### Step 1: Dockerfile Modernization & Port Realignment
1. In `apps/backend/Dockerfile`:
   - Upgrade `FROM node:20-alpine AS builder` and `FROM node:20-alpine AS production`.
   - Update `EXPOSE 4000` to `EXPOSE 3001`.
   - Retain `USER node` and pnpm workspace copying.
2. In `apps/frontend/Dockerfile`:
   - Upgrade `FROM node:20-alpine AS deps`, `builder`, and `runner`.
   - Retain `output: 'standalone'`, `USER nextjs`, and `EXPOSE 3000`.

### Step 2: Content Security Policy (CSP) Refinement
1. In `apps/frontend/next.config.ts`:
   - Dynamically compute `connect-src`:
     - If `process.env.NODE_ENV === 'production'`: `connect-src 'self' https://* wss://*;`
     - Else: `connect-src 'self' http://localhost:* ws://localhost:* http://127.0.0.1:* ws://127.0.0.1:* https://* wss://*;`
   - Preserve all existing CSP directives (`default-src 'self'`, `img-src 'self' data: blob: https://*`, `font-src 'self' data:`, `style-src 'self' 'unsafe-inline'`, `frame-ancestors 'none'`).

### Step 3: Disaster Recovery Suite (`backup-db.sh` & `restore-db.sh`)
1. Create `scripts/backup-db.sh`:
   - Mask credentials in logging.
   - Read `$DIRECT_URL` or PG env vars.
   - Check tool availability (`pg_dump` or `docker run --rm ... postgres:16-alpine pg_dump`).
   - Run `pg_dump --clean --if-exists --no-owner --no-privileges`.
   - Compress with `gzip` to `${BACKUP_DIR}/nkc_ims_${TIMESTAMP}.sql.gz`.
   - Test archive integrity using `gzip -t`.
   - Prune archives older than `$RETENTION_DAYS` (default 30 days).
   - Set executable permissions (`chmod +x`).
2. Create `scripts/restore-db.sh`:
   - Mask credentials in logging.
   - Require input backup file; test file with `gzip -t`.
   - Enforce safety confirmation or require `--force`.
   - Block forbidden/dangerous database targets.
   - Execute restore via `psql`.
   - Refresh or safely ensure materialized views.
   - Execute cursor-based Redis cache invalidation for `dashboard:kpis:*` via `ioredis` node runner. If cache invalidation fails, log clear warning while reporting restore success.
   - Set executable permissions (`chmod +x`).

### Step 4: Runbook & Architectural Decisions Documentation
1. Update `docs/runbook.md`:
   - Add disaster recovery procedures, backup cron guide, and restore steps.
   - Document Node 20 LTS and port alignments (3001 backend, 3000 frontend).
   - Document CSP environment behavior.
   - Update verification date to `2026-10-15`.
2. Add Architectural Decision #15 in `docs/decisions.md`:
   - "Why Node 20 LTS Containers, Hardened Production CSP, and Direct-Port Disaster Recovery Scripts".
3. Check off completed items in `.planning/REQUIREMENTS.md`.

### Step 5: Verification & Safety Gates
1. Verify backup script: run `scripts/backup-db.sh` against active test instance. Validate `.sql.gz` and run `gzip -t`.
2. Verify restore script:
   - Create isolated test database `nkc_restore_test`.
   - Run `scripts/restore-db.sh` with `--target-db nkc_restore_test --force`.
   - Verify table counts and data integrity in `nkc_restore_test`.
   - Drop `nkc_restore_test` after test passes.
3. Build verification:
   - `pnpm --filter @nkc/backend build` (NestJS build).
   - `pnpm --filter @nkc/frontend build` (Next.js standalone build).
4. Unit tests:
   - `pnpm test` in `apps/backend` (17/17 passing).
5. Regression suite:
   - `KEEP_TEST_DB=true npx playwright test --workers=1 --project=chromium` (all 6 specs passing).
