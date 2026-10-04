# NKC IMS — UI/UX Redesign & Codex Handoff

> Last verified against codebase: 2026-09-27
> This document is the authoritative UI/UX project handoff. It reflects the current repository and the completed Phase 5.2.1 implementation contract.

## PURPOSE

This document is the persistent handoff/context for the NKC IMS UI/UX modernization project.

Any new Codex session working on the UI/UX must read this document BEFORE making changes.

The goal is to continue the redesign from the current state without repeating completed audits, redesign phases, or making inconsistent architectural decisions.

---

# 1. PROJECT OVERVIEW

NKC IMS is a multi-branch Institute Management System / SaaS application.

The application manages institute operations such as:

- Students
- Admissions
- Fees
- Attendance
- Reports
- Exams
- HR
- Payroll
- Timetable
- Inventory
- Maintenance
- Notifications
- Settings
- Branch-specific operations
- Other institute-management workflows

The application has approximately 30 frontend routes.

The goal is NOT to turn NKC IMS into a marketing website.

The goal is to create a:

- modern
- professional
- premium
- calm
- trustworthy
- information-dense
- highly usable
- responsive
- accessible
- performant

enterprise application UI.

---

# 2. TECHNOLOGY STACK

Frontend:

- Next.js 15
- React 19
- TypeScript
- Tailwind CSS
- shadcn/Radix-style UI primitives
- Lucide icons

Backend:

- NestJS
- Fastify
- PostgreSQL
- Prisma
- Redis
- BullMQ

Authorization:

- CASL
- Backend authorization is authoritative.

Authentication:

- JWT-based authentication
- HttpOnly cookie architecture
- Authentication tokens are NOT intended to be exposed through JavaScript.

Realtime:

- Socket.IO/WebSocket-related functionality exists.
- Some realtime functionality currently has compatibility limitations with the HttpOnly-cookie authentication architecture.
- Do NOT invent or modify realtime authentication behavior during UI redesign unless explicitly requested.

---

# 3. ABSOLUTE SAFETY / ARCHITECTURE RULES

UI redesign must NOT accidentally become backend/product redesign.

Unless explicitly requested, DO NOT change:

- business logic
- API contracts
- authentication architecture
- cookie names
- JWT/refresh-token behavior
- CASL rules
- authorization behavior
- payment logic
- payment idempotency
- Prisma schema
- database structure
- queue processing behavior
- branch isolation
- existing business workflows

Backend authorization remains authoritative.

Do not invent missing product behavior.

If something requires a product decision, document it instead of guessing.

---

# 4. DESIGN/UX OBJECTIVE

The application should be:

- modern
- clean
- premium
- professional
- operational
- calm
- easy to scan
- information-dense
- responsive
- accessible
- performant

Avoid:

- excessive gradients
- excessive glassmorphism
- excessive rounded containers
- giant decorative cards
- excessive shadows
- excessive animations
- unnecessary whitespace
- marketing-style visual treatment
- unnecessary dependencies
- decorative UI that reduces usability

The UI should prioritize information hierarchy and operational efficiency.

---

# 5. DESIGN TOOLS / SKILLS

The project uses / intends to use these resources:

## Taste Skill

Use for:

- visual hierarchy
- composition
- spacing
- typography
- interaction polish
- overall visual quality

Do not use it as a reason to rewrite working architecture.

## Web Design Guidelines

Use for:

- accessibility
- semantic HTML
- keyboard behavior
- focus states
- forms
- responsive behavior
- interaction correctness

Source:

https://github.com/vercel-labs/agent-skills/blob/main/skills/web-design-guidelines/SKILL.md

## Awesome Design

Use for:

- UI pattern inspiration
- alternative layout ideas
- design references

Source:

https://github.com/VoltAgent/awesome-design-md/

Do not blindly copy patterns.

## Image-to-Code

Use ONLY when an actual screenshot/design reference is provided.

Source:

https://github.com/Leonxlnx/taste-skill/blob/main/skills/image-to-code-skill/SKILL.md

Do not use Image-to-Code unnecessarily.

## Playwright CLI

Used for:

- real browser inspection
- responsive verification
- interaction testing
- screenshots
- accessibility inspection
- console/runtime inspection
- network inspection

Source:

https://github.com/microsoft/playwright-cli

---

# 6. PLAYWRIGHT STATUS

Playwright CLI is installed globally and functioning.

The command was verified with:

playwright-cli --help

The installed CLI supports:

- open
- goto
- click
- fill
- snapshot
- screenshot
- resize
- console
- requests
- request
- response-body
- tracing
- video
- browser sessions
- etc.

IMPORTANT:

Playwright installation/browser setup is performed from the NORMAL TERMINAL, not by pasting installation commands into a Codex prompt.

Browser setup commands, when a fresh environment requires them:

playwright-cli install

playwright-cli install-browser chromium

Then test:

playwright-cli open https://example.com --headed

The browser verification workflow is required before redesigning additional modules. Phase 5 Students discovery/browser audit and the targeted Phase 5.1 stabilization verification have been completed. The full Phase 5.3 Students verification matrix remains required after implementation.

---

# 7. IMPORTANT PLAYWRIGHT WORKFLOW

Normal terminal:

Start the project:

npm run dev

Then use another terminal:

cd ~/NKC\ SYSTEM

playwright-cli open http://localhost:3000 --headed

Use the actual frontend port if different.

Playwright should be used to inspect the RENDERED application, not merely source code.

Important viewport targets:

Desktop:
1440x900

Tablet:
1024x768

Tablet:
768x1024

Mobile:
390x844

Small mobile:
320x700

Check:

- visual hierarchy
- spacing
- typography
- alignment
- horizontal overflow
- clipping
- responsive behavior
- keyboard accessibility
- focus visibility
- runtime errors
- console errors
- failed requests
- loading states
- empty states
- error states

---

# 8. COMPLETED PHASES

## PHASE 0 — CORRECTNESS AND CONTRACT STABILIZATION

COMPLETED.

No visual redesign was started.

Issues addressed included:

### Authentication state/type mismatch

Removed obsolete client-side access-token assumptions.

Authentication uses HttpOnly cookies.

### Currency

Centralized currency formatting.

Created:

apps/frontend/lib/formatters/currency.ts

Paise values are presented consistently.

### Branch scoping

Dashboard notices were branch scoped.

Reports and attendance branch behavior was corrected while preserving authorization rules.

### Settings

Added:

/settings

redirecting to:

/settings/notifications

### Aadhaar

Student profile now masks Aadhaar and shows only the last four digits.

Created:

apps/frontend/lib/formatters/sensitive.ts

### Export UI

Unavailable/incomplete exports are no longer presented as successful.

### Fee reminders

Unavailable reminder functionality no longer reports false success.

### Timetable deletion

Deletion now requires confirmation.

### Important remaining issues from Phase 0

Realtime notifications/attendance WebSockets still have compatibility limitations with the existing HttpOnly-cookie authentication architecture.

Backend Aadhaar response still contains the field.

Export backend processor remains incomplete/mock.

Fee reminder backend operation remains unavailable.

Some backend type/lint/build issues existed outside the Phase 0 scope.

---

# 9. PHASE 1 — COMPLETE UI/UX AUDIT

COMPLETED.

The entire application was inspected for UI/UX issues.

The audit covered areas such as:

- visual consistency
- typography
- spacing
- buttons
- cards
- forms
- tables
- navigation
- responsive behavior
- accessibility
- loading states
- empty states
- error states
- interactions
- permission/navigation concerns
- branch context
- performance considerations

The audit identified areas such as:

- inconsistent button/card/form styles
- inconsistent spacing/radius/shadows
- mobile issues
- accessibility issues
- duplicated patterns
- inconsistent loading/error/empty states
- branch-context inconsistencies
- role/navigation ambiguity

The audit is the source of truth for UI/UX improvements.

Do NOT repeat a complete audit unless there is a specific reason.

---

# 10. PHASE 2 — DESIGN SYSTEM FOUNDATION

COMPLETED.

No individual page redesign was performed.

### Design tokens

Added semantic tokens for:

Surfaces:

- surface
- surface-muted
- surface-elevated

Content:

- foreground-muted
- foreground-subtle

Primary:

- hover
- subtle

Status:

- success
- warning
- info
- destructive
- subtle backgrounds

Also:

- focus ring
- stronger borders
- 4px spacing scale
- light/dark semantic values
- tabular numeric formatting

Global page background and other shell surfaces were normalized.

### Shared components improved

- Button
- Card
- Input
- Textarea
- Select
- Label
- Badge
- Table
- Dialog
- Dropdown
- Popover
- Sheet
- Tabs
- Form messages
- Loading states
- Skeletons
- Empty states
- Error states
- Page headers
- KPI cards
- Data-table filters
- Sidebar

### New reusable primitives

apps/frontend/components/ui/data-table.tsx

apps/frontend/components/ui/checkbox.tsx

apps/frontend/components/ui/switch.tsx

### Important rule

Do NOT create domain-specific duplicate components such as:

StudentButton
FinanceButton
ExamButton
StudentCard
FinanceCard
DashboardCard
etc.

Prefer reusable variants and composition.

### Accessibility improvements

Added/normalized:

- aria-busy
- live regions
- role=alert
- role=status
- form error announcements
- accessible filter labels
- accessible dialog/sheet close controls
- aria-hidden for decorative icons
- focus-visible states
- semantic badge output
- keyboard-safe Radix components

### Responsive improvements

Shared components now support:

- constrained dialogs
- mobile scrolling dialogs/sheets
- horizontal table scrolling
- responsive pagination
- reliable small-screen controls
- consistent interactive heights

### Motion

Removed transition-all from shared components where possible.

Added explicit transition properties.

Added reduced-motion handling.

Skeleton shimmer respects reduced-motion.

### Performance

No new dependencies.

No animation library.

No unnecessary client boundaries.

No random skeleton widths.

### Verification

Passed:

- frontend type-check
- frontend production build
- static generation
- git diff --check

Lint is blocked by existing missing:

eslint-plugin-security

No frontend tests are configured.

At this stage Playwright/browser verification was unavailable.

---

# 11. PHASE 3 — APPLICATION SHELL REDESIGN

COMPLETED.

Only shared shell components were changed.

Changed:

apps/frontend/app/(dashboard)/layout-client.tsx

apps/frontend/components/shell/account-menu.tsx

apps/frontend/components/ui/sidebar.tsx

apps/frontend/components/ui/breadcrumb.tsx

apps/frontend/components/ui/page-header.tsx

apps/frontend/components/notifications/NotificationBell.tsx

apps/frontend/components/ui/command-palette.tsx

docs/conventions.md

### Improvements

- calm semantic shell surfaces
- compact top bar
- desktop icon-rail collapse mode
- better sidebar hierarchy
- improved active navigation
- semantic sidebar tokens
- centered max-width content container
- consolidated account menu
- removed unsupported inactive Profile actions
- retained Settings and Logout
- clearer branch selector
- improved notification UI
- optional breadcrumb support
- mobile Radix Sheet navigation
- responsive branch selector
- responsive account menu
- horizontal overflow prevention

### Accessibility

- navigation landmark
- aria-current on active links
- accurate aria-expanded
- accessible mobile close control
- accessible account trigger
- accessible notification trigger
- accessible unread badge
- accessible search trigger
- breadcrumb landmark
- semantic current breadcrumb
- decorative icons hidden from assistive tech
- visible focus styles

### Verification

Passed:

- frontend type-check
- production build
- route generation
- git diff --check

Still blocked:

- lint due to missing eslint-plugin-security
- browser verification because Playwright was not installed at the time

### Deferred product decisions

- role-aware navigation matrix
- branch-switching scope
- student-facing frontend scope
- profile/account functionality
- realtime notification architecture
- module-specific responsive behavior

Do not invent these decisions.

---

# 12. PHASE 4 — DASHBOARD REDESIGN

COMPLETED.

Only the dashboard route was redesigned.

No other module pages were redesigned.

Dashboard now contains:

- operational greeting/date context
- institute overview KPIs
- today's schedule
- outstanding fees
- recent admissions
- upcoming exams
- branch-scoped notices
- missing-branch state
- loading state
- error state
- section-level empty states

There are currently NO charts on the dashboard.

Analytics charts remain under:

/reports

### Reused

- Card
- CardContent
- CardHeader
- Badge
- PageHeader
- EmptyState
- ErrorState
- LoadingState
- Skeleton
- existing Button/link primitives
- centralized currency formatter

### Page-local helpers

- SectionHeading
- DashboardLoading

These are intentionally not shared design-system components.

### UX improvements

- clear operational hierarchy
- reduced decorative styling
- semantic tokens
- tabular KPI numbers
- centralized monetary formatting
- correct outstanding-fee terminology
- notice audience display
- compact schedule rows
- admission metadata
- unsupported data removed
- branch-scoped notices preserved

### Responsive improvements

- responsive KPI grid
- intentional desktop section ratios
- priority information preserved on narrow screens
- truncation for long content
- no known horizontal overflow introduced
- single-column mobile flow
- responsive notices

### Accessibility

- logical section headings
- aria-labelledby
- semantic time elements
- aria-hidden decorative icons
- visible link focus
- live-region empty states
- role=status loading
- aria-busy
- shared alert state
- no color-only meaning

### Performance

- server-side dashboard fetching preserved
- existing 60-second revalidation preserved
- route-local Suspense fallback
- no dependencies added
- no duplicate data fetching
- existing backend KPI queries unchanged
- no chart/animation libraries added

### Verification

Passed:

- frontend type-check
- production build
- route generation
- git diff --check

Still blocked:

- lint due to missing eslint-plugin-security
- browser verification was unavailable at implementation time

### Known dashboard limitations

- pending fee records lack studentId in API response
- recent admissions lack enrollmentNumber in existing API selection
- server-side dashboard error has no client retry
- KPI queries retain existing caching behavior
- reports charts remain unchanged

These are NOT reasons to invent frontend behavior.

---

# 13. HISTORICAL CURRENT STATUS (SUPERSEDED)

The status below was written before Phase 5 Students planning and browser verification. The current authoritative status is recorded in `CURRENT AUTHORITATIVE HANDOFF — 2026-09-27` later in this document.

Completed:

Phase 0 ✅
Phase 1 ✅
Phase 2 ✅
Phase 3 ✅
Phase 4 ✅

Current state:

The project is ready for real browser verification and then the next module redesign.

---

# 14. HISTORICAL IMMEDIATE NEXT STEP (SUPERSEDED)

The original shell/dashboard browser-audit instruction below was superseded after Phase 5 discovery and Phase 5.1 verification. Use the current authoritative handoff section later in this document.

DO NOT immediately redesign another module.

First complete the Playwright setup and perform a browser-based inspection of the existing Phase 3 shell + Phase 4 dashboard.

Required viewport checks:

1440x900
1024x768
768x1024
390x844
320x700

Inspect:

APPLICATION SHELL

- sidebar
- top bar
- active navigation
- account menu
- notifications
- branch selector
- page header
- responsive navigation

DASHBOARD

- greeting/date
- KPI cards
- today's schedule
- outstanding fees
- recent admissions
- upcoming exams
- notices
- loading state
- empty state
- error state

Also inspect:

- horizontal overflow
- clipping
- text truncation
- spacing
- alignment
- keyboard navigation
- focus visibility
- console errors
- runtime errors
- failed network requests

IMPORTANT:

First inspect.

Do NOT modify code during the initial browser audit.

---

# 15. HISTORICAL BROWSER AUDIT PROMPT (SUPERSEDED)

Use this after Playwright is installed:

"Do NOT modify any code yet.

Use playwright-cli to visually and interactively inspect the currently implemented NKC IMS application.

Inspect the authenticated dashboard.

Test:

1440x900
1024x768
768x1024
390x844
320x700

Inspect:

Application shell
Sidebar
Top bar
Active navigation
Account menu
Notifications
Branch selector
Page header
Responsive navigation

Dashboard
Greeting/date
KPI cards
Today's schedule
Outstanding fees
Recent admissions
Upcoming exams
Notices
Loading
Empty
Error

Also check:

Horizontal overflow
Clipping
Text truncation
Spacing
Alignment
Keyboard navigation
Focus visibility
Console errors
Runtime errors
Failed network requests

Take screenshots where useful.

Do NOT change code.

Report:

1. Critical visual problems
2. Responsive problems
3. Accessibility problems
4. Interaction problems
5. Console/runtime problems
6. Network/API problems
7. Minor polish issues
8. Things working well

For every issue include:

- page/area
- viewport
- observed behavior
- why it matters
- suggested fix

Separate actual observations from assumptions.

STOP after the audit."

---

# 16. HISTORICAL NEXT MODULE PLAN (SUPERSEDED)

After the shell/dashboard browser audit is complete, move to:

PHASE 5 — STUDENTS

Students should become the next reference module because it establishes reusable patterns for:

- search
- filters
- data tables
- status badges
- pagination
- row actions
- create forms
- edit forms
- profile/detail pages
- tabs
- sensitive information
- loading states
- empty states
- error states
- mobile table/detail strategies

Do not redesign all modules at once.

Use a reference-page strategy.

Recommended sequence:

Dashboard
↓
Students
↓
Admissions
↓
Attendance
↓
Fees
↓
Reports
↓
Exams
↓
HR / Payroll
↓
Timetable
↓
Inventory / Maintenance
↓
Settings / remaining modules
↓
Final browser/accessibility/performance QA

---

# 17. REFERENCE-PAGE STRATEGY

Do not allow every page to invent its own interpretation of "modern UI."

Establish proven patterns in:

- Dashboard
- Students

Then reuse the same design language throughout the application.

Shared components should be extended rather than duplicated.

---

# 18. GLOBAL PRODUCT DECISIONS OUTSIDE THE CURRENT STUDENTS CONTRACT

Students-specific decisions are recorded in the current authoritative Phase 5.2.1 contract below.

Do not guess:

- exact role-to-navigation matrix
- branch-switching scope across every module
- student-facing frontend scope
- MFA challenge flow
- Aadhaar visibility/permission model
- whether dark mode should be exposed
- route-specific mobile table strategies
- final business taxonomy for statuses/permissions
- whether dashboard KPIs should link to modules
- whether pending fee API should expose studentId
- whether dashboard should eventually have charts
- profile/account functionality beyond current Settings/Logout

Document these instead.

---

# CURRENT AUTHORITATIVE HANDOFF — 2026-09-27

This section supersedes the older pre-Phase-5 planning footer below. A fresh Codex session must use this section for the current phase and next action.

## Complete phase history

| Phase                                                          | Status                                        | Current meaning                                                                                                                                           |
| -------------------------------------------------------------- | --------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Phase 0 — Correctness and Contract Stabilization               | COMPLETE                                      | Authentication-state cleanup, currency, branch behavior, Aadhaar masking, truthful incomplete states, and correctness fixes completed.                    |
| Phase 1 — UI/UX Audit / Analysis                               | COMPLETE                                      | Full application UI/UX audit completed; findings remain the source of truth.                                                                              |
| Phase 2 — Design System Foundation                             | COMPLETE                                      | Semantic tokens, shared primitives, accessibility, responsive behavior, and motion conventions established.                                               |
| Phase 3 — Application Shell Redesign                           | COMPLETE                                      | Responsive shell, desktop rail, mobile drawer, command palette, account menu, notifications, branch selector, and breadcrumbs completed.                  |
| Phase 4 — Dashboard Redesign                                   | COMPLETE                                      | Dashboard hierarchy, sections, loading/empty/error states, responsive behavior, and API routing completed.                                                |
| Phase 4.1 — Dashboard/Shell Cleanup and Stabilization          | COMPLETE                                      | Account hydration, API routing, single main landmark, sidebar footer spacing, responsive cleanup, and production-only Speed Insights behavior completed.  |
| Phase 5 — Students Module Planning / Preparation               | COMPLETE for planning stages completed so far | Students discovery/browser audit, stabilization, UX architecture, and contract verification are complete.                                                 |
| Phase 5.1 — Students Stabilization                             | COMPLETE                                      | Decimal normalization, malformed UUID handling, controlled 400/404 errors, list error state, empty-state distinction, and Select accessibility completed. |
| Phase 5.2 — Students UX Architecture / Planning                | COMPLETE                                      | Planning-only Students UX/UI architecture and implementation specification completed.                                                                     |
| Phase 5.2.1 — Students Design Decision & Contract Verification | COMPLETE                                      | Actual repository contracts, uncertainties, blockers, and approved implementation boundaries verified.                                                    |
| Phase 5.3 — Students Implementation                            | COMPLETE                                      | Students list, filters, desktop/tablet table, mobile list, profile UX, edit/admission forms are implemented. Pagination metadata and document backend are now unblocked and completed.          |
| Phase 6 — Frontend-Wide Stabilization Inventory                | COMPLETE                                      | All frontend modules inventoried. Completed: Admissions, Attendance, HR, Rooms, Timetable, Students. Blocked/Incomplete: Exams, Fees, Operations, Reports, Settings.          |
| Phase 6.1 — Frontend Modules Stabilization                     | COMPLETE                                      | All remaining routes (Exams, Operations, Settings, Fees, Reports) stabilized. Fake UI removed. True backend limitations are now truthfully represented.          |
| Phase 7 — Backend Product & Data Model Modernization           | NOT STARTED                                   | Overhaul backend caching, constraints, file handling, and export processors. Fix architectural flaws preventing frontend feature completion.          |
## Already implemented and must be preserved

- centralized semantic design tokens
- shared UI primitives and variants
- accessibility improvements in shared components
- responsive shell
- desktop sidebar rail
- mobile navigation drawer
- command palette
- account menu
- notification UI
- dashboard redesign and responsive behavior
- dashboard API routing fix
- dashboard account hydration fix
- single main landmark
- sidebar footer spacing fix
- production-only Speed Insights behavior
- lossless Phase 5.1 Decimal normalization
- malformed UUID handling
- controlled Student 400/404 errors
- Students list `ErrorState`
- successful-empty Students list behavior
- Student form Select accessibility fixes

The Students list, profile, edit page, create/admission wizard, existing filters, existing profile tabs, document workflow, and current loading/empty/error states already exist.

Phase 5.3 is COMPLETE. The Students route has a typed shared list model and Students-specific list presentation using the existing shared data-table, state, semantic status, page-header, and card primitives. The desktop/tablet table and mobile lists are responsive. The profile preserves the existing overview, enrollments, exams, documents, and audit tabs. Edit/admission UX forms use `react-hook-form` and `zod` for validation. Pagination and nested relational edits remain intentionally unimplemented because they are blocked by existing backend limitations (the API returns flat arrays and explicitly ignores nested updates on PATCH).

No sorting, new pagination, mobile list, new permission system, sensitive-data reveal behavior, new Student actions, bulk actions, or cross-branch authorization changes have been implemented.

# Phase 5.2.1 Final Students Implementation Contract

## Approved decisions

- **APPROVED:** Desktop/tablet table at `lg` and above.
- **APPROVED:** Dedicated semantic `StudentMobileList` below `lg`.
- **APPROVED:** Mobile list uses `ul`/`li` semantics rather than visually nested cards.
- **APPROVED:** Shared Student data model, navigation, row actions, loading, error, and empty primitives.
- **APPROVED:** URL-backed search/filter state using `search`, `status`, `batchId`, `isHosteler`, and `feeStatus`.
- **APPROVED:** Use `router.replace` for filter URL updates.
- **APPROVED:** Preserve the existing 300ms debounce.
- **APPROVED:** Active branch remains shell/Zustand state and remains in React Query keys.
- **APPROVED:** Cursor is not stored in the URL.
- **APPROVED:** Search, filter, and branch changes reset pagination.
- **APPROVED:** Effective current page-size default remains 20.
- **APPROVED:** Sorting is deferred; existing `createdAt desc` ordering remains.
- **APPROVED:** All Phase 5.1 fixes remain unchanged.
- **APPROVED:** Existing backend authorization and branch isolation remain unchanged.
- **APPROVED:** Step-level validation may use the existing schema without introducing new business rules.

## HUMAN DECISIONS REQUIRED BEFORE/WHILE PHASE 5.3

Do not resolve these automatically:

1. Mobile Batch display: active enrollment, all enrollments, or omit Batch.
2. Fee structures: optional during admission or required before submission.
3. Whether SUPER_ADMIN profile/edit behavior follows the selected active branch.
4. Role-specific action visibility.
5. Role-specific sensitive-field visibility.
6. Whether stale branch-specific `batchId` is cleared after branch switching.
7. Whether page size remains 20 or changes.
8. Whether the existing profile tab hierarchy must remain exactly as-is.

## BACKEND/API SUPPORT REQUIRED

Current cursor behavior is:

```text
cursor = student UUID
Prisma cursor = { id: query.cursor }
skip = 1
ordering = createdAt desc
response = plain Student[]
```

The response does not provide `nextCursor`, `hasNext`, or a total count. Do not implement reliable cursor pagination in Phase 5.3 until the API contract is approved.

Proposed safe contract:

```json
{
  "items": [],
  "nextCursor": null,
  "hasNext": false
}
```

Stable ordering also requires a deterministic tie-breaker. This is a proposed backend contract, not an existing implementation.

Other backend support requirements:

- SUPER_ADMIN cross-branch profile/edit behavior, if approved.
- Fee schema/controller/service changes only if fee structures become mandatory.
- A scalar `currentBatch` field only if the product rejects frontend enrollment selection.

## Verified Students API facts

- Effective current HTTP page-size default is 20.
- DTO/schema maximum is 100.
- Service fallback is 100 only when `take` is absent; the DTO default makes the effective HTTP default 20.
- The Students response contains `enrollments[].batch.id` and `enrollments[].batch.name`.
- There is no scalar `currentBatch` field.
- Ordering is fixed to `createdAt desc`.
- No documented sorting parameters exist.
- Frontend-only sorting is prohibited.

## Existing branch inconsistency

The Students list sends an explicit branch ID and can follow the active branch. The profile service currently filters by `req.user.branchId`. Therefore a SUPER_ADMIN may list a student from a selected branch but receive a 404 when opening that student through the profile endpoint. PATCH behavior also differs depending on whether `branchId` is present in the DTO.

This is an EXISTING CONTRACT INCONSISTENCY. Do not fix it automatically. Human confirmation is required before changing cross-branch profile/edit behavior.

## Sensitive-data findings

The profile response currently contains sensitive fields including Aadhaar, phone, email, address, guardian information, documents/document metadata, audit information, and other Student scalar fields.

Current frontend handling:

- Aadhaar is masked in profile display.
- Phone is fully displayed.
- Email is fully displayed.
- Address is fully displayed.
- Guardian phone is fully displayed.
- The edit form loads the full Aadhaar value.
- No reveal-Aadhaar control exists.
- No field-level role masking exists.

Do not introduce reveal functionality. Role-based sensitive-field visibility remains a product decision.

## Existing role/permission findings

The frontend does not conditionally hide Students actions by role. Add Student, Edit, document upload, and document download controls are rendered where their routes/components exist.

Backend authorization remains authoritative:

- View Students/profile: `Read` on `Student`.
- Add Student: `Create` on `Student`.
- Edit Student: `Update` on `Student`.
- Upload document: `Update` on `Student`.
- Download document: `Read` on `Student`.

Seeded defaults are:

- `BRANCH_ADMIN`: student create/read/update/delete.
- `FACULTY`: student read.
- `STAFF`: student read/update.
- `STUDENT`: student read.
- `SUPER_ADMIN`: `manage all`.

Actual runtime permissions are database state. Do not create a new permission architecture.

## Safe frontend performance opportunities

Students backend requests remain slow. Safe frontend improvements are:

- preserve the 300ms search debounce
- preserve skeletons
- preserve `keepPreviousData` where appropriate
- reset pagination on filter/search/branch changes
- prevent duplicate pagination requests
- keep branch IDs in branch-scoped query keys
- clean up safe duplicate frontend requests where confirmed
- consider `activeBranchId` in the profile query key only after branch semantics are confirmed

Do not add Redis, modify Prisma indexes, modify connection pools, rewrite backend queries, or introduce backend performance architecture.

# REQUIRED PHASE 5.3 IMPLEMENTATION ORDER

Once the required human decisions are confirmed:

1. Students list architecture.
2. URL-backed filters.
3. Desktop/tablet table.
4. Semantic mobile list.
5. Loading, error, and empty states.
6. Safe query behavior.
7. Student profile UX.
8. Student edit UX.
9. Admission wizard UX.
10. Accessibility refinement.
11. Playwright verification.
12. Fix verified UI defects.
13. Final type-check, build, and diff verification.

Likely frontend files are the four existing Students route files plus Students-specific components only where necessary. Shared table/filter primitives may change only if a reusable gap is confirmed. Backend/shared-type files may change only after explicit approval of the cursor, branch, or fee decisions.

# REQUIRED PHASE 5.3 PLAYWRIGHT VERIFICATION

The project has Playwright CLI installed and functioning.

Required viewports:

- 1440×900
- 1024×768
- 768×1024
- 390×844
- 320×700

Required coverage:

- populated Students list
- successful empty state
- search and search no-results
- all existing filters
- URL filter initialization
- browser Back/Forward
- branch switching and active filters after switching
- API failure and retry behavior
- desktop table
- mobile list
- no horizontal overflow
- profile success, profile 404, malformed ID
- Decimal discount rendering
- create and edit forms
- step-level validation
- fee-structure behavior after the product decision
- Select accessibility
- keyboard navigation
- dialog, menu, and Sheet focus
- console errors
- unexpected 4xx/5xx responses
- pagination only after cursor-contract approval

Temporary network mocks may be used only for failure testing and must be removed or disabled before completion.

# EXPLICIT PHASE 5.3 NON-GOALS

No authentication, JWT, cookie, CASL, permission-architecture, branch-isolation, Prisma/schema, payment, fee-calculation, sorting, or backend-performance changes.

No bulk actions, new Student actions, sensitive-field reveal, cross-branch authorization changes, Redis, guardian/enrollment/batch editing unless separately approved. (Pagination and document URL remediation have been approved and completed).

# 21. CODE QUALITY RULES

Prefer:

- existing shared primitives
- semantic design tokens
- Tailwind/CSS
- composition
- reusable variants
- server components where possible
- minimal client boundaries
- accessible semantics
- explicit transitions
- deterministic rendering

Avoid:

- duplicate components
- arbitrary page-specific colors
- unnecessary dependencies
- animation libraries
- excessive client-side state
- transition-all
- fake data
- fake success messages
- invented API fields
- invented product behavior

---

# 22. VERIFICATION STANDARD

Every phase should run where possible:

- frontend type-check
- production build
- git diff --check
- lint if dependencies permit
- browser verification using Playwright

Browser verification should eventually include:

Desktop:
1440x900

Tablet:
1024x768
768x1024

Mobile:
390x844
320x700

Verify:

- responsive behavior
- accessibility
- keyboard interaction
- loading
- empty
- error
- overflow
- visual consistency
- console errors
- network failures
- runtime errors

---

# 23. SESSION HANDOFF RULE

At the beginning of every new Codex session:

1. Read this file completely.
2. Inspect git status.
3. Inspect recent relevant changes.
4. Do NOT repeat completed phases.
5. Continue from the current phase.
6. Preserve all architecture/business constraints.
7. Inspect actual rendered UI with Playwright before making major visual changes.
8. Report what you are about to change before making broad changes.
9. Keep changes scoped to the current phase.
10. Run verification after implementation.

---

# NEXT SESSION — START HERE

The next Codex session must NOT restart the project analysis.

It must read:

1. This updated handoff document.
2. `docs/FRONTEND_STABILIZATION_REPORT.md`.
3. `docs/docs.md`.
4. `docs/conventions.md`.

Then verify the working tree with `git status`.

The frontend is now completely stabilized (Phase 6 is COMPLETE). Every module truthfully represents the existing backend limitations without using fake data or mock components.

You must now begin **Phase 7.2 — Backend Implementation**. The read-only discovery (Phase 7.1) is COMPLETE and the comprehensive backend audit report is available in `docs/BACKEND-PHASE7-AUDIT.md`. Read the audit report and `docs/known-issues.md` to understand the specific backend deficiencies (Exams ranking cache, marks unique constraint, Supabase security flaw, missing Export worker, cursor pagination wrapper, timezone vulnerabilities, etc.) and begin resolving them at the NestJS/Prisma level, starting with the Tier 1 critical issues.
