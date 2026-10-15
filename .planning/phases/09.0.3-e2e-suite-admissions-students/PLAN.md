# Phase 9.0.3 Execution Plan: E2E Suite - Admissions & Students

This phase focuses on writing comprehensive Playwright end-to-end tests for the core student acquisition and management flow. These tests will utilize the real database isolation and authentic TOTP fixtures established in Phase 9.0.2.

## Step 1: Seeding Dependencies
1. **Update `global.setup.ts`**: To successfully convert a lead to a student or create a student directly, the database requires at least one active `Batch` and optionally a `FeeStructure`.
   - Programmatically seed a default Course and Batch into `nkc_test` before tests run, so the student creation forms can select them.

## Step 2: Admissions Funnel Suite
1. **Create `apps/frontend/e2e/admissions-funnel.spec.ts`**:
   - **Authentication**: Utilize the `loginAsSuperAdmin` fixture before all tests.
   - **Lead Creation**: Navigate to the Leads dashboard, fill the Lead form, and submit.
   - **Lead Verification**: Assert the new Lead appears in the data table with status `NEW`.
   - **Lead Conversion**: Click the convert/enroll button on the Lead, which navigates to the Student creation form.
   - **Student Enrollment**: Complete the pre-filled student form (assigning the seeded Batch), submit, and assert success.
   - **State Verification**: Navigate back to the Leads dashboard and assert the original Lead is now marked as `CONVERTED`.

## Step 3: Student & Guardian Lifecycle Suite
1. **Create `apps/frontend/e2e/student-lifecycle.spec.ts`**:
   - **Authentication**: Utilize the `loginAsSuperAdmin` fixture.
   - **Creation**: Navigate to `/students/new`, manually fill out a student and one primary guardian, assign the seeded batch, and submit.
   - **Modification**: Navigate to the student's edit page. Change the student's `bloodGroup` or `address`.
   - **Guardian Array Sync**: 
     - Add a second guardian.
     - Modify the name of the first guardian.
     - Save changes and assert the network payload maps the `id` of the first guardian successfully (building upon our 9.0.2 regression).
   - **Verification**: Reload the page or query the backend to assert both the student changes and the exact guardian array are persisted accurately.
