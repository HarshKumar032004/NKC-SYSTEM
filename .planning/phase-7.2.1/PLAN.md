# Phase 7.2.1 Execution Plan: Critical DB & Data Integrity

## Context & Objectives
This phase addresses two tier-1 technical debt items from the backend modernization blueprint:
1. **ExamResult Data Integrity**: Fixing the unique constraint that historically overwrote a student's previous exam results if they took the same subject in a different exam.
2. **Cursor Pagination Contract**: Aligning the backend cursor pagination response (`{ data, meta }`) with the frontend React Query consumer using `useInfiniteQuery`.

A recent repository verification confirmed that the core fixes exist locally as uncommitted changes, but frontend integration and automated testing are still missing. The existing uncommitted changes will serve as our working baseline.

## Execution Steps

### Step 1: Validate Existing Prisma Migration
- **Task**: Inspect the existing migration `20260929203900_fix_examresult_unique` before proceeding.
- **Action**:
  - Confirm the migration correctly creates the intended uniqueness constraint/index: `(examId, studentId, subjectId)`.
  - Add logic to verify that applying the migration will not silently fail due to existing conflicting data.

### Step 2: Implement Exam Data-Integrity Tests (Database-Backed)
- **Task**: Programmatically prove that the ExamResult data overwrite vulnerability is resolved using the actual database wherever possible (not just mocking Prisma).
- **Files**: `apps/backend/src/modules/exams/exams.service.spec.ts` (new)
- **Action**: 
  - Ensure the test covers the following conditions:
    - Same student + same subject + Exam A creates one result.
    - Same student + same subject + Exam B creates a separate result.
    - Updating Exam A updates Exam A's existing result rather than creating another result.
    - Exam A's result is never overwritten by Exam B.
    - Verify the resulting database records and count directly in the DB.

### Step 3: Complete Frontend Pagination Integration (`useInfiniteQuery`)
- **Task**: Fully wire up the `{ data, meta }` cursor pagination response in the React UI using React Query's `useInfiniteQuery`.
- **Files**: `apps/frontend/app/(dashboard)/students/page.tsx` (and related components)
- **Action**:
  - Implement the initial request without a cursor.
  - Correctly extract `meta.nextCursor` and implement `getNextPageParam`.
  - Pass subsequent requests using the cursor.
  - Flatten all returned pages for rendering.
  - Ensure correct `hasNextPage`/`hasMore` behavior, loading/fetching-next-page states, end-of-list behavior, and error handling.
  - Prevent duplicate records/pages.
  - Preserve ALL existing student filters, search, sorting, branch/context parameters, and other query parameters when fetching subsequent cursor pages.
  - Ensure the React Query query key includes every filter/search parameter that affects the student result set, so changing filters automatically creates a fresh pagination chain and never reuses a cursor from a previous filter state.
  - Verify refresh/filter changes/reset behavior manually or programmatically.

### Step 4: Add Frontend Pagination Tests
- **Task**: Add appropriate automated tests for the pagination behavior.
- **Action**: Use the project's existing frontend testing conventions (e.g. Playwright or Jest/RTL) to test the `useInfiniteQuery` behavior and filter integrations.

### Step 5: Verification & Quality Assurance
- **Task**: Ensure the entire phase is production-ready.
- **Action**:
  - Run TypeScript typecheck, build, and linter across the repository.
  - Ensure the existing working Phase 7.2 backend changes are kept intact and not rewritten unnecessarily.
  - Conduct production-oriented verification of both backend and frontend behavior.

### Step 6: Atomic Commit
- **Task**: Finalize the phase.
- **Action**: Only after the entire phase passes verification, create a single atomic commit containing the fully integrated and tested Phase 7.2.1 work.
