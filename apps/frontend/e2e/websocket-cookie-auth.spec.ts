import { test, expect } from '@playwright/test';
import { io, Socket } from 'socket.io-client';
import { loginAsSuperAdmin } from './utils/auth';

const WS_BASE_URL = 'http://localhost:3001';

test.describe('WebSocket Cookie Authentication & Room Authorization (STUB-006 / REG-03)', () => {
  test('strictly rejects unauthenticated WebSocket handshake when cookie is missing', async () => {
    let connectError: any = null;
    let connected = false;

    const socket: Socket = io(`${WS_BASE_URL}/notifications`, {
      transports: ['websocket'],
      reconnection: false,
      timeout: 4000,
    });

    await new Promise<void>((resolve) => {
      socket.on('connect', () => {
        connected = true;
        socket.disconnect();
        resolve();
      });

      socket.on('connect_error', (err: any) => {
        connectError = err;
        socket.disconnect();
        resolve();
      });
    });

    expect(connected).toBe(false);
    expect(connectError).not.toBeNull();
    expect(connectError.message).toMatch(/Unauthorized: No cookie header provided/i);
    expect(connectError.data?.code).toBe(4001);
  });

  test('strictly rejects handshake.auth.token fallback when cookie is absent', async () => {
    let connectError: any = null;
    let connected = false;

    // Attempting to bypass cookie auth using auth.token
    const socket: Socket = io(`${WS_BASE_URL}/notifications`, {
      transports: ['websocket'],
      reconnection: false,
      timeout: 4000,
      auth: { token: 'unsupported.auth.token.fallback' },
    });

    await new Promise<void>((resolve) => {
      socket.on('connect', () => {
        connected = true;
        socket.disconnect();
        resolve();
      });

      socket.on('connect_error', (err: any) => {
        connectError = err;
        socket.disconnect();
        resolve();
      });
    });

    expect(connected).toBe(false);
    expect(connectError).not.toBeNull();
    expect(connectError.message).toMatch(/Unauthorized: No cookie header provided/i);
    expect(connectError.data?.code).toBe(4001);
  });

  test('strictly rejects handshake when accessToken cookie is malformed', async () => {
    let connectError: any = null;
    let connected = false;

    const socket: Socket = io(`${WS_BASE_URL}/notifications`, {
      transports: ['websocket'],
      reconnection: false,
      timeout: 4000,
      extraHeaders: {
        cookie: 'accessToken=malformed.invalid.token',
      },
    });

    await new Promise<void>((resolve) => {
      socket.on('connect', () => {
        connected = true;
        socket.disconnect();
        resolve();
      });

      socket.on('connect_error', (err: any) => {
        connectError = err;
        socket.disconnect();
        resolve();
      });
    });

    expect(connected).toBe(false);
    expect(connectError).not.toBeNull();
    expect(connectError.data?.code).toBe(4001);
  });

  test('successfully authenticates with valid HttpOnly accessToken cookie from browser context', async ({ page }) => {
    // 1. Log in as SuperAdmin to populate the browser's HttpOnly cookie jar
    await loginAsSuperAdmin(page);

    // 2. Poll cookie jar until accessToken is populated
    await expect.poll(async () => {
      const cookies = await page.context().cookies();
      return cookies.find((c) => c.name === 'accessToken')?.value;
    }).toBeDefined();

    const cookies = await page.context().cookies();
    const cookieHeader = cookies.map((c) => `${c.name}=${c.value}`).join('; ');
    expect(cookieHeader).toContain('accessToken=');

    // 3. Connect to /notifications namespace with the authentic HttpOnly cookie
    let connected = false;
    let socketId: string | undefined;

    const socket: Socket = io(`${WS_BASE_URL}/notifications`, {
      transports: ['websocket'],
      forceNew: true,
      reconnection: false,
      timeout: 6000,
      extraHeaders: {
        cookie: cookieHeader,
      },
    });

    await new Promise<void>((resolve, reject) => {
      socket.on('connect', () => {
        connected = true;
        socketId = socket.id;
        resolve();
      });

      socket.on('connect_error', (err: any) => {
        reject(err);
      });
    });

    expect(connected).toBe(true);
    expect(socketId).toBeDefined();

    socket.disconnect();
  });

  test('authorizes SuperAdmin to join branch room on /attendance namespace', async ({ page }) => {
    await loginAsSuperAdmin(page);

    await expect.poll(async () => {
      const cookies = await page.context().cookies();
      return cookies.find((c) => c.name === 'accessToken')?.value;
    }).toBeDefined();

    const cookies = await page.context().cookies();
    const cookieHeader = cookies.map((c) => `${c.name}=${c.value}`).join('; ');
    expect(cookieHeader).toContain('accessToken=');

    const socket: Socket = io(`${WS_BASE_URL}/attendance`, {
      transports: ['websocket'],
      forceNew: true,
      reconnection: false,
      timeout: 6000,
      extraHeaders: {
        cookie: cookieHeader,
      },
    });

    await new Promise<void>((resolve, reject) => {
      socket.on('connect', () => {
        resolve();
      });
      socket.on('connect_error', (err: any) => {
        reject(err);
      });
    });

    expect(socket.connected).toBe(true);

    // Emit join_branch with a valid UUID
    const testBranchId = '11111111-1111-1111-1111-111111111111';
    socket.emit('attendance:join_branch', { branchId: testBranchId });

    // Wait a brief tick to verify socket remains open without error disconnection
    await page.waitForTimeout(500);
    expect(socket.connected).toBe(true);

    socket.disconnect();
  });
});
