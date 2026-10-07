# NKC IMS - Roadmap

## Archived Milestones
- [v1.0 (Phase 7.2 Backend Modernization)](./milestones/v1.0-ROADMAP.md)

---

## Phase 8.0: Frontend Completeness & E2E Verification

**Status**: Active

### 8.0.1: Deep Brownfield E2E Audit & Foundation
**Goal**: Perform a comprehensive, codebase-grounded audit of all existing frontend pages, backend implementations, and data flows. Do not assume any feature is complete just because it exists. Produce a concrete dependency/data-flow map and findings list first.

**Tasks**:
- **Data Flow Tracing**: For every major domain (Admissions, Students, Classes/Sections, Teachers, Subjects, Exams/Results, Attendance, Fees, Timetable, HR, Inventory, ID Cards, Notices, Reports, etc.), trace the complete data flow: `Frontend UI → React Query/API client → Controller → DTO validation → Service → Prisma/database → relationships → API response → frontend cache/state → dependent frontend modules.`
- **Cross-Module Verification**: Explicitly map and verify cross-module relationships and side-effects (e.g., Classroom creation → DB → assignments → timetable → attendance).
- **Frontend Page Classification**: Classify every frontend route/page as:
  - Complete + correctly connected
  - Partial
  - Mock/static
  - Broken API integration
  - Missing
  - Incorrect data flow
  - Incorrect authorization (CASL/branch isolation)
  - Duplicate/orphaned
  - Performance issue
- **Backend Regression Check**: Audit against completed v1.0 security/modernization work to ensure no architectural backsliding.
- **Output**: Generate `v2.0-AUDIT-FINDINGS.md` and a data-flow map.
- **Rules**: Do not implement fixes during this phase unless required for the audit infrastructure itself.
- **Playwright setup**: Configure Playwright E2E framework for future test stages.

### 8.0.2 - 8.0.x: Implementation & Polish
*TBD (To Be Defined). The exact structure, prioritization, and grouping of subsequent execution phases will be planned immediately following the completion of Phase 8.0.1, based strictly on the concrete findings and data-flow map produced.*
