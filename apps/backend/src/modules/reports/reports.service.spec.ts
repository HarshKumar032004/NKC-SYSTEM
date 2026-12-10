import { describe, it } from 'node:test';
import assert from 'node:assert';
import { ReportsService } from './reports.service';
import {
  computeBatchExamAnalytics,
  computeStudentExamPerformanceSummary,
} from '../exams/exam-analytics.util';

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

  it('queries Prisma and writes to Redis with 60s TTL on Cache MISS', async () => {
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
    assert.strictEqual(setTtl, 60, 'Cache TTL must be 60 seconds');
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

describe('Sprint D Exam Improvement & Batch/Session Rank Analytics Helpers', () => {
  it('computes student overall timeline, improvement delta, competition ranks, and subject breakdown', () => {
    const exams = [
      {
        id: 'ex-2',
        name: 'Test 2 (Dec)',
        examDate: '2026-12-05T00:00:00.000Z',
        totalMarks: 200,
        session: { name: '2026-27' },
        batch: { name: 'NEET' },
        subjects: [
          { id: 's2-phy', name: 'Physics', maxMarks: 100 },
          { id: 's2-chem', name: 'Chemistry', maxMarks: 100 },
        ],
      },
      {
        id: 'ex-1',
        name: 'Test 1 (Nov)',
        examDate: '2026-11-05T00:00:00.000Z',
        totalMarks: 200,
        session: { name: '2026-27' },
        batch: { name: 'NEET' },
        subjects: [
          { id: 's1-phy', name: 'Physics', maxMarks: 100 },
          { id: 's1-chem', name: 'Chemistry', maxMarks: 100 },
        ],
      },
    ];

    const results = [
      // Test 1: Target student scores 60 + 70 = 130 (65%), peer scores 160 (80%) -> Rank #2, Batch Avg 72.5%
      { examId: 'ex-1', studentId: 'stu-1', subjectId: 's1-phy', marksObtained: 60 },
      { examId: 'ex-1', studentId: 'stu-1', subjectId: 's1-chem', marksObtained: 70 },
      { examId: 'ex-1', studentId: 'stu-2', subjectId: 's1-phy', marksObtained: 80 },
      { examId: 'ex-1', studentId: 'stu-2', subjectId: 's1-chem', marksObtained: 80 },
      // Test 2: Target student improves to 90 + 80 = 170 (85%), peer scores 140 (70%) -> Rank #1, Batch Avg 77.5%
      { examId: 'ex-2', studentId: 'stu-1', subjectId: 's2-phy', marksObtained: 90 },
      { examId: 'ex-2', studentId: 'stu-1', subjectId: 's2-chem', marksObtained: 80 },
      { examId: 'ex-2', studentId: 'stu-2', subjectId: 's2-phy', marksObtained: 70 },
      { examId: 'ex-2', studentId: 'stu-2', subjectId: 's2-chem', marksObtained: 70 },
    ];

    const perf = computeStudentExamPerformanceSummary('stu-1', exams, results);
    assert.strictEqual(perf.summary.totalExams, 2);
    assert.strictEqual(perf.summary.overallAveragePercent, 75);
    assert.strictEqual(perf.summary.bestRank, 1);
    assert.strictEqual(perf.summary.overallImprovementDelta, 20);
    assert.strictEqual(perf.overallTimeline[0].examId, 'ex-1');
    assert.strictEqual(perf.overallTimeline[0].rank, 2);
    assert.strictEqual(perf.overallTimeline[0].batchAveragePercent, 72.5);
    assert.strictEqual(perf.overallTimeline[1].rank, 1);

    const phy = perf.subjectBreakdown.find((s) => s.subjectName === 'Physics');
    assert.ok(phy);
    assert.strictEqual(phy.improvementDelta, 30);
    assert.strictEqual(phy.bestRank, 1);
  });

  it('compares same batch across multiple sessions with top-10 average %, rank tiers, and leaderboard', () => {
    const res = computeBatchExamAnalytics({
      allBatches: [
        { id: 'b-25', name: 'NEET' },
        { id: 'b-26', name: 'NEET' },
      ],
      exams: [
        {
          id: 'ex-25',
          name: 'NEET Final 2025',
          examDate: '2026-02-10T00:00:00.000Z',
          totalMarks: 100,
          sessionId: 'sess-25',
          batchId: 'b-25',
          session: { id: 'sess-25', name: '2025-26', startDate: '2025-04-01' },
          batch: { id: 'b-25', name: 'NEET' },
          subjects: [{ id: 'sub-25', name: 'Biology', maxMarks: 100, passingMarks: 40 }],
          results: [
            { studentId: 's1', subjectId: 'sub-25', marksObtained: 70, student: { id: 's1', firstName: 'A', lastName: 'One', enrollmentNumber: 'E1' } },
            { studentId: 's2', subjectId: 'sub-25', marksObtained: 50, student: { id: 's2', firstName: 'B', lastName: 'Two', enrollmentNumber: 'E2' } },
          ],
        },
        {
          id: 'ex-26',
          name: 'NEET Unit Test 2026',
          examDate: '2026-08-10T00:00:00.000Z',
          totalMarks: 100,
          sessionId: 'sess-26',
          batchId: 'b-26',
          session: { id: 'sess-26', name: '2026-27', startDate: '2026-04-01' },
          batch: { id: 'b-26', name: 'NEET' },
          subjects: [{ id: 'sub-26', name: 'Biology', maxMarks: 100, passingMarks: 40 }],
          results: [
            { studentId: 's3', subjectId: 'sub-26', marksObtained: 95, student: { id: 's3', firstName: 'C', lastName: 'Three', enrollmentNumber: 'E3' } },
            { studentId: 's4', subjectId: 'sub-26', marksObtained: 85, student: { id: 's4', firstName: 'D', lastName: 'Four', enrollmentNumber: 'E4' } },
          ],
        },
      ],
    });

    assert.strictEqual(res.availableBatches.length, 1);
    assert.strictEqual(res.sessionComparison.length, 2);
    assert.strictEqual(res.sessionComparison[0].sessionName, '2025-26');
    assert.strictEqual(res.sessionComparison[0].averagePercent, 60);
    assert.strictEqual(res.sessionComparison[1].sessionName, '2026-27');
    assert.strictEqual(res.sessionComparison[1].averagePercent, 90);
    assert.strictEqual(res.sessionComparison[1].top10AveragePercent, 90);
    assert.strictEqual(res.rankLeaderboard[0].studentId, 's3');
    assert.strictEqual(res.rankLeaderboard[0].rank, 1);
  });
});
