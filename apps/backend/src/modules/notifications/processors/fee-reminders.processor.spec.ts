import { describe, it } from 'node:test';
import assert from 'node:assert';
import { FeeRemindersProcessor } from './fee-reminders.processor';

describe('FeeRemindersProcessor', () => {
  const branchId = '11111111-1111-1111-1111-111111111111';
  const studentId = '22222222-2222-2222-2222-222222222222';
  const guardianId = '33333333-3333-3333-3333-333333333333';

  const mockStudent = {
    id: studentId,
    firstName: 'Aarav',
    lastName: 'Sharma',
    guardians: [
      {
        id: guardianId,
        name: 'Rajesh Sharma',
        phone: '+919876543210',
      },
    ],
  };

  const createMockJob = (id: string, attemptsMade = 0) =>
    ({
      id,
      attemptsMade,
      data: {
        studentId,
        installmentId: 'inst-1',
        branchId,
        amountDue: 500000,
        dueDate: '2026-11-01',
      },
    }) as any;

  it('delivers notification and records DELIVERED status when SMS provider succeeds', async () => {
    let createdNotification: any = null;
    const mockPrisma = {
      student: {
        findUnique: async () => mockStudent,
      },
      notification: {
        findFirst: async () => null,
        create: async ({ data }: any) => {
          createdNotification = data;
          return { id: 'notif-1', ...data };
        },
      },
    } as any;

    const mockSmsProvider = {
      send: async () => true,
    } as any;

    const processor = new FeeRemindersProcessor(mockPrisma, mockSmsProvider);
    const job = createMockJob('job-1', 0);

    const result = await processor.process(job);

    assert.strictEqual(result.success, true);
    assert.strictEqual(result.processedCount, 1);
    assert.ok(createdNotification);
    assert.strictEqual(createdNotification.status, 'DELIVERED');
    assert.strictEqual(createdNotification.recipientId, guardianId);
    assert.strictEqual(createdNotification.branchId, branchId);
    assert.strictEqual(createdNotification.metadata.jobId, 'job-1');
    assert.strictEqual(createdNotification.metadata.attemptsMade, 1);
  });

  it('records FAILED status and throws an error when provider returns false', async () => {
    let createdNotification: any = null;
    const mockPrisma = {
      student: {
        findUnique: async () => mockStudent,
      },
      notification: {
        findFirst: async () => null,
        create: async ({ data }: any) => {
          createdNotification = data;
          return { id: 'notif-1', ...data };
        },
      },
    } as any;

    const mockSmsProvider = {
      send: async () => false,
    } as any;

    const processor = new FeeRemindersProcessor(mockPrisma, mockSmsProvider);
    const job = createMockJob('job-2', 0);

    await assert.rejects(
      async () => {
        await processor.process(job);
      },
      (err: Error) => {
        assert.ok(err.message.includes('Failed to deliver fee reminder SMS'));
        return true;
      }
    );

    assert.ok(createdNotification);
    assert.strictEqual(createdNotification.status, 'FAILED');
    assert.strictEqual(createdNotification.metadata.jobId, 'job-2');
    assert.strictEqual(createdNotification.metadata.attemptsMade, 1);
    assert.strictEqual(createdNotification.metadata.error, 'Provider returned false');
  });

  it('records FAILED status and throws an error when provider throws an exception', async () => {
    let createdNotification: any = null;
    const mockPrisma = {
      student: {
        findUnique: async () => mockStudent,
      },
      notification: {
        findFirst: async () => null,
        create: async ({ data }: any) => {
          createdNotification = data;
          return { id: 'notif-1', ...data };
        },
      },
    } as any;

    const mockSmsProvider = {
      send: async () => {
        throw new Error('Twilio Gateway Timeout 504');
      },
    } as any;

    const processor = new FeeRemindersProcessor(mockPrisma, mockSmsProvider);
    const job = createMockJob('job-3', 0);

    await assert.rejects(
      async () => {
        await processor.process(job);
      },
      (err: Error) => {
        assert.ok(err.message.includes('Twilio Gateway Timeout 504'));
        return true;
      }
    );

    assert.ok(createdNotification);
    assert.strictEqual(createdNotification.status, 'FAILED');
    assert.strictEqual(createdNotification.metadata.error, 'Twilio Gateway Timeout 504');
  });

  it('deduplicates dispatch and avoids duplicate external SMS if guardian was already DELIVERED', async () => {
    let sendCalls = 0;
    const mockPrisma = {
      student: {
        findUnique: async () => mockStudent,
      },
      notification: {
        findFirst: async () => ({
          id: 'existing-notif',
          status: 'DELIVERED',
          metadata: { jobId: 'job-4', attemptsMade: 1 },
        }),
      },
    } as any;

    const mockSmsProvider = {
      send: async () => {
        sendCalls++;
        return true;
      },
    } as any;

    const processor = new FeeRemindersProcessor(mockPrisma, mockSmsProvider);
    const job = createMockJob('job-4', 1);

    const result = await processor.process(job);

    assert.strictEqual(sendCalls, 0, 'Should not dispatch external SMS if already DELIVERED');
    assert.strictEqual(result.success, true);
  });

  it('updates existing FAILED notification to DELIVERED when retry attempt succeeds', async () => {
    let updatedNotification: any = null;
    const mockPrisma = {
      student: {
        findUnique: async () => mockStudent,
      },
      notification: {
        findFirst: async () => ({
          id: 'existing-failed-notif',
          status: 'FAILED',
          metadata: { jobId: 'job-5', attemptsMade: 1 },
        }),
        update: async ({ where, data }: any) => {
          updatedNotification = { id: where.id, ...data };
          return updatedNotification;
        },
      },
    } as any;

    const mockSmsProvider = {
      send: async () => true,
    } as any;

    const processor = new FeeRemindersProcessor(mockPrisma, mockSmsProvider);
    const job = createMockJob('job-5', 1); // Second attempt

    const result = await processor.process(job);

    assert.strictEqual(result.success, true);
    assert.ok(updatedNotification);
    assert.strictEqual(updatedNotification.status, 'DELIVERED');
    assert.strictEqual(updatedNotification.metadata.attemptsMade, 2);
    assert.strictEqual(updatedNotification.metadata.jobId, 'job-5');
  });

  it('skips processing cleanly when student has no guardians', async () => {
    const mockPrisma = {
      student: {
        findUnique: async () => ({ ...mockStudent, guardians: [] }),
      },
    } as any;

    const mockSmsProvider = {
      send: async () => true,
    } as any;

    const processor = new FeeRemindersProcessor(mockPrisma, mockSmsProvider);
    const job = createMockJob('job-6', 0);

    const result = await processor.process(job);

    assert.strictEqual(result.skipped, true);
    assert.strictEqual(result.reason, 'NO_GUARDIANS');
  });
});
