import { io, type ManagerOptions, type Socket, type SocketOptions } from 'socket.io-client';

export interface SocketUrlLocationLike {
  protocol?: string;
  hostname?: string;
  host?: string;
  origin?: string;
}

export interface ResolveSocketUrlOptions {
  wsUrl?: string;
  apiUrl?: string;
  location?: SocketUrlLocationLike | null;
}

const PLACEHOLDER_URL_PATTERN = /<[^>]+>|\$\{[^}]+\}/;

function normalizeSocketOrigin(rawCandidate: string, mustUseSecure: boolean, currentHostname?: string): string | null {
  const trimmed = rawCandidate.trim();
  if (!trimmed) return null;
  if (trimmed === 'undefined' || trimmed === 'null') return null;
  if (PLACEHOLDER_URL_PATTERN.test(trimmed)) return null;
  if (trimmed.startsWith('/') && !trimmed.startsWith('//')) return null;

  const withProtocol = trimmed.startsWith('//')
    ? `${mustUseSecure ? 'wss:' : 'http:'}${trimmed}`
    : trimmed;

  let parsed: URL;
  try {
    parsed = new URL(withProtocol);
  } catch {
    return null;
  }

  if (
    parsed.protocol !== 'http:' &&
    parsed.protocol !== 'https:' &&
    parsed.protocol !== 'ws:' &&
    parsed.protocol !== 'wss:'
  ) {
    return null;
  }

  const isLocalHost = parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1';
  const currentIsLocal = currentHostname === 'localhost' || currentHostname === '127.0.0.1';
  if (mustUseSecure && isLocalHost && currentHostname && !currentIsLocal) {
    return null;
  }

  const protocol = mustUseSecure ? 'wss:' : parsed.protocol;
  return `${protocol}//${parsed.host}`;
}

/**
 * Resolves the Socket.IO server origin safely across local HTTP dev and HTTPS production.
 * Never falls back to ws://localhost or unexpanded placeholders on HTTPS origins.
 */
export function resolveSocketBaseUrl(options?: ResolveSocketUrlOptions): string {
  const rawWsUrl = (options?.wsUrl ?? process.env.NEXT_PUBLIC_WS_URL ?? '').trim();
  const rawApiUrl = (options?.apiUrl ?? process.env.NEXT_PUBLIC_API_URL ?? '').trim();
  const loc =
    options?.location !== undefined
      ? options.location
      : typeof window !== 'undefined'
        ? window.location
        : null;

  const isHttpsPage = loc?.protocol === 'https:';
  const apiIsHttps = /^https:/i.test(rawApiUrl);
  const wsIsSecure = /^(https|wss):/i.test(rawWsUrl);
  const mustUseSecure = Boolean(isHttpsPage || apiIsHttps || wsIsSecure);

  if (rawWsUrl) {
    const normalizedWs = normalizeSocketOrigin(rawWsUrl, mustUseSecure, loc?.hostname);
    if (normalizedWs) return normalizedWs;
  }

  if (rawApiUrl) {
    const normalizedApi = normalizeSocketOrigin(rawApiUrl, mustUseSecure, loc?.hostname);
    if (normalizedApi) return normalizedApi;
  }

  if (loc) {
    if (isHttpsPage && loc.host) {
      return `wss://${loc.host}`;
    }

    if (loc.hostname === 'localhost' || loc.hostname === '127.0.0.1') {
      return `http://${loc.hostname}:3001`;
    }

    if (loc.origin && loc.origin !== 'null') {
      return mustUseSecure && loc.host ? `wss://${loc.host}` : loc.origin;
    }
  }

  return '';
}

/**
 * Identifies Socket.IO connection errors caused by unauthenticated or expired sessions (401 / 4001).
 */
export function isSocketAuthError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const err = error as {
    message?: unknown;
    description?: unknown;
    data?: { code?: unknown; status?: unknown; reason?: unknown };
    context?: { status?: unknown };
  };

  if (err.data?.code === 4001 || err.data?.status === 401) return true;
  if (err.description === 401 || err.context?.status === 401) return true;

  if (
    typeof err.data?.reason === 'string' &&
    /MISSING_COOKIE|MISSING_TOKEN|TOKEN_EXPIRED|INVALID_TOKEN|INVALID_CLAIMS/i.test(err.data.reason)
  ) {
    return true;
  }

  if (
    typeof err.message === 'string' &&
    /unauthorized|\b401\b|\b4001\b/i.test(err.message)
  ) {
    return true;
  }

  return false;
}

/**
 * Creates a configured Socket.IO client for a backend namespace that:
 * - Enforces wss:// when running on HTTPS or https:// API endpoints
 * - Bounds transient retries and stops reconnection immediately on 401 / 4001 auth failures
 */
export function createAppSocket(
  namespace: string,
  options?: Partial<ManagerOptions & SocketOptions>,
): Socket | null {
  const baseUrl = resolveSocketBaseUrl();
  if (!baseUrl) return null;

  const normalizedNamespace = namespace.startsWith('/') ? namespace : `/${namespace}`;
  const socket = io(`${baseUrl}${normalizedNamespace}`, {
    path: '/socket.io',
    withCredentials: true,
    transports: ['websocket'],
    reconnectionAttempts: 3,
    reconnectionDelay: 2000,
    reconnectionDelayMax: 10000,
    ...options,
  });

  socket.on('connect_error', (err) => {
    if (isSocketAuthError(err)) {
      socket.io.opts.reconnection = false;
      socket.disconnect();
    }
  });

  return socket;
}
