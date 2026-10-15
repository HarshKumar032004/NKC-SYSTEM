import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import * as http from 'http';
import { Server as SocketIoServer } from 'socket.io';
import { io as createClient, Socket as ClientSocket } from 'socket.io-client';
import { JwtService } from '@nestjs/jwt';
import { createWsAuthMiddleware } from '../../common/websockets/ws-cookie-auth.util';

describe('WebSocket Cookie Authentication Integration (Real Socket.IO Client)', () => {
  const secret = 'super-secret-jwt-key-for-test-32-chars!!';
  const jwtService = new JwtService({ secret });

  let httpServer: http.Server;
  let ioServer: SocketIoServer;
  let serverPort: number;

  const validUser = {
    sub: 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
    email: 'integration@nkc.edu',
    role: 'STAFF',
    branchId: 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb',
  };

  before((t, done) => {
    httpServer = http.createServer();
    ioServer = new SocketIoServer(httpServer, {
      path: '/socket.io',
      cors: {
        origin: '*',
        credentials: true,
      },
    });

    const notifNamespace = ioServer.of('/notifications');
    notifNamespace.use(createWsAuthMiddleware(jwtService, { warn: () => {} } as any));

    notifNamespace.on('connection', (socket) => {
      const user = socket.data.user;
      if (user && user.sub) {
        socket.join(`user_${user.sub}`);
      }
    });

    httpServer.listen(0, '127.0.0.1', () => {
      const addr = httpServer.address() as any;
      serverPort = addr.port;
      done();
    });
  });

  after((t, done) => {
    ioServer.close(() => {
      httpServer.close(() => {
        done();
      });
    });
  });

  it('rejects connection when handshake provides no cookie header', (t, done) => {
    const client: ClientSocket = createClient(`http://127.0.0.1:${serverPort}/notifications`, {
      path: '/socket.io',
      transports: ['websocket'],
      autoConnect: true,
    });

    client.on('connect_error', (err: any) => {
      assert(err.message.includes('No cookie header provided'));
      assert.strictEqual(err.data?.code, 4001);
      assert.strictEqual(err.data?.reason, 'MISSING_COOKIE');
      assert.strictEqual(client.connected, false);
      client.disconnect();
      done();
    });

    client.on('connect', () => {
      client.disconnect();
      done(new Error('Connection should not have succeeded without cookie'));
    });
  });

  it('rejects connection when handshake provides auth.token without cookie', (t, done) => {
    const validToken = jwtService.sign(validUser);
    const client: ClientSocket = createClient(`http://127.0.0.1:${serverPort}/notifications`, {
      path: '/socket.io',
      transports: ['websocket'],
      auth: {
        token: validToken,
      },
      autoConnect: true,
    });

    client.on('connect_error', (err: any) => {
      assert(err.message.includes('No cookie header provided'));
      assert.strictEqual(err.data?.code, 4001);
      assert.strictEqual(client.connected, false);
      client.disconnect();
      done();
    });

    client.on('connect', () => {
      client.disconnect();
      done(new Error('Connection should not have succeeded with only auth.token'));
    });
  });

  it('rejects connection when accessToken cookie is expired', (t, done) => {
    const expiredToken = jwtService.sign(validUser, { expiresIn: '-5s' });
    const client: ClientSocket = createClient(`http://127.0.0.1:${serverPort}/notifications`, {
      path: '/socket.io',
      transports: ['websocket'],
      extraHeaders: {
        Cookie: `accessToken=${expiredToken}`,
      },
      autoConnect: true,
    });

    client.on('connect_error', (err: any) => {
      assert(err.message.includes('Token has expired'));
      assert.strictEqual(err.data?.code, 4001);
      assert.strictEqual(err.data?.reason, 'TOKEN_EXPIRED');
      assert.strictEqual(client.connected, false);
      client.disconnect();
      done();
    });

    client.on('connect', () => {
      client.disconnect();
      done(new Error('Connection should not have succeeded with expired token'));
    });
  });

  it('successfully authenticates with valid HttpOnly accessToken cookie and receives private event', (t, done) => {
    const validToken = jwtService.sign(validUser);
    const client: ClientSocket = createClient(`http://127.0.0.1:${serverPort}/notifications`, {
      path: '/socket.io',
      transports: ['websocket'],
      extraHeaders: {
        Cookie: `accessToken=${validToken}`,
      },
      autoConnect: true,
    });

    client.on('connect', () => {
      assert.strictEqual(client.connected, true);

      // Emit event from server to the user's private room
      const testEvent = { type: 'NOTIFICATION_TEST', message: 'Hello from authenticated server' };
      ioServer.of('/notifications').to(`user_${validUser.sub}`).emit('notification.received', testEvent);
    });

    client.on('notification.received', (payload: any) => {
      assert.deepStrictEqual(payload, {
        type: 'NOTIFICATION_TEST',
        message: 'Hello from authenticated server',
      });
      client.disconnect();
      done();
    });

    client.on('connect_error', (err) => {
      client.disconnect();
      done(new Error(`Unexpected connect_error: ${err.message}`));
    });
  });
});
