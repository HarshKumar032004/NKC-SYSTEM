# Phase 10.0.1 Execution Summary: Security & Exception Architecture Hardening

## Overview
Phase 10.0.1 initiates Milestone v4.0 ("Production Readiness & Operational Reliability"). It eliminates SQL injection surfaces in tenant session variables, enforces transaction-scoped RLS configuration, implements a centralized exception filter mapping Prisma error codes, expands CORS headers for idempotency, and enforces strict production secrets validation.

---

## Changes Implemented

### 1. Parameterized Transaction-Scoped Database Context (`PrismaService`)
- **File**: `apps/backend/src/prisma/prisma.service.ts`
- **Modifications**:
  - Replaced `$executeRawUnsafe` with parameterized PostgreSQL `SELECT set_config(...)` using Prisma's `$queryRaw` template literal.
  - `$queryRaw` is used (rather than `$executeRaw`) because `SELECT set_config(...)` is a SELECT query returning a scalar string value.
  - Specified `is_local = true` to scope GUC configuration strictly to the active transaction, preventing cross-connection parameter leakage when pooling through PgBouncer.
  - Added transaction lifecycle coordination:
    - For standalone queries: wrapped `set_config` and `query(args)` in `prismaInstance.$transaction([...configs, query(args)])`.
    - For interactive transactions: coordinated `requestTransaction` on `__internalParams.transaction` once per transaction ID to preserve atomic rollbacks.
  - Preserved ALS (`tenantAls`) context scoping and CASL branch isolation.

### 2. Global Exception Filter & Prisma Error Code Mapping
- **File**: `apps/backend/src/common/filters/all-exceptions.filter.ts`
- **Modifications**:
  - Added typed handling for `Prisma.PrismaClientKnownRequestError`:
    - `P2002` (Unique constraint): Maps to HTTP `409 Conflict` with clear field messaging (`"A record with this [field] already exists."`).
    - `P2025` (Record not found): Maps to HTTP `404 Not Found` (`"Record not found."`).
    - `P2003` (Foreign key violation): Maps to HTTP `400 Bad Request` (`"Referenced entity does not exist or is in use."`).
    - `P2034` (Transaction serialization/deadlock): Maps to HTTP `409 Conflict` (`"Transaction conflict occurred. Please retry your request."`).
    - Default Prisma error: Maps to HTTP `400 Bad Request`.
  - Added typed handling for `Prisma.PrismaClientValidationError` -> HTTP `400 Bad Request` (`"Invalid data provided for database operation."`).
  - Production error sanitization: For unknown 500 errors in `NODE_ENV === 'production'`, returns `"An internal server error occurred."` without leaking raw SQL, query parameters, or stack traces to clients. Logs full details to NestJS Logger.

### 3. Global Filter & CORS Headers Registration
- **File**: `apps/backend/src/main.ts`
- **Modifications**:
  - Registered `AllExceptionsFilter` globally: `app.useGlobalFilters(new AllExceptionsFilter());`.
  - Expanded CORS configuration:
    - `allowedHeaders`: `['Content-Type', 'Authorization', 'Idempotency-Key', 'x-branch-id', 'x-request-id']`.
    - `exposedHeaders`: `['x-request-id']`.

### 4. Strict Production Secrets Validation
- **File**: `apps/backend/src/config/env.schema.ts`
- **Modifications**:
  - Added Joi conditional validations for `NODE_ENV === 'production'`:
    - `DATABASE_PASSWORD`: Rejects default `'changeme'`.
    - `JWT_ACCESS_SECRET`: Enforces minimum length of 32 characters.
    - `JWT_REFRESH_SECRET`: Enforces minimum length of 32 characters.
  - Maintained default development/test convenience values when `NODE_ENV !== 'production'`.

---

## Verification & Test Results

### 1. Exception Filter Unit Assertions
- Verified with custom test harness simulating all error states:
  - `P2002` -> `409 Conflict` ✅
  - `P2025` -> `404 Not Found` ✅
  - `P2003` -> `400 Bad Request` ✅
  - `P2034` -> `409 Conflict` ✅
  - `ValidationError` -> `400 Bad Request` ✅
  - `Error` in production -> `500 Internal server error` (sanitized) ✅

### 2. TypeScript & Build Checks
- Backend build: `pnpm --filter backend build` exited with code `0`.

### 3. Full v3.0 Playwright Regression Gate
- Command: `KEEP_TEST_DB=true npx playwright test --workers=1 --project=chromium`
- Result: **6 passed (53.5s)** — Exit code `0`
  1. `admissions-funnel.spec.ts` (Lead to student conversion) -> **PASSED**
  2. `exam-boundaries.spec.ts` (Marks boundary validation) -> **PASSED**
  3. `hr-payroll.spec.ts` (Teacher past join date & payroll generation) -> **PASSED**
  4. `sanity.spec.ts` (App title & health) -> **PASSED**
  5. `student-lifecycle.spec.ts` (Guardian ID preservation & modification) -> **PASSED**
  6. `timetable-conflict.spec.ts` (Session overlap rejection with 409 Conflict) -> **PASSED**
