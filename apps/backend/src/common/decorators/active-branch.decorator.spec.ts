import { describe, it } from 'node:test';
import assert from 'node:assert';
import { ExecutionContext, BadRequestException, ForbiddenException } from '@nestjs/common';
import { getActiveBranchFromContext } from './active-branch.decorator';

function createMockContext(request: any): ExecutionContext {
  return {
    switchToHttp: () => ({
      getRequest: () => request,
    }),
  } as any;
}

describe('ActiveBranch Decorator & Context Resolution', () => {
  const branchA = '11111111-1111-1111-1111-111111111111';
  const branchB = '22222222-2222-2222-2222-222222222222';

  it('throws ForbiddenException if user is not authenticated', () => {
    const ctx = createMockContext({ user: null });
    assert.throws(
      () => getActiveBranchFromContext(undefined, ctx),
      (err: any) => err instanceof ForbiddenException && err.message.includes('not authenticated'),
    );
  });

  it('returns request.activeBranchId if already resolved by TenantInterceptor for SuperAdmin', () => {
    const ctx = createMockContext({
      user: { id: 'sa-1', role: 'SUPER_ADMIN' },
      activeBranchId: branchA,
    });
    const result = getActiveBranchFromContext(undefined, ctx);
    assert.strictEqual(result, branchA);
  });

  it('resolves x-branch-id header if request.activeBranchId was not pre-set for SuperAdmin', () => {
    const ctx = createMockContext({
      user: { id: 'sa-1', role: 'SUPER_ADMIN' },
      headers: { 'x-branch-id': branchA },
    });
    const result = getActiveBranchFromContext(undefined, ctx);
    assert.strictEqual(result, branchA);
  });

  it('falls back to query.branchId if header is absent for SuperAdmin', () => {
    const ctx = createMockContext({
      user: { id: 'sa-1', role: 'SUPER_ADMIN' },
      query: { branchId: branchA },
    });
    const result = getActiveBranchFromContext(undefined, ctx);
    assert.strictEqual(result, branchA);
  });

  it('falls back to body.branchId if header and query are absent for SuperAdmin', () => {
    const ctx = createMockContext({
      user: { id: 'sa-1', role: 'SUPER_ADMIN' },
      body: { branchId: branchA },
    });
    const result = getActiveBranchFromContext(undefined, ctx);
    assert.strictEqual(result, branchA);
  });

  it('rejects conflicting branch IDs across header and query with 400 Bad Request', () => {
    const ctx = createMockContext({
      user: { id: 'sa-1', role: 'SUPER_ADMIN' },
      headers: { 'x-branch-id': branchA },
      query: { branchId: branchB },
    });
    assert.throws(
      () => getActiveBranchFromContext(undefined, ctx),
      (err: any) => err instanceof BadRequestException && err.message.includes('Conflicting branch identifiers'),
    );
  });

  it('throws BadRequestException for SuperAdmin when active branch is omitted on required operation', () => {
    const ctx = createMockContext({
      user: { id: 'sa-1', role: 'SUPER_ADMIN' },
    });
    assert.throws(
      () => getActiveBranchFromContext(undefined, ctx),
      (err: any) =>
        err instanceof BadRequestException &&
        err.message.includes('SUPER_ADMIN must explicitly provide an active branch'),
    );
  });

  it('returns undefined for SuperAdmin when active branch is omitted and requiredForSuperAdmin: false', () => {
    const ctx = createMockContext({
      user: { id: 'sa-1', role: 'SUPER_ADMIN' },
    });
    const result = getActiveBranchFromContext({ requiredForSuperAdmin: false }, ctx);
    assert.strictEqual(result, undefined);
  });

  it('returns assigned user.branchId for non-SuperAdmin staff', () => {
    const ctx = createMockContext({
      user: { id: 'staff-1', role: 'TEACHER', branchId: branchA },
    });
    const result = getActiveBranchFromContext(undefined, ctx);
    assert.strictEqual(result, branchA);
  });

  it('rejects non-SuperAdmin attempting cross-branch access via header with 403 Forbidden', () => {
    const ctx = createMockContext({
      user: { id: 'staff-1', role: 'TEACHER', branchId: branchA },
      headers: { 'x-branch-id': branchB },
    });
    assert.throws(
      () => getActiveBranchFromContext(undefined, ctx),
      (err: any) =>
        err instanceof ForbiddenException && err.message.includes('You cannot access data outside your assigned branch'),
    );
  });
});
