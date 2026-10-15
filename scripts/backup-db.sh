#!/usr/bin/env bash
# ==============================================================================
# NKC IMS — Automated Database Backup Script
# ==============================================================================
# Description:
#   Dumps the PostgreSQL database via direct connection (bypassing PgBouncer)
#   into a timestamped, gzip-compressed SQL archive. Validates archive integrity
#   and purges backups exceeding the retention window.
#
# Usage:
#   ./scripts/backup-db.sh [--output-dir <path>] [--retention-days <days>]
# ==============================================================================

set -euo pipefail

# Default configuration
BACKUP_DIR="${BACKUP_DIR:-./backups}"
RETENTION_DAYS="${RETENTION_DAYS:-30}"
TIMESTAMP="$(date +'%Y%m%d_%H%M%S')"

# Parse optional command-line overrides
while [[ $# -gt 0 ]]; do
  case "$1" in
    --output-dir)
      BACKUP_DIR="$2"
      shift 2
      ;;
    --retention-days)
      RETENTION_DAYS="$2"
      shift 2
      ;;
    *)
      echo "Unknown option: $1" >&2
      exit 1
      ;;
  esac
done

# Ensure backup directory exists
mkdir -p "${BACKUP_DIR}"

# ------------------------------------------------------------------------------
# 1. Connection Resolution & Credential Masking
# ------------------------------------------------------------------------------
# Source backend .env if variables are not already in environment
if [[ -z "${DIRECT_URL:-}" && -z "${DATABASE_URL:-}" && -f "apps/backend/.env" ]]; then
  # Safely load variables without overriding existing environment
  set -a
  # shellcheck disable=SC1091
  source <(grep -E '^(DIRECT_URL|DATABASE_URL|DATABASE_HOST|DATABASE_PORT|DATABASE_USER|DATABASE_PASSWORD|DATABASE_NAME)=' apps/backend/.env || true)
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

# Determine connection URL (prefer DIRECT_URL to bypass PgBouncer transaction pooling)
TARGET_URL="${DIRECT_URL:-${DATABASE_URL:-}}"
if [[ -n "${TARGET_URL}" ]]; then
  TARGET_URL="$(clean_libpq_url "${TARGET_URL}")"
fi

# Helper to mask credentials in URLs for safe logging
mask_connection_url() {
  local url="$1"
  if [[ -n "$url" ]]; then
    # Replace password between : and @ with ***
    echo "$url" | sed -E 's|(:[^/@:]+)@|:***@|g'
  else
    echo "(unspecified connection)"
  fi
}

echo "=== NKC IMS Database Backup ==="
echo "Timestamp:      ${TIMESTAMP}"
echo "Output Directory: ${BACKUP_DIR}"
echo "Target:         $(mask_connection_url "${TARGET_URL}")"

# ------------------------------------------------------------------------------
# 2. Tool Resolution (PostgreSQL 16 Compatibility)
# ------------------------------------------------------------------------------
# Check whether native pg_dump is available; fallback to dockerized PostgreSQL 16
PG_DUMP_CMD=""
if command -v pg_dump >/dev/null 2>&1; then
  PG_DUMP_CMD="pg_dump"
  echo "Using host pg_dump: $(pg_dump --version)"
elif command -v docker >/dev/null 2>&1; then
  PG_DUMP_CMD="docker run --rm --network host -i postgres:16-alpine pg_dump"
  echo "Using containerized pg_dump (PostgreSQL 16 via Docker)"
else
  echo "ERROR: Neither host pg_dump nor docker is available to execute database dump." >&2
  exit 1
fi

# ------------------------------------------------------------------------------
# 3. Execute Backup
# ------------------------------------------------------------------------------
BACKUP_FILE="${BACKUP_DIR}/nkc_ims_backup_${TIMESTAMP}.sql.gz"
echo "Starting database dump..."
START_TIME="$(date +%s)"

# Execute pg_dump, piping through gzip
if [[ -n "${TARGET_URL}" ]]; then
  ${PG_DUMP_CMD} "${TARGET_URL}" \
    --clean \
    --if-exists \
    --no-owner \
    --no-privileges \
    | gzip -9 > "${BACKUP_FILE}"
elif [[ -n "${DATABASE_HOST:-}" ]]; then
  # Fallback to discrete connection variables
  export PGPASSWORD="${DATABASE_PASSWORD:-}"
  ${PG_DUMP_CMD} \
    -h "${DATABASE_HOST}" \
    -p "${DATABASE_PORT:-5432}" \
    -U "${DATABASE_USER:-postgres}" \
    -d "${DATABASE_NAME:-nkc_ims}" \
    --clean \
    --if-exists \
    --no-owner \
    --no-privileges \
    | gzip -9 > "${BACKUP_FILE}"
else
  echo "ERROR: No valid database connection configuration found (DIRECT_URL or DATABASE_HOST)." >&2
  exit 1
fi

END_TIME="$(date +%s)"
DURATION=$((END_TIME - START_TIME))

# ------------------------------------------------------------------------------
# 4. Integrity Validation & Pruning
# ------------------------------------------------------------------------------
if [[ ! -s "${BACKUP_FILE}" ]]; then
  echo "ERROR: Backup file ${BACKUP_FILE} was created but is empty." >&2
  rm -f "${BACKUP_FILE}"
  exit 1
fi

echo "Verifying archive integrity with gzip -t..."
if ! gzip -t "${BACKUP_FILE}"; then
  echo "ERROR: Integrity check failed! ${BACKUP_FILE} is corrupt." >&2
  rm -f "${BACKUP_FILE}"
  exit 1
fi

FILE_SIZE="$(du -h "${BACKUP_FILE}" | cut -f1)"
echo "Backup completed successfully in ${DURATION}s."
echo "Archive: ${BACKUP_FILE} (${FILE_SIZE})"

# Prune archives older than retention window
echo "Pruning backups older than ${RETENTION_DAYS} days in ${BACKUP_DIR}..."
PRUNED_COUNT=0
while IFS= read -r old_backup; do
  if [[ -n "${old_backup}" ]]; then
    rm -f "${old_backup}"
    PRUNED_COUNT=$((PRUNED_COUNT + 1))
  fi
done < <(find "${BACKUP_DIR}" -name "nkc_ims_backup_*.sql.gz" -type f -mtime "+${RETENTION_DAYS}")

echo "Pruned ${PRUNED_COUNT} old backup archive(s)."
echo "=== Backup Complete ==="
