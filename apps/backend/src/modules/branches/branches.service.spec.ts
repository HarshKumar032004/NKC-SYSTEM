import { describe, it } from 'node:test';
import assert from 'node:assert';
import { BranchesService } from './branches.service';

describe('BranchesService — Redis Caching & Invalidation', () => {
  const branchAId = '11111111-1111-1111-1111-111111111111';
  const branchBId = '22222222-2222-2222-2222-222222222222';

  it('returns cached branch list on Cache HIT without querying Prisma', async () => {
    let prismaCalled = false;
    const mockPrisma = {
      branch: {
        findMany: async () => {
          prismaCalled = true;
          return [];
        },
      },
    } as any;

    const cachedBranches = [{ id: branchAId, name: 'Main Campus', code: 'MAIN', isActive: true }];
    let requestedKey = '';
    const mockRedis = {
      get: async (key: string) => {
        requestedKey = key;
        return JSON.stringify(cachedBranches);
      },
    } as any;

    const service = new BranchesService(mockPrisma, mockRedis);
    const res = await service.findAll('BRANCH_ADMIN', branchAId);

    assert.strictEqual(requestedKey, `branches:list:BRANCH_ADMIN:${branchAId}`);
    assert.deepStrictEqual(res, cachedBranches);
    assert.strictEqual(prismaCalled, false);
  });

  it('isolates cache keys by role and branchId and caches for 60s on MISS', async () => {
    const sets: Array<{ key: string; mode: string; ttl: number }> = [];
    const mockPrisma = {
      branch: {
        findMany: async ({ where }: any) =>
          where.id ? [{ id: where.id, name: 'Branch A' }] : [{ id: branchAId }, { id: branchBId }],
      },
    } as any;

    const mockRedis = {
      get: async () => null,
      set: async (key: string, _val: string, mode: string, ttl: number) => {
        sets.push({ key, mode, ttl });
        return 'OK';
      },
    } as any;

    const service = new BranchesService(mockPrisma, mockRedis);
    const superAdminRes = await service.findAll('SUPER_ADMIN', branchAId);
    const branchAdminRes = await service.findAll('BRANCH_ADMIN', branchBId);

    assert.strictEqual(superAdminRes.length, 2);
    assert.strictEqual(branchAdminRes.length, 1);
    assert.strictEqual(sets[0].key, `branches:list:SUPER_ADMIN:${branchAId}`);
    assert.strictEqual(sets[1].key, `branches:list:BRANCH_ADMIN:${branchBId}`);
    assert.strictEqual(sets[0].mode, 'EX');
    assert.strictEqual(sets[0].ttl, 60);
    assert.strictEqual(sets[1].ttl, 60);
  });

  it('falls back safely to DB when Redis get/set throws', async () => {
    const mockPrisma = {
      branch: {
        findMany: async () => [{ id: branchAId, name: 'Main Campus' }],
      },
    } as any;

    const mockRedis = {
      get: async () => {
        throw new Error('Redis timeout');
      },
      set: async () => {
        throw new Error('Redis read-only');
      },
    } as any;

    const service = new BranchesService(mockPrisma, mockRedis);
    const res = await service.findAll('BRANCH_ADMIN', branchAId);

    assert.strictEqual(res.length, 1);
    assert.strictEqual(res[0].id, branchAId);
  });

  it('invalidates cached branch lists on create, update, and remove and provisions default session', async () => {
    const deletedKeys: string[] = [];
    const createdSessions: any[] = [];
    const branchOps = {
      findUnique: async ({ where }: any) =>
        where.code ? null : { id: branchAId, code: 'MAIN' },
      create: async ({ data }: any) => ({ id: branchAId, ...data }),
      update: async ({ data }: any) => ({ id: branchAId, ...data }),
    };
    const mockPrisma = {
      branch: branchOps,
      academicSession: {
        create: async ({ data }: any) => {
          createdSessions.push(data);
          return { id: 'sess-1', ...data };
        },
      },
      $transaction: async (cb: any) =>
        cb({
          branch: branchOps,
          academicSession: {
            create: async ({ data }: any) => {
              createdSessions.push(data);
              return { id: 'sess-1', ...data };
            },
          },
        }),
    } as any;

    const mockRedis = {
      scan: async () => ['0', [`branches:list:SUPER_ADMIN:${branchAId}`, `branches:list:BRANCH_ADMIN:${branchAId}`]],
      del: async (...keys: string[]) => {
        deletedKeys.push(...keys);
        return keys.length;
      },
    } as any;

    const service = new BranchesService(mockPrisma, mockRedis);
    await service.create({
      name: 'New Campus',
      code: 'NEW',
      address: '123 Road',
      contactPhone: '+919999999999',
      isActive: true,
    } as any);
    assert.strictEqual(deletedKeys.length, 2);
    assert.strictEqual(createdSessions.length, 1);
    assert.strictEqual(createdSessions[0].name, '2026-27');
    assert.strictEqual(createdSessions[0].isCurrent, true);
    assert.strictEqual(createdSessions[0].branchId, branchAId);

    await service.update(branchAId, { name: 'Updated Campus' } as any);
    assert.strictEqual(deletedKeys.length, 4);

    await service.remove(branchAId);
    assert.strictEqual(deletedKeys.length, 6);
  });
});
