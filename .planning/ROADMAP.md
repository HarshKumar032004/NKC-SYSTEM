# NKC IMS - Roadmap

## Phase 7.2: Backend Modernization & Hardening

**Status**: Active

### 7.2.1: Critical DB & Data Integrity (Tier 1)
- Fix `ExamResult` unique constraint data integrity risk.
- Fix Cursor Pagination wrapper for React Query compatibility.

### 7.2.2: Storage Security (Tier 1)
- Rewrite file upload endpoints for S3/R2 presigned URLs.
- Remove direct Supabase client uploads.

### 7.2.3: Queue & Core Business Logic (Tier 2)
- Implement FastCSV for data exports.
- Remove hardcoded Lead conversion fields.
- Fix Attendance timezone issues.

### 7.2.4: Architecture Hardening (Tier 3)
- Implement robust AuditLog middleware.
- Tweak Throttler for NAT environments.
- Fix Websocket auth handshakes.
- Add MFA Recovery logic.
