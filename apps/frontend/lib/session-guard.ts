'use client';

const TAB_ID_KEY = 'nkc_tab_session_id';
const OPEN_TABS_KEY = 'nkc_open_tabs';
const SYNC_CHANNEL_NAME = 'nkc_session_sync';
const HEARTBEAT_INTERVAL_MS = 2000;
const STALE_TAB_THRESHOLD_MS = 10000;
const PING_WAIT_MS = 240;

type SessionSyncMessage =
  | { type: 'PING'; senderId: string }
  | { type: 'PONG'; senderId: string }
  | { type: 'LOGOUT' };

function readOpenTabs(): Map<string, number> {
  const cleaned = new Map<string, number>();
  if (typeof window === 'undefined') return cleaned;
  try {
    const raw = window.localStorage.getItem(OPEN_TABS_KEY);
    if (!raw) return cleaned;
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return cleaned;
    const now = Date.now();
    for (const [id, ts] of Object.entries(parsed as Record<string, unknown>)) {
      if (typeof ts === 'number' && Number.isFinite(ts) && now - ts <= STALE_TAB_THRESHOLD_MS) {
        cleaned.set(id, ts);
      }
    }
    return cleaned;
  } catch {
    return cleaned;
  }
}

function writeOpenTabs(map: Map<string, number>): void {
  if (typeof window === 'undefined') return;
  try {
    if (map.size === 0) {
      window.localStorage.removeItem(OPEN_TABS_KEY);
    } else {
      window.localStorage.setItem(OPEN_TABS_KEY, JSON.stringify(Object.fromEntries(map)));
    }
  } catch {
    // Ignore storage quota / privacy mode failures
  }
}

function registerTabHeartbeat(tabId: string): void {
  const current = readOpenTabs();
  current.set(tabId, Date.now());
  writeOpenTabs(current);
}

function unregisterTabHeartbeat(tabId: string): void {
  const current = readOpenTabs();
  current.delete(tabId);
  writeOpenTabs(current);
}

function ensureTabId(): string | null {
  if (typeof window === 'undefined') return null;
  try {
    let tabId = window.sessionStorage.getItem(TAB_ID_KEY);
    if (!tabId) {
      tabId =
        typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
          ? crypto.randomUUID()
          : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
      window.sessionStorage.setItem(TAB_ID_KEY, tabId);
    }
    return tabId;
  } catch {
    return null;
  }
}

export function markTabSessionActive(): void {
  const tabId = ensureTabId();
  if (tabId) {
    registerTabHeartbeat(tabId);
  }
}

export function clearTabSessionActive(broadcastLogout = true): void {
  if (typeof window === 'undefined') return;
  try {
    const tabId = window.sessionStorage.getItem(TAB_ID_KEY);
    if (tabId) {
      unregisterTabHeartbeat(tabId);
      window.sessionStorage.removeItem(TAB_ID_KEY);
    }
  } catch {
    // ignore
  }

  if (broadcastLogout && typeof BroadcastChannel !== 'undefined') {
    try {
      const channel = new BroadcastChannel(SYNC_CHANNEL_NAME);
      channel.postMessage({ type: 'LOGOUT' } satisfies SessionSyncMessage);
      channel.close();
    } catch {
      // ignore
    }
  }
}

async function hasLiveSiblingTab(probeId: string): Promise<boolean> {
  if (typeof window === 'undefined') return true;

  const openTabs = readOpenTabs();
  if (openTabs.size > 0) {
    return true;
  }

  if (typeof BroadcastChannel === 'undefined') {
    return false;
  }

  return new Promise<boolean>((resolve) => {
    let settled = false;
    let channel: BroadcastChannel | null = null;
    const timer = window.setTimeout(() => {
      if (!settled) {
        settled = true;
        channel?.close();
        resolve(false);
      }
    }, PING_WAIT_MS);

    try {
      channel = new BroadcastChannel(SYNC_CHANNEL_NAME);
      channel.onmessage = (event: MessageEvent<SessionSyncMessage>) => {
        if (event.data?.type === 'PONG' && event.data.senderId !== probeId && !settled) {
          settled = true;
          window.clearTimeout(timer);
          channel?.close();
          resolve(true);
        }
      };
      channel.postMessage({ type: 'PING', senderId: probeId } satisfies SessionSyncMessage);
    } catch {
      if (!settled) {
        settled = true;
        window.clearTimeout(timer);
        channel?.close();
        resolve(false);
      }
    }
  });
}

export interface SessionGuardOptions {
  enabled: boolean;
  onSessionExpired: () => void | Promise<void>;
  onRemoteLogout?: () => void;
}

/**
 * Coordinates browser-session authentication across open tabs:
 * - Refreshing the same tab preserves sessionStorage so the user remains signed in.
 * - Opening a duplicate/new tab while another tab is alive checks BroadcastChannel + heartbeat and stays signed in.
 * - Reopening the site after all tabs/windows were closed triggers clean backend logout + redirect to /login.
 */
export function initializeSessionGuard({
  enabled,
  onSessionExpired,
  onRemoteLogout,
}: SessionGuardOptions): () => void {
  if (!enabled || typeof window === 'undefined') {
    return () => {};
  }

  let disposed = false;
  let activeTabId: string | null = null;
  let heartbeatTimer: number | null = null;
  let channel: BroadcastChannel | null = null;

  const handlePageHide = () => {
    if (activeTabId) {
      unregisterTabHeartbeat(activeTabId);
    }
  };

  const startActiveTracking = (tabId: string) => {
    if (disposed) return;
    activeTabId = tabId;
    registerTabHeartbeat(tabId);

    heartbeatTimer = window.setInterval(() => {
      if (!disposed && activeTabId) {
        registerTabHeartbeat(activeTabId);
      }
    }, HEARTBEAT_INTERVAL_MS);

    window.addEventListener('pagehide', handlePageHide);

    if (typeof BroadcastChannel !== 'undefined') {
      try {
        channel = new BroadcastChannel(SYNC_CHANNEL_NAME);
        channel.onmessage = (event: MessageEvent<SessionSyncMessage>) => {
          if (disposed) return;
          if (event.data?.type === 'PING' && activeTabId && event.data.senderId !== activeTabId) {
            channel?.postMessage({ type: 'PONG', senderId: activeTabId } satisfies SessionSyncMessage);
          } else if (event.data?.type === 'LOGOUT') {
            unregisterTabHeartbeat(activeTabId ?? '');
            onRemoteLogout?.();
          }
        };
      } catch {
        // Ignore BroadcastChannel errors
      }
    }
  };

  const bootstrap = async () => {
    let existingTabId: string | null = null;
    try {
      existingTabId = window.sessionStorage.getItem(TAB_ID_KEY);
    } catch {
      existingTabId = null;
    }

    if (existingTabId) {
      startActiveTracking(existingTabId);
      return;
    }

    const probeId =
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID()
        : `${Date.now()}-${Math.random().toString(36).slice(2)}`;

    const siblingAlive = await hasLiveSiblingTab(probeId);
    if (disposed) return;

    if (!siblingAlive) {
      await onSessionExpired();
      return;
    }

    try {
      window.sessionStorage.setItem(TAB_ID_KEY, probeId);
    } catch {
      // ignore
    }
    startActiveTracking(probeId);
  };

  void bootstrap();

  return () => {
    disposed = true;
    if (heartbeatTimer !== null) {
      window.clearInterval(heartbeatTimer);
    }
    window.removeEventListener('pagehide', handlePageHide);
    if (channel) {
      channel.close();
      channel = null;
    }
  };
}
