# Phase 7.2.3 Context: Queue & Core Business Logic (Tier 2)

## Goal
Implement FastCSV for data exports, remove hardcoded Lead conversion fields, and fix Attendance timezone issues.

## Verified Implementation Constraints & Decisions

### 1. Data Exports (FastCSV)
- **Architecture**: Reuse the existing `DataExportProcessor` BullMQ worker and existing S3/R2 `PassThrough` streaming abstraction.
- **Data Fetching**: Do NOT buffer entire datasets in memory. Implement cursor-based or `take/skip` pagination to fetch real records in chunks from Prisma and pipe them to `fast-csv`.
- **Security**: Preserve existing CASL permissions and branch isolation logic during data fetching.
- **Resilience**: Correctly handle queue success/failure/retry/idempotency behavior according to existing project patterns.

### 2. Lead to Student Conversion
- **Database Schema**: The `Student` model has explicitly non-nullable `dob` and `gender` fields. Do NOT alter the database schema to make these nullable.
- **Data Flow**: Update the frontend and backend (via a new or updated DTO like `ConvertLeadDto`) to require and supply `dob`, `gender`, and Guardian details during the conversion request.
- **Integrity**: Ensure the conversion is wrapped in a robust Prisma `$transaction` and correctly updates the `Lead` status to `CONVERTED` while provisioning the `Student` record and Audit logs.

### 3. Attendance Timezones
- **Timezone Resolution**: Do not blindly use server-local time (e.g. `new Date().toTimeString()`).
- **Target Timezone**: Resolve timezone from `Branch.settings` if available. Otherwise, strictly enforce `Asia/Kolkata` (IST) uniformly since NKC IMS targets Indian contexts.

### 4. Preservation of Pre-existing Work
- **`attendance.service.ts`**: Preserve the uncommitted fixes that allow `SUPER_ADMIN` to bypass the local branch scope while retaining strict isolation for `BRANCH_ADMIN`.
- **`reports.service.ts`**: Preserve the uncommitted BUG-003 branch-scoping leak fixes (e.g., scoping `Notice.findMany` to `createdBy: { branchId }` and optimizing the `FeeInvoice` query select).
- **Storage Security**: Phase 7.2.2 is complete; do not modify or regress the S3/R2 presigned upload architecture.

### 5. Testing
- Implement comprehensive tests covering:
  - Attendance timezone boundaries.
  - Lead conversion (transactional integrity and DTO validation).
  - Export generation and memory-safe streaming.
  - Authorization and branch isolation across these features.
