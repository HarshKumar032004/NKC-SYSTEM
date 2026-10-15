import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  authenticateSocketHandshake,
  createWsAuthMiddleware,
  WsAuthException,
} from '../../common/websockets/ws-cookie-auth.util';
import { NotificationsGateway } from './notifications.gateway';
import { JwtService } from '@nestjs/jwt';

describe('NotificationsGateway & WebSocket Cookie Authentication', () => {
  const secret = 'test-jwt-access-secret-32-chars-long!!';
  const jwtService = new JwtService({ secret });

  const validPayload = {
    sub: '11111111-1111-1111-1111-111111111111',
    email: 'admin@nkc.edu',
    role: 'SUPER_ADMIN',
    branchId: '22222222-2222-2222-2222-222222222222',
  };

  it('rejects connection when handshake cookie header is missing', () => {
    const mockSocket: any = {
      id: 'sock-1',
      handshake: {
        headers: {},
      },
      data: {},
    };

    assert.throws(
      () => authenticateSocketHandshake(mockSocket, jwtService),
      (err: any) => {
        assert(err instanceof WsAuthException);
        assert.strictEqual(err.data.code, 4001);
        assert.strictEqual(err.data.reason, 'MISSING_COOKIE');
        assert.strictEqual(err.message, 'Unauthorized: No cookie header provided');
        return true;
      },
    );
  });

  it('rejects connection when cookie header contains other cookies but no accessToken', () => {
    const mockSocket: any = {
      id: 'sock-2',
      handshake: {
        headers: {
          cookie: 'theme=dark; session=abc1234',
        },
      },
      data: {},
    };

    assert.throws(
      () => authenticateSocketHandshake(mockSocket, jwtService),
      (err: any) => {
        assert(err instanceof WsAuthException);
        assert.strictEqual(err.data.code, 4001);
        assert.strictEqual(err.data.reason, 'MISSING_TOKEN');
        assert.strictEqual(err.message, 'Unauthorized: No accessToken cookie provided');
        return true;
      },
    );
  });

  it('strictly rejects auth.token fallback when cookie is absent', () => {
    const validToken = jwtService.sign(validPayload);
    const mockSocket: any = {
      id: 'sock-3',
      handshake: {
        headers: {
          authorization: `Bearer ${validToken}`,
        },
        auth: {
          token: validToken,
        },
      },
      data: {},
    };

    // Even though handshake.auth.token and Authorization header are provided,
    // cookie authentication MUST be strictly required.
    assert.throws(
      () => authenticateSocketHandshake(mockSocket, jwtService),
      (err: any) => {
        assert(err instanceof WsAuthException);
        assert.strictEqual(err.data.code, 4001);
        assert.strictEqual(err.data.reason, 'MISSING_COOKIE');
        return true;
      },
    );
  });

  it('rejects connection when accessToken cookie is malformed', () => {
    const mockSocket: any = {
      id: 'sock-4',
      handshake: {
        headers: {
          cookie: 'accessToken=not-a-valid-jwt-token-string',
        },
      },
      data: {},
    };

    assert.throws(
      () => authenticateSocketHandshake(mockSocket, jwtService),
      (err: any) => {
        assert(err instanceof WsAuthException);
        assert.strictEqual(err.data.code, 4001);
        assert.strictEqual(err.data.reason, 'INVALID_TOKEN');
        assert.strictEqual(err.message, 'Unauthorized: Invalid token signature or malformed token');
        return true;
      },
    );
  });

  it('rejects connection when accessToken cookie is expired', () => {
    // Generate expired token (-10s)
    const expiredToken = jwtService.sign(validPayload, { expiresIn: '-10s' });
    const mockSocket: any = {
      id: 'sock-5',
      handshake: {
        headers: {
          cookie: `accessToken=${expiredToken}`,
        },
      },
      data: {},
    };

    assert.throws(
      () => authenticateSocketHandshake(mockSocket, jwtService),
      (err: any) => {
        assert(err instanceof WsAuthException);
        assert.strictEqual(err.data.code, 4001);
        assert.strictEqual(err.data.reason, 'TOKEN_EXPIRED');
        assert.strictEqual(err.message, 'Unauthorized: Token has expired');
        return true;
      },
    );
  });

  it('rejects connection when token claims are malformed', () => {
    // Missing sub claim
    const invalidClaimsToken = jwtService.sign({ email: 'bad@nkc.edu', role: 'STAFF' });
    const mockSocket: any = {
      id: 'sock-6',
      handshake: {
        headers: {
          cookie: `accessToken=${invalidClaimsToken}`,
        },
      },
      data: {},
    };

    assert.throws(
      () => authenticateSocketHandshake(mockSocket, jwtService),
      (err: any) => {
        assert(err instanceof WsAuthException);
        assert.strictEqual(err.data.code, 4001);
        assert.strictEqual(err.data.reason, 'INVALID_CLAIMS');
        assert.strictEqual(err.message, 'Unauthorized: Invalid token claims');
        return true;
      },
    );
  });

  it('successfully authenticates valid accessToken cookie and returns payload', () => {
    const validToken = jwtService.sign(validPayload);
    const mockSocket: any = {
      id: 'sock-7',
      handshake: {
        headers: {
          cookie: `accessToken=${validToken}; otherCookie=123`,
        },
      },
      data: {},
    };

    const payload = authenticateSocketHandshake(mockSocket, jwtService);
    assert.strictEqual(payload.sub, validPayload.sub);
    assert.strictEqual(payload.email, validPayload.email);
    assert.strictEqual(payload.role, validPayload.role);
    assert.strictEqual(payload.branchId, validPayload.branchId);
  });

  it('namespace middleware attaches user and calls next on success', (t, done) => {
    const validToken = jwtService.sign(validPayload);
    const mockSocket: any = {
      id: 'sock-8',
      handshake: {
        headers: {
          cookie: `accessToken=${validToken}`,
        },
      },
      data: {},
    };

    const middleware = createWsAuthMiddleware(jwtService, { warn: () => {} } as any);
    middleware(mockSocket, (err?: Error) => {
      assert.strictEqual(err, undefined);
      assert.deepStrictEqual(mockSocket.data.user.sub, validPayload.sub);
      done();
    });
  });

  it('namespace middleware intercepts error and passes to next on failure', (t, done) => {
    const mockSocket: any = {
      id: 'sock-9',
      handshake: {
        headers: {},
      },
      data: {},
    };

    const middleware = createWsAuthMiddleware(jwtService, { warn: () => {} } as any);
    middleware(mockSocket, (err?: any) => {
      assert(err instanceof WsAuthException);
      assert.strictEqual(err.data.code, 4001);
      assert.strictEqual(err.data.reason, 'MISSING_COOKIE');
      done();
    });
  });

  it('NotificationsGateway handleConnection auto-joins user private room', () => {
    const gateway = new NotificationsGateway(jwtService);
    const joinedRooms: string[] = [];

    const mockSocket: any = {
      id: 'sock-10',
      data: {
        user: validPayload,
      },
      join: (room: string) => {
        joinedRooms.push(room);
      },
      disconnect: () => {},
    };

    gateway.handleConnection(mockSocket);
    assert.deepStrictEqual(joinedRooms, [`user_${validPayload.sub}`]);
  });

  it('NotificationsGateway emitInAppNotification emits to user private room', () => {
    const gateway = new NotificationsGateway(jwtService);
    let targetedRoom = '';
    let emittedEvent = '';
    let emittedPayload: any = null;

    gateway.server = {
      to: (room: string) => {
        targetedRoom = room;
        return {
          emit: (event: string, payload: any) => {
            emittedEvent = event;
            emittedPayload = payload;
          },
        };
      },
    } as any;

    const testPayload = { type: 'REPORT_EXPORT_READY', metadata: { url: 'https://r2.nkc.edu/export.csv' } };
    gateway.emitInAppNotification(validPayload.sub, testPayload);

    assert.strictEqual(targetedRoom, `user_${validPayload.sub}`);
    assert.strictEqual(emittedEvent, 'notification.received');
    assert.deepStrictEqual(emittedPayload, testPayload);
  });
});
