# Cross-AI Peer Review: Phase 8.0.4
**Date**: 2026-10-07
**Target**: `08.0.4-domain-completion/PLAN.md`

## Reviewer: Gemini Pro (Architecture & React)
**Concerns:**
- **React Query Cache Invalidation**: The plan correctly calls for `useMutation` across several domains (Exams bulk update, HR updates, Timetable assignments). Ensure that upon successful mutation, the relevant `queryClient.invalidateQueries` calls are executed so the UI reflects the changes instantly without requiring a page reload.
- **Admissions Fee Structure Payload**: In Step 4, the plan mentions updating the conversion payload to select `FeeStructure` options. You must verify if the existing `AdmissionsService.convertLeadToStudent` endpoint actually accepts this payload structure. If it doesn't, you may need to either update the backend controller or split the frontend process into two steps (convert, then assign fee structure).

**Verdict**: Approved with notes.

## Reviewer: Claude 3.5 Sonnet (Security & UI/UX)
**Concerns:**
- **Role-Based UI Guards**: While the backend CASL guards are strong, the frontend plan does not explicitly mention conditionally rendering UI elements based on roles. For example, Payroll Generation and Staff Creation in Step 1 should only be visible/clickable by `HR_ADMIN` or `SUPER_ADMIN`. Normal staff should not see the "Generate Payroll" button.
- **Timetable Conflict Rendering**: Step 2 mentions catching a 400 Bad Request for scheduling conflicts. To provide a good UX, the error toast should parse the backend error message to tell the user *what* exactly conflicted (e.g., "Room 101 is already booked" vs "Teacher John is busy").

**Verdict**: Approved.

## Reviewer: Qwen Code (Performance & State)
**Concerns:**
- **Exams Bulk Update**: Step 3 involves bulk-updating marks. If the batch size is large, the payload might be substantial. Ensure the "Save Marks" button strictly locks into a `isLoading` state to prevent double-submissions, and consider optimistic UI updates if the network is slow.

**Verdict**: Approved.

## Synthesis & Action Items for Plan Refinement
1. **Cache Invalidation**: Explicitly add `queryClient.invalidateQueries({ queryKey: [...] })` to all `onSuccess` callbacks for mutations.
2. **Role Guards**: Add UI-level role checks (e.g., `user?.role === 'SUPER_ADMIN'`) for sensitive actions like Payroll Generation.
3. **Payload Verification**: Check the backend `Admissions` controller to see what fields `convertLeadToStudent` actually accepts before building the frontend payload.
