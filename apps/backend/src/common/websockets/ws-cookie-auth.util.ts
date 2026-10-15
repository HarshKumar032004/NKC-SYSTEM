import { Socket } from 'socket.io';
import { JwtService } from '@nestjs/jwt';
import { Logger } from '@nestjs/common';
import { JwtPayload } from '../../auth/interfaces/jwt-payload.interface';

// eslint-disable-next-line @typescript-eslint/no-var-requires
const { parse: parseCookies } = require('@fastify/cookie') as {
  parse: (str: string, opt?: any) => Record<string, string>;
};

export interface WsAuthErrorData {
  code: number;
  reason: 'MISSING_COOKIE' | 'MISSING_TOKEN' | 'TOKEN_EXPIRED' | 'INVALID_TOKEN' | 'INVALID_CLAIMS';
}

export class WsAuthException extends Error {
  data: WsAuthErrorData;

  constructor(message: string, data: WsAuthErrorData) {
    super(message);
    this.name = 'WsAuthException';
    this.data = data;
    Object.setPrototypeOf(this, WsAuthException.prototype);
  }
}

/**
 * Extracts and cryptographically verifies the Fastify HttpOnly `accessToken`
 * cookie from a Socket.IO handshake request.
 *
 * Enforces strict cookie authentication: does NOT fall back to client-supplied
 * `handshake.auth.token` or `Authorization` headers.
 */
export function authenticateSocketHandshake(socket: Socket, jwtService: JwtService): JwtPayload {
  const cookieHeader = socket.handshake.headers?.cookie;
  if (!cookieHeader || typeof cookieHeader !== 'string') {
    throw new WsAuthException('Unauthorized: No cookie header provided', {
      code: 4001,
      reason: 'MISSING_COOKIE',
    });
  }

  const cookies = parseCookies(cookieHeader);
  const token = cookies['accessToken'];

  if (!token || typeof token !== 'string' || !token.trim()) {
    throw new WsAuthException('Unauthorized: No accessToken cookie provided', {
      code: 4001,
      reason: 'MISSING_TOKEN',
    });
  }

  let payload: JwtPayload;
  try {
    payload = jwtService.verify<JwtPayload>(token);
  } catch (err: any) {
    const isExpired = err?.name === 'TokenExpiredError';
    throw new WsAuthException(
      isExpired ? 'Unauthorized: Token has expired' : 'Unauthorized: Invalid token signature or malformed token',
      {
        code: 4001,
        reason: isExpired ? 'TOKEN_EXPIRED' : 'INVALID_TOKEN',
      },
    );
  }

  if (
    typeof payload !== 'object' ||
    !payload ||
    typeof payload.sub !== 'string' ||
    !payload.sub.trim() ||
    typeof payload.email !== 'string' ||
    !payload.email.trim() ||
    typeof payload.role !== 'string' ||
    !payload.role.trim()
  ) {
    throw new WsAuthException('Unauthorized: Invalid token claims', {
      code: 4001,
      reason: 'INVALID_CLAIMS',
    });
  }

  return payload;
}

/**
 * Returns a Socket.IO namespace authentication middleware that rejects
 * unauthorized handshakes prior to connection acceptance.
 */
export function createWsAuthMiddleware(jwtService: JwtService, logger: Logger) {
  return (socket: Socket, next: (err?: Error) => void) => {
    try {
      const user = authenticateSocketHandshake(socket, jwtService);
      socket.data.user = user;
      next();
    } catch (err: any) {
      logger.warn(`Rejected unauthorized WebSocket connection from ${socket.id}: ${err.message}`);
      next(err);
    }
  };
}
