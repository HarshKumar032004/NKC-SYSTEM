# NKC IMS - Roadmap

## Archived Milestones
- [v1.0 (Phase 7.2 Backend Modernization)](./milestones/v1.0-ROADMAP.md)

---

## Phase 8.0: Frontend Completeness & E2E Verification

**Status**: Active

### 8.0.1: Brownfield Audit & Foundation
- Conduct module-by-module audit of all frontend pages to map missing states, stubs, and broken APIs.
- Configure Playwright E2E framework.
- Resolve critical existing stubs (e.g., STUB-001 MFA UI).

### 8.0.2: Core Domain Completeness (Admissions, Students, Fees, Attendance)
- Connect all CRUD workflows to real APIs.
- Implement robust pagination, filtering, and search.
- Clean up loading, empty, and error states using standardized components.
- Ensure branch isolation and CASL permissions are strictly enforced on the UI.

### 8.0.3: Secondary Domain Completeness (Exams, HR, Timetable, Operations)
- Wire up remaining domains: Exams, Timetable, Inventory, ID Cards, HR/Payroll.
- Remove all hardcoded mock data and replace with React Query hooks.
- Standardize forms and validation schemas.

### 8.0.4: E2E Verification & Polish
- Complete responsive and mobile UX audits across the application.
- Execute full Playwright E2E verification across all user roles (Student, Teacher, Admin, Super Admin).
- Fix remaining production-impacting bugs found during E2E testing.
