# Phase 8.0.4 Plan
**Title**: Domain Completion (Replacing Hardcoded Mocks)

## Overview
This final phase of Milestone v2.0 focuses on sweeping through the frontend application to replace all remaining hardcoded mocks across HR, Timetable, Exams, and Admissions with genuine React Query data fetching and mutations mapped directly to actual verified backend endpoints.

## Step 1: HR & Payroll Domain
1. **Target**: `apps/frontend/app/(dashboard)/hr/page.tsx`, `payroll/page.tsx`
2. **Action**:
   - Replace hardcoded staff arrays with `useQuery` fetching from `GET /hr/teachers`.
   - Wire the "Generate Payroll" action to `POST /hr/payroll/generate` sending just `{ month, year }`. Do NOT attempt to calculate payrolls on the frontend; the backend securely calculates this based on workload and base salary.
   - Wire staff creation to `POST /hr/teachers`. (Note: updating teachers is intentionally omitted as `PUT /hr/teachers/:id` does not exist in the contract).
3. **Verification**: Verify that creating a new staff member appears in the list and triggering payroll generation correctly invokes the backend service.

## Step 2: Timetable Domain
1. **Target**: `apps/frontend/app/(dashboard)/timetable/page.tsx`
2. **Action**:
   - Replace static timetable grid data with `GET /timetable`.
   - Implement `useMutation` pointing to `POST /timetable` (not `/timetable/sessions`) with payload `{ batchId, teacherId, roomId, dayOfWeek, startTime, endTime }`.
   - Implement mutation for `PUT /timetable/:id` and `DELETE /timetable/:id`.
   - Surface backend 400 Bad Request error messages via toasts to handle teacher/room double-booking conflicts.
3. **Verification**: Create a valid session and verify it reflects on the grid. Attempt a conflicting assignment and ensure the UI gracefully displays the backend error.

## Step 3: Exams & Marks Domain
1. **Target**: `apps/frontend/app/(dashboard)/exams/[examId]/marks-entry/page.tsx`
2. **Action**:
   - Replace hardcoded students in the marks entry table.
   - Build a bulk-update `useMutation` that posts to `POST /exams/:examId/marks` using the `BulkMarksDto` structure.
   - Lock the UI during submission (`isLoading` state) to prevent double-saving.
3. **Verification**: Enter marks for a batch of students, save, refresh the page, and verify the data persists correctly.

## Step 4: Admissions Funnel
1. **Target**: `apps/frontend/app/(dashboard)/admissions/page.tsx` and lead conversion modal.
2. **Action**:
   - Replace static lead pipelines with `useQuery` mapped to `GET /admissions/leads`.
   - Update the lead conversion mutation to use `POST /admissions/leads/:id/convert`.
   - **Correction**: The backend `ConvertLeadDto` only accepts `dob, gender, parentName, parentRelationship, parentEmail, parentPhone`. Do NOT attempt to send `feeStructureId` or create `FeeInstallment`s during conversion. Conversion purely yields a `Student` and `Guardian`.
3. **Verification**: Convert a lead and verify the student and guardian are created in the system.

## Step 5: Final Review
1. Ensure all `apiClient` calls trigger `queryClient.invalidateQueries` upon success to update the UI.
2. Apply Role-Based Guards on the UI (e.g., hiding "Generate Payroll" from non-SuperAdmins).
3. Run standard tests, typecheck, and linter.
