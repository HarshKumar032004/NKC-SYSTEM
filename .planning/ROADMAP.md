# NKC IMS - Roadmap

## Phase 7.2: Backend Modernization & Hardening

**Status**: Active

### [x] 7.2.1: Critical DB & Data Integrity (Tier 1)
**Goal:** Acknowledge that Data Integrity Tier 1 was already fully implemented before GSD initialization and is included in commit 86b2bf8. Do not implement or modify application code.

**Success Criteria:**
- [x] ExamResult unique constraint fix
- [x] Prisma migration
- [x] ExamResult upsert correction
- [x] Student cursor pagination backend
- [x] React Query useInfiniteQuery frontend integration
- [x] Frontend pagination tests/verification
- [x] TypeScript/build verification
- [x] GSD deep code review
- [x] Independent CodeRabbit review: 0 findings

### 7.2.2: Storage Security (Tier 1)
**Goal:** Acknowledge that Storage Security Tier 1 was already fully implemented before GSD initialization and is included in commit 86b2bf8. Do not implement or modify application code.

**Depends on:** 7.2.1

**Requirements:**
S3/R2 presigned uploads, secure upload flow, removal of direct Supabase client uploads

**Success Criteria:**
- [x] S3/R2 presigned upload flow implemented
- [x] Direct Supabase client uploads removed/replaced
- [x] Upload-intent and confirm endpoints active
- [x] BUG-004 and BUG-010 resolved
- [x] Existing implementation verified

### 7.2.3: Queue & Core Business Logic (Tier 2)
- [x] Implement FastCSV for data exports.
- [x] Remove hardcoded Lead conversion fields.
- [x] Fix Attendance timezone issues.
- [x] Preserve uncommitted reports branch-scoping fixes.

### [x] 7.2.4: Architecture Hardening (Tier 3)
- Implement robust AuditLog middleware.
- Tweak Throttler for NAT environments.
- Fix Websocket auth handshakes.
- Add MFA Recovery logic.
