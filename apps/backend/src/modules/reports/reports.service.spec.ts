import { describe, it } from 'node:test';
import assert from 'node:assert';
import { ReportsService } from './reports.service';

describe('ReportsService Dashboard KPI Caching & Invalidation', () => {
  const branchId = '11111111-1111-1111-1111-111111111111';
  const branchId2 = '22222222-2222-2222-2222-222222222222';

  const createMockPrisma = () => {
    let queryCount = 0;
    return {
      get queryCount() {
        return queryCount;
      },
      $queryRaw: async () => {
        queryCount++;
        return [{ id: 'mock-matview-data' }];
      },
      $queryRawUnsafe: async () => {
        queryCount++;
        return [{ matviewname: 'mv_branch_financial_summary' }];
      },
      $executeRawUnsafe: async () => {
        queryCount++;
        return 1;
      },
      student: {
        count: async () => {
          queryCount++;
          return 42;
        },
        findMany: async () => {
          queryCount++;
          return [];
        },
      },
      lead: {
        count: async () => {
          queryCount++;
          return 8;
        },
      },
      feeInvoice: {
        findMany: async () => {
          queryCount++;
          return [{ amount: 150000 }];
        },
      },
      exam: {
        findMany: async () => {
          queryCount++;
          return [];
        },
      },
      timetableSession: {
        findMany: async () => {
          queryCount++;
          return [];
        },
      },
      notice: {
        findMany: async () => {
          queryCount++;
          return [];
        },
      },
    } as any;
  };

  const createMockQueue = () =>
    ({
      add: async () => {},
    }) as any;

  it('returns cached data on Cache HIT without executing Prisma queries', async () => {
    const mockPrisma = createMockPrisma();
    const cachedPayload = {
      financialSummary: [{ month: '2026-10', total: 500000 }],
      academicFunnel: [],
      attendanceTrends: [],
      realtime: { totalStudents: 100, activeLeads: 10, revenueThisMonth: 500000 },
    };

    let redisGetCalledWith = '';
    const mockRedis = {
      get: async (key: string) => {
        redisGetCalledWith = key;
        return JSON.stringify(cachedPayload);
      },
      set: async () => 'OK',
    } as any;

    const service = new ReportsService(mockPrisma, createMockQueue(), mockRedis);
    const result = await service.getDashboardKpis(branchId);

    assert.strictEqual(redisGetCalledWith, `dashboard:kpis:${branchId}`);
    assert.deepStrictEqual(result, cachedPayload);
    assert.strictEqual(mockPrisma.queryCount, 0, 'Prisma should not be queried on cache HIT');
  });

  it('queries Prisma and writes to Redis with 900s TTL on Cache MISS', async () => {
    const mockPrisma = createMockPrisma();
    let setKey = '';
    let setValue = '';
    let setMode = '';
    let setTtl = 0;

    const mockRedis = {
      get: async () => null, // Cache MISS
      set: async (key: string, val: string, mode: string, ttl: number) => {
        setKey = key;
        setValue = val;
        setMode = mode;
        setTtl = ttl;
        return 'OK';
      },
    } as any;

    const service = new ReportsService(mockPrisma, createMockQueue(), mockRedis);
    const result = await service.getDashboardKpis(branchId);

    assert.strictEqual(setKey, `dashboard:kpis:${branchId}`);
    assert.strictEqual(setMode, 'EX');
    assert.strictEqual(setTtl, 900, 'Cache TTL must be 900 seconds (15 minutes)');
    assert.ok(mockPrisma.queryCount > 0, 'Prisma must be queried on cache MISS');
    assert.ok(setValue.length > 0);
    assert.strictEqual(result.realtime.totalStudents, 42);
    assert.strictEqual(result.realtime.revenueThisMonth, 150000);
  });

  it('enforces branch isolation in cache keys', async () => {
    const mockPrisma = createMockPrisma();
    const requestedKeys: string[] = [];

    const mockRedis = {
      get: async (key: string) => {
        requestedKeys.push(key);
        return JSON.stringify({ branchKey: key });
      },
    } as any;

    const service = new ReportsService(mockPrisma, createMockQueue(), mockRedis);

    const res1 = await service.getDashboardKpis(branchId);
    const res2 = await service.getDashboardKpis(branchId2);

    assert.strictEqual(requestedKeys[0], `dashboard:kpis:${branchId}`);
    assert.strictEqual(requestedKeys[1], `dashboard:kpis:${branchId2}`);
    assert.strictEqual(res1.branchKey, `dashboard:kpis:${branchId}`);
    assert.strictEqual(res2.branchKey, `dashboard:kpis:${branchId2}`);
  });

  it('invalidates specific branch cache when branchId is provided', async () => {
    const deletedKeys: string[] = [];
    const mockRedis = {
      del: async (...keys: string[]) => {
        deletedKeys.push(...keys);
        return keys.length;
      },
    } as any;

    const service = new ReportsService(createMockPrisma(), createMockQueue(), mockRedis);
    await service.invalidateDashboardKpis(branchId);

    assert.strictEqual(deletedKeys.length, 1);
    assert.strictEqual(deletedKeys[0], `dashboard:kpis:${branchId}`);
  });

  it('scans and invalidates all branch caches across multiple cursor iterations', async () => {
    const scanCalls: Array<{ cursor: string; count: number }> = [];
    const deletedKeys: string[] = [];

    // Simulate multi-page Redis scan: cursor '0' -> '42' -> '0'
    const mockRedis = {
      scan: async (cursor: string, _match: string, _pattern: string, _countStr: string, count: number) => {
        scanCalls.push({ cursor, count });
        if (cursor === '0') {
          return ['42', ['dashboard:kpis:branch-1', 'dashboard:kpis:branch-2']];
        }
        if (cursor === '42') {
          return ['0', ['dashboard:kpis:branch-3']];
        }
        return ['0', []];
      },
      del: async (...keys: string[]) => {
        deletedKeys.push(...keys);
        return keys.length;
      },
    } as any;

    const service = new ReportsService(createMockPrisma(), createMockQueue(), mockRedis);
    await service.invalidateDashboardKpis(); // No branchId -> global invalidation

    assert.strictEqual(scanCalls.length, 2, 'Should iterate cursor until 0 is returned');
    assert.strictEqual(scanCalls[0].cursor, '0');
    assert.strictEqual(scanCalls[1].cursor, '42');
    assert.deepStrictEqual(deletedKeys, [
      'dashboard:kpis:branch-1',
      'dashboard:kpis:branch-2',
      'dashboard:kpis:branch-3',
    ]);
  });

  it('falls back gracefully to database queries if Redis get or set throws', async () => {
    const mockPrisma = createMockPrisma();
    const mockRedis = {
      get: async () => {
        throw new Error('Redis connection timeout');
      },
      set: async () => {
        throw new Error('Redis read-only replica error');
      },
    } as any;

    const service = new ReportsService(mockPrisma, createMockQueue(), mockRedis);
    const result = await service.getDashboardKpis(branchId);

    assert.ok(result);
    assert.strictEqual(result.realtime.totalStudents, 42);
    assert.ok(mockPrisma.queryCount > 0, 'Should fall back to database queries despite Redis error');
  });

  it('triggers cache invalidation after materialized views refresh', async () => {
    const mockPrisma = createMockPrisma();
    let invalidationTriggered = false;

    const mockRedis = {
      scan: async () => {
        invalidationTriggered = true;
        return ['0', []];
      },
    } as any;

    const service = new ReportsService(mockPrisma, createMockQueue(), mockRedis);
    await service.refreshMaterializedViews();

    assert.strictEqual(invalidationTriggered, true, 'Hourly refresh must trigger global KPI cache invalidation');
  });
});
