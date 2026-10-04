# NKC IMS — FRONTEND STABILIZATION REPORT & INVENTORY (PHASE 6)

## 1. Scope Audited
- `apps/frontend/app/(dashboard)/*`
- All authenticated routes and module integrations were thoroughly inspected for Phase 6 readiness.

## 2. Complete Frontend Route Inventory (Phase 6 Matrix)

| Module | Route | Status | Known Backend Dependency | Misleading / Fake UI / Technical Debt | Action Required |
|---|---|---|---|---|---|
| **Admissions** | `/admissions` | Complete | Lead status transitions enforced | None | Verify Playwright layout |
| **Attendance** | `/attendance` | Complete | Rollup & Records logic | None | Verify Playwright layout |
| **Batches** | `/batches` | Complete | Auto-creation of standard batches | None | Verify Playwright layout |
| **Branches** | `/branches` | Complete | `SUPER_ADMIN` isolation | None | Verify Playwright layout |
| **Exams** | `/exams` | **Misleading** | Result ranking caching is permanently broken | **Radar chart uses hardcoded mock data.** Marks entry overwrites cross-exam subjects globally. | Remove mock Radar chart. Add warning about marks overwrite until backend fixes ranking cache and unique constraints. |
| **Fees** | `/fees` | Complete | Idempotent transaction logging | Receipts rely on backend PDF generation. | Verify payment edge cases don't claim success falsely. |
| **HR & Payroll** | `/hr` | Complete | Workload calculation based on attendance | None | Verify Playwright layout |
| **Maintenance** | `/maintenance` | Complete | None | None | Verify Playwright layout |
| **Operations** | `/operations/inventory` | **Incomplete UX** | None | Issue material modal uses manual text input for Student ID UUIDs instead of a search. | Implement actual student search/autocomplete for material issuance. |
| **Reports** | `/reports` | **Blocked** | `data-export` BullMQ processor missing | Export buttons are intentionally disabled with toast notifications. | Leave export disabled until backend implements BullMQ jobs. |
| **Rooms** | `/rooms` | Complete | Hard delete / soft archive logic | None | Verify Playwright layout |
| **Settings** | `/settings/notifications` | **Fake / Mock** | Requires notification templating API | The entire Notification template screen is built with static `useState` data. Save actions only trigger a success toast. | Implement backend APIs or explicitly label the page as a placeholder/disabled. |
| **Staff** | `/staff` | Complete | `User` management and role fetching | None | Verify Playwright layout |
| **Students** | `/students` | **Completed (Phase 5.3)** | S3 Presigned URLs, Pagination | Supabase direct uploads bypass backend. | Wait for backend Phase 7 for pagination/S3. |
| **Timetable** | `/timetable` | Complete | Conflict detection (409) | FullCalendar integration | Verify Playwright layout |

## 3. Playwright Verification (Phase 6.10 Readiness)
- The application architecture currently relies heavily on `shadcn/ui` and standard Tailwind grids.
- Next step for completed modules is to formally run Playwright across all 5 viewports (1440, 1024, 768, 390, 320) to ensure zero horizontal overflow and consistent dialog/sheet behavior.

## 4. Immediate Stabilization Priorities (Phase 6.2 - 6.7)
1. **Exams**: Remove the hardcoded mock radar chart in `/exams/[examId]/results/page.tsx` as it violates the "truthful UI" rule. Replace it with an empty state or derive real data if available.
2. **Settings**: The `/settings/notifications` page is entirely fake. It must be refactored to visually communicate that it is an unavailable/disabled feature, preventing users from believing their templates are saved.
3. **Operations**: Add a truthful note to the inventory issuance modal that Student ID selection requires backend search endpoints, or implement the search if the endpoint exists (`GET /students?search=`).
4. **Fees**: Ensure any fee payment actions properly reflect idempotency states and do not fake receipt generation.

## 5. What Remains Blocked by Backend
- **Exams Ranking**: The `exam_rankings:<branchId>:<examId>` Redis cache has no TTL and remains stale after remarking. The backend must fix this.
- **Exams Marks Upsert**: Entering marks relies on a global `(studentId, subjectId)` unique constraint, destroying marks for previous exams in the same subject. Backend must scope this by `examId`.
- **Data Export**: The backend returns mock CSV data. Frontend cannot present real exports.
- **Pagination Contracts**: Real pagination requires the backend to wrap array responses in standard metadata.
- **Secure File Uploads**: Requires the backend to provide pre-signed AWS S3/Supabase upload URLs instead of exposing the bucket key to the client.

## 6. Recommended Next Actions
- Execute **Phase 6.4 (Exams)** to remove the mocked chart.
- Execute **Phase 6.7 (Remaining Modules)** to secure the Settings/Notifications page from faking success.
- Execute Playwright verification on all stabilized routes.
