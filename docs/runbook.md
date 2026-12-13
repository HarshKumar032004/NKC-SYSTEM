> Last verified against codebase: 2026-12-13
> Update this file when: new environment variables are added, the local setup changes, or a new manual step is required.

# NKC IMS — Operations Runbook

---

## Prerequisites

| Tool | Version | Notes |
|---|---|---|
| Node.js | ≥ 20 | Use nvm or fnm for version management |
| pnpm | ≥ 9 | `npm i -g pnpm` |
| Docker + Docker Compose | Any modern | Required for Postgres, PgBouncer, Redis, MailHog |
| psql | Any | Required to run the materialized views SQL manually |

---

## Local Setup (Clean Clone)

```bash
# 1. Install all workspace dependencies
pnpm install

# 2. Start infrastructure (Postgres, PgBouncer, Redis, MailHog)
docker compose up -d

# 3. Create environment files (see env var tables below)
cp apps/backend/.env.example apps/backend/.env
# Edit apps/backend/.env with real values

cp apps/frontend/.env.example apps/frontend/.env.local
# Edit apps/frontend/.env.local with real values

# 4. Run Prisma migrations (direct URL bypasses PgBouncer)
pnpm --filter backend exec prisma migrate deploy

# 5. Create materialized views (MANUAL STEP — not in migrations)
psql "$DIRECT_URL" -f apps/backend/prisma/migrations/materialized_views.sql

# 6. Seed the database
pnpm --filter backend exec ts-node prisma/seed.ts

# 7. Start all apps in dev mode
pnpm dev
```

After startup:
- **Backend API:** `http://localhost:3001/api/v1`
- **Frontend:** `http://localhost:3000`
- **MailHog UI** (captures all outgoing email): `http://localhost:8025`

---

## Environment Variables

### Backend — `apps/backend/.env`

| Variable | Required | Default | Purpose |
|---|---|---|---|
| `NODE_ENV` | No | `development` | Environment mode |
| `PORT` | No | `3001` | HTTP listen port |
| `API_PREFIX` | No | `api/v1` | Global route prefix |
| `CORS_ORIGIN` | No | `http://localhost:3000` | Allowed CORS origins (comma-separated) |
| `DATABASE_URL` | **Yes** | — | Prisma runtime connection string → **PgBouncer port 6432 / Supabase 6543** as unprivileged `nkc_app` (`NOSUPERUSER NOBYPASSRLS`, no table ownership); append `?pgbouncer=true&connection_limit=15&pool_timeout=20` in production |
| `DIRECT_URL` | **Yes** | — | Direct Postgres URL → port 5432 as migration owner (`nkc_owner` / `postgres`) for DDL/migrations (bypasses PgBouncer) |
| `DATABASE_HOST/PORT/USER/PASSWORD/NAME` | No | defaults | Individual parts for health checks (uses `nkc_app` credentials) |
| `REDIS_HOST` | No | `localhost` | Redis hostname |
| `REDIS_PORT` | No | `6379` | Redis port |
| `REDIS_URL` | No | — | Full Redis URL — overrides host/port if set |
| `JWT_ACCESS_SECRET` | **Yes** | — | Signs access tokens — keep long and random |
| `JWT_REFRESH_SECRET` | **Yes** | — | Signs refresh tokens — **must match frontend value exactly** |
| `COOKIE_SECRET` | No | — | Configured but **currently unused** in code |
| `R2_ACCOUNT_ID` | No | — | Cloudflare account ID — defaults endpoint strictly to `https://${R2_ACCOUNT_ID}.r2.cloudflarestorage.com` when `R2_ENDPOINT` and `S3_ENDPOINT` are omitted |
| `R2_ENDPOINT` | No | — | Optional explicit Cloudflare R2 endpoint URL (`https://<accountId>.r2.cloudflarestorage.com`) |
| `R2_ACCESS_KEY_ID` | **Yes** (if using R2) | — | R2 access key |
| `R2_SECRET_ACCESS_KEY` | **Yes** (if using R2) | — | R2 secret key |
| `R2_BUCKET_NAME` | No | `nkc-ims-vault` | R2 bucket name |
| `S3_ENDPOINT` | No | — | Override endpoint (use for MinIO/custom S3 instead of R2); enables `forcePathStyle` for non-R2 endpoints |
| `S3_REGION` | No | `auto` | S3 region (use `auto` for R2) |
| `RESEND_API_KEY` | **Yes** (in `production`) | — | Resend API key for transactional email delivery (optional in dev/test; missing or `mock_` logs dev preview) |
| `MAIL_FROM` | No | `noreply@nkcims.com` | Verified sender address; also used as admin alert recipient |
| `SMTP_HOST` | No | — | Legacy SMTP server (optional; unused when Resend is active) |
| `SMTP_PORT` | No | `587` | Legacy SMTP port (optional) |
| `SMTP_USER` | No | — | Legacy SMTP username (optional) |
| `SMTP_PASS` | No | — | Legacy SMTP password (optional) |
| `WHATSAPP_PROVIDER` | No | `MOCK` | `MOCK` (synthetic `mock_` logs) or `CLOUD_API` (live Meta WhatsApp Cloud API Graph v21.0) |
| `WHATSAPP_ACCESS_TOKEN` | When `CLOUD_API` | — | Meta System User permanent WhatsApp access token |
| `WHATSAPP_PHONE_NUMBER_ID` | When `CLOUD_API` | — | Meta WhatsApp Business Phone Number ID |
| `WHATSAPP_WABA_ID` | When `CLOUD_API` | — | Meta WhatsApp Business Account ID (used for `UTILITY` template submission) |
| `WHATSAPP_APP_SECRET` | When `CLOUD_API` | — | Meta App Secret for `X-Hub-Signature-256` HMAC-SHA256 webhook verification |
| `WHATSAPP_VERIFY_TOKEN` | When `CLOUD_API` | — | Shared webhook challenge verification token (`GET /api/v1/whatsapp/webhook`) |

### Frontend — `apps/frontend/.env.local`

| Variable | Required | Purpose |
|---|---|---|
| `NEXT_PUBLIC_API_URL` | No | Public API base URL (leave unset on Vercel/local dev to proxy via `/api/v1` rewrites; or set `https://.../api/v1`) |
| `NEXT_PUBLIC_WS_URL` | No | Optional WebSocket backend origin (`https://...` or `wss://...`) used by `lib/socket.ts`; defaults to `NEXT_PUBLIC_API_URL` origin or `wss://<host>` on HTTPS |
| `BACKEND_URL` | **Yes** (for proxy) | Server-side API URL for Next.js `/api/v1/*` rewrites & SSR (e.g. `https://your-backend.onrender.com`) |
| `JWT_REFRESH_SECRET` | **Yes** | Must **exactly match** backend — used by Next.js Edge middleware to verify cookie |
| `NEXT_PUBLIC_SUPABASE_URL` | **Yes** (if using Supabase docs) | Supabase project URL |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | **Yes** (if using Supabase docs) | Supabase anon key |

---

## Common Commands

```bash
# Run all apps in dev mode (from repo root)
pnpm dev

# Run only backend
pnpm --filter backend dev

# Run only frontend
pnpm --filter frontend dev

# Run Prisma Studio (DB GUI)
pnpm --filter backend exec prisma studio

# Generate Prisma client after schema changes
pnpm --filter backend exec prisma generate

# Create a new migration after schema changes
pnpm --filter backend exec prisma migrate dev --name <migration_name>

# Apply migrations (CI / production)
pnpm --filter backend exec prisma migrate deploy

# Seed database
pnpm --filter backend exec ts-node prisma/seed.ts

# Bulk seed (for performance testing)
pnpm --filter backend exec ts-node prisma/bulk-seed.ts

# Build all packages
pnpm build

# Lint all packages
pnpm lint

# Type-check all packages
pnpm typecheck
```

---

## Database Setup Details

### Two Postgres URLs
Prisma is configured with **two** database URLs:
- `DATABASE_URL` → PgBouncer (port 6432, transaction mode) — used at **runtime** for all queries
- `DIRECT_URL` → Direct Postgres (port 5432) — used for **migrations only** (Prisma CLI bypasses PgBouncer for migrations because PgBouncer doesn't support `ALTER TABLE` in transaction mode)

### Materialized Views (Manual Step)
The materialized views for the Reports/Dashboard are NOT created by `prisma migrate`. After running migrations, you must manually apply:

```bash
psql "$DIRECT_URL" -f apps/backend/prisma/migrations/materialized_views.sql
```

The three views created: `mv_branch_financial_summary`, `mv_academic_funnel`, `mv_attendance_trends`.

> **Note:** The backend is tolerant of missing views. If the views don't exist, the dashboard KPI endpoint returns empty arrays for chart data (and logs a warning) while still showing real-time counts. You can add views later without downtime.

### Refresh Schedule
Views are refreshed `CONCURRENTLY` by an `@Cron(EVERY_HOUR)` job in `ReportsService`. Refreshing concurrently means reads aren't blocked. The cron checks existence first and skips gracefully if views are absent.

---

## Seeding

The seed script (`prisma/seed.ts`) creates:
- System roles: `SUPER_ADMIN`, `BRANCH_ADMIN`, `FACULTY`
- Default permissions and role-permission assignments
- Sample branches, users (including a SUPER_ADMIN), students, leads, fee structures, batches, exams, and timetable sessions

**Default SUPER_ADMIN credentials (from seed):**
- Email: `superadmin@nkc.edu.in`
- Password: `SuperAdmin@2026!`

> ⚠️ Change these immediately in any non-local environment.

---

## Docker Compose Services

| Service | Image | Ports | Purpose |
|---|---|---|---|
| `postgres` | `postgres:16-alpine` | 5432 | Primary database (direct) |
| `pgbouncer` | `bitnami/pgbouncer:1.23.1` | 6432 | Connection pooler (Prisma runtime) |
| `redis` | `redis:7-alpine` | 6379 | Cache, sessions, queues |
| `mailhog` | `mailhog/mailhog` | 1025 (SMTP), 8025 (web UI) | Email capture for dev |

---

## Common Failure Modes

| Symptom | Likely Cause | Fix |
|---|---|---|
| `Dashboard shows zeros / empty charts` | Materialized views not created | Run `materialized_views.sql` manually (see above) |
| `Prisma migration fails with "prepared statement" error` | PgBouncer in transaction mode doesn't support prepared statements | Ensure migrations use `DIRECT_URL`, not `DATABASE_URL` |
| `POST /auth/login` returns 401 even with correct password after several tries` | Redis login lockout active | `redis-cli DEL "login_attempts:<email>:<ip>"` |
| `POST /fees/.../pay` returns 400 "Another request is being processed"` | Stale idempotency Redis key stuck at `PROCESSING` (crashed mid-request) | `redis-cli DEL "idempotency:payment:<key>"` |
| `Exam rankings are stale after re-marking` | No-TTL Redis cache for rankings | `redis-cli DEL "exam_rankings:<branchId>:<examId>"` |
| `Student document download fails` | Backend reads `NEXT_PUBLIC_SUPABASE_URL` from env — may not be set in backend process | Add `NEXT_PUBLIC_SUPABASE_URL` to backend `.env` or fix the service to use a backend-scoped variable |
| `Fee reminder SMS jobs queued but not delivered` | `sms.provider.ts` is a stub — no SMS gateway configured | Configure actual SMS provider in `notifications/providers/sms.provider.ts` |
| `Data export job triggered but nothing happens` | `data-export` BullMQ queue has no consumer | Implement the processor or remove the queue entry |
| `Cannot connect to Postgres` | Docker not running or PgBouncer not healthy | `docker compose up -d && docker compose ps` |
| `Redis connection refused` | Redis container not started | `docker compose up -d redis` |
| `SMTP errors in logs` | No mail server configured | Use MailHog locally: `SMTP_HOST=localhost`, `SMTP_PORT=1025` |

---

## Disaster Recovery & Database Backups

The system includes automated backup and recovery scripts in `scripts/`:

### 1. Automated Backups (`scripts/backup-db.sh`)
- **Connection:** Bypasses PgBouncer transaction pooling to connect directly to PostgreSQL via `$DIRECT_URL` (port 5432).
- **Format:** Generates timestamped gzip-compressed SQL dumps: `./backups/nkc_ims_backup_YYYYMMDD_HHMMSS.sql.gz`.
- **Integrity Validation:** Every archive is immediately verified with `gzip -t` upon completion.
- **Retention:** Automatically purges backup archives older than `--retention-days` (default: 30 days).
- **Credential Safety:** Masks database passwords in all stdout/stderr logging.
- **PostgreSQL 16 Compatibility:** Uses host `pg_dump` if available or transparently runs containerized PostgreSQL 16 client tools via Docker.

```bash
# Manual backup execution
./scripts/backup-db.sh

# Custom output directory and retention
./scripts/backup-db.sh --output-dir /var/backups/nkc --retention-days 60

# Production Crontab (Daily backup at 02:00 AM UTC)
0 2 * * * cd /home/harsh/NKC\ SYSTEM && DIRECT_URL="$DIRECT_URL" ./scripts/backup-db.sh --output-dir /var/backups/nkc --retention-days 30 >> /var/log/nkc-backup.log 2>&1
```

### 2. Disaster Recovery & Database Restoration (`scripts/restore-db.sh`)
- **Safety Protocol:**
  - Never test restorations against development, production, or active test databases.
  - Test restores in an isolated database (e.g. `nkc_restore_test`).
  - Target database names containing `prod`, `production`, or `live` require explicit `--force`.
  - Prompts for interactive confirmation (`Type 'RESTORE'`) unless `--force` is passed.
- **Materialized Views:** Automatically pre-drops dependent materialized views before restoring tables to prevent dependency errors (`cannot drop table ... because other objects depend on it`), then re-creates and validates all materialized views (`mv_branch_financial_summary`, `mv_academic_funnel`, `mv_attendance_trends`).
- **Cache Synchronization:** Connects to the configured Redis instance and evicts all cached dashboard KPIs (`dashboard:kpis:*`) using non-blocking multi-page cursor iteration. If Redis is down, reports a clear warning that restoration succeeded while cache sync remains incomplete.

```bash
# Interactive restore
./scripts/restore-db.sh ./backups/nkc_ims_backup_20261015_175504.sql.gz

# Automated restore to dedicated target database
./scripts/restore-db.sh ./backups/nkc_ims_backup_20261015_175504.sql.gz --target-db nkc_restore_test --force
```

---

## Deployment & Containerization Notes

- **Docker Base Images:** Both `apps/backend/Dockerfile` and `apps/frontend/Dockerfile` use `node:20-alpine` (Node 20 LTS).
- **Container Port Matrix:**
  - Backend API: `3001` (`EXPOSE 3001`, matching default `PORT=3001`).
  - Frontend: `3000` (`EXPOSE 3000`, matching Next.js default).
  - PgBouncer: `6432` (transaction pooling for runtime queries).
  - PostgreSQL Direct: `5432` (migrations and `backup-db.sh` / `restore-db.sh`).
- **Non-Root Execution:** Containers run as unprivileged users (`USER node` in backend, `USER nextjs` in frontend).
- **Standalone Next.js Build:** Frontend uses `output: 'standalone'` in `next.config.ts` for minimal production container footprint.
- **Production CSP:** When `NODE_ENV=production`, `apps/frontend/next.config.ts` removes all development `http://localhost:*` and `ws://localhost:*` connect-src origins, allowing only `'self'`, `https://*`, and `wss://*`.
- **Production deployment checklist:**
  1. Set `NODE_ENV=production`
  2. Set `COOKIE_SECRET` and all required env vars (validated by `config/env.schema.ts`)
  3. Run `prisma migrate deploy` (using `DIRECT_URL`) before starting the backend
  4. Run `materialized_views.sql` on first deploy (and after a database reset)
  5. Rotate default seed credentials immediately
  6. Set `RESEND_API_KEY` and verified `MAIL_FROM` for Resend email delivery (legacy `SMTP_*` vars are optional)
  7. Schedule daily cron backups via `scripts/backup-db.sh`
