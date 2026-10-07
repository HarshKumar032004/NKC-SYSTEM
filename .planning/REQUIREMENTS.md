# NKC IMS - Requirements (v2.0)

## Overview
This milestone focuses on achieving a production-ready, fully connected frontend for the NKC Institute Management System. It addresses end-to-end product gaps, standardizes UI/UX, and enforces security constraints from the frontend through the backend.

## 1. Audit & Foundation
- [ ] Perform a module-by-module brownfield audit to document broken, incomplete, or inconsistent frontend flows.
- [ ] Fix production-impacting bugs discovered during the audit (e.g. STUB-001 MFA login UI).
- [ ] Setup and configure Playwright for comprehensive E2E testing across desktop and mobile viewports.

## 2. UI/UX Standardization & Completeness
- [ ] Complete all missing, unfinished, placeholder, and partially implemented pages.
- [ ] Standardize loading, empty, error, validation, pagination, filtering, search, and form states across the application using shadcn/ui and Tailwind.
- [ ] Remove all remaining mock data, placeholder UI, dead routes, and orphaned mutations.
- [ ] Complete responsive and mobile UX for all user-facing views.

## 3. Workflow Integration & Security
- [ ] Connect every frontend workflow to its real backend API and business logic.
- [ ] Ensure role-based access control (RBAC), CASL permissions, and branch isolation are correctly enforced and reflected in the frontend UI (hiding actions users cannot perform).
- [ ] Complete all E2E IMS workflows for Admin, Super Admin, Teacher, Student, and Accountant roles.

## 4. Preservation
- [ ] Maintain the existing backend modernization, strict currency rules (integer paise), soft-delete rules, and security improvements from v1.0 intact.
