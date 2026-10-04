# NKC IMS - Requirements

## Overview
Based on the Phase 7.2 Backend Modernization Blueprint, the following requirements must be addressed to stabilize and harden the backend architecture.

## 1. Critical DB & Data Integrity (Tier 1)
- [ ] Fix `ExamResult` unique constraint (it currently overwrites if the same subject is taken in different exams, `@@unique([studentId, subjectId])` needs to include `examId`).
- [ ] Fix Cursor Pagination wrapper so it correctly returns `{ data, meta }` as expected by Frontend React Query (currently returns a flat array).

## 2. Storage Security (Tier 1)
- [ ] Rewrite file upload endpoints to securely generate and validate S3/R2 presigned URLs.
- [ ] Eliminate direct Supabase client pushes from the frontend.

## 3. Queue & Core Business Logic (Tier 2)
- [ ] Implement real FastCSV data streams in `DataExportProcessor`.
- [ ] Remove hardcoded Lead conversion fields (DOB/Gender).
- [ ] Fix Attendance timezone vulnerabilities.

## 4. Hardening (Tier 3)
- [ ] Add MFA Recovery logic.
- [ ] Tweak Throttler for NAT environments to reduce false positives on IP/User-Agent.
- [ ] Implement robust AuditLog middleware to replace manual `tx.auditLog.create`.
- [ ] Fix Websocket auth handshakes for HttpOnly cookies.
