# Phase 8.0.3 Plan
**Title**: Critical UI Unblocks (MFA, Reports Export, & Branch Context)

## Overview
Based on the `v2.0-AUDIT-FINDINGS.md` and following the backend foundation stabilization in 8.0.2, this phase implements three critical frontend unblocks, integrating cross-AI review feedback for enhanced stability and UX:
1. **MFA UI Integration**: Handling the `mfa_required` API response by providing a TOTP verification screen.
2. **SuperAdmin Branch Context Switcher**: Ensuring SuperAdmins can explicitly toggle and attach `branchId` to frontend requests, preventing mixed-tenant views.
3. **Reports Export Flow**: Connecting the frontend reports export button to the Phase 7.2.3 backend R2 zip generation and websocket notification system.

## Step 1: MFA UI Integration
1. **Target**: `apps/frontend/app/login/page.tsx` & `apps/frontend/app/login/mfa/page.tsx` (new)
2. **Action**:
   - Update the login flow: When the backend returns a successful login response with `mfa_required: true` and a temporary token, redirect the user to an MFA verification screen.
   - Build a clean, responsive TOTP input UI (`/login/mfa`) that submits the 6-digit code to the `/auth/mfa/verify` endpoint. Implement **auto-submit** when the 6th digit is entered.
   - **Authentication Constraint**: After successful `/auth/mfa/verify`, rely entirely on the backend to set/rotate the HttpOnly authentication cookies. **Do NOT** store `accessToken` or `refreshToken` in `localStorage`, `sessionStorage`, `Zustand`, or React state beyond transient handling.
   - After the backend sets the cookies successfully, redirect the user to `/`.
   - **Safeguard**: Pause global React Query background fetching (or configure routes to not pre-fetch) while in the `/login/mfa` intermediate state to avoid race conditions with the temporary token.
   - **Verification Requirement**: Verify the existing backend `/auth/mfa/verify` endpoint correctly sets HttpOnly cookies (as established in Phase 7.2.4) before implementing the frontend logic. Preserve the existing authentication architecture.

## Step 2: SuperAdmin Branch Context Switcher
1. **Target**: Frontend Layout / Top Navigation & React Query API Clients.
2. **Action**:
   - Implement a dropdown for users with the `SUPER_ADMIN` role (verified by JWT payload) that lists all active branches.
   - Store the selected `branchId` in global state using **Zustand with `persist` (localStorage)** so it survives page reloads.
   - Update the core Axios/fetch API interceptor to automatically append `branchId=[selected]` to all outgoing requests if the user is a `SUPER_ADMIN`.
   - **Safeguard**: Safely parse and append the query parameter using `URLSearchParams` to prevent malformed URLs if existing query parameters are present.
   - Ensure the UI clearly reflects which branch context is currently active.
3. **Verification**: Ensure that switching the branch correctly refetches dashboard data scoped strictly to that branch and survives a hard refresh.

## Step 3: Reports Export Flow
1. **Target**: `apps/frontend/app/(dashboard)/reports/page.tsx`
2. **Action**:
   - Replace the `toast.info('Report exports are not available yet.')` stub.
   - Connect the export button to trigger a `POST /reports/export` mutation.
   - **Safeguard**: Disable the button and transition to a "Processing..." state immediately upon click to prevent request spamming.
   - Integrate Socket.io client to listen for the `notification.received` event on the `/notifications` namespace.
   - **Safeguard**: The Socket.io client **MUST** be initialized with `withCredentials: true` to ensure the HttpOnly cookie flows correctly.
   - When the websocket notification arrives with the R2 download link, present a toast or a download button to the user.
3. **Verification**: E2E trace the export request, verify the websocket connects successfully without token errors, and confirm the UI reacts to the inbound event.

## Step 4: Final Verification
1. Run frontend typecheck (`tsc --noEmit`).
2. Run frontend linter (`eslint`).
3. Verify responsive design and aesthetics of the MFA screen and Branch Switcher.
4. Verify websocket connection stability in browser developer tools (cookies attached successfully).
