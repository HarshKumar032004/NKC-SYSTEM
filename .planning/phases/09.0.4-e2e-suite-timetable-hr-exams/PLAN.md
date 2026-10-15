# Phase 9.0.4 Execution Plan: E2E Suite - Timetable, HR & Exams

This phase targets the final three core modules for v3.0 testing. It emphasizes backend validation rules (conflict detection, boundaries, and role guards) and ensures the UI properly surfaces these constraints to the user.

## Step 1: Timetable Conflict E2E Suite
1. **Create `apps/frontend/e2e/timetable.spec.ts`**:
   - **Authentication**: Utilize the `loginAsSuperAdmin` fixture.
   - **Setup**: Create a Teacher and a Room via the UI or API.
   - **Base Creation**: Create a valid timetable period for the teacher in the assigned room on a specific day/time.
   - **Conflict Generation**: Attempt to create a second timetable period for the exact same teacher at an overlapping time in a different room.
   - **Assertion**: Verify the backend responds with a 400/409 Conflict status and the UI successfully renders the conflict warning to the user, preventing creation.

## Step 2: HR & Payroll E2E Suite
1. **Create `apps/frontend/e2e/hr-payroll.spec.ts`**:
   - **Authentication**: Utilize the `loginAsSuperAdmin` fixture.
   - **Employee Creation**: Navigate to the HR module and create a new Staff/Teacher employee with a defined base salary.
   - **Payroll Generation**: Navigate to the Payroll generation tab, select the current month, and trigger bulk payroll generation.
   - **Verification**: Assert the network response succeeds and the table renders the newly generated payroll record for the employee.

## Step 3: Exams & Grading E2E Suite
1. **Create `apps/frontend/e2e/exams.spec.ts`**:
   - **Authentication**: Utilize the `loginAsSuperAdmin` fixture.
   - **Exam Setup**: Create a new Exam for the seeded Batch, defining `maxMarks` (e.g., 100).
   - **Boundary Violation**: Attempt to bulk-enter or single-enter student marks that exceed the maximum (e.g., 105/100).
   - **Assertion**: Verify the form validation or backend properly rejects the payload, preventing impossible grades from being saved.
