# Phase 9.0.1 Execution Plan: Test Infrastructure Audit & Discovery

This plan dictates the steps to securely audit the current infrastructure and design the v3.0 E2E coverage roadmap without executing mutating features.

## Step 1: E2E Infrastructure Audit
1. Inspect `apps/frontend/playwright.config.ts` and `apps/frontend/e2e/sanity.spec.ts`.
2. Verify the configuration for browser targets, baseURL mapping, viewport definitions, and test timeouts.
3. Establish what dependencies exist for running Playwright tests against a safe database (e.g., seeding mechanisms, test-specific `.env.test` limits, or dedicated staging URLs).

## Step 2: Guardian Relation Mutation Deep-Dive
1. Review `apps/backend/src/modules/students/students.service.ts` to fully understand the `delete-and-recreate` flaw identified in v2.0 (`BUG-006` warning).
2. Determine the exact Prisma schema for `Guardian` and `Student` relationships to formulate an `upsert`-based refactor strategy.
3. Identify how this refactor will impact existing testing or frontend payload definitions (if at all).

## Step 3: Domain Workflow Mapping for E2E
Map the exact end-to-end flows required for:
1. **Authentication & Context**: Logging in, MFA bypass/handling for test actors, and `SUPER_ADMIN` active branch selection.
2. **Admissions & Enrollment**: Creating a lead, converting the lead to a student via `POST /students`, handling fee structure attachment.
3. **Timetable & HR**: Navigating the timetable calendar, detecting conflict overlaps, testing role guards on Payroll Processing.
4. **Exams**: Bulk marks entry simulation and boundary testing (exceeding max marks).

## Step 4: Output Generation (`v3.0-TEST-PLAN.md` & ROADMAP Update)
1. Synthesize all findings from Steps 1-3 into a concrete test specification document: `v3.0-TEST-PLAN.md`.
2. Clearly define the test cases to be written, isolating any required mock utility fixtures (e.g., login helpers).
3. Outline the subsequent phases for this milestone (e.g., `9.0.2` for the Guardian fix, `9.0.3` for Auth/Core E2E, `9.0.4` for Domain E2E) and append them to `.planning/ROADMAP.md` and `PROJECT.md`.
