# Phase 10.0.1 Execution Plan: Security & Exception Architecture Hardening

This phase initiates Milestone v4.0 ("Production Readiness & Operational Reliability"). It hardens backend error handling against data leaks, eliminates SQL injection vulnerability in RLS context execution, unblocks CORS for critical headers like `Idempotency-Key`, and enforces strict secrets validation in production.

---

## Step 1: Global Exception Filter & Prisma Error Mapping
1. **Refactor `AllExceptionsFilter` (`apps/backend/src/common/filters/all-exceptions.filter.ts`)**:
   - Import `Prisma` from `@prisma/client`.
   - Implement typed handling for `Prisma.PrismaClientKnownRequestError`:
     - `P2002` (Unique constraint violation) -> Return HTTP `409 Conflict` with a user-friendly field message (e.g., "A record with this [field] already exists.").
     - `P2025` (Record to update/delete not found) -> Return HTTP `404 Not Found` with message "Record not found.".
     - `P2003` (Foreign key constraint violation) -> Return HTTP `400 Bad Request` with message "Referenced entity does not exist or is in use.".
     - `P2034` (Transaction deadlock/serialization) -> Return HTTP `409 Conflict` with message "Transaction conflict occurred. Please retry.".
   - Implement typed handling for `Prisma.PrismaClientValidationError`:
     - Return HTTP `400 Bad Request` with message "Invalid data provided for database operation.".
   - Sanitize unhandled internal server errors (`500`):
     - When `NODE_ENV === 'production'`, do NOT leak raw error messages or SQL queries to the client; respond with "An internal server error occurred.".
     - Log full stack traces and error details securely via NestJS `Logger`.
2. **Wire Filter Globally in `main.ts` (`apps/backend/src/main.ts`)**:
   - Register the filter via `app.useGlobalFilters(new AllExceptionsFilter());`.

---

## Step 2: Parameterize Raw Database Context in `PrismaService`
1. **Locate Unsafe SQL in `PrismaService` (`apps/backend/src/prisma/prisma.service.ts`)**:
   - Lines ~33-39 currently use `$executeRawUnsafe` with string interpolation:
     `SET LOCAL app.current_branch_id = '${context.branchId}'`
2. **Refactor to Parameterized SQL**:
   - Replace `$executeRawUnsafe` with parameterized PostgreSQL `set_config` function using Prisma's `$queryRaw` template literal:
     ```ts
     if (context?.branchId) {
       await prismaInstance.$queryRaw`SELECT set_config('app.current_branch_id', ${context.branchId}, true)`;
     }
     if (context?.bypassRls) {
       await prismaInstance.$queryRaw`SELECT set_config('app.bypass_rls', 'true', true)`;
     }
     ```
   - Prisma's `$queryRaw` is used instead of `$executeRaw` because `SELECT set_config(...)` is a SELECT query returning a scalar value.
   - `set_config(..., true)` runs within the active transaction scope (`is_local = true`), preserving RLS context across queries without cross-connection leakage or SQL injection vulnerability.
   - Ensure existing RLS behavior, AsyncLocalStorage (`tenantAls`) context, and CASL branch isolation remain unchanged.

---

## Step 3: Fastify CORS Allowed Headers Expansion
1. **Update CORS Configuration (`apps/backend/src/main.ts`)**:
   - Non-Negotiable Rule #5 mandates `Idempotency-Key` headers for payment operations, but Fastify CORS only whitelists `['Content-Type', 'Authorization']`.
   - Expand `allowedHeaders`:
     ```ts
     allowedHeaders: [
       'Content-Type',
       'Authorization',
       'Idempotency-Key',
       'x-branch-id',
       'x-request-id'
     ],
     exposedHeaders: ['x-request-id']
     ```

---

## Step 4: Strict Production Secrets Validation in `env.schema.ts`
1. **Update `apps/backend/src/config/env.schema.ts`**:
   - Add conditional validation for `NODE_ENV === 'production'`:
     - `DATABASE_PASSWORD`: Disallow default `'changeme'`; require explicit password in production.
     - `JWT_ACCESS_SECRET` & `JWT_REFRESH_SECRET`: Enforce minimum length of 32 characters in production to prevent weak HMAC keys.
   - Maintain developer and test defaults when `NODE_ENV !== 'production'` so local environments and Playwright suites run without breaking changes.

---

## Step 5: Verification & Regression Gate
1. **Unit / Integration Verification**:
   - Verify that triggering a unique constraint error (e.g. creating duplicate record) returns clean `409 Conflict` instead of unhandled `500`.
   - Verify that invalid IDs return clean `404` or `400` without SQL error leaks.
2. **Playwright E2E Regression Suite**:
   - Run the complete 6-suite E2E test run:
     `KEEP_TEST_DB=true npx playwright test --workers=1 --project=chromium`
   - Assert all 6 suites pass 100% green (`exit code 0`).
