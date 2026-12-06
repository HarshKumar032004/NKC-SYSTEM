import { describe, it } from 'node:test';
import assert from 'node:assert';
import { ExecutionContext, CallHandler, BadRequestException, ForbiddenException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { of } from 'rxjs';
import { TenantInterceptor } from './tenant.interceptor';
import { tenantAls } from './tenant.context';
import { ALLOW_GLOBAL_BRANCH_ACCESS_KEY } from '../decorators/allow-global-branch-access.decorator';
import { ALLOW_TARGET_BRANCH_OVERRIDE_KEY } from '../decorators/allow-target-branch-override.decorator';

function createMockContext(options: {
  user?: any;
  headers?: Record<string, string>;
  query?: Record<string, string>;
  body?: Record<string, any>;
  params?: Record<string, string>;
  isGlobalRoute?: boolean;
  allowTargetBranchOverride?: boolean;
}): { context: ExecutionContext; request: any; reflector: Reflector } {
  const request: any = {
    id: 'req-test-123',
    user: options.user,
    headers: options.headers || {},
    query: options.query || {},
    body: options.body || {},
    params: options.params || {},
  };

  const handler = () => {};
  const cls = class TestController {};

  const reflector: any = {
    getAllAndOverride: (key: string) => {
      if (key === ALLOW_GLOBAL_BRANCH_ACCESS_KEY) {
        return options.isGlobalRoute === true;
      }
      if (key === ALLOW_TARGET_BRANCH_OVERRIDE_KEY) {
        return options.allowTargetBranchOverride === true;
      }
      return undefined;
    },
  };

  const context: any = {
    switchToHttp: () => ({
      getRequest: () => request,
    }),
    getHandler: () => handler,
    getClass: () => cls,
  };

  return { context, request, reflector };
}

const mockNext: CallHandler = {
  handle: () => of({ success: true }),
};

describe('TenantInterceptor & Multi-Branch Tenancy Context', () => {
  const branchA = '11111111-1111-1111-1111-111111111111';
  const branchB = '22222222-2222-2222-2222-222222222222';
  const inactiveBranch = '55555555-5555-5555-5555-555555555555';

  const mockPrisma: any = {
    branch: {
      findFirst: async ({ where }: { where: { id: string; isActive?: boolean } }) => {
        if (where.id === inactiveBranch && where.isActive === true) {
          return null;
        }
        if (where.id === branchA || where.id === branchB) {
          return { id: where.id, name: 'Test Branch', isActive: true };
        }
        return null;
      },
      findUnique: async ({ where }: { where: { id: string } }) => {
        if (where.id === branchA || where.id === branchB) {
          return { id: where.id, name: 'Test Branch' };
        }
        return null;
      },
    },
  };

  it('runs tenantAls with requestId only for unauthenticated public requests', async () => {
    const { context } = createMockContext({ user: undefined });
    const interceptor = new TenantInterceptor(mockPrisma);

    let observedContext: any;
    const next: CallHandler = {
      handle: () => {
        observedContext = tenantAls.getStore();
        return of(true);
      },
    };

    await (await interceptor.intercept(context, next)).toPromise();
    assert.strictEqual(observedContext?.requestId, 'req-test-123');
    assert.strictEqual(observedContext?.branchId, undefined);
    assert.strictEqual(observedContext?.bypassRls, undefined);
  });

  it('rejects conflicting branch identifiers across header and query with 400 Bad Request', async () => {
    const { context } = createMockContext({
      user: { id: 'u1', role: 'SUPER_ADMIN' },
      headers: { 'x-branch-id': branchA },
      query: { branchId: branchB },
    });
    const interceptor = new TenantInterceptor(mockPrisma);

    await assert.rejects(
      async () => interceptor.intercept(context, mockNext),
      (err: any) => {
        assert(err instanceof BadRequestException);
        assert(err.message.includes('Conflicting branch identifiers'));
        return true;
      },
    );
  });

  it('rejects malformed branch UUID syntax with 400 Bad Request', async () => {
    const { context } = createMockContext({
      user: { id: 'u1', role: 'SUPER_ADMIN' },
      headers: { 'x-branch-id': 'invalid-uuid-123' },
    });
    const interceptor = new TenantInterceptor(mockPrisma);

    await assert.rejects(
      async () => interceptor.intercept(context, mockNext),
      (err: any) => {
        assert(err instanceof BadRequestException);
        assert(err.message.includes('Invalid branch ID format'));
        return true;
      },
    );
  });

  it('rejects SuperAdmin request when target branch does not exist in database', async () => {
    const nonExistentBranch = '99999999-9999-4999-a999-999999999999';
    const { context } = createMockContext({
      user: { id: 'u1', role: 'SUPER_ADMIN' },
      headers: { 'x-branch-id': nonExistentBranch },
    });
    const interceptor = new TenantInterceptor(mockPrisma);

    await assert.rejects(
      async () => interceptor.intercept(context, mockNext),
      (err: any) => {
        assert(err instanceof BadRequestException);
        assert(err.message.includes('Active branch does not exist'));
        return true;
      },
    );
  });

  it('rejects SuperAdmin request when target branch is inactive (isActive: false)', async () => {
    const { context } = createMockContext({
      user: { id: 'u1', role: 'SUPER_ADMIN' },
      headers: { 'x-branch-id': inactiveBranch },
    });
    const interceptor = new TenantInterceptor(mockPrisma);

    await assert.rejects(
      async () => interceptor.intercept(context, mockNext),
      (err: any) => {
        assert(err instanceof BadRequestException);
        assert(err.message.includes('Active branch does not exist'));
        return true;
      },
    );
  });

  it('establishes tenantAls context with requestedBranchId and bypassRls: false DURING the active branch lookup', async () => {
    let capturedLookupContext: any = null;
    const trackingPrisma: any = {
      branch: {
        findFirst: async ({ where }: any) => {
          capturedLookupContext = tenantAls.getStore();
          return { id: where.id, name: 'Test Branch', isActive: true };
        },
      },
    };

    const { context, reflector } = createMockContext({
      user: { id: 'u1', role: 'SUPER_ADMIN' },
      headers: { 'x-branch-id': branchA },
    });
    const interceptor = new TenantInterceptor(trackingPrisma, reflector);

    await (await interceptor.intercept(context, mockNext)).toPromise();

    assert.ok(capturedLookupContext, 'tenantAls must be active during active branch existence query');
    assert.strictEqual(capturedLookupContext.branchId, branchA);
    assert.strictEqual(capturedLookupContext.bypassRls, false);
  });

  it('attaches request.activeBranchId and binds tenantAls with bypassRls: false for SuperAdmin with valid branch', async () => {
    const { context, request, reflector } = createMockContext({
      user: { id: 'u1', role: 'SUPER_ADMIN' },
      headers: { 'x-branch-id': branchA },
    });
    const interceptor = new TenantInterceptor(mockPrisma, reflector);

    let capturedContext: any;
    const next: CallHandler = {
      handle: () => {
        capturedContext = tenantAls.getStore();
        return of({ ok: true });
      },
    };

    const result$ = await interceptor.intercept(context, next);
    await result$.toPromise();

    assert.strictEqual(request.activeBranchId, branchA);
    assert.strictEqual(capturedContext.branchId, branchA);
    assert.strictEqual(capturedContext.bypassRls, false);
    assert.strictEqual(capturedContext.requestId, 'req-test-123');
  });

  it('permits SuperAdmin to omit branch on approved global route and sets bypassRls: true', async () => {
    const { context, request, reflector } = createMockContext({
      user: { id: 'u1', role: 'SUPER_ADMIN' },
      isGlobalRoute: true,
    });
    const interceptor = new TenantInterceptor(mockPrisma, reflector);

    let capturedContext: any;
    const next: CallHandler = {
      handle: () => {
        capturedContext = tenantAls.getStore();
        return of({ ok: true });
      },
    };

    const result$ = await interceptor.intercept(context, next);
    await result$.toPromise();

    assert.strictEqual(request.activeBranchId, undefined);
    assert.strictEqual(capturedContext.branchId, undefined);
    assert.strictEqual(capturedContext.bypassRls, true);
  });

  it('rejects SuperAdmin omitting active branch on branch-scoped route without global authorization', async () => {
    const { context, reflector } = createMockContext({
      user: { id: 'u1', role: 'SUPER_ADMIN' },
      isGlobalRoute: false,
    });
    const interceptor = new TenantInterceptor(mockPrisma, reflector);

    await assert.rejects(
      async () => interceptor.intercept(context, mockNext),
      (err: any) => {
        assert(err instanceof BadRequestException);
        assert(err.message.includes('SUPER_ADMIN must explicitly provide an active branch'));
        return true;
      },
    );
  });

  it('rejects non-SuperAdmin attempting cross-branch access with 403 Forbidden', async () => {
    const { context } = createMockContext({
      user: { id: 'staff-1', role: 'BRANCH_ADMIN', branchId: branchA },
      headers: { 'x-branch-id': branchB }, // Spoofing another branch
    });
    const interceptor = new TenantInterceptor(mockPrisma);

    await assert.rejects(
      async () => interceptor.intercept(context, mockNext),
      (err: any) => {
        assert(err instanceof ForbiddenException);
        assert(err.message.includes('You cannot access data outside your assigned branch'));
        return true;
      },
    );
  });

  it('binds non-SuperAdmin strictly to their assigned branchId with bypassRls: false', async () => {
    const { context, request } = createMockContext({
      user: { id: 'staff-1', role: 'TEACHER', branchId: branchA },
      // Matching header or omitted header both lock to branchA
      headers: { 'x-branch-id': branchA },
    });
    const interceptor = new TenantInterceptor(mockPrisma);

    let capturedContext: any;
    const next: CallHandler = {
      handle: () => {
        capturedContext = tenantAls.getStore();
        return of({ ok: true });
      },
    };

    const result$ = await interceptor.intercept(context, next);
    await result$.toPromise();

    assert.strictEqual(request.activeBranchId, branchA);
    assert.strictEqual(capturedContext.branchId, branchA);
    assert.strictEqual(capturedContext.bypassRls, false);
  });

  it('binds SuperAdmin providing active branch on approved global route with bypassRls: false and requested branchId', async () => {
    const { context, request, reflector } = createMockContext({
      user: { id: 'u1', role: 'SUPER_ADMIN' },
      headers: { 'x-branch-id': branchA },
      isGlobalRoute: true,
    });
    const interceptor = new TenantInterceptor(mockPrisma, reflector);

    let capturedContext: any;
    const next: CallHandler = {
      handle: () => {
        capturedContext = tenantAls.getStore();
        return of({ ok: true });
      },
    };

    const result$ = await interceptor.intercept(context, next);
    await result$.toPromise();

    assert.strictEqual(request.activeBranchId, branchA);
    assert.strictEqual(capturedContext.branchId, branchA);
    assert.strictEqual(capturedContext.bypassRls, false);
  });

  it('binds non-SuperAdmin accessing approved global route strictly to their assigned branchId with bypassRls: false', async () => {
    const { context, request, reflector } = createMockContext({
      user: { id: 'staff-1', role: 'BRANCH_ADMIN', branchId: branchA },
      isGlobalRoute: true,
    });
    const interceptor = new TenantInterceptor(mockPrisma, reflector);

    let capturedContext: any;
    const next: CallHandler = {
      handle: () => {
        capturedContext = tenantAls.getStore();
        return of({ ok: true });
      },
    };

    const result$ = await interceptor.intercept(context, next);
    await result$.toPromise();

    assert.strictEqual(request.activeBranchId, branchA);
    assert.strictEqual(capturedContext.branchId, branchA);
    assert.strictEqual(capturedContext.bypassRls, false);
  });

  it('rejects non-SuperAdmin attempting header spoofing on approved global route with 403 Forbidden', async () => {
    const { context, reflector } = createMockContext({
      user: { id: 'staff-1', role: 'BRANCH_ADMIN', branchId: branchA },
      headers: { 'x-branch-id': branchB },
      isGlobalRoute: true,
    });
    const interceptor = new TenantInterceptor(mockPrisma, reflector);

    await assert.rejects(
      async () => interceptor.intercept(context, mockNext),
      (err: any) => {
        assert(err instanceof ForbiddenException);
        assert(err.message.includes('You cannot access data outside your assigned branch'));
        return true;
      },
    );
  });

  it('rejects array-valued branchId query parameter with 400 Bad Request', async () => {
    const { context } = createMockContext({
      user: { id: 'u1', role: 'SUPER_ADMIN' },
      query: { branchId: [branchA, branchB] } as any,
    });
    const interceptor = new TenantInterceptor(mockPrisma);

    await assert.rejects(
      async () => interceptor.intercept(context, mockNext),
      (err: any) => {
        assert(err instanceof BadRequestException);
        assert.strictEqual(err.message, 'Multiple branchId values are not allowed');
        return true;
      },
    );
  });

  it('rejects non-SuperAdmin when assigned branch is inactive with 403 Forbidden', async () => {
    const { context } = createMockContext({
      user: { id: 'staff-inactive', role: 'TEACHER', branchId: inactiveBranch },
    });
    const interceptor = new TenantInterceptor(mockPrisma);

    await assert.rejects(
      async () => interceptor.intercept(context, mockNext),
      (err: any) => {
        assert(err instanceof ForbiddenException);
        assert.strictEqual(err.message, 'Assigned branch is inactive or does not exist');
        return true;
      },
    );
  });

  it('permits SUPER_ADMIN cross-branch body.branchId when AllowTargetBranchOverride is enabled, while rejecting non-SUPER_ADMIN', async () => {
    const { context, request, reflector } = createMockContext({
      user: { id: 'u1', role: 'SUPER_ADMIN' },
      headers: { 'x-branch-id': branchA },
      query: { branchId: branchA },
      body: { branchId: branchB },
      allowTargetBranchOverride: true,
    });
    const interceptor = new TenantInterceptor(mockPrisma, reflector);

    await (await interceptor.intercept(context, mockNext)).toPromise();
    assert.strictEqual(request.activeBranchId, branchA);

    const { context: nonSaCtx, reflector: nonSaReflector } = createMockContext({
      user: { id: 'staff-1', role: 'BRANCH_ADMIN', branchId: branchA },
      headers: { 'x-branch-id': branchA },
      body: { branchId: branchB },
      allowTargetBranchOverride: true,
    });
    const nonSaInterceptor = new TenantInterceptor(mockPrisma, nonSaReflector);

    await assert.rejects(
      async () => nonSaInterceptor.intercept(nonSaCtx, mockNext),
      (err: any) => err instanceof BadRequestException && err.message.includes('Conflicting branch identifiers'),
    );
  });
});

