import { describe, it } from 'node:test';
import assert from 'node:assert';
import { CallHandler, ExecutionContext } from '@nestjs/common';
import { of } from 'rxjs';
import { TenantInterceptor } from '../tenant/tenant.interceptor';
import { JwtStrategy } from '../../auth/strategies/jwt.strategy';
import { CaslAbilityFactory } from '../../casl/casl-ability.factory';
import {
  getCachedPresignedUrl,
  invalidateActiveBranchCache,
  invalidateAuthUserCache,
  invalidateCachedPresignedUrl,
  invalidateRolePermissionsCache,
  runWithTimeout,
  setCachedPresignedUrl,
} from './hot-lookup-cache';

describe('HotLookupCache — Auth, Tenant & CASL Round-Trip Elimination', () => {
  const branchA = '11111111-1111-4111-8111-111111111111';
  const userId = '22222222-2222-4222-8222-222222222222';

  it('caches TenantInterceptor.findActiveBranch per Prisma instance and evicts cleanly on invalidateActiveBranchCache', async () => {
    let dbLookups = 0;
    const sharedPrisma: any = {
      branch: {
        findFirst: async ({ where }: any) => {
          dbLookups += 1;
          return { id: where.id, isActive: true };
        },
      },
    };
    const reflector: any = { getAllAndOverride: () => false };
    const interceptor = new TenantInterceptor(sharedPrisma, reflector);

    const makeCtx = () => {
      const request: any = {
        user: { id: userId, role: 'SUPER_ADMIN' },
        headers: { 'x-branch-id': branchA },
        query: {},
        body: {},
        params: {},
        id: 'req-cache-test',
      };
      return {
        switchToHttp: () => ({ getRequest: () => request }),
        getHandler: () => ({}),
        getClass: () => ({}),
      } as unknown as ExecutionContext;
    };
    const next: CallHandler = { handle: () => of({ ok: true }) };

    await (await interceptor.intercept(makeCtx(), next)).toPromise();
    await (await interceptor.intercept(makeCtx(), next)).toPromise();
    await (await interceptor.intercept(makeCtx(), next)).toPromise();
    assert.strictEqual(dbLookups, 1, 'Repeated requests must hit 60s active branch cache (0 extra DB queries)');

    invalidateActiveBranchCache(branchA);
    await (await interceptor.intercept(makeCtx(), next)).toPromise();
    assert.strictEqual(dbLookups, 2, 'Explicit branch invalidation must force fresh DB verification');
  });

  it('caches JwtStrategy user+branch lookup for 30s, batches Redis checks via mget, and never stalls on Redis timeouts', async () => {
    let userQueries = 0;
    let branchQueries = 0;
    let mgetCalls = 0;

    const mockPrisma: any = {
      user: {
        findUnique: async () => {
          userQueries += 1;
          return {
            id: userId,
            email: 'sa@nkc.test',
            name: 'Super Admin',
            phone: '9999999999',
            designation: 'Director',
            branchId: branchA,
            isActive: true,
            role: { name: 'SUPER_ADMIN', isSystem: true },
          };
        },
      },
      branch: {
        findUnique: async () => {
          branchQueries += 1;
          return { name: 'Main Campus', isActive: true };
        },
      },
    };

    const mockRedis: any = {
      mget: async () => {
        mgetCalls += 1;
        return [null, null];
      },
    };

    const mockConfig: any = {
      get: () => 'test-secret-key-min-32-chars-abcdef',
    };

    const strategy = new JwtStrategy(mockConfig, mockPrisma, mockRedis);
    const payload: any = { sub: userId, email: 'sa@nkc.test', jti: 'jti-1', iat: Math.floor(Date.now() / 1000) };

    const first = await strategy.validate(payload);
    const second = await strategy.validate(payload);

    assert.strictEqual(first.id, userId);
    assert.strictEqual(second.branchName, 'Main Campus');
    assert.strictEqual(mgetCalls, 2);
    assert.strictEqual(userQueries, 1, 'Second request must reuse cached auth user without DB lookup');
    assert.strictEqual(branchQueries, 1, 'Second request must reuse cached branch lookup');

    invalidateAuthUserCache(userId);
    await strategy.validate(payload);
    assert.strictEqual(userQueries, 2, 'Invalidated user cache must re-fetch from DB');

    // Verify runWithTimeout bounds stalled Redis promises
    const stalled = runWithTimeout(
      new Promise<string>(() => {
        // intentionally unresolved
      }),
      30,
      'test stalled redis',
    );
    const timedResult = await stalled;
    assert.strictEqual(timedResult.timedOut, true);
  });

  it('caches CaslAbilityFactory non-SUPER_ADMIN role permissions per Prisma instance', async () => {
    let roleQueries = 0;
    const mockPrisma: any = {
      role: {
        findUnique: async () => {
          roleQueries += 1;
          return {
            name: 'BRANCH_ADMIN',
            permissions: [{ permission: { action: 'read', resource: 'students' } }],
          };
        },
      },
    };

    const factory = new CaslAbilityFactory(mockPrisma);
    const userPayload: any = { sub: userId, role: 'BRANCH_ADMIN', branchId: branchA };

    const a1 = await factory.createForUser(userPayload);
    const a2 = await factory.createForUser(userPayload);

    assert.strictEqual(a1.can('read', 'Student'), true);
    assert.strictEqual(a2.can('read', 'Student'), true);
    assert.strictEqual(roleQueries, 1, 'Repeated CASL checks must reuse 60s cached role permissions');

    invalidateRolePermissionsCache('BRANCH_ADMIN');
    await factory.createForUser(userPayload);
    assert.strictEqual(roleQueries, 2);
  });

  it('caches R2 presigned GET URLs per client scope and invalidates across all scopes on photo/document update', () => {
    const s3ScopeA = { client: 'students' };
    const s3ScopeB = { client: 'id-cards' };
    const bucket = 'nkc-ims-vault';
    const key = 'r2/students/stu-1/photos/avatar-1.jpg';

    assert.strictEqual(getCachedPresignedUrl(s3ScopeA, bucket, key), undefined);
    setCachedPresignedUrl(s3ScopeA, bucket, key, 'https://r2.example.com/signed-a', 60_000);
    setCachedPresignedUrl(s3ScopeB, bucket, key, 'https://r2.example.com/signed-b', 60_000);

    assert.strictEqual(getCachedPresignedUrl(s3ScopeA, bucket, key), 'https://r2.example.com/signed-a');
    assert.strictEqual(getCachedPresignedUrl(s3ScopeB, bucket, key), 'https://r2.example.com/signed-b');

    invalidateCachedPresignedUrl(bucket, key);
    assert.strictEqual(getCachedPresignedUrl(s3ScopeA, bucket, key), undefined);
    assert.strictEqual(getCachedPresignedUrl(s3ScopeB, bucket, key), undefined);
  });
});
