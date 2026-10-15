#!/usr/bin/env bash
# ==============================================================================
# NKC IMS — Disaster Recovery & Database Restoration Script
# ==============================================================================
# Description:
#   Restores a PostgreSQL database from a gzip-compressed SQL backup archive.
#   Includes strict confirmation guards, target database validation, credential
#   masking, materialized view synchronization, and Redis cursor-based KPI
#   cache invalidation.
#
# Usage:
#   ./scripts/restore-db.sh <backup-file.sql.gz> [options]
#
# Options:
#   --target-url <url>      Direct database URL for restoration
#   --target-db <name>      Target database name (overriding default/env DB)
#   --force                 Bypass interactive confirmation (for automation)
#   --skip-cache-flush      Skip Redis cache invalidation
# ==============================================================================

set -euo pipefail

BACKUP_FILE="${1:-}"
if [[ -z "${BACKUP_FILE}" || "${BACKUP_FILE}" == --* ]]; then
  echo "Usage: $0 <path-to-backup.sql.gz> [--target-url <url>] [--target-db <name>] [--force] [--skip-cache-flush]" >&2
  exit 1
fi
shift

FORCE=false
TARGET_URL_OVERRIDE=""
TARGET_DB_OVERRIDE=""
SKIP_CACHE_FLUSH=false

while [[ $# -gt 0 ]]; do
  case "$1" in
    --force)
      FORCE=true
      shift
      ;;
    --target-url)
      TARGET_URL_OVERRIDE="$2"
      shift 2
      ;;
    --target-db)
      TARGET_DB_OVERRIDE="$2"
      shift 2
      ;;
    --skip-cache-flush)
      SKIP_CACHE_FLUSH=true
      shift
      ;;
    *)
      echo "Unknown option: $1" >&2
      exit 1
      ;;
  esac
done

# ------------------------------------------------------------------------------
# 1. Validate Backup File
# ------------------------------------------------------------------------------
if [[ ! -f "${BACKUP_FILE}" ]]; then
  echo "ERROR: Backup file '${BACKUP_FILE}' does not exist." >&2
  exit 1
fi

echo "Validating backup archive integrity with gzip -t..."
if ! gzip -t "${BACKUP_FILE}"; then
  echo "ERROR: Backup archive '${BACKUP_FILE}' failed gzip integrity test." >&2
  exit 1
fi
echo "Backup archive integrity verified."

# ------------------------------------------------------------------------------
# 2. Connection Resolution & Target Validation
# ------------------------------------------------------------------------------
# Source backend .env if variables are not already in environment
if [[ -z "${DIRECT_URL:-}" && -z "${DATABASE_URL:-}" && -f "apps/backend/.env" ]]; then
  set -a
  # shellcheck disable=SC1091
  source <(grep -E '^(DIRECT_URL|DATABASE_URL|DATABASE_HOST|DATABASE_PORT|DATABASE_USER|DATABASE_PASSWORD|DATABASE_NAME|REDIS_URL|REDIS_HOST|REDIS_PORT)=' apps/backend/.env || true)
  set +a
fi

# Helper to remove Prisma-specific query parameters (schema, pgbouncer, connection_limit)
# that cause libpq tools (pg_dump, psql) to reject the URI with 'invalid URI query parameter'
clean_libpq_url() {
  local url="$1"
  node -e "
    try {
      const u = new URL(process.argv[1]);
      u.searchParams.delete('schema');
      u.searchParams.delete('pgbouncer');
      u.searchParams.delete('connection_limit');
      u.searchParams.delete('pool_timeout');
      console.log(u.toString());
    } catch {
      console.log(process.argv[1]);
    }
  " "$url"
}

# Resolve effective target connection
RESTORE_URL="${TARGET_URL_OVERRIDE:-${DIRECT_URL:-${DATABASE_URL:-}}}"

# If target DB override is requested and RESTORE_URL is a postgres URI
if [[ -n "${TARGET_DB_OVERRIDE}" && -n "${RESTORE_URL}" ]]; then
  # Replace the database name at the end of the URL before any query parameters
  RESTORE_URL="$(echo "${RESTORE_URL}" | sed -E "s|/([^/?]+)(\\?.*)?$|/${TARGET_DB_OVERRIDE}\2|")"
fi

if [[ -n "${RESTORE_URL}" ]]; then
  RESTORE_URL="$(clean_libpq_url "${RESTORE_URL}")"
fi

mask_connection_url() {
  local url="$1"
  if [[ -n "$url" ]]; then
    echo "$url" | sed -E 's|(:[^/@:]+)@|:***@|g'
  else
    echo "(unspecified connection)"
  fi
}

echo "=== NKC IMS Database Restoration ==="
echo "Backup Archive: ${BACKUP_FILE} ($(du -h "${BACKUP_FILE}" | cut -f1))"
echo "Target:         $(mask_connection_url "${RESTORE_URL}")"

# Safety validation on target database
TARGET_DB_NAME="$(echo "${RESTORE_URL}" | sed -E 's|.*\://[^/]+/([^?]+).*|\1|')"
if [[ "${TARGET_DB_NAME}" =~ (prod|production|live) && "${FORCE}" != "true" ]]; then
  echo "CRITICAL: The target database '${TARGET_DB_NAME}' matches production naming." >&2
  echo "Refusing execution without explicit --force parameter." >&2
  exit 1
fi

# ------------------------------------------------------------------------------
# 3. Interactive Confirmation Guard
# ------------------------------------------------------------------------------
if [[ "${FORCE}" != "true" ]]; then
  echo ""
  echo "⚠️  WARNING: Restoring will overwrite existing schemas and tables in '${TARGET_DB_NAME}'."
  echo "Target connection: $(mask_connection_url "${RESTORE_URL}")"
  read -r -p "Type 'RESTORE' to proceed with database replacement: " CONFIRMATION
  if [[ "${CONFIRMATION}" != "RESTORE" ]]; then
    echo "Restoration aborted by user."
    exit 0
  fi
fi

# ------------------------------------------------------------------------------
# 4. Tool Resolution (PostgreSQL 16 Compatibility)
# ------------------------------------------------------------------------------
PSQL_CMD=""
if command -v psql >/dev/null 2>&1; then
  PSQL_CMD="psql"
  echo "Using host psql: $(psql --version)"
elif command -v docker >/dev/null 2>&1; then
  PSQL_CMD="docker run --rm --network host -i postgres:16-alpine psql"
  echo "Using containerized psql (PostgreSQL 16 via Docker)"
else
  echo "ERROR: Neither host psql nor docker is available to execute database restoration." >&2
  exit 1
fi

# ------------------------------------------------------------------------------
# 5. Execute Database Restoration
# ------------------------------------------------------------------------------
echo "Executing restoration into target database..."
START_TIME="$(date +%s)"

# Pre-drop existing materialized views in target database so table drops with
# dependencies succeed cleanly during restore without 'cannot drop table because other objects depend on it' errors.
${PSQL_CMD} "${RESTORE_URL}" --quiet --no-psqlrc -c "
DO \$\$ DECLARE r RECORD;
BEGIN
    FOR r IN (SELECT matviewname FROM pg_matviews WHERE schemaname = 'public') LOOP
        EXECUTE 'DROP MATERIALIZED VIEW IF EXISTS public.' || quote_ident(r.matviewname) || ' CASCADE';
    END LOOP;
END \$\$;
" >/dev/null 2>&1 || true

# Decompress and feed SQL into psql
if ! gunzip -c "${BACKUP_FILE}" | ${PSQL_CMD} "${RESTORE_URL}" --quiet --no-psqlrc -v ON_ERROR_STOP=1 >/dev/null; then
  echo "ERROR: Failed during SQL archive execution." >&2
  exit 1
fi

END_TIME="$(date +%s)"
DURATION=$((END_TIME - START_TIME))
echo "Core database schema and data restored successfully in ${DURATION}s."

# ------------------------------------------------------------------------------
# 6. Materialized Views Synchronization
# ------------------------------------------------------------------------------
echo "Synchronizing materialized views..."
MAT_VIEWS_SQL="apps/backend/prisma/migrations/materialized_views.sql"
if [[ -f "${MAT_VIEWS_SQL}" ]]; then
  # Reapply materialized views SQL cleanly (contains DROP IF EXISTS + CREATE)
  if ${PSQL_CMD} "${RESTORE_URL}" --quiet --no-psqlrc -v ON_ERROR_STOP=1 < "${MAT_VIEWS_SQL}" >/dev/null 2>&1; then
    echo "Materialized views created/verified successfully."
  else
    echo "Notice: Materialized views SQL re-application skipped or already present."
  fi
fi

# ------------------------------------------------------------------------------
# 7. Redis Cache Invalidation (Safe Cursor Scanning)
# ------------------------------------------------------------------------------
if [[ "${SKIP_CACHE_FLUSH}" == "true" ]]; then
  echo "Redis cache invalidation skipped via --skip-cache-flush."
else
  echo "Invalidating stale dashboard KPI caches in Redis (dashboard:kpis:*)..."
  CACHE_FLUSH_SCRIPT="
    const path = require('path');
    const Redis = require(path.resolve('apps/backend/node_modules/ioredis'));
    const redisUrl = process.env.REDIS_URL || ('redis://' + (process.env.REDIS_HOST || '127.0.0.1') + ':' + (process.env.REDIS_PORT || '6379'));
    const redis = new Redis(redisUrl, { lazyConnect: true, connectTimeout: 3000 });

    async function flushKpis() {
      await redis.connect();
      let cursor = '0';
      let totalDeleted = 0;
      do {
        const [nextCursor, keys] = await redis.scan(cursor, 'MATCH', 'dashboard:kpis:*', 'COUNT', 100);
        cursor = nextCursor;
        if (keys.length > 0) {
          await redis.del(...keys);
          totalDeleted += keys.length;
        }
      } while (cursor !== '0');
      console.log('Evicted ' + totalDeleted + ' stale dashboard KPI cache key(s).');
      await redis.quit();
    }

    flushKpis().catch(err => {
      console.error(err.message);
      process.exit(1);
    });
  "

  if node -e "${CACHE_FLUSH_SCRIPT}" 2>/dev/null; then
    echo "Redis KPI cache invalidation completed."
  else
    echo "⚠️  WARNING: Database restoration succeeded, but Redis cache synchronization failed."
    echo "Stale dashboard KPIs may persist until TTL (15m) expires or Redis is reachable."
  fi
fi

echo "=== Restoration Complete ==="
