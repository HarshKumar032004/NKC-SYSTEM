# Cross-AI Peer Reviews: Phase 8.0.3

**Target Phase**: 08.0.3-critical-unblocks
**Reviewers**: Gemini, Claude, Codex, OpenCode, Qwen Code, Cursor
**Date**: 2026-10-07

---

## 🤖 Gemini (Google)
**Decision**: ⚠️ APPROVE WITH CONCERNS
**Feedback**:
1. **MFA Token Race Condition**: During the transition from the temporary token to the final `accessToken` upon successful TOTP verification, there is a risk of race conditions if background React Query hooks attempt to fetch data. Ensure that background fetching is paused or strictly restricted to unprotected routes during the `/login/mfa` flow.
2. **SuperAdmin Interceptor**: When appending `?branchId=[selected]` in the Axios/fetch interceptor, ensure the logic handles existing query parameters correctly so it doesn't malform URLs (e.g., `?page=1?branchId=2`). 

## 🤖 Claude (Anthropic)
**Decision**: ⚠️ APPROVE WITH CONCERNS
**Feedback**:
1. **Global State Persistence**: The plan mentions storing the SuperAdmin's selected `branchId` in "global state (Zustand) or Context." If this is not persisted to `localStorage` or `sessionStorage`, a hard refresh by the admin will wipe the selected context and revert to an unpredictable state. It MUST be persisted across reloads.
2. **WebSocket Notifications**: The plan relies on the `notification.received` event for the report export. Ensure the WebSocket client includes reconnection logic. If the connection drops during the potentially long export generation, the user might never receive the download link.

## 🤖 Codex (OpenAI)
**Decision**: ✅ APPROVE
**Feedback**:
1. **MFA UI UX**: For the TOTP input UI, make sure to implement auto-submit when the 6th digit is entered, as this drastically improves UX on mobile devices.
2. **Branch Switcher**: The branch switcher should only appear if the user role is strictly `SUPER_ADMIN`. Check the JWT payload or user context accurately before rendering the dropdown to avoid confusing standard users.

## 🤖 OpenCode
**Decision**: ✅ APPROVE
**Feedback**:
1. **WebSocket Cookies**: The plan correctly notes relying on the HttpOnly cookie flow established in 8.0.2. Frontend code MUST set `withCredentials: true` on the Socket.io client initialization, otherwise the browser will not attach the cookies to the handshake request.

## 🤖 Qwen Code (Alibaba)
**Decision**: ✅ APPROVE
**Feedback**:
1. **Reports Export UX**: Since report generation is offloaded to a background task and notified via WebSocket, ensure the "Export" button transitions to a disabled "Processing..." state immediately upon click to prevent users from spamming the export endpoint.

## 🤖 Cursor
**Decision**: ✅ APPROVE
**Feedback**:
1. **MFA Flow Security**: Ensure the temporary token provided after step 1 of login has strictly limited permissions (e.g., scoped only to `/auth/mfa/verify`) and cannot be used to hit standard API routes. (This should be verified on the backend, but frontend should handle 401/403 gracefully if the token expires before they complete MFA).

---

## Synthesis & Next Steps
The consensus is that the plan is structurally sound but requires minor implementation safeguards:
- **High Priority**: Persist the SuperAdmin `branchId` context across page reloads (localStorage/Zustand persist).
- **High Priority**: Configure `withCredentials: true` in the Socket.io client.
- **Medium Priority**: Pause React Query fetching during MFA, disable the export button while processing, and handle Axios interceptor URL concatenation safely.

To integrate these findings back into the plan, run:
`/gsd-plan-phase 8.0.3 --reviews`
