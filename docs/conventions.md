> Last verified against codebase: 2026-09-13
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

### Multi-Tenancy (Branch Isolation)
- **Rule of Thumb:** If it belongs to a branch, it must have a `branchId` foreign key.
- **Enforcement:** Done at three levels:
  1. CASL policies generated per-request (blocks unauthorized operations).
  2. Service layer `where` clauses (defense-in-depth, strictly filters data).
  3. API payload constraints (branchId is injected from `req.user.branchId`, not trusted from client DTOs unless user is SUPER_ADMIN).

### Monetary Values (Integers)
- **Pattern:** Money is always calculated, stored, and transported via API as integers (paise).
- **UI:** Only divided by 100 at the final render step in the frontend UI components.
- **Example:** ₹1,000.50 → `100050` in code/DB.

### Timestamps
- **Storage:** Always stored as UTC using `@db.Timestamptz`.
- **Retrieval:** Dates are serialized as ISO 8601 strings and formatted on the frontend based on user locale or explicit date formatting functions.

### Job Queues
- **Pattern:** Use BullMQ for background work.
- **Structure:** Processors live in `src/modules/notifications/processors/`.
- **Example:** Generating reports or sending bulk SMS.
