export interface CachedActiveBranch {
  id: string;
}

export interface CachedAuthUser {
  id: string;
  email: string;
  name: string | null;
  phone: string | null;
  designation: string | null;
  role: string;
  branchId: string;
  branchName: string | null;
  isSystemRole: boolean;
  isActive: boolean;
  branchIsActive: boolean;
}

export interface CachedRolePermission {
  action: string;
  resource: string;
}

interface CacheEntry<T> {
  value: T;
  expiresAt: number;
}

class ScopedTtlCache<T> {
  private readonly storeByScope = new WeakMap<object, Map<string, CacheEntry<T>>>();
  private readonly activeMaps = new Set<WeakRef<Map<string, CacheEntry<T>>>>();
  private readonly defaultScope = {};

  constructor(private readonly maxEntriesPerScope: number) {}

  private resolveScope(scope?: object | null): object {
    return scope && typeof scope === 'object' ? scope : this.defaultScope;
  }

  private getMap(scope?: object | null): Map<string, CacheEntry<T>> {
    const resolved = this.resolveScope(scope);
    let map = this.storeByScope.get(resolved);
    if (!map) {
      map = new Map<string, CacheEntry<T>>();
      this.storeByScope.set(resolved, map);
      this.activeMaps.add(new WeakRef(map));
    }
    return map;
  }

  get(scope: object | null | undefined, key: string): T | undefined {
    const map = this.getMap(scope);
    const entry = map.get(key);
    if (!entry) return undefined;
    if (Date.now() >= entry.expiresAt) {
      map.delete(key);
      return undefined;
    }
    return entry.value;
  }

  set(scope: object | null | undefined, key: string, value: T, ttlMs: number): void {
    const map = this.getMap(scope);
    if (map.size >= this.maxEntriesPerScope && !map.has(key)) {
      const oldestKey = map.keys().next().value;
      if (oldestKey !== undefined) {
        map.delete(oldestKey);
      }
    }
    map.set(key, { value, expiresAt: Date.now() + ttlMs });
  }

  deleteKeyAllScopes(key: string): void {
    for (const ref of Array.from(this.activeMaps)) {
      const map = ref.deref();
      if (!map) {
        this.activeMaps.delete(ref);
        continue;
      }
      map.delete(key);
    }
  }

  deleteWhereAllScopes(predicate: (key: string, value: T) => boolean): void {
    for (const ref of Array.from(this.activeMaps)) {
      const map = ref.deref();
      if (!map) {
        this.activeMaps.delete(ref);
        continue;
      }
      for (const [key, entry] of Array.from(map.entries())) {
        if (predicate(key, entry.value)) {
          map.delete(key);
        }
      }
    }
  }

  clearAllScopes(): void {
    for (const ref of Array.from(this.activeMaps)) {
      const map = ref.deref();
      if (!map) {
        this.activeMaps.delete(ref);
        continue;
      }
      map.clear();
    }
  }
}

const ACTIVE_BRANCH_TTL_MS = 60_000;
const AUTH_USER_TTL_MS = 30_000;
const ROLE_PERMISSIONS_TTL_MS = 60_000;
const PRESIGNED_GET_URL_TTL_MS = 20 * 60 * 1000;

const activeBranchCache = new ScopedTtlCache<CachedActiveBranch>(500);
const authUserCache = new ScopedTtlCache<CachedAuthUser>(2000);
const rolePermissionsCache = new ScopedTtlCache<CachedRolePermission[]>(50);
const presignedUrlCache = new ScopedTtlCache<string>(3000);

export function getCachedActiveBranch(
  scope: object | null | undefined,
  branchId: string,
): CachedActiveBranch | undefined {
  return activeBranchCache.get(scope, branchId);
}

export function setCachedActiveBranch(
  scope: object | null | undefined,
  branchId: string,
  value: CachedActiveBranch,
): void {
  activeBranchCache.set(scope, branchId, value, ACTIVE_BRANCH_TTL_MS);
}

export function invalidateActiveBranchCache(branchId?: string): void {
  if (branchId) {
    activeBranchCache.deleteKeyAllScopes(branchId);
  } else {
    activeBranchCache.clearAllScopes();
  }
}

export function getCachedAuthUser(
  scope: object | null | undefined,
  userId: string,
): CachedAuthUser | undefined {
  return authUserCache.get(scope, userId);
}

export function setCachedAuthUser(
  scope: object | null | undefined,
  userId: string,
  value: CachedAuthUser,
): void {
  authUserCache.set(scope, userId, value, AUTH_USER_TTL_MS);
}

export function invalidateAuthUserCache(userId?: string): void {
  if (userId) {
    authUserCache.deleteKeyAllScopes(userId);
  } else {
    authUserCache.clearAllScopes();
  }
}

export function invalidateAuthBranchCache(branchId: string): void {
  authUserCache.deleteWhereAllScopes((_k, user) => user.branchId === branchId);
}

export function getCachedRolePermissions(
  scope: object | null | undefined,
  roleName: string,
): CachedRolePermission[] | undefined {
  return rolePermissionsCache.get(scope, roleName);
}

export function setCachedRolePermissions(
  scope: object | null | undefined,
  roleName: string,
  value: CachedRolePermission[],
): void {
  rolePermissionsCache.set(scope, roleName, value, ROLE_PERMISSIONS_TTL_MS);
}

export function invalidateRolePermissionsCache(roleName?: string): void {
  if (roleName) {
    rolePermissionsCache.deleteKeyAllScopes(roleName);
  } else {
    rolePermissionsCache.clearAllScopes();
  }
}

function buildPresignedCacheKey(bucketName: string, fileKey: string): string {
  return `${bucketName}:${fileKey}`;
}

export function getCachedPresignedUrl(
  scope: object | null | undefined,
  bucketName: string,
  fileKey: string,
): string | undefined {
  return presignedUrlCache.get(scope, buildPresignedCacheKey(bucketName, fileKey));
}

export function setCachedPresignedUrl(
  scope: object | null | undefined,
  bucketName: string,
  fileKey: string,
  signedUrl: string,
  ttlMs = PRESIGNED_GET_URL_TTL_MS,
): void {
  presignedUrlCache.set(scope, buildPresignedCacheKey(bucketName, fileKey), signedUrl, ttlMs);
}

export function invalidateCachedPresignedUrl(bucketName: string, fileKey?: string): void {
  if (fileKey) {
    presignedUrlCache.deleteKeyAllScopes(buildPresignedCacheKey(bucketName, fileKey));
  } else {
    presignedUrlCache.clearAllScopes();
  }
}

export async function runWithTimeout<T>(
  operation: Promise<T>,
  timeoutMs: number,
  timeoutLabel: string,
  logger?: { warn: (msg: string) => void },
): Promise<{ timedOut: boolean; failed: boolean; value: T | undefined }> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeoutPromise = new Promise<{ timedOut: true; failed: false; value: undefined }>(
    (resolve) => {
      timer = setTimeout(() => {
        logger?.warn(`${timeoutLabel} exceeded ${timeoutMs}ms timeout; continuing without stall`);
        resolve({ timedOut: true, failed: false, value: undefined });
      }, timeoutMs);
      if (typeof (timer as any)?.unref === 'function') {
        (timer as any).unref();
      }
    },
  );

  const guarded = operation
    .then((value) => ({ timedOut: false, failed: false, value }))
    .catch((err) => {
      logger?.warn(`${timeoutLabel} failed: ${err instanceof Error ? err.message : String(err)}`);
      return { timedOut: false, failed: true, value: undefined };
    })
    .finally(() => {
      if (timer) {
        clearTimeout(timer);
      }
    });

  return Promise.race([guarded, timeoutPromise]);
}
