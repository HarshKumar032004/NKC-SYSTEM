# Phase 11.0.1 Execution Plan: WebSocket Security & Fastify HttpOnly-Cookie Authentication

This phase initiates Milestone v5.0 ("Security, Student Lifecycle Integrity & Multi-Branch Correctness") by addressing **STUB-006**. It aligns all backend Socket.IO gateways with NKC IMS's core authentication architecture: authenticating WebSocket connections exclusively via Fastify HttpOnly `accessToken` cookies, banning insecure client-readable token fallbacks, configuring credentials-enabled CORS, enforcing standard rejection close codes (`4001`), and securing private user and branch room subscriptions.

---

## Step 1: WebSocket Cookie Authentication Utility

1. **Create `apps/backend/src/common/websockets/ws-cookie-auth.util.ts`**:
   - Use `@fastify/cookie`'s `parse` function to parse `client.handshake.headers.cookie`.
   - Implement `extractAccessTokenFromSocket(client: Socket): string | null`:
     - Reads `client.handshake.headers.cookie`.
     - Returns `cookies['accessToken'] || null`.
     - **Strict Enforcement**: Do NOT accept `handshake.auth.token` or `handshake.headers.authorization` as a fallback. Browser clients must connect purely with HttpOnly cookies.
   - Implement `authenticateSocket(client: Socket, jwtService: JwtService): JwtPayload`:
     - Calls `extractAccessTokenFromSocket(client)`. If null, throws an error: `"Unauthorized: No accessToken cookie provided"`.
     - Validates token via `jwtService.verify<JwtPayload>(token)`.
     - Validates required claims: `sub`, `email`, `role`.
     - Returns decoded `JwtPayload`.
   - Implement `disconnectUnauthorized(client: Socket, reason: string)`:
     - Uses Socket.IO close mechanism to terminate connection with close code `4001` (`Unauthorized`):
       ```ts
       if (client.conn && typeof (client.conn as any).close === 'function') {
         try {
           (client.conn as any).close(4001, reason);
         } catch {
           client.disconnect(true);
         }
       } else {
         client.emit('error', reason);
         client.disconnect(true);
       }
       ```

---

## Step 2: Hardening `NotificationsGateway` (`apps/backend/src/modules/notifications/notifications.gateway.ts`)

1. **Gateway Configuration & CORS**:
   - Configure `@WebSocketGateway`:
     - `path`: `'/socket.io'`
     - `namespace`: `'/notifications'`
     - `cors`:
       - `origin`: Explicit array matching `FRONTEND_URL` or `CORS_ORIGIN` (e.g. `['http://localhost:3000', 'http://127.0.0.1:3000']`).
       - `credentials`: `true`
2. **Connection Lifecycle**:
   - In `handleConnection(client: Socket)`:
     - Call `authenticateSocket(client, this.jwtService)`.
     - If authentication fails (missing, malformed, expired, invalid signature):
       - Log error via `Logger`.
       - Execute `disconnectUnauthorized(client, err.message)`.
       - Return early.
     - On successful verification:
       - Attach decoded payload to `client.data.user = payload`.
       - Join private user room: `client.join('user_' + payload.sub)`.
       - Log connection with client ID and user ID.
3. **Module Wiring**:
   - In `apps/backend/src/modules/notifications/notifications.module.ts`:
     - Ensure `JwtModule` is imported and exported as needed.

---

## Step 3: Hardening `AttendanceGateway` (`apps/backend/src/modules/attendance/attendance.gateway.ts`)

1. **Gateway Configuration & CORS**:
   - Configure `@WebSocketGateway`:
     - `path`: `'/socket.io'`
     - `namespace`: `'/attendance'`
     - `cors`:
       - `origin`: Explicit array matching `FRONTEND_URL` or `CORS_ORIGIN`.
       - `credentials`: `true`
2. **Connection Lifecycle**:
   - In `handleConnection(client: Socket)`:
     - Call `authenticateSocket(client, this.jwtService)`.
     - On authentication failure:
       - Execute `disconnectUnauthorized(client, err.message)`.
       - Return early.
     - On success:
       - Attach decoded payload to `client.data.user = payload`.
3. **Branch Room Authorization**:
   - In `handleJoinBranch(client: Socket, branchId: string)`:
     - Read `user = client.data.user`.
     - If `user.role === 'SUPER_ADMIN' || user.branchId === branchId`:
       - `client.join('branch_' + branchId)`.
       - `client.emit('joinedRoom', 'branch_' + branchId)`.
     - Else:
       - `client.emit('error', 'Unauthorized branch room access')`.
4. **Module Wiring**:
   - In `apps/backend/src/modules/attendance/attendance.module.ts`:
     - Ensure `JwtModule` is properly imported so `JwtService` can be injected into `AttendanceGateway`.

---

## Step 4: Automated Unit & Regression Tests

1. **Notifications Gateway Test Suite (`apps/backend/src/modules/notifications/notifications.gateway.spec.ts`)**:
   - Test 1: Rejects connection when cookie header is missing (close code `4001`).
   - Test 2: Rejects connection when cookie header has no `accessToken` (close code `4001`).
   - Test 3: Rejects connection when `accessToken` is malformed (close code `4001`).
   - Test 4: Rejects connection when `accessToken` is expired (close code `4001`).
   - Test 5: Rejects connection when `handshake.auth.token` is provided without a cookie (enforcing no auth token fallback).
   - Test 6: Accepts connection with valid `accessToken` cookie, attaches user data, and joins `user_${sub}` room.
2. **Attendance Gateway Test Suite (`apps/backend/src/modules/attendance/attendance.gateway.spec.ts`)**:
   - Test 1: Rejects unauthenticated connections.
   - Test 2: Accepts authenticated connection with cookie.
   - Test 3: Authorizes non-superadmin to join their assigned branch room.
   - Test 4: Rejects non-superadmin attempting to join a cross-branch room.
   - Test 5: Authorizes `SUPER_ADMIN` to join any branch room.
3. **Package & tsconfig Integration**:
   - Update `apps/backend/package.json` test script to include the new gateway spec files.

---

## Step 5: Verification & Regression Gate

1. **Run Backend Unit Suite**:
   `pnpm --filter @nkc/backend test`
   - Assert all 17 existing tests + new gateway tests pass 100% green.
2. **Dev Server Health Check**:
   - Check `curl http://localhost:3001/health/live` returns HTTP 200.
   - Check `curl http://localhost:3000/login` returns HTTP 200.
