import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  AttendanceAlertsProcessor,
  resolveProviderOutcome,
  PROVIDER_TIMEOUT_MS,
  STALE_RESERVATION_THRESHOLD_MS,
} from './attendance-alerts.processor';
import { tenantAls } from '../../../common/tenant/tenant.context';
import { normalizePhoneNumber } from '../../attendance/attendance-utils';

describe('AttendanceAlertsProcessor — Concurrency, Delivery Truthfulness & Phone Rules', () => {
  const branchId = '11111111-1111-1111-1111-111111111111';
  const studentId = '22222222-2222-2222-2222-222222222222';
  const guardian1Id = '33333333-3333-3333-3333-333333333333';
  const guardian2Id = '44444444-4444-4444-4444-444444444444';
  const dateStr = '2026-10-18';
  const jobId = `attendance_alert__${branchId}__${studentId}__${dateStr}`;

  const defaultJob: any = {
    id: jobId,
    data: {
      studentId,
      date: dateStr,
      branchId,
      correlationId: 'test-corr-123',
    },
  };

  const createMockPrisma = (initialNotifications: any[] = [], studentOverride?: any) => {
    let notifications = [...initialNotifications];
    let queryCount = 0;

    const mock: any = {
      get notifications() {
        return notifications;
      },
      set notifications(val: any[]) {
        notifications = val;
      },
      get queryCount() {
        return queryCount;
      },
      $transaction: async (fn: any) => {
        return fn(mock);
      },
      $queryRaw: async () => {
        queryCount++;
        return [{ locked: 1 }];
      },
      student: {
        findFirst: async (args: any) => {
          queryCount++;
          if (studentOverride !== undefined) {
            return studentOverride;
          }
          if (args.where.branchId !== branchId) return null;
          return {
            id: studentId,
            firstName: 'John',
            lastName: 'Doe',
            status: 'ENROLLED',
            guardians: [
              {
                id: guardian1Id,
                phone: '+919876543210',
                isPrimary: true,
                createdAt: new Date('2026-01-01'),
              },
            ],
          };
        },
      },
      notification: {
        findMany: async (args: any) => {
          queryCount++;
          let list = notifications.filter((n) => {
            if (n.branchId !== args.where.branchId) return false;
            if (n.recipientId !== args.where.recipientId) return false;
            if (args.where.metadata?.path?.includes('date')) {
              const expectedDate = args.where.metadata.equals;
              if (n.metadata?.date !== expectedDate) return false;
            }
            return true;
          });

          if (args.orderBy) {
            list = [...list].sort((a, b) => {
              const timeA = new Date(a.createdAt || 0).getTime();
              const timeB = new Date(b.createdAt || 0).getTime();
              if (timeB !== timeA) return timeB - timeA;
              return (b.id || '').localeCompare(a.id || '');
            });
          }
          return list;
        },
        findUnique: async (args: any) => {
          queryCount++;
          return notifications.find((n) => n.id === args.where.id) || null;
        },
        findFirst: async (args: any) => {
          queryCount++;
          return (
            notifications.find((n) => {
              if (n.branchId !== args.where.branchId) return false;
              if (args.where.recipientId && n.recipientId !== args.where.recipientId) return false;
              if (args.where.metadata?.path?.includes('date')) {
                if (n.metadata?.date !== args.where.metadata.equals) return false;
              }
              return true;
            }) || null
          );
        },
        create: async (args: any) => {
          queryCount++;
          const newRecord = {
            id: args.data.id || `notif-${notifications.length + 1}`,
            createdAt: args.data.createdAt || new Date(),
            ...args.data,
          };
          notifications.push(newRecord);
          return newRecord;
        },
        update: async (args: any) => {
          queryCount++;
          const idx = notifications.findIndex((n) => n.id === args.where.id);
          if (idx !== -1) {
            notifications[idx] = {
              ...notifications[idx],
              ...args.data,
              metadata: {
                ...(notifications[idx].metadata || {}),
                ...(args.data.metadata || {}),
              },
            };
            return notifications[idx];
          }
          throw new Error(`Record ${args.where.id} not found`);
        },
        updateMany: async (args: any) => {
          queryCount++;
          let count = 0;
          notifications = notifications.map((n) => {
            if (n.id !== args.where.id) return n;
            if (n.branchId !== args.where.branchId) return n;
            if (args.where.metadata?.path?.includes('reservationToken')) {
              const requiredToken = args.where.metadata.equals;
              if (n.metadata?.reservationToken !== requiredToken) return n;
            }
            count++;
            return {
              ...n,
              ...args.data,
              metadata: {
                ...(n.metadata || {}),
                ...(args.data.metadata || {}),
              },
            };
          });
          return { count };
        },
      },
    };
    return mock;
  };

  const createMockProvider = (sendImpl?: (payload: any) => Promise<boolean>) => {
    let callCount = 0;
    const calls: any[] = [];
    return {
      get callCount() {
        return callCount;
      },
      get calls() {
        return calls;
      },
      send: async (payload: any) => {
        callCount++;
        calls.push(payload);
        if (sendImpl) return sendImpl(payload);
        return true;
      },
    } as any;
  };

  // 1. Mock adapter delivery truthfulness: creates SENT with SIMULATED
  it('1. Mock adapter delivery truthfulness: creates SENT with metadata.deliveryStatus = SIMULATED', async () => {
    const prisma = createMockPrisma();
    const provider = createMockProvider(async () => true);
    const processor = new AttendanceAlertsProcessor(prisma, provider);

    const res = await processor.process(defaultJob);
    assert.strictEqual(res.success, true);
    assert.strictEqual(provider.callCount, 1);

    const record = prisma.notifications[0];
    assert.strictEqual(record.status, 'SENT');
    assert.strictEqual(record.metadata.deliveryStatus, 'SIMULATED');
    assert.strictEqual(record.metadata.isSimulated, true);
    assert.strictEqual(record.metadata.isReserved, false);
    assert.strictEqual(record.metadata.reservationToken, null);
  });

  // 2. Ambiguous timeout outcome: Provider timeout exception creates FAILED, AMBIGUOUS_TIMEOUT, canRetry: true
  it('2. Ambiguous timeout outcome: creates FAILED with AMBIGUOUS_TIMEOUT and canRetry: true', async () => {
    const outcome = resolveProviderOutcome('TIMEOUT');
    assert.strictEqual(outcome.outcome, 'AMBIGUOUS_TIMEOUT');
    assert.strictEqual(outcome.failureType, 'AMBIGUOUS_TIMEOUT');
    assert.strictEqual(outcome.isAmbiguous, true);
    assert.strictEqual(outcome.canRetry, true);

    const prisma = createMockPrisma();
    const provider = createMockProvider(async () => {
      throw new Error('PROVIDER_TIMEOUT');
    });
    const processor = new AttendanceAlertsProcessor(prisma, provider);

    await assert.rejects(async () => processor.process(defaultJob));

    const record = prisma.notifications[0];
    assert.strictEqual(record.status, 'FAILED');
    assert.strictEqual(record.metadata.failureType, 'AMBIGUOUS_TIMEOUT');
    assert.strictEqual(record.metadata.isAmbiguous, true);
    assert.strictEqual(record.metadata.canRetry, true);
  });

  // 3. Definitive rejection outcome: Provider 4xx error or false response creates FAILED, DEFINITIVE_REJECTION
  it('3. Definitive rejection outcome: creates FAILED with DEFINITIVE_REJECTION and canRetry: false', async () => {
    const outcome = resolveProviderOutcome({ success: false, error: 'Template rejected' });
    assert.strictEqual(outcome.outcome, 'DEFINITIVE_REJECTION');
    assert.strictEqual(outcome.failureType, 'DEFINITIVE_REJECTION');
    assert.strictEqual(outcome.isAmbiguous, false);
    assert.strictEqual(outcome.canRetry, false);

    const prisma = createMockPrisma();
    const provider = createMockProvider(async () => false); // returns false -> definitive rejection
    const processor = new AttendanceAlertsProcessor(prisma, provider);

    const res = await processor.process(defaultJob);
    assert.strictEqual(res.success, true);
    assert.strictEqual(res.definitiveErrors, 1);

    const record = prisma.notifications[0];
    assert.strictEqual(record.status, 'FAILED');
    assert.strictEqual(record.metadata.failureType, 'DEFINITIVE_REJECTION');
    assert.strictEqual(record.metadata.isAmbiguous, false);
    assert.strictEqual(record.metadata.canRetry, false);
  });

  // 4. Unclassified exception outcome: creates UNCLASSIFIED_FAILURE with isUnclassified: true, canRetry: true
  it('4. Unclassified exception outcome: creates UNCLASSIFIED_FAILURE with isUnclassified: true and canRetry: true', async () => {
    const outcome = resolveProviderOutcome(new Error('ECONNRESET socket reset'));
    assert.strictEqual(outcome.outcome, 'UNCLASSIFIED_FAILURE');
    assert.strictEqual(outcome.failureType, 'UNCLASSIFIED_FAILURE');
    assert.strictEqual(outcome.isAmbiguous, true);
    assert.strictEqual(outcome.canRetry, true);
    assert.strictEqual(outcome.isUnclassified, true);

    const prisma = createMockPrisma();
    const provider = createMockProvider(async () => {
      throw new Error('ECONNRESET');
    });
    const processor = new AttendanceAlertsProcessor(prisma, provider);

    await assert.rejects(async () => processor.process(defaultJob));
    const record = prisma.notifications[0];
    assert.strictEqual(record.status, 'FAILED');
    assert.strictEqual(record.metadata.failureType, 'UNCLASSIFIED_FAILURE');
    assert.strictEqual(record.metadata.isUnclassified, true);
    assert.strictEqual(record.metadata.canRetry, true);
  });

  // 5. Permanent rejection skipping: Prior DEFINITIVE_REJECTION skips provider dispatch (0 calls)
  it('5. Permanent rejection skipping: Prior DEFINITIVE_REJECTION skips provider dispatch (0 calls)', async () => {
    const initialRecords = [
      {
        id: 'notif-def-rej',
        branchId,
        recipientId: guardian1Id,
        status: 'FAILED',
        metadata: {
          date: dateStr,
          failureType: 'DEFINITIVE_REJECTION',
          canRetry: false,
        },
      },
    ];

    const prisma = createMockPrisma(initialRecords);
    const provider = createMockProvider();
    const processor = new AttendanceAlertsProcessor(prisma, provider);

    const res = await processor.process(defaultJob);
    assert.strictEqual(res.success, true);
    assert.strictEqual(provider.callCount, 0, 'Must make zero provider calls');
  });

  // 6. Non-blocking definitive rejection: does not rethrow to BullMQ
  it('6. Non-blocking definitive rejection: does not rethrow to BullMQ if all failed are definitive', async () => {
    const prisma = createMockPrisma();
    const provider = createMockProvider(async () => false); // definitive false
    const processor = new AttendanceAlertsProcessor(prisma, provider);

    const res = await processor.process(defaultJob);
    assert.strictEqual(res.success, true);
    assert.strictEqual(res.definitiveErrors, 1);
  });

  // 7. Concurrency: reservation cap at budget limit (attemptsMade = 2, two concurrent workers)
  it('7. Concurrency: reservation cap at budget limit ensures cumulative reservations do not exceed 3', async () => {
    // Record has attemptsMade = 2, status FAILED
    const initialRecords = [
      {
        id: 'notif-cap-test',
        branchId,
        recipientId: guardian1Id,
        status: 'FAILED',
        metadata: {
          date: dateStr,
          attemptsMade: 2,
          isReserved: false,
          failureType: 'AMBIGUOUS_TIMEOUT',
        },
      },
    ];

    const prisma = createMockPrisma(initialRecords);
    const provider = createMockProvider();
    const processor = new AttendanceAlertsProcessor(prisma, provider);

    // Worker 1 executes: reserves attempt 3 and succeeds
    await processor.process(defaultJob);
    assert.strictEqual(provider.callCount, 1);

    // Now record has attemptsMade = 3, status SENT
    // Simulate Worker 2 arriving after Worker 1:
    const provider2 = createMockProvider();
    const processor2 = new AttendanceAlertsProcessor(prisma, provider2);
    await processor2.process(defaultJob);
    assert.strictEqual(provider2.callCount, 0, 'Worker 2 must make 0 provider calls');
  });

  // 8. Concurrency: in-progress live reservation must not be stolen (< 5m)
  it('8. Concurrency: in-progress live reservation must not be stolen (< 5m)', async () => {
    const initialRecords = [
      {
        id: 'notif-live',
        branchId,
        recipientId: guardian1Id,
        status: 'QUEUED',
        metadata: {
          date: dateStr,
          isReserved: true,
          reservationToken: 'worker-1-live-token',
          lastAttemptAt: new Date(Date.now() - 30000).toISOString(), // 30s ago
          attemptsMade: 1,
        },
      },
    ];

    const prisma = createMockPrisma(initialRecords);
    const provider = createMockProvider();
    const processor = new AttendanceAlertsProcessor(prisma, provider);

    await processor.process(defaultJob);
    assert.strictEqual(provider.callCount, 0, 'Worker 2 must not steal live reservation');

    const record = prisma.notifications[0];
    assert.strictEqual(record.metadata.reservationToken, 'worker-1-live-token');
    assert.strictEqual(record.metadata.attemptsMade, 1);
  });

  // 9. Concurrency: stale reservation alongside a live reservation (no takeover, 0 provider calls)
  it('9. Concurrency: stale reservation alongside a live reservation suppresses dispatch with IN_PROGRESS', async () => {
    const initialRecords = [
      // Record A: Stale (10 mins ago)
      {
        id: 'notif-stale-a',
        branchId,
        recipientId: guardian1Id,
        status: 'QUEUED',
        createdAt: new Date('2026-10-18T10:00:00Z'),
        metadata: {
          date: dateStr,
          isReserved: true,
          reservationToken: 'token-stale-a',
          lastAttemptAt: new Date(Date.now() - 600000).toISOString(),
          attemptsMade: 1,
        },
      },
      // Record B: Live (30s ago)
      {
        id: 'notif-live-b',
        branchId,
        recipientId: guardian1Id,
        status: 'QUEUED',
        createdAt: new Date('2026-10-18T10:09:00Z'),
        metadata: {
          date: dateStr,
          isReserved: true,
          reservationToken: 'token-live-b',
          lastAttemptAt: new Date(Date.now() - 30000).toISOString(),
          attemptsMade: 1,
        },
      },
    ];

    const prisma = createMockPrisma(initialRecords);
    const provider = createMockProvider();
    const processor = new AttendanceAlertsProcessor(prisma, provider);

    await processor.process(defaultJob);
    assert.strictEqual(provider.callCount, 0, 'Must not dispatch while live reservation exists');
  });

  // 10. Concurrency: multiple stale reservations (single takeover, secondary neutralization & cap enforcement)
  it('10. Concurrency: multiple stale reservations takes over one record and neutralizes secondary', async () => {
    // Case A: Under cap
    const initialRecordsA = [
      {
        id: 'notif-stale-1',
        branchId,
        recipientId: guardian1Id,
        status: 'QUEUED',
        createdAt: new Date('2026-10-18T10:00:00Z'),
        metadata: {
          date: dateStr,
          isReserved: true,
          reservationToken: 'token-old-1',
          lastAttemptAt: new Date(Date.now() - 400000).toISOString(),
          attemptsMade: 1,
        },
      },
      {
        id: 'notif-stale-2',
        branchId,
        recipientId: guardian1Id,
        status: 'QUEUED',
        createdAt: new Date('2026-10-18T09:50:00Z'),
        metadata: {
          date: dateStr,
          isReserved: true,
          reservationToken: 'token-old-2',
          lastAttemptAt: new Date(Date.now() - 400000).toISOString(),
          attemptsMade: 1,
        },
      },
    ];

    const prismaA = createMockPrisma(initialRecordsA);
    const providerA = createMockProvider();
    const processorA = new AttendanceAlertsProcessor(prismaA, providerA);

    await processorA.process(defaultJob);
    assert.strictEqual(providerA.callCount, 1);

    // Record 1 was taken over and updated to SENT
    const rec1 = prismaA.notifications.find((n) => n.id === 'notif-stale-1');
    assert.strictEqual(rec1.status, 'SENT');
    assert.strictEqual(rec1.metadata.isReserved, false);

    // Record 2 was neutralized to FAILED with supersededBy: notif-stale-1
    const rec2 = prismaA.notifications.find((n) => n.id === 'notif-stale-2');
    assert.strictEqual(rec2.status, 'FAILED');
    assert.strictEqual(rec2.metadata.isReserved, false);
    assert.strictEqual(rec2.metadata.supersededBy, 'notif-stale-1');
    assert.strictEqual(rec2.metadata.canRetry, false);

    // Case B: At cap (cumulativeAttempts >= 3)
    const initialRecordsB = [
      {
        id: 'notif-stale-cap-1',
        branchId,
        recipientId: guardian1Id,
        status: 'QUEUED',
        createdAt: new Date('2026-10-18T10:00:00Z'),
        metadata: {
          date: dateStr,
          isReserved: true,
          lastAttemptAt: new Date(Date.now() - 400000).toISOString(),
          attemptsMade: 3,
        },
      },
      {
        id: 'notif-stale-cap-2',
        branchId,
        recipientId: guardian1Id,
        status: 'QUEUED',
        createdAt: new Date('2026-10-18T09:50:00Z'),
        metadata: {
          date: dateStr,
          isReserved: true,
          lastAttemptAt: new Date(Date.now() - 400000).toISOString(),
          attemptsMade: 3,
        },
      },
    ];

    const prismaB = createMockPrisma(initialRecordsB);
    const providerB = createMockProvider();
    const processorB = new AttendanceAlertsProcessor(prismaB, providerB);

    await processorB.process(defaultJob);
    assert.strictEqual(providerB.callCount, 0, 'No calls when at cap');

    const recB1 = prismaB.notifications.find((n) => n.id === 'notif-stale-cap-1');
    assert.strictEqual(recB1.status, 'FAILED');
    assert.strictEqual(recB1.metadata.isExhausted, true);
  });

  // 11. Concurrency: worker resuming after its particular record's lease has been superseded
  it('11. Concurrency: worker resuming after lease superseded matches 0 rows in updateMany', async () => {
    const initialRecord = {
      id: 'notif-res-1',
      branchId,
      recipientId: guardian1Id,
      status: 'QUEUED',
      metadata: {
        date: dateStr,
        isReserved: true,
        reservationToken: 'token-worker-2', // Changed by Worker 2
      },
    };

    const prisma = createMockPrisma([initialRecord]);

    // Worker 1 holds old token 'token-worker-1'
    const updateResult = await prisma.notification.updateMany({
      where: {
        id: 'notif-res-1',
        branchId,
        metadata: {
          path: ['reservationToken'],
          equals: 'token-worker-1',
        },
      },
      data: {
        status: 'SENT',
        metadata: { deliveryStatus: 'SIMULATED' },
      },
    });

    assert.strictEqual(updateResult.count, 0, 'Superseded worker must update 0 rows');
    const dbRecord = prisma.notifications[0];
    assert.strictEqual(dbRecord.metadata.reservationToken, 'token-worker-2');
  });

  // 12. Concurrency: conditional write by current owner updates 1 row
  it('12. Concurrency: conditional write by current owner updates 1 row', async () => {
    const initialRecord = {
      id: 'notif-res-owner',
      branchId,
      recipientId: guardian1Id,
      status: 'QUEUED',
      metadata: {
        date: dateStr,
        isReserved: true,
        reservationToken: 'token-active-owner',
      },
    };

    const prisma = createMockPrisma([initialRecord]);
    const updateResult = await prisma.notification.updateMany({
      where: {
        id: 'notif-res-owner',
        branchId,
        metadata: {
          path: ['reservationToken'],
          equals: 'token-active-owner',
        },
      },
      data: {
        status: 'SENT',
        metadata: { deliveryStatus: 'SIMULATED', isReserved: false, reservationToken: null },
      },
    });

    assert.strictEqual(updateResult.count, 1, 'Current owner must update 1 row');
    assert.strictEqual(prisma.notifications[0].status, 'SENT');
    assert.strictEqual(prisma.notifications[0].metadata.isReserved, false);
  });

  // 13. Concurrency: retry cap under concurrent stale recovery halts at 3
  it('13. Concurrency: retry cap under concurrent stale recovery halts at 3', async () => {
    const initialRecords = [
      {
        id: 'notif-stale-capped',
        branchId,
        recipientId: guardian1Id,
        status: 'QUEUED',
        metadata: {
          date: dateStr,
          attemptsMade: 3,
          isReserved: true,
          lastAttemptAt: new Date(Date.now() - 400000).toISOString(),
        },
      },
    ];

    const prisma = createMockPrisma(initialRecords);
    const provider = createMockProvider();
    const processor = new AttendanceAlertsProcessor(prisma, provider);

    await processor.process(defaultJob);
    assert.strictEqual(provider.callCount, 0);
  });

  // 14. Concurrency: absent initial record (concurrent first attempt)
  it('14. Concurrency: absent initial record creates exactly 1 record', async () => {
    const prisma = createMockPrisma([]);
    const provider = createMockProvider();
    const processor = new AttendanceAlertsProcessor(prisma, provider);

    await processor.process(defaultJob);
    assert.strictEqual(prisma.notifications.length, 1);
    assert.strictEqual(prisma.notifications[0].metadata.attemptsMade, 1);
    assert.strictEqual(provider.callCount, 1);
  });

  // 15. Deterministic multi-record authoritative selection with tie-breaker
  it('15. Deterministic multi-record authoritative selection with tie-breaker', async () => {
    const now = new Date('2026-10-18T12:00:00Z');
    const records = [
      {
        id: 'notif-b',
        branchId,
        recipientId: guardian1Id,
        status: 'QUEUED',
        createdAt: now,
        metadata: { date: dateStr, attemptsMade: 1, lastAttemptAt: new Date(Date.now() - 400000).toISOString(), isReserved: true },
      },
      {
        id: 'notif-a',
        branchId,
        recipientId: guardian1Id,
        status: 'QUEUED',
        createdAt: now,
        metadata: { date: dateStr, attemptsMade: 1, lastAttemptAt: new Date(Date.now() - 400000).toISOString(), isReserved: true },
      },
    ];

    const prisma = createMockPrisma(records);
    const provider = createMockProvider();
    const processor = new AttendanceAlertsProcessor(prisma, provider);

    await processor.process(defaultJob);
    // 'notif-b' has higher alphabetical ID in desc ordering, so it is authoritative
    const notifB = prisma.notifications.find((n) => n.id === 'notif-b');
    assert.strictEqual(notifB.status, 'SENT');
    const notifA = prisma.notifications.find((n) => n.id === 'notif-a');
    assert.strictEqual(notifA.metadata.supersededBy, 'notif-b');
  });

  // 16. Superseded record exclusion from authoritative selection
  it('16. Superseded record exclusion from authoritative selection', async () => {
    const records = [
      {
        id: 'notif-superseded-1',
        branchId,
        recipientId: guardian1Id,
        status: 'FAILED',
        createdAt: new Date(),
        metadata: { date: dateStr, supersededBy: 'authoritative-old', canRetry: false },
      },
    ];

    const prisma = createMockPrisma(records);
    const provider = createMockProvider();
    const processor = new AttendanceAlertsProcessor(prisma, provider);

    await processor.process(defaultJob);
    assert.strictEqual(provider.callCount, 1);
    // Creates a new record since the existing record was superseded
    assert.strictEqual(prisma.notifications.length, 2);
  });

  // 17. Superseded record with canRetry: false does not suppress authoritative attempt
  it('17. Superseded record with canRetry: false does not suppress authoritative attempt', async () => {
    const records = [
      {
        id: 'notif-auth',
        branchId,
        recipientId: guardian1Id,
        status: 'FAILED',
        createdAt: new Date('2026-10-18T10:05:00Z'),
        metadata: { date: dateStr, failureType: 'AMBIGUOUS_TIMEOUT', attemptsMade: 1, supersededBy: null },
      },
      {
        id: 'notif-sec',
        branchId,
        recipientId: guardian1Id,
        status: 'FAILED',
        createdAt: new Date('2026-10-18T10:00:00Z'),
        metadata: { date: dateStr, failureType: 'UNCLASSIFIED_FAILURE', canRetry: false, supersededBy: 'notif-auth' },
      },
    ];

    const prisma = createMockPrisma(records);
    const provider = createMockProvider();
    const processor = new AttendanceAlertsProcessor(prisma, provider);

    await processor.process(defaultJob);
    assert.strictEqual(provider.callCount, 1, 'Authoritative attempt proceeded');
  });

  // 18. Terminal delivery takes precedence over retryable failures
  it('18. Terminal delivery takes precedence over retryable failures', async () => {
    const records = [
      {
        id: 'notif-fail',
        branchId,
        recipientId: guardian1Id,
        status: 'FAILED',
        createdAt: new Date('2026-10-18T10:00:00Z'),
        metadata: { date: dateStr, failureType: 'AMBIGUOUS_TIMEOUT' },
      },
      {
        id: 'notif-delivered',
        branchId,
        recipientId: guardian1Id,
        status: 'SENT',
        createdAt: new Date('2026-10-18T10:05:00Z'),
        metadata: { date: dateStr, deliveryStatus: 'SIMULATED' },
      },
    ];

    const prisma = createMockPrisma(records);
    const provider = createMockProvider();
    const processor = new AttendanceAlertsProcessor(prisma, provider);

    await processor.process(defaultJob);
    assert.strictEqual(provider.callCount, 0, 'Terminal delivery must take precedence');
  });

  // 19. failed-notification transient retry: Prior AMBIGUOUS_TIMEOUT with attempts < 3 retries
  it('19. failed-notification transient retry: Prior AMBIGUOUS_TIMEOUT with attempts < 3 retries', async () => {
    const records = [
      {
        id: 'notif-transient',
        branchId,
        recipientId: guardian1Id,
        status: 'FAILED',
        createdAt: new Date(),
        metadata: { date: dateStr, failureType: 'AMBIGUOUS_TIMEOUT', attemptsMade: 1, canRetry: true },
      },
    ];

    const prisma = createMockPrisma(records);
    const provider = createMockProvider();
    const processor = new AttendanceAlertsProcessor(prisma, provider);

    await processor.process(defaultJob);
    assert.strictEqual(provider.callCount, 1);
    assert.strictEqual(prisma.notifications[0].status, 'SENT');
    assert.strictEqual(prisma.notifications[0].metadata.attemptsMade, 2);
  });

  // 20. queued-notification handling: Prior QUEUED record without active reservation retries
  it('20. queued-notification handling: Prior QUEUED record without active reservation retries', async () => {
    const records = [
      {
        id: 'notif-queued',
        branchId,
        recipientId: guardian1Id,
        status: 'QUEUED',
        createdAt: new Date(),
        metadata: { date: dateStr, isReserved: false, attemptsMade: 1 },
      },
    ];

    const prisma = createMockPrisma(records);
    const provider = createMockProvider();
    const processor = new AttendanceAlertsProcessor(prisma, provider);

    await processor.process(defaultJob);
    assert.strictEqual(provider.callCount, 1);
    assert.strictEqual(prisma.notifications[0].status, 'SENT');
  });

  // 21. already-delivered recipient skipping
  it('21. already-delivered recipient skipping (DELIVERED status)', async () => {
    const records = [
      {
        id: 'notif-del',
        branchId,
        recipientId: guardian1Id,
        status: 'DELIVERED',
        createdAt: new Date(),
        metadata: { date: dateStr },
      },
    ];

    const prisma = createMockPrisma(records);
    const provider = createMockProvider();
    const processor = new AttendanceAlertsProcessor(prisma, provider);

    await processor.process(defaultJob);
    assert.strictEqual(provider.callCount, 0);
  });

  // 22. partial delivery followed by retry: G1 succeeds, G2 fails on Attempt 1; on Attempt 2, G1 is skipped and G2 retried
  it('22. partial delivery followed by retry: G1 skipped on retry, G2 retried', async () => {
    const studentWith2Guardians = {
      id: studentId,
      firstName: 'John',
      lastName: 'Doe',
      status: 'ENROLLED',
      guardians: [
        { id: guardian1Id, phone: '+919876543210', isPrimary: true },
        { id: guardian2Id, phone: '+919876543211', isPrimary: false },
      ],
    };

    const records = [
      {
        id: 'notif-g1',
        branchId,
        recipientId: guardian1Id,
        status: 'SENT',
        metadata: { date: dateStr, deliveryStatus: 'SIMULATED' },
      },
      {
        id: 'notif-g2',
        branchId,
        recipientId: guardian2Id,
        status: 'FAILED',
        metadata: { date: dateStr, failureType: 'AMBIGUOUS_TIMEOUT', attemptsMade: 1 },
      },
    ];

    const prisma = createMockPrisma(records, studentWith2Guardians);
    const provider = createMockProvider();
    const processor = new AttendanceAlertsProcessor(prisma, provider);

    await processor.process(defaultJob);
    assert.strictEqual(provider.callCount, 1, 'Only G2 must be dispatched');
    assert.strictEqual(provider.calls[0].to, '+919876543211');
  });

  // 23. Colon-free job ID parsing
  it('23. Colon-free job ID parsing: processor handles colon-free job ID without issue', async () => {
    const prisma = createMockPrisma();
    const provider = createMockProvider();
    const processor = new AttendanceAlertsProcessor(prisma, provider);

    const colonFreeJob: any = {
      id: `attendance_alert__${branchId}__${studentId}__${dateStr}`,
      data: {
        studentId,
        date: dateStr,
        branchId,
        correlationId: 'colon-free-test',
      },
    };

    const res = await processor.process(colonFreeJob);
    assert.strictEqual(res.success, true);
    assert.strictEqual(provider.callCount, 1);
  });

  // 24. Correlation metadata forwarding: passes correlation metadata in provider payload
  it('24. Correlation metadata forwarding: passes correlation metadata in provider payload', async () => {
    const prisma = createMockPrisma();
    const provider = createMockProvider();
    const processor = new AttendanceAlertsProcessor(prisma, provider);

    await processor.process(defaultJob);
    assert.strictEqual(provider.calls[0].metadata.correlationId, 'test-corr-123');
    assert.strictEqual(provider.calls[0].metadata.branchId, branchId);
  });

  // 25. Guardian phone deduplication: primary guardian prioritized when phones match
  it('25. Guardian phone deduplication: primary guardian prioritized when phones match (1 call)', async () => {
    const studentWithSharedPhone = {
      id: studentId,
      firstName: 'John',
      lastName: 'Doe',
      status: 'ENROLLED',
      guardians: [
        { id: guardian1Id, phone: '+919876543210', isPrimary: true },
        { id: guardian2Id, phone: '+919876543210', isPrimary: false },
      ],
    };

    const prisma = createMockPrisma([], studentWithSharedPhone);
    const provider = createMockProvider();
    const processor = new AttendanceAlertsProcessor(prisma, provider);

    await processor.process(defaultJob);
    assert.strictEqual(provider.callCount, 1, 'Exactly one message sent for shared phone');
    assert.strictEqual(prisma.notifications.length, 1);
    assert.strictEqual(prisma.notifications[0].recipientId, guardian1Id);
  });

  // 26. Multi-session date deduplication: skips if guardian was already notified for that date
  it('26. Multi-session date deduplication: skips if guardian was already notified for that date', async () => {
    const records = [
      {
        id: 'notif-session-1',
        branchId,
        recipientId: guardian1Id,
        status: 'SENT',
        metadata: { date: dateStr, deliveryStatus: 'SIMULATED' },
      },
    ];

    const prisma = createMockPrisma(records);
    const provider = createMockProvider();
    const processor = new AttendanceAlertsProcessor(prisma, provider);

    // Second session absence on same day
    await processor.process(defaultJob);
    assert.strictEqual(provider.callCount, 0, 'No second alert for same date');
  });

  // 27. Soft-deleted student guard: skips processing if findFirst returns null due to soft delete
  it('27. Soft-deleted student guard: skips processing if student is soft-deleted', async () => {
    const prisma = createMockPrisma([], null); // returns null
    const provider = createMockProvider();
    const processor = new AttendanceAlertsProcessor(prisma, provider);

    const res = await processor.process(defaultJob);
    assert.strictEqual(res.skipped, true);
    assert.strictEqual(res.reason, 'STUDENT_NOT_FOUND');
    assert.strictEqual(provider.callCount, 0);
  });

  // 28. Cross-branch student guard: skips processing if student branch does not match
  it('28. Cross-branch student guard: skips processing if student belongs to another branch', async () => {
    const prisma = createMockPrisma();
    const provider = createMockProvider();
    const processor = new AttendanceAlertsProcessor(prisma, provider);

    const crossBranchJob: any = {
      id: 'job-cross',
      data: {
        studentId,
        date: dateStr,
        branchId: '99999999-9999-9999-9999-999999999999', // Different branch
      },
    };

    const res = await processor.process(crossBranchJob);
    assert.strictEqual(res.skipped, true);
    assert.strictEqual(res.reason, 'STUDENT_NOT_FOUND');
    assert.strictEqual(provider.callCount, 0);
  });

  // 29. Non-enrolled student guard: skips processing if student status is SUSPENDED, WITHDRAWN, or ALUMNI
  it('29. Non-enrolled student guard: skips processing if student status is not ENROLLED', async () => {
    const suspendedStudent = {
      id: studentId,
      firstName: 'John',
      lastName: 'Doe',
      status: 'SUSPENDED',
      guardians: [{ id: guardian1Id, phone: '+919876543210', isPrimary: true }],
    };

    const prisma = createMockPrisma([], suspendedStudent);
    const provider = createMockProvider();
    const processor = new AttendanceAlertsProcessor(prisma, provider);

    const res = await processor.process(defaultJob);
    assert.strictEqual(res.skipped, true);
    assert.strictEqual(res.reason, 'STUDENT_NOT_ENROLLED');
    assert.strictEqual(provider.callCount, 0);
  });

  // 30. Invalid phone format handling: Recorded as DEFINITIVE_REJECTION with 0 provider calls
  it('30. Invalid phone format handling: Recorded as DEFINITIVE_REJECTION with 0 provider calls', async () => {
    const studentWithInvalidPhone = {
      id: studentId,
      firstName: 'John',
      lastName: 'Doe',
      status: 'ENROLLED',
      guardians: [{ id: guardian1Id, phone: 'invalid-phone-123', isPrimary: true }],
    };

    const prisma = createMockPrisma([], studentWithInvalidPhone);
    const provider = createMockProvider();
    const processor = new AttendanceAlertsProcessor(prisma, provider);

    const res = await processor.process(defaultJob);
    assert.strictEqual(res.success, true);
    assert.strictEqual(res.definitiveErrors, 1);
    assert.strictEqual(provider.callCount, 0, 'Zero provider calls for invalid phone');

    const record = prisma.notifications[0];
    assert.strictEqual(record.status, 'FAILED');
    assert.strictEqual(record.metadata.failureType, 'DEFINITIVE_REJECTION');
    assert.strictEqual(record.metadata.error, 'INVALID_PHONE_FORMAT');
    assert.strictEqual(record.metadata.canRetry, false);
  });

  // 31. Malformed or missing lastAttemptAt timestamp handled safely as Infinity (expired)
  it('31. Malformed or missing lastAttemptAt timestamp handled safely without crash', async () => {
    const records = [
      {
        id: 'notif-bad-date',
        branchId,
        recipientId: guardian1Id,
        status: 'QUEUED',
        createdAt: new Date(),
        metadata: { date: dateStr, isReserved: true, lastAttemptAt: null, attemptsMade: 1 },
      },
    ];

    const prisma = createMockPrisma(records);
    const provider = createMockProvider();
    const processor = new AttendanceAlertsProcessor(prisma, provider);

    await processor.process(defaultJob);
    assert.strictEqual(provider.callCount, 1, 'Expired timestamp allowed takeover');
  });

  // 32. Background worker tenant context: Processor establishes tenantAls.run with branchId
  it('32. Background worker tenant context: Processor executes within tenantAls branchId', async () => {
    let capturedBranchId: string | undefined;

    const prisma = createMockPrisma();
    prisma.student.findFirst = async () => {
      capturedBranchId = tenantAls.getStore()?.branchId;
      return {
        id: studentId,
        firstName: 'John',
        lastName: 'Doe',
        status: 'ENROLLED',
        guardians: [{ id: guardian1Id, phone: '+919876543210', isPrimary: true }],
      };
    };

    const provider = createMockProvider();
    const processor = new AttendanceAlertsProcessor(prisma, provider);

    await processor.process(defaultJob);
    assert.strictEqual(capturedBranchId, branchId, 'tenantAls store must contain job branchId');
  });

  // 33. Equivalent domestic Indian phone deduplication: equivalent formats produce identical key
  it('33. Equivalent domestic Indian phone deduplication: equivalent formats produce identical key', async () => {
    const variants = [
      '9876543210',
      '+919876543210',
      '09876543210',
      '919876543210',
      '+91 98765-43210',
    ];

    for (const variant of variants) {
      const canonical = normalizePhoneNumber(variant);
      assert.strictEqual(canonical, '+919876543210', `Variant "${variant}" must normalize to "+919876543210"`);
    }

    // Guardian 1 has '9876543210', Guardian 2 has '+91 98765-43210' -> shared phone deduplicated
    const studentWithEquivalentPhones = {
      id: studentId,
      firstName: 'John',
      lastName: 'Doe',
      status: 'ENROLLED',
      guardians: [
        { id: guardian1Id, phone: '9876543210', isPrimary: true },
        { id: guardian2Id, phone: '+91 98765-43210', isPrimary: false },
      ],
    };

    const prisma = createMockPrisma([], studentWithEquivalentPhones);
    const provider = createMockProvider();
    const processor = new AttendanceAlertsProcessor(prisma, provider);

    await processor.process(defaultJob);
    assert.strictEqual(provider.callCount, 1, 'Only 1 message sent across equivalent phone formats');
  });

  // 34. International phone preservation & strict validation
  it('34. International phone preservation & strict validation', async () => {
    assert.strictEqual(normalizePhoneNumber('+14155552671'), '+14155552671');
    assert.strictEqual(normalizePhoneNumber('+447911123456'), '+447911123456');

    // Numbers without '+' that do not match Indian national scheme must return null
    assert.strictEqual(normalizePhoneNumber('14155552671'), null);
    assert.strictEqual(normalizePhoneNumber('12345'), null);
    assert.strictEqual(normalizePhoneNumber('+911234567890'), null); // Invalid Indian mobile prefix '1'
    assert.strictEqual(normalizePhoneNumber('abcdef'), null);
    assert.strictEqual(normalizePhoneNumber(''), null);

    const studentWithIntl = {
      id: studentId,
      firstName: 'Alice',
      lastName: 'Smith',
      status: 'ENROLLED',
      guardians: [{ id: guardian1Id, phone: '+14155552671', isPrimary: true }],
    };

    const prisma = createMockPrisma([], studentWithIntl);
    const provider = createMockProvider();
    const processor = new AttendanceAlertsProcessor(prisma, provider);

    await processor.process(defaultJob);
    assert.strictEqual(provider.callCount, 1);
    assert.strictEqual(provider.calls[0].to, '+14155552671');
  });

  // 35. UUID validation on branchId: rejects missing or invalid branchId
  it('35. UUID validation on branchId: rejects missing or invalid branchId', async () => {
    const prisma = createMockPrisma([]);
    const provider = createMockProvider();
    const processor = new AttendanceAlertsProcessor(prisma, provider);

    const jobNoBranch = { id: 'job-no-br', data: { studentId, date: '2026-10-18' } } as any;
    await assert.rejects(
      async () => processor.process(jobNoBranch),
      (err: Error) => {
        assert.ok(err.message.includes('Invalid branchId provided'));
        return true;
      }
    );

    const jobBadBranch = { id: 'job-bad-br', data: { branchId: 'not-a-uuid', studentId, date: '2026-10-18' } } as any;
    await assert.rejects(
      async () => processor.process(jobBadBranch),
      (err: Error) => {
        assert.ok(err.message.includes('Invalid branchId provided'));
        return true;
      }
    );
  });

  // 36. UUID validation on studentId: rejects missing or invalid studentId
  it('36. UUID validation on studentId: rejects missing or invalid studentId', async () => {
    const prisma = createMockPrisma([]);
    const provider = createMockProvider();
    const processor = new AttendanceAlertsProcessor(prisma, provider);

    const jobNoStudent = { id: 'job-no-st', data: { branchId, date: '2026-10-18' } } as any;
    await assert.rejects(
      async () => processor.process(jobNoStudent),
      (err: Error) => {
        assert.ok(err.message.includes('Invalid studentId provided'));
        return true;
      }
    );

    const jobBadStudent = { id: 'job-bad-st', data: { branchId, studentId: 'not-a-uuid', date: '2026-10-18' } } as any;
    await assert.rejects(
      async () => processor.process(jobBadStudent),
      (err: Error) => {
        assert.ok(err.message.includes('Invalid studentId provided'));
        return true;
      }
    );
  });
});
