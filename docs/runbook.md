> Last verified against codebase: 2026-09-13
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
| `DATABASE_URL` | **Yes** | — | Prisma connection string → **PgBouncer port 6432** |
| `DIRECT_URL` | **Yes** | — | Direct Postgres URL → port 5432 (for migrations, bypasses PgBouncer) |
| `DATABASE_HOST/PORT/USER/PASSWORD/NAME` | No | defaults | Individual parts for health checks |
| `REDIS_HOST` | No | `localhost` | Redis hostname |
| `REDIS_PORT` | No | `6379` | Redis port |
| `REDIS_URL` | No | — | Full Redis URL — overrides host/port if set |
| `JWT_ACCESS_SECRET` | **Yes** | — | Signs access tokens — keep long and random |
| `JWT_REFRESH_SECRET` | **Yes** | — | Signs refresh tokens — **must match frontend value exactly** |
| `COOKIE_SECRET` | No | — | Configured but **currently unused** in code |
| `R2_ACCOUNT_ID` | No | — | Cloudflare account ID — used to build endpoint if `S3_ENDPOINT` not set |
| `R2_ACCESS_KEY_ID` | **Yes** (if using R2) | — | R2 access key |
| `R2_SECRET_ACCESS_KEY` | **Yes** (if using R2) | — | R2 secret key |
| `R2_BUCKET_NAME` | No | `nkc-ims-vault` | R2 bucket name |
| `S3_ENDPOINT` | No | — | Override endpoint (use for Supabase/MinIO instead of R2); also enables `forcePathStyle` |
| `S3_REGION` | No | `auto` | S3 region (use `auto` for R2) |
| `SMTP_HOST` | **Yes** | — | SMTP server (use `localhost` + MailHog port 1025 for local dev) |
| `SMTP_PORT` | No | `587` | SMTP port |
| `SMTP_USER` | No | — | SMTP username (not required for MailHog) |
| `SMTP_PASS` | No | — | SMTP password |
| `MAIL_FROM` | No | `noreply@nkcims.com` | From address; also used as admin alert recipient |

### Frontend — `apps/frontend/.env.local`

| Variable | Required | Purpose |
|---|---|---|
| `NEXT_PUBLIC_API_URL` | **Yes** | Public API base URL, e.g. `http://localhost:3001/api/v1` |
| `BACKEND_URL` | No | Server-side API URL for SSR (usually same as above) |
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

## Deployment Notes

- No CI/CD configuration was found in the repository at the time of this writing.
- Separate Dockerfiles exist for frontend (`apps/frontend/Dockerfile`) and backend (`apps/backend/Dockerfile`).
- Production deployment should:
  1. Set `NODE_ENV=production`
  2. Set `COOKIE_SECRET` and all required env vars (even unused ones are validated by `config/env.schema.ts`)
  3. Run `prisma migrate deploy` (not `migrate dev`) before starting the backend
  4. Run `materialized_views.sql` on first deploy (and after a database reset)
  5. Rotate default seed credentials immediately
  6. Point `SMTP_HOST/PORT/USER/PASS` to a real mail provider (Mailgun, SendGrid, etc.)
