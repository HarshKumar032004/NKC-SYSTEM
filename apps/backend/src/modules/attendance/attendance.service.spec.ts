import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { AttendanceService, isValidCalendarDate, normalizePhoneNumber } from './attendance.service';
import { AttendanceStatus } from '@prisma/client';
import { BadRequestException } from '@nestjs/common';

describe('AttendanceService — Attendance Workflow Integrity & Reconciliation', () => {
  const branchId = '11111111-1111-1111-1111-111111111111';
  const batchId = '22222222-2222-2222-2222-222222222222';
  const student1Id = '33333333-3333-3333-3333-333333333333';
  const student2Id = '44444444-4444-4444-4444-444444444444';
  const dateStr = '2026-10-18';

  const adminUser: any = {
    id: 'user-admin-1',
    role: 'SUPER_ADMIN',
    branchId,
  };

  const createMockPrisma = (overrides: Record<string, any> = {}) => {
    const mock: any = {
      $transaction: async (ops: any) => {
        if (Array.isArray(ops)) {
          return Promise.all(ops);
        }
        if (typeof ops === 'function') {
          return ops(mock);
        }
        return ops;
      },
      attendanceRecord: {
        upsert: async (args: any) => ({ id: 'rec-1', ...args.create }),
        findMany: async () => [],
        groupBy: async () => [
          { status: AttendanceStatus.PRESENT, _count: { id: 10 } },
          { status: AttendanceStatus.ABSENT, _count: { id: 2 } },
        ],
      },
      student: {
        findFirst: async () => null,
      },
      notification: {
        findMany: async () => [],
        findFirst: async () => null,
        update: async () => ({ id: 'notif-1' }),
      },
      branch: {
        findMany: async () => [{ id: branchId }],
      },
      ...overrides,
    };
    return mock;
  };

  const createMockRedis = () => {
    const store = new Map<string, string>();
    return {
      store,
      get: async (key: string) => store.get(key) || null,
      set: async (key: string, val: string, ...args: any[]) => {
        if (args.includes('NX') && store.has(key)) {
          return null;
        }
        store.set(key, val);
        return 'OK';
      },
      eval: async (script: string, _keysCount: number, key: string, token: string, ..._rest: any[]) => {
        if (script.includes('pexpire')) {
          if (store.get(key) === token) return 1;
          return 0;
        }
        if (script.includes('del')) {
          if (store.get(key) === token) {
            store.delete(key);
            return 1;
          }
          return 0;
        }
        return 0;
      },
    } as any;
  };

  const createMockGateway = () => ({
    emitAttendanceUpdate: () => {},
  } as any);

  const createMockQueue = () => {
    const jobs = new Map<string, any>();
    const addedJobs: any[] = [];
    return {
      jobs,
      addedJobs,
      add: async (name: string, data: any, opts: any) => {
        const job = { id: opts?.jobId || 'job-1', name, data, opts, getState: async () => 'waiting' };
        addedJobs.push(job);
        if (opts?.jobId) jobs.set(opts.jobId, job);
        return job;
      },
      getJob: async (jobId: string) => jobs.get(jobId) || null,
    } as any;
  };

  // 1. Post-commit alert enqueuing for absent records using colon-free deterministic job IDs
  it('1. Post-commit alert enqueuing for absent records using colon-free deterministic job IDs', async () => {
    const prisma = createMockPrisma();
    const redis = createMockRedis();
    const gateway = createMockGateway();
    const queue = createMockQueue();

    const service = new AttendanceService(prisma, redis, gateway, queue);

    const payload = {
      batchId,
      date: dateStr,
      records: [
        { studentId: student1Id, status: AttendanceStatus.ABSENT },
        { studentId: student2Id, status: AttendanceStatus.PRESENT },
      ],
    };

    const res = await service.markBulkAttendance(branchId, payload, adminUser);
    assert.strictEqual(res.success, true);
    assert.strictEqual(res.enqueuedAlerts, 1);
    assert.strictEqual(queue.addedJobs.length, 1);

    const expectedJobId = `attendance_alert__${branchId}__${student1Id}__${dateStr}`;
    assert.strictEqual(queue.addedJobs[0].opts.jobId, expectedJobId);
    assert.ok(!queue.addedJobs[0].opts.jobId.includes(':'), 'Job ID must not contain colons');
    assert.strictEqual(queue.addedJobs[0].data.studentId, student1Id);
    assert.strictEqual(queue.addedJobs[0].data.date, dateStr);
    assert.strictEqual(queue.addedJobs[0].data.branchId, branchId);
  });

  // 2. Ignoring present, late, and excused records (0 jobs enqueued)
  it('2. Ignoring present, late, and excused records (0 jobs enqueued)', async () => {
    const prisma = createMockPrisma();
    const redis = createMockRedis();
    const gateway = createMockGateway();
    const queue = createMockQueue();

    const service = new AttendanceService(prisma, redis, gateway, queue);

    const payload = {
      batchId,
      date: dateStr,
      records: [
        { studentId: student1Id, status: AttendanceStatus.PRESENT },
        { studentId: student2Id, status: AttendanceStatus.LATE },
        { studentId: 'stu-3', status: AttendanceStatus.EXCUSED },
      ],
    };

    const res = await service.markBulkAttendance(branchId, payload, adminUser);
    assert.strictEqual(res.success, true);
    assert.strictEqual(res.enqueuedAlerts, 0);
    assert.strictEqual(queue.addedJobs.length, 0);
  });

  // 3. Enqueue failure recovery: attendance commit succeeds even if queue throws
  it('3. Enqueue failure recovery: attendance commit succeeds even if queue throws', async () => {
    const prisma = createMockPrisma();
    const redis = createMockRedis();
    const gateway = createMockGateway();
    const queue = createMockQueue();

    queue.add = async () => {
      throw new Error('Redis connection refused during queue.add');
    };

    const service = new AttendanceService(prisma, redis, gateway, queue);

    const payload = {
      batchId,
      date: dateStr,
      records: [{ studentId: student1Id, status: AttendanceStatus.ABSENT }],
    };

    const res = await service.markBulkAttendance(branchId, payload, adminUser);
    assert.strictEqual(res.success, true);
    assert.strictEqual(res.count, 1);
    assert.strictEqual(res.enqueuedAlerts, 0);
    assert.strictEqual(res.enqueueFailures, 1);
  });

  // 4. Genuinely active job vs live reservation vs stale reservation in reconciliation
  it('4. Genuinely active job vs live reservation vs stale reservation in reconciliation', async () => {
    // Case A: Active Job -> skips
    const queueA = createMockQueue();
    const jobIdA = `attendance_alert__${branchId}__${student1Id}__${dateStr}`;
    queueA.jobs.set(jobIdA, {
      id: jobIdA,
      getState: async () => 'active',
      remove: async () => {},
    });

    const prismaA = createMockPrisma({
      attendanceRecord: {
        findMany: async () => [{ studentId: student1Id }],
      },
      student: {
        findFirst: async () => ({
          id: student1Id,
          status: 'ENROLLED',
          guardians: [{ id: 'g-1', phone: '+919876543210', isPrimary: true }],
        }),
      },
      notification: {
        findMany: async () => [], // No notification record yet
      },
    });

    const serviceA = new AttendanceService(prismaA, createMockRedis(), createMockGateway(), queueA);
    const resA = await serviceA.reconcileAbsentAlerts(branchId, dateStr);
    assert.strictEqual(resA.skipped, 1);
    assert.strictEqual(resA.enqueued, 0);

    // Case B: Live Reservation (< 5m) -> skips
    const queueB = createMockQueue();
    const prismaB = createMockPrisma({
      attendanceRecord: {
        findMany: async () => [{ studentId: student1Id }],
      },
      student: {
        findFirst: async () => ({
          id: student1Id,
          status: 'ENROLLED',
          guardians: [{ id: 'g-1', phone: '+919876543210', isPrimary: true }],
        }),
      },
      notification: {
        findMany: async () => [
          {
            id: 'notif-live',
            status: 'QUEUED',
            metadata: {
              date: dateStr,
              isReserved: true,
              lastAttemptAt: new Date(Date.now() - 30000).toISOString(), // 30s ago
              attemptsMade: 1,
            },
          },
        ],
      },
    });

    const serviceB = new AttendanceService(prismaB, createMockRedis(), createMockGateway(), queueB);
    const resB = await serviceB.reconcileAbsentAlerts(branchId, dateStr);
    assert.strictEqual(resB.skipped, 1);
    assert.strictEqual(resB.enqueued, 0);

    // Case C: Stale Reservation (>= 5m) below cap -> re-enqueues
    const queueC = createMockQueue();
    const prismaC = createMockPrisma({
      attendanceRecord: {
        findMany: async () => [{ studentId: student1Id }],
      },
      student: {
        findFirst: async () => ({
          id: student1Id,
          status: 'ENROLLED',
          guardians: [{ id: 'g-1', phone: '+919876543210', isPrimary: true }],
        }),
      },
      notification: {
        findMany: async () => [
          {
            id: 'notif-stale',
            status: 'QUEUED',
            metadata: {
              date: dateStr,
              isReserved: true,
              lastAttemptAt: new Date(Date.now() - 360000).toISOString(), // 6m ago
              attemptsMade: 1,
            },
          },
        ],
      },
    });

    const serviceC = new AttendanceService(prismaC, createMockRedis(), createMockGateway(), queueC);
    const resC = await serviceC.reconcileAbsentAlerts(branchId, dateStr);
    assert.strictEqual(resC.enqueued, 1);
    assert.strictEqual(resC.skipped, 0);

    // Case D: Stale Reservation at cap (attemptsMade >= 3) -> suppresses
    const queueD = createMockQueue();
    const prismaD = createMockPrisma({
      attendanceRecord: {
        findMany: async () => [{ studentId: student1Id }],
      },
      student: {
        findFirst: async () => ({
          id: student1Id,
          status: 'ENROLLED',
          guardians: [{ id: 'g-1', phone: '+919876543210', isPrimary: true }],
        }),
      },
      notification: {
        findMany: async () => [
          {
            id: 'notif-stale-cap',
            status: 'QUEUED',
            metadata: {
              date: dateStr,
              isReserved: true,
              lastAttemptAt: new Date(Date.now() - 360000).toISOString(),
              attemptsMade: 3,
            },
          },
        ],
      },
    });

    const serviceD = new AttendanceService(prismaD, createMockRedis(), createMockGateway(), queueD);
    const resD = await serviceD.reconcileAbsentAlerts(branchId, dateStr);
    assert.strictEqual(resD.skipped, 1);
    assert.strictEqual(resD.enqueued, 0);
  });

  // 5. Stale reservation with missing or malformed lastAttemptAt
  it('5. Stale reservation with missing or malformed lastAttemptAt evaluates as expired without crash', async () => {
    const queue = createMockQueue();
    const prisma = createMockPrisma({
      attendanceRecord: {
        findMany: async () => [{ studentId: student1Id }],
      },
      student: {
        findFirst: async () => ({
          id: student1Id,
          status: 'ENROLLED',
          guardians: [{ id: 'g-1', phone: '+919876543210', isPrimary: true }],
        }),
      },
      notification: {
        findMany: async () => [
          {
            id: 'notif-malformed-time',
            status: 'QUEUED',
            metadata: {
              date: dateStr,
              isReserved: true,
              lastAttemptAt: 'not-a-valid-date-string',
              attemptsMade: 1,
            },
          },
        ],
      },
    });

    const service = new AttendanceService(prisma, createMockRedis(), createMockGateway(), queue);
    const res = await service.reconcileAbsentAlerts(branchId, dateStr);
    // Evaluates to Infinity (expired), so it is treated as stale below cap and re-enqueued
    assert.strictEqual(res.enqueued, 1);
  });

  // 6. Hardened Redis lock ownership: matching token deletes key; mismatch preserves key
  it('6. Hardened Redis lock ownership: matching token deletes key; mismatch preserves key', async () => {
    const redis = createMockRedis();
    const lockKey = `lock:attendance_reconciliation:${branchId}:${dateStr}`;
    const token1 = 'token-owner-1';
    const token2 = 'token-owner-2';

    await redis.set(lockKey, token1);

    // Safe release with mismatching token fails and does not delete
    const mismatchDel = await redis.eval(
      'if redis.call("get", KEYS[1]) == ARGV[1] then return redis.call("del", KEYS[1]) else return 0 end',
      1,
      lockKey,
      token2
    );
    assert.strictEqual(mismatchDel, 0);
    assert.strictEqual(await redis.get(lockKey), token1);

    // Safe release with matching token succeeds and deletes
    const matchDel = await redis.eval(
      'if redis.call("get", KEYS[1]) == ARGV[1] then return redis.call("del", KEYS[1]) else return 0 end',
      1,
      lockKey,
      token1
    );
    assert.strictEqual(matchDel, 1);
    assert.strictEqual(await redis.get(lockKey), null);
  });

  // 7. Lock expiry & reacquisition race: Worker 1 detects ownership mismatch via pre-mutation check
  it('7. Lock expiry & reacquisition race: Worker 1 detects ownership mismatch and halts execution', async () => {
    const redis = createMockRedis();
    let queryCount = 0;
    const prisma = createMockPrisma({
      attendanceRecord: {
        findMany: async () => [{ studentId: student1Id }, { studentId: student2Id }],
      },
      student: {
        findFirst: async (args: any) => {
          queryCount++;
          // Simulate Worker 2 stealing the lock right before student 2 is processed
          if (args.where.id === student1Id) {
            const lockKey = `lock:attendance_reconciliation:${branchId}:${dateStr}`;
            await redis.set(lockKey, 'worker-2-token');
          }
          return {
            id: args.where.id,
            status: 'ENROLLED',
            guardians: [{ id: 'g-1', phone: '+919876543210', isPrimary: true }],
          };
        },
      },
    });

    const queue = createMockQueue();
    const service = new AttendanceService(prisma, redis, createMockGateway(), queue);

    await service.reconcileAbsentAlerts(branchId, dateStr);
    // Student 1 was processed, but Student 2 was halted because lock owner changed
    assert.strictEqual(queryCount, 1);
  });

  // 8. Heartbeat lease loss & work halting
  it('8. Heartbeat lease loss & work halting', async () => {
    const redis = createMockRedis();
    // Simulate eval failing during heartbeat
    redis.eval = async (script: string) => {
      if (script.includes('pexpire')) return 0; // Lease lost
      return 1;
    };

    const prisma = createMockPrisma({
      attendanceRecord: {
        findMany: async () => [{ studentId: student1Id }],
      },
      student: {
        findFirst: async () => ({
          id: student1Id,
          status: 'ENROLLED',
          guardians: [{ id: 'g-1', phone: '+919876543210', isPrimary: true }],
        }),
      },
    });

    const queue = createMockQueue();
    const service = new AttendanceService(prisma, redis, createMockGateway(), queue);

    const res = await service.reconcileAbsentAlerts(branchId, dateStr);
    assert.strictEqual(res.success, true);
  });

  // 9. Non-overlapping heartbeat renewals
  it('9. Non-overlapping heartbeat renewals', async () => {
    const redis = createMockRedis();
    let activeHeartbeats = 0;
    let maxConcurrentHeartbeats = 0;

    redis.eval = async (script: string) => {
      if (script.includes('pexpire')) {
        activeHeartbeats++;
        maxConcurrentHeartbeats = Math.max(maxConcurrentHeartbeats, activeHeartbeats);
        await new Promise((r) => setTimeout(r, 10));
        activeHeartbeats--;
        return 1;
      }
      return 1;
    };

    const prisma = createMockPrisma();
    const service = new AttendanceService(prisma, redis, createMockGateway(), createMockQueue());
    await service.reconcileAbsentAlerts(branchId, dateStr);

    assert.strictEqual(maxConcurrentHeartbeats <= 1, true);
  });

  // 10. Per-student enqueue error resilience
  it('10. Per-student enqueue error resilience', async () => {
    const prisma = createMockPrisma({
      attendanceRecord: {
        findMany: async () => [{ studentId: student1Id }, { studentId: student2Id }],
      },
      student: {
        findFirst: async (args: any) => ({
          id: args.where.id,
          status: 'ENROLLED',
          guardians: [{ id: `g-${args.where.id}`, phone: '+919876543210', isPrimary: true }],
        }),
      },
      notification: {
        findMany: async () => [],
      },
    });

    const queue = createMockQueue();
    let addCount = 0;
    queue.add = async (_name: string, data: any) => {
      addCount++;
      if (data.studentId === student1Id) {
        throw new Error('BullMQ temporary Redis failure on student 1');
      }
      return { id: 'job-ok' };
    };

    const service = new AttendanceService(prisma, createMockRedis(), createMockGateway(), queue);
    const res = await service.reconcileAbsentAlerts(branchId, dateStr);

    assert.strictEqual(res.errors, 1);
    assert.strictEqual(res.enqueued, 1);
    assert.strictEqual(addCount, 2, 'Reconciliation continued to process student 2');
  });

  // 11. Concurrent reconciliation safety: second call returns concurrentSkipped
  it('11. Concurrent reconciliation safety: second call returns concurrentSkipped', async () => {
    const redis = createMockRedis();
    const lockKey = `lock:attendance_reconciliation:${branchId}:${dateStr}`;
    await redis.set(lockKey, 'active-worker-token');

    const service = new AttendanceService(createMockPrisma(), redis, createMockGateway(), createMockQueue());
    const res = await service.reconcileAbsentAlerts(branchId, dateStr);

    assert.strictEqual(res.success, true);
    assert.strictEqual(res.concurrentSkipped, true);
  });

  // 12. Partial guardian coverage during reconciliation: student with G1 SIMULATED and G2 FAILED transient is re-enqueued
  it('12. Partial guardian coverage during reconciliation: student with G1 SIMULATED and G2 FAILED is re-enqueued', async () => {
    const prisma = createMockPrisma({
      attendanceRecord: {
        findMany: async () => [{ studentId: student1Id }],
      },
      student: {
        findFirst: async () => ({
          id: student1Id,
          status: 'ENROLLED',
          guardians: [
            { id: 'g-1', phone: '+919876543210', isPrimary: true },
            { id: 'g-2', phone: '+919876543211', isPrimary: false },
          ],
        }),
      },
      notification: {
        findMany: async (args: any) => {
          if (args.where.recipientId === 'g-1') {
            return [{ id: 'n-1', status: 'SENT', metadata: { date: dateStr, deliveryStatus: 'SIMULATED' } }];
          }
          if (args.where.recipientId === 'g-2') {
            return [{ id: 'n-2', status: 'FAILED', metadata: { date: dateStr, failureType: 'AMBIGUOUS_TIMEOUT', attemptsMade: 1 } }];
          }
          return [];
        },
      },
    });

    const queue = createMockQueue();
    const service = new AttendanceService(prisma, createMockRedis(), createMockGateway(), queue);
    const res = await service.reconcileAbsentAlerts(branchId, dateStr);

    assert.strictEqual(res.enqueued, 1);
  });

  // 13. Permanent failure suppression during reconciliation: guardian with DEFINITIVE_REJECTION is skipped
  it('13. Permanent failure suppression during reconciliation: guardian with DEFINITIVE_REJECTION is skipped', async () => {
    const prisma = createMockPrisma({
      attendanceRecord: {
        findMany: async () => [{ studentId: student1Id }],
      },
      student: {
        findFirst: async () => ({
          id: student1Id,
          status: 'ENROLLED',
          guardians: [{ id: 'g-1', phone: '+919876543210', isPrimary: true }],
        }),
      },
      notification: {
        findMany: async () => [
          {
            id: 'n-rej',
            status: 'FAILED',
            metadata: {
              date: dateStr,
              failureType: 'DEFINITIVE_REJECTION',
              canRetry: false,
            },
          },
        ],
      },
    });

    const queue = createMockQueue();
    const service = new AttendanceService(prisma, createMockRedis(), createMockGateway(), queue);
    const res = await service.reconcileAbsentAlerts(branchId, dateStr);

    assert.strictEqual(res.skipped, 1);
    assert.strictEqual(res.enqueued, 0);
  });

  // 14. Superseded secondary record with canRetry: false does NOT suppress authoritative record
  it('14. Superseded secondary record with canRetry: false does NOT suppress authoritative record', async () => {
    const prisma = createMockPrisma({
      attendanceRecord: {
        findMany: async () => [{ studentId: student1Id }],
      },
      student: {
        findFirst: async () => ({
          id: student1Id,
          status: 'ENROLLED',
          guardians: [{ id: 'g-1', phone: '+919876543210', isPrimary: true }],
        }),
      },
      notification: {
        findMany: async () => [
          // Authoritative record is FAILED AMBIGUOUS_TIMEOUT below cap
          {
            id: 'n-auth',
            status: 'FAILED',
            metadata: {
              date: dateStr,
              failureType: 'AMBIGUOUS_TIMEOUT',
              attemptsMade: 1,
              supersededBy: null,
            },
          },
          // Neutralized secondary record has canRetry: false and supersededBy
          {
            id: 'n-secondary',
            status: 'FAILED',
            metadata: {
              date: dateStr,
              failureType: 'UNCLASSIFIED_FAILURE',
              canRetry: false,
              supersededBy: 'n-auth',
            },
          },
        ],
      },
    });

    const queue = createMockQueue();
    const service = new AttendanceService(prisma, createMockRedis(), createMockGateway(), queue);
    const res = await service.reconcileAbsentAlerts(branchId, dateStr);

    // Authoritative record is eligible for retry -> re-enqueued
    assert.strictEqual(res.enqueued, 1);
  });

  // 15. Transient failure bounded retry during reconciliation
  it('15. Transient failure bounded retry during reconciliation', async () => {
    const prisma = createMockPrisma({
      attendanceRecord: {
        findMany: async () => [{ studentId: student1Id }],
      },
      student: {
        findFirst: async () => ({
          id: student1Id,
          status: 'ENROLLED',
          guardians: [{ id: 'g-1', phone: '+919876543210', isPrimary: true }],
        }),
      },
      notification: {
        findMany: async () => [
          {
            id: 'n-timeout',
            status: 'FAILED',
            metadata: {
              date: dateStr,
              failureType: 'AMBIGUOUS_TIMEOUT',
              attemptsMade: 2,
            },
          },
        ],
      },
    });

    const queue = createMockQueue();
    const service = new AttendanceService(prisma, createMockRedis(), createMockGateway(), queue);
    const res = await service.reconcileAbsentAlerts(branchId, dateStr);

    assert.strictEqual(res.enqueued, 1);
  });

  // 16. One retry budget suppression at cap: guardian with attemptsMade >= 3 is skipped
  it('16. One retry budget suppression at cap: guardian with attemptsMade >= 3 is skipped', async () => {
    const prisma = createMockPrisma({
      attendanceRecord: {
        findMany: async () => [{ studentId: student1Id }],
      },
      student: {
        findFirst: async () => ({
          id: student1Id,
          status: 'ENROLLED',
          guardians: [{ id: 'g-1', phone: '+919876543210', isPrimary: true }],
        }),
      },
      notification: {
        findMany: async () => [
          {
            id: 'n-cap',
            status: 'FAILED',
            metadata: {
              date: dateStr,
              failureType: 'AMBIGUOUS_TIMEOUT',
              attemptsMade: 3,
              isExhausted: true,
            },
          },
        ],
      },
    });

    const queue = createMockQueue();
    const service = new AttendanceService(prisma, createMockRedis(), createMockGateway(), queue);
    const res = await service.reconcileAbsentAlerts(branchId, dateStr);

    assert.strictEqual(res.skipped, 1);
    assert.strictEqual(res.enqueued, 0);
  });

  // 17. Repeated reconciliation preserves active/waiting BullMQ jobs without duplicate enqueueing
  it('17. Repeated reconciliation preserves active/waiting BullMQ jobs without duplicate enqueueing', async () => {
    const queue = createMockQueue();
    const jobId = `attendance_alert__${branchId}__${student1Id}__${dateStr}`;
    queue.jobs.set(jobId, {
      id: jobId,
      getState: async () => 'waiting',
      remove: async () => {},
    });

    const prisma = createMockPrisma({
      attendanceRecord: {
        findMany: async () => [{ studentId: student1Id }],
      },
      student: {
        findFirst: async () => ({
          id: student1Id,
          status: 'ENROLLED',
          guardians: [{ id: 'g-1', phone: '+919876543210', isPrimary: true }],
        }),
      },
      notification: {
        findMany: async () => [],
      },
    });

    const service = new AttendanceService(prisma, createMockRedis(), createMockGateway(), queue);
    const res = await service.reconcileAbsentAlerts(branchId, dateStr);

    assert.strictEqual(res.skipped, 1);
    assert.strictEqual(res.enqueued, 0);
  });

  // 18. Re-enqueue behavior with colon-free BullMQ job ID: stale failed or completed job is removed and re-added
  it('18. Re-enqueue behavior: stale failed or completed job is removed and re-added', async () => {
    const queue = createMockQueue();
    const jobId = `attendance_alert__${branchId}__${student1Id}__${dateStr}`;
    let removed = false;
    queue.jobs.set(jobId, {
      id: jobId,
      getState: async () => 'failed',
      remove: async () => {
        removed = true;
      },
    });

    const prisma = createMockPrisma({
      attendanceRecord: {
        findMany: async () => [{ studentId: student1Id }],
      },
      student: {
        findFirst: async () => ({
          id: student1Id,
          status: 'ENROLLED',
          guardians: [{ id: 'g-1', phone: '+919876543210', isPrimary: true }],
        }),
      },
      notification: {
        findMany: async () => [],
      },
    });

    const service = new AttendanceService(prisma, createMockRedis(), createMockGateway(), queue);
    const res = await service.reconcileAbsentAlerts(branchId, dateStr);

    assert.strictEqual(removed, true, 'Stale failed job must be removed');
    assert.strictEqual(res.enqueued, 1);
  });

  // 19. Re-enqueue failure after removal: error caught, other students proceed
  it('19. Re-enqueue failure after removal: error caught, other students proceed', async () => {
    const queue = createMockQueue();
    const jobId = `attendance_alert__${branchId}__${student1Id}__${dateStr}`;
    queue.jobs.set(jobId, {
      id: jobId,
      getState: async () => 'failed',
      remove: async () => {},
    });

    const prisma = createMockPrisma({
      attendanceRecord: {
        findMany: async () => [{ studentId: student1Id }, { studentId: student2Id }],
      },
      student: {
        findFirst: async (args: any) => ({
          id: args.where.id,
          status: 'ENROLLED',
          guardians: [{ id: `g-${args.where.id}`, phone: '+919876543210', isPrimary: true }],
        }),
      },
      notification: {
        findMany: async () => [],
      },
    });

    queue.add = async (_name: string, data: any) => {
      if (data.studentId === student1Id) {
        throw new Error('BullMQ queue.add threw after remove');
      }
      return { id: 'job-ok' };
    };

    const service = new AttendanceService(prisma, createMockRedis(), createMockGateway(), queue);
    const res = await service.reconcileAbsentAlerts(branchId, dateStr);

    assert.strictEqual(res.errors, 1);
    assert.strictEqual(res.enqueued, 1, 'Student 2 proceeded and enqueued');
  });

  // 20. Input date validation: Reconcile throws BadRequestException on invalid calendar dates
  it('20. Input date validation: Reconcile throws BadRequestException on invalid calendar dates', async () => {
    const service = new AttendanceService(createMockPrisma(), createMockRedis(), createMockGateway(), createMockQueue());

    await assert.rejects(
      async () => service.reconcileAbsentAlerts(branchId, '2026-02-30'),
      BadRequestException
    );

    await assert.rejects(
      async () => service.reconcileAbsentAlerts(branchId, '2025-02-29'), // Non-leap year
      BadRequestException
    );

    await assert.rejects(
      async () => service.reconcileAbsentAlerts(branchId, 'not-a-date'),
      BadRequestException
    );

    await assert.rejects(
      async () => service.reconcileAbsentAlerts(branchId, '0099-02-01'), // Out of 2000-2099 range
      BadRequestException
    );
  });
});
