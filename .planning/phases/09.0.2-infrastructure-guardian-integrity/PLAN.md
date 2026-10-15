# Phase 9.0.2 Execution Plan: Infrastructure & Guardian Integrity

This phase builds the foundational test infrastructure necessary for the rest of v3.0, and resolves the final known data-integrity warning from v2.0.

## Step 1: E2E Test Infrastructure Isolation
1. **Environment Config**: Create `apps/frontend/.env.test` containing a test database URL (e.g., pointing to `nkc_test`).
2. **Global Setup**: Create `apps/frontend/e2e/global.setup.ts`.
   - Programmatically run Prisma migrations against the test database.
   - Seed the database with a test branch, a default SUPER_ADMIN user, and necessary reference data.
3. **Global Teardown**: Create `apps/frontend/e2e/global.teardown.ts` to wipe the test database cleanly after suites finish.
4. **Playwright Config**: Update `playwright.config.ts` to consume `.env.test` and wire up the `globalSetup` and `globalTeardown` scripts.

## Step 2: MFA/TOTP Authentication Fixture
1. **Dependencies**: Install `otplib` as a `devDependency` in `apps/frontend`.
2. **Auth Fixture**: Create `apps/frontend/e2e/utils/auth.ts`.
   - Write a helper `loginAsSuperAdmin(page)` that navigates the standard login flow.
   - Use `otplib` with the known TOTP secret (seeded during `global.setup.ts`) to generate a valid 6-digit token and programmatically fill the MFA form.
   - Assert successful redirection to the dashboard and the presence of HttpOnly cookies.

## Step 3: Backend Guardian Relation Refactor
1. **DTO Update**: Update `UpdateGuardianDto` in `apps/backend/src/modules/students/dto/create-student.dto.ts` (or wherever defined) to accept an optional `id` field.
2. **Service Refactor**: Open `apps/backend/src/modules/students/students.service.ts`.
   - Locate the `deleteMany: {}` wipe-and-replace logic inside the `update` method.
   - Refactor it to a safe differential update:
     - Detect guardians to **create** (incoming without an `id`).
     - Detect guardians to **update** (incoming with an `id` that exists).
     - Detect guardians to **delete** (existing in DB, but omitted from the incoming payload).
   - Use Prisma's nested `create`, `update`, and `delete` operations.

## Step 4: Frontend Payload Compatibility
1. **Verify UI Form**: Ensure the frontend student modification form (if it exists) maps the `id` property of existing guardians into the submission payload so the backend correctly identifies them for updates instead of creation.
