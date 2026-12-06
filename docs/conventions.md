> Last verified against codebase: 2026-12-06
> Update this file when: a new codebase-wide pattern is adopted or a new module type is introduced.

# NKC IMS — Conventions

---

## Code & Naming Conventions

### File Naming
- **General files:** `kebab-case.ts` (e.g. `lead-state-machine.ts`)
- **React Components:** `PascalCase.tsx` (e.g. `NotificationBell.tsx`)
- **Next.js Pages:** `page.tsx`, `layout.tsx` (Next.js App Router standard)
- **NestJS Modules:** `feature.controller.ts`, `feature.service.ts`, `feature.module.ts`

### Database Naming
- **Tables and Columns:** `snake_case` in Postgres (e.g., `enrollment_number`, `fee_invoices`). Mapped to Prisma using `@map` and `@@map`.
- **Prisma Models:** `PascalCase` singular (e.g., `Student`, `FeeInvoice`).
- **Enums:** `PascalCase` model name, `UPPER_SNAKE_CASE` values (e.g., `PaymentType` → `LUMP_SUM`).

### Variable Naming
- **Environment Variables:** `SCREAMING_SNAKE_CASE` (e.g., `JWT_ACCESS_SECRET`).
- **Monetary Variables:** Often suffix `Amount`, `Fee`, `Price`, or `Rate` — all represent paise/cents as integers in code, despite what the UI displays.

---

## Architectural Patterns

### Backend Module Pattern (NestJS)
To add a new feature (e.g. `library`):
1. Create `src/modules/library/`.
2. Add `library.module.ts`, `library.controller.ts`, `library.service.ts`.
3. Add `@UseGuards(JwtAuthGuard, PoliciesGuard)` to the controller class.
4. Add `@CheckPolicies((ability) => ability.can(Action.Read, 'Library'))` to each endpoint.
5. In the service, **always** include a `branchId` check: `prisma.library.findMany({ where: { branchId: user.branchId } })`. Do not rely solely on CASL to filter data.

### Frontend Data Flow (Next.js + React Query)
To add a new page fetching data:
1. Use a `'use client'` directive.
2. Use `useQuery` from `@tanstack/react-query`.
3. Read `activeBranchId` from `useAuthStore(state => state.activeBranchId)`.
4. Include `activeBranchId` in the query key: `queryKey: ['my-data', activeBranchId]`.
5. Add `enabled: !!activeBranchId` to wait for branch selection.
6. Make API calls using the shared `apiClient` instance from `lib/api/client.ts` (handles tokens).

### URL-Backed List Filters
- Use the URL as the canonical state for supported list filters when a page requires shareable, back/forward-restorable filtering.
- Update filter parameters with `router.replace()` while preserving unrelated query parameters; do not put branch context or cursor pagination in the URL unless explicitly approved.
- Keep search input changes debounced at the page's established interval and normalize unsupported values against the page's existing filter options before sending them to the API.
- Include the effective filter object and `activeBranchId` in the React Query key. Revalidate branch-specific filter values when the active branch changes.

### Multi-Tenancy (Branch Isolation)
- **Rule of Thumb:** If it belongs to a branch, it must have a `branchId` foreign key.
- **Enforcement:** Done at three levels:
  1. CASL policies generated per-request (blocks unauthorized operations).
  2. Service layer `where` clauses (defense-in-depth, strictly filters data).
  3. API payload constraints (branchId is injected from `req.user.branchId`, not trusted from client DTOs unless user is SUPER_ADMIN).
- **AsyncLocalStorage Rule (`tenantAls.run`):** Always pass an `async () => await ...` function when executing Prisma queries inside `tenantAls.run(...)`. Never return an unawaited lazy `PrismaPromise` synchronously from `tenantAls.run`, because doing so exits the `AsyncLocalStorage` frame before `.then()` initiates execution.

### Monetary Values (Integers)
- **Pattern:** Money is always calculated, stored, and transported via API as integers (paise).
- **UI:** Only divided by 100 at the final render step in the frontend UI components.
- **Example:** ₹1,000.50 → `100050` in code/DB.

### Decimal Values
- **Pattern:** Prisma Decimal values used outside monetary calculations are normalized with `lib/formatters/decimal.ts` before rendering or placing them in form controls.
- **Precision:** The formatter handles serialized Prisma Decimal parts without converting through a floating-point number.

### Timestamps
- **Storage:** Always stored as UTC using `@db.Timestamptz`.
- **Retrieval:** Dates are serialized as ISO 8601 strings and formatted on the frontend based on user locale or explicit date formatting functions.

### Job Queues
- **Pattern:** Use BullMQ for background work.
- **Structure:** Processors live in `src/modules/notifications/processors/`.
- **Example:** Generating reports or sending bulk SMS.

### Incomplete Backend Contracts / Mocking
- **Strict Rule:** If a backend endpoint lacks support for a feature (e.g. cursor pagination metadata, direct S3 upload URLs, nested relational updates), DO NOT implement fake/mock behavior in the frontend.
- **Handling:** Use disabled states, hide the control entirely, or implement explicit error boundaries. The frontend UI must honestly reflect current backend limitations.

### Frontend Design System
- **Theme & typography:** Uses the "Warm Editorial Slate & Deep Emerald" palette (`light` default + `.dark` class) with `Plus Jakarta Sans` (`--font-sans`), `JetBrains Mono` (`--font-mono`), and `.numeric` (`font-mono tabular-nums tracking-tight`). Theme state is managed SSR-safely via `components/theme/theme-provider.tsx` (`nkc-theme` in `localStorage` + system preference + pre-paint init script in `app/layout.tsx`) and toggled via `ThemeToggle` or the Command Palette (`⌘K`).
- **Semantic tokens:** Shared UI primitives use the semantic Tailwind aliases `surface`, `surface-muted`, `surface-elevated`, `content-muted`, `content-subtle`, `primary-hover`, `primary-subtle`, `highlight`, `success`, `warning`, `info`, `focus`, and `sidebar` tokens. Existing shadcn token names remain supported for compatibility.
- **Shared primitives:** Extend `components/ui` primitives (including `components/ui/sonner.tsx` for themed toasts) and use variants/composition rather than creating domain-specific buttons, cards, badges, or tables.
- **Tables:** Use `components/ui/data-table.tsx` as the TanStack presentation foundation. Page-specific columns own business rendering; the shared component owns table state, loading, empty, error, and pagination presentation.
- **Status:** Use semantic status variants and text labels; color is never the only status signal. Numeric values should use the `.numeric` utility for tabular alignment.
- **Motion and accessibility:** Prefer explicit transition properties over `transition-all`, preserve visible `focus-visible` states, provide names for icon-only controls, and honor `prefers-reduced-motion`.
- **Responsive behavior:** Shared overlays constrain viewport height and contain scrolling. Tables remain data tables and may use horizontal scrolling or a page-specific mobile strategy rather than being automatically converted to cards.
- **Application shell:** The dashboard layout owns the primary navigation groups, role-scoped visibility (`lib/rbac.ts` `canAccessRoute` / `PORTAL_STAFF_ROLES` mirroring backend CASL policies while backend CASL remains the authoritative enforcement layer), locked branch badge for non-`SUPER_ADMIN` staff vs switcher for `SUPER_ADMIN`, command-palette trigger, theme toggle, notification control, breadcrumbs, `<RouteProgress />` (`startRouteProgress()` triggered before programmatic `router.push`), App Router `loading.tsx` skeletons, and account menu.
- **Numeric inputs & errors:** Never use `<Input type="number">` — always use `<NumericInput />` (`components/ui/numeric-input.tsx`) with `allowDecimal` / `maxDecimals` to prevent sticky leading zeros (`05`) and `"" -> 0` snap-back. Surface all mutation errors via `getApiErrorMessage(err, fallback)` without generic strings or exclamation marks.
- **Shell navigation:** Use the shared sidebar primitives with semantic active states (`aria-current="page"`) and an icon rail on desktop collapse. Mobile navigation uses the existing Radix Sheet behavior and must retain a visible/keyboard-accessible close control.
- **Account actions:** Reuse the shared account menu for identity display, Settings navigation, and logout. Do not add unsupported profile/account actions without a product decision.

### Storage & File Uploads
- **Pattern:** Use Secure Backend Presigned URLs (R2/S3).
- **Rule:** The frontend MUST NEVER determine the final storage key, MUST NEVER use a public storage bucket for student documents/photos, and MUST NEVER provide an uncontrolled `fileUrl` to the backend for persistence.
- **Workflow:** 
  1. Frontend calls `POST /module/:id/documents/upload-intent` to request an upload intent.
  2. Backend returns an authorized `uploadUrl` and securely generated `fileKey`.
  3. Frontend uploads directly to the cloud via HTTP PUT using the `uploadUrl`.
  4. Frontend calls `POST /module/:id/documents/confirm` with the `fileKey`.
  5. Backend performs a `HeadObject` on the cloud bucket to verify the existence, size, and MIME type of the uploaded file before saving the record to the database.
