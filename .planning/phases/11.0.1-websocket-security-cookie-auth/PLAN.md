# Phase 11.0.1 Execution Plan: WebSocket Security & Fastify HttpOnly-Cookie Authentication (REVISED)

**Phase**: `11.0.1`  
**Milestone**: `v5.0 (Security, Student Lifecycle Integrity & Multi-Branch Correctness)`  
**Directives Addressed**: `STUB-006`  
**Dependencies**: None  

---

## Technical Context & Version-Specific Behavior

- **Installed Socket.IO Version**: `socket.io@4.8.3` (Engine.IO `~6.6.0`).
- **Installed Client Version**: `socket.io-client@4.8.3`.
- **Installed Fastify Cookie Version**: `@fastify/cookie@9.4.0` (exposing RFC-compliant `parse(cookieString)`).
- **Installed JWT Service**: `@nestjs/jwt@10.2.0` configured in `NotificationsModule` and `AttendanceModule` with `JWT_ACCESS_SECRET`.
- **Rejection Mechanism**: In Socket.IO v4.8+, namespace middleware (`namespace.use((socket, next) => ...)`) is the official, transport-independent rejection boundary. Calling `next(err)` with an `Error` and attaching `err.data = { code: 4001, reason: '...' }`:
  1. Emits a `CONNECT_ERROR` packet (`type: 44`) to the connecting client before handshake acceptance.
  2. Dispatches `socket.on('connect_error', (err) => { ... })` on the client with `err.message` and `err.data`.
  3. Never fires the server-side `connection` event and never calls `handleConnection` or message listeners.
  4. Avoids unreliable, transport-dependent mutations such as `client.conn.close()`.

---

## Affected Files

| File | Change Type | Description |
|---|---|---|
| `apps/backend/src/common/websockets/ws-cookie-auth.util.ts` | **NEW** | Centralized, RFC-compliant cookie extractor, JWT signature & claim validator, and Socket.IO namespace middleware. |
| `apps/backend/src/modules/notifications/notifications.gateway.ts` | **MODIFIED** | Implements `OnGatewayInit`, registers namespace auth middleware on `/notifications`, configures credentials-enabled CORS, auto-joins `user_${sub}`. |
| `apps/backend/src/modules/attendance/attendance.gateway.ts` | **MODIFIED** | Implements `OnGatewayInit`, registers namespace auth middleware on `/attendance`, configures credentials-enabled CORS, secures `joinBranch` with UUID validation and role/branch checks. |
| `apps/backend/src/modules/notifications/notifications.gateway.spec.ts` | **NEW** | Unit tests for cookie extraction, JWT signature/expiry validation, claim validation, absence of token fallback, and user room joining. |
| `apps/backend/src/modules/attendance/attendance.gateway.spec.ts` | **NEW** | Unit tests for attendance auth, branch UUID validation, and cross-branch room subscription access control. |
| `apps/backend/src/modules/notifications/ws-gateway.integration.spec.ts` | **NEW** | Integration test using a real Socket.IO client connecting to an ephemeral server verifying handshake rejection and cookie authentication. |
| `apps/backend/package.json` | **MODIFIED** | Updates `test` script to include new WebSocket unit and integration test specs. |
| `docs/docs.md` | **MODIFIED** | Documents WebSocket HttpOnly cookie handshake contract and namespaces (`/notifications`, `/attendance`). |
| `docs/decisions.md` | **MODIFIED** | Documents Architectural Decision #16: Socket.IO Namespace Middleware Authentication with HttpOnly Cookies. |

---

## Detailed Implementation Steps

### Step 1: Centralized WebSocket Cookie Authentication Utility
**File**: `apps/backend/src/common/websockets/ws-cookie-auth.util.ts`

1. **Extract Access Token**:
   - Parse `socket.handshake.headers.cookie` using `@fastify/cookie`'s `parse`.
   - Extract `cookies['accessToken']`.
   - **Strict Rule**: Do NOT read or accept `socket.handshake.auth?.token` or `socket.handshake.headers?.authorization`. If cookie header is missing or `accessToken` is absent, fail immediately.
2. **Cryptographic JWT Verification & Claim Type Checks**:
   - Verify token signature, expiry, and algorithm using `jwtService.verify<JwtPayload>(token)`.
   - Do NOT accept unverified or decoded-only payloads.
   - Catch `TokenExpiredError`: throw error with `code: 4001, reason: 'TOKEN_EXPIRED'`.
   - Catch `JsonWebTokenError`: throw error with `code: 4001, reason: 'INVALID_TOKEN'`.
   - Validate required claim types:
     - `payload.sub`: non-empty string (UUID).
     - `payload.email`: non-empty string.
     - `payload.role`: non-empty string matching valid system or staff role.
     - `payload.branchId`: string or undefined (SuperAdmin accounts may have optional/null branchId).
   - If claims are malformed: throw error with `code: 4001, reason: 'INVALID_CLAIMS'`.
3. **Socket.IO Namespace Middleware Factory**:
   - Provide `createWsAuthMiddleware(jwtService: JwtService, logger: Logger)`:
     ```ts
     export function createWsAuthMiddleware(jwtService: JwtService, logger: Logger) {
       return (socket: Socket, next: (err?: Error) => void) => {
         try {
           const user = authenticateSocketHandshake(socket, jwtService);
           socket.data.user = user;
           next();
         } catch (err: any) {
           logger.warn(`Rejected unauthorized WebSocket handshake from ${socket.id}: ${err.message}`);
           next(err);
         }
       };
     }
     ```

---

### Step 2: Refactor `NotificationsGateway`
**File**: `apps/backend/src/modules/notifications/notifications.gateway.ts`

1. **Gateway Configuration & CORS**:
   - Decorator:
     ```ts
     const FRONTEND_ORIGINS = process.env.CORS_ORIGIN
       ? process.env.CORS_ORIGIN.split(',').map((s) => s.trim()).filter(Boolean)
       : [process.env.FRONTEND_URL || 'http://localhost:3000', 'http://127.0.0.1:3000'];

     @WebSocketGateway({
       path: '/socket.io',
       namespace: '/notifications',
       cors: {
         origin: FRONTEND_ORIGINS,
         credentials: true,
       },
     })
     export class NotificationsGateway implements OnGatewayInit, OnGatewayConnection, OnGatewayDisconnect
     ```
2. **Lifecycle Hooks**:
   - Implement `afterInit(server: Server)`:
     - Register `server.use(createWsAuthMiddleware(this.jwtService, this.logger))`.
   - Implement `handleConnection(client: Socket)`:
     - `const user = client.data.user;`
     - If missing (defensive): `client.disconnect(true); return;`
     - Auto-join private user room: `client.join('user_' + user.sub)`.
     - Log authenticated connection.
   - Remove legacy manual string-split parsing and remove calls to `client.conn.close()`.

---

### Step 3: Refactor `AttendanceGateway`
**File**: `apps/backend/src/modules/attendance/attendance.gateway.ts`

1. **Gateway Configuration & CORS**:
   - Decorator:
     ```ts
     @WebSocketGateway({
       path: '/socket.io',
       namespace: '/attendance',
       cors: {
         origin: FRONTEND_ORIGINS,
         credentials: true,
       },
     })
     export class AttendanceGateway implements OnGatewayInit, OnGatewayConnection, OnGatewayDisconnect
     ```
2. **Lifecycle Hooks**:
   - Implement `afterInit(server: Server)`:
     - Register `server.use(createWsAuthMiddleware(this.jwtService, this.logger))`.
   - Implement `handleConnection(client: Socket)`:
     - Validates that `client.data.user` is attached by middleware.
3. **Hardened `handleJoinBranch` Event**:
   - Handler: `@SubscribeMessage('joinBranch')`
   - Validate `branchId`:
     - Must be valid string matching UUID v4 regex: `/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i`.
     - If invalid: emit `'error', { code: 'INVALID_BRANCH_ID', message: 'Invalid branch ID format' }` and return.
   - Enforce Server-Side Authorization:
     - `const user = client.data.user;`
     - If `!user`: emit `'error', { code: 'UNAUTHENTICATED', message: 'Unauthenticated' }` and return.
     - If `user.role === 'SUPER_ADMIN' || user.branchId === branchId`:
       - `client.join('branch_' + branchId)`.
       - `client.emit('joinedRoom', 'branch_' + branchId)`.
     - Else:
       - `client.emit('error', { code: 'FORBIDDEN', message: 'Unauthorized branch room access' })`.

---

### Step 4: Unit Test Suites

1. **Notifications Gateway Spec (`apps/backend/src/modules/notifications/notifications.gateway.spec.ts`)**:
   - Test 1: Rejects handshake when `handshake.headers.cookie` is absent -> returns `Error` with `data.code = 4001, reason = 'MISSING_COOKIE'`.
   - Test 2: Rejects handshake when cookie header exists but `accessToken` is missing -> returns `Error` with `data.code = 4001, reason = 'MISSING_TOKEN'`.
   - Test 3: Rejects handshake when client sends `auth: { token: '...' }` without cookie -> returns `Error` with `code: 4001` (asserts no fallback).
   - Test 4: Rejects handshake when token is malformed -> returns `Error` with `data.code = 4001, reason = 'INVALID_TOKEN'`.
   - Test 5: Rejects handshake when token is expired -> returns `Error` with `data.code = 4001, reason = 'TOKEN_EXPIRED'`.
   - Test 6: Rejects handshake when token claims are invalid (e.g. `sub` is not a string) -> returns `data.code = 4001, reason = 'INVALID_CLAIMS'`.
   - Test 7: Accepts valid `accessToken` cookie -> attaches `socket.data.user` and joins `user_${sub}` room.
2. **Attendance Gateway Spec (`apps/backend/src/modules/attendance/attendance.gateway.spec.ts`)**:
   - Test 1: Rejects handshake without valid cookie credentials.
   - Test 2: Accepts authenticated handshake with valid cookie credentials.
   - Test 3: Rejects `joinBranch` if branchId is not a valid UUID.
   - Test 4: Authorizes non-superadmin to join `branch_${branchId}` when `user.branchId === branchId`.
   - Test 5: Rejects non-superadmin joining cross-branch room when `user.branchId !== branchId`.
   - Test 6: Authorizes `SUPER_ADMIN` to join any branch room regardless of user `branchId`.

---

### Step 5: Real Socket.IO Client Integration Test
**File**: `apps/backend/src/modules/notifications/ws-gateway.integration.spec.ts`

- Spin up an ephemeral HTTP server on port `0` with a Socket.IO instance and the `NotificationsGateway` auth middleware and connection logic.
- Use real `socket.io-client` with `transports: ['websocket']`:
  - **Case 1 (Handshake Rejection)**: Connect without cookies.
    - Assert `connect_error` event is fired.
    - Assert `err.message` contains `"Unauthorized: No cookie header provided"`.
    - Assert `err.data.code === 4001`.
    - Assert `socket.connected === false`.
  - **Case 2 (Fallback Banned)**: Connect with `auth: { token: 'valid-jwt' }` but no cookie.
    - Assert `connect_error` is fired with `code: 4001`.
    - Assert `socket.connected === false`.
  - **Case 3 (Expired Token Rejection)**: Connect with expired cookie `accessToken`.
    - Assert `connect_error` is fired with `err.data.reason === 'TOKEN_EXPIRED'`.
    - Assert `socket.connected === false`.
  - **Case 4 (Successful Authentication)**: Connect with valid `accessToken` cookie (`extraHeaders: { Cookie: 'accessToken=' + token }`).
    - Assert `connect` event is fired and `socket.connected === true`.
    - Emit test notification from server to `user_${sub}`.
    - Assert client receives `notification.received` event with matching payload.
- Clean up: disconnect client and close server.

---

## Verification Commands & Acceptance Criteria

1. **Run Unit & Integration Tests**:
   ```bash
   pnpm --filter @nkc/backend test
   ```
   - Must pass all 17 existing tests + all new WebSocket unit & integration tests (25+ tests total, 0 failures).
2. **Run E2E Regression Sanity**:
   ```bash
   KEEP_TEST_DB=true npx playwright test apps/frontend/e2e/sanity.spec.ts --project=chromium
   ```
   - Must pass 100% green without test flakiness.
3. **Verify Dev Server Health**:
   ```bash
   curl -I http://localhost:3001/health/live
   curl -I http://localhost:3000/login
   ```
   - Both return HTTP 200 OK.
