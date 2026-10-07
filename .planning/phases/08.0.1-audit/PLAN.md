# Phase 8.0.1 Plan
**Title**: Deep Brownfield E2E Audit & Foundation

## Overview
This phase executes a rigorous, code-grounded audit of all existing frontend pages, backend implementations, and data flows, ensuring no assumptions are made about feature completeness. It also sets up the foundational E2E testing framework (Playwright).

## Step 1: E2E Framework Configuration
1. **Initialize Playwright**: Install and configure `@playwright/test` within `apps/frontend`.
2. **Setup Config**: Write a robust `playwright.config.ts` configured for desktop and mobile viewports, mapping to standard NEXT_PUBLIC environment variables.
3. **Verify Execution**: Add a basic sanity check test (`sanity.spec.ts`) to ensure the runner works.

## Step 2: Backend Architecture & Data-Flow Tracing
1. **Model Relationships**: Deeply analyze `schema.prisma`, `controllers`, `DTOs`, and `services` to extract the true underlying entity relationships (e.g., Classroom -> Assignments -> Timetable).
2. **Authorization Enforcement**: Audit the CASL integration (`casl-ability.factory.ts`) and branch isolation logic to ensure frontend UI elements have matching backend constraints.
3. **Regressions Check**: Explicitly verify that the backend modernization from v1.0 (MFA, Fastify proxy, integer currency, soft deletes) is not subverted anywhere.

## Step 3: Frontend Route Classification Audit
1. **Iterate All Routes**: Traverse all `page.tsx` components under `apps/frontend/app/`.
2. **Classify**: Map every page into one of the designated categories:
   - Complete + correctly connected
   - Partial / Mock / Static
   - Broken API integration
   - Missing / Incorrect data flow
   - Duplicate / Orphaned
   - Security/Branch Isolation mismatch
3. **Trace React Query**: Verify that hooks (`useQuery`, `useMutation`) correctly bridge the UI to the documented backend APIs.

## Step 4: Findings Artifact Generation
1. **Compile Findings**: Generate a highly detailed `v2.0-AUDIT-FINDINGS.md` artifact.
2. **Data-Flow Maps**: Output concrete dependency and data-flow mappings based strictly on the current repository state.
3. **Do Not Implement Features**: No product features will be fixed in this phase unless required for the audit to succeed (e.g., critical build blockers or Playwright setup).
