import { describe, it } from 'node:test';
import assert from 'node:assert';
import { FeeRemindersProcessor } from './fee-reminders.processor';
import { tenantAls } from '../../../common/tenant/tenant.context';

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

  it('records SENT status with deliveryStatus = SIMULATED when WhatsApp provider is simulated', async () => {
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

    const mockWhatsAppProvider = {
      isSimulated: true,
      send: async () => true,
    } as any;

    const processor = new FeeRemindersProcessor(mockPrisma, mockWhatsAppProvider);
    const job = createMockJob('job-1', 0);

    const result = await processor.process(job);

    assert.strictEqual(result.success, true);
    assert.strictEqual(result.processedCount, 1);
    assert.ok(createdNotification);
    assert.strictEqual(createdNotification.status, 'SENT', 'Simulated provider must record SENT');
    assert.strictEqual(createdNotification.channel, 'WHATSAPP');
    assert.strictEqual(createdNotification.recipientId, guardianId);
    assert.strictEqual(createdNotification.branchId, branchId);
    assert.strictEqual(createdNotification.metadata.deliveryStatus, 'SIMULATED');
    assert.strictEqual(createdNotification.metadata.isSimulated, true);
    assert.strictEqual(createdNotification.metadata.jobId, 'job-1');
    assert.strictEqual(createdNotification.metadata.attemptsMade, 1);
  });

  it('records DELIVERED status when real WhatsApp provider confirms live delivery (isSimulated: false)', async () => {
    let createdNotification: any = null;
    const mockPrisma = {
      student: {
        findUnique: async () => mockStudent,
      },
      notification: {
        findFirst: async () => null,
        create: async ({ data }: any) => {
          createdNotification = data;
          return { id: 'notif-live', ...data };
        },
      },
    } as any;

    const mockWhatsAppProvider = {
      isSimulated: false,
      send: async () => true,
    } as any;

    const processor = new FeeRemindersProcessor(mockPrisma, mockWhatsAppProvider);
    const job = createMockJob('job-live', 0);

    const result = await processor.process(job);

    assert.strictEqual(result.success, true);
    assert.ok(createdNotification);
    assert.strictEqual(createdNotification.status, 'DELIVERED', 'Live provider delivery records DELIVERED');
    assert.strictEqual(createdNotification.channel, 'WHATSAPP');
    assert.strictEqual(createdNotification.metadata.deliveryStatus, 'DELIVERED');
    assert.strictEqual(createdNotification.metadata.isSimulated, false);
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
          return { id: 'notif-2', ...data };
        },
      },
    } as any;

    const mockWhatsAppProvider = {
      isSimulated: true,
      send: async () => false,
    } as any;

    const processor = new FeeRemindersProcessor(mockPrisma, mockWhatsAppProvider);
    const job = createMockJob('job-2', 0);

    await assert.rejects(
      async () => {
        await processor.process(job);
      },
      (err: Error) => {
        assert.ok(err.message.includes('Failed to deliver fee reminder WhatsApp'));
        return true;
      }
    );

    assert.ok(createdNotification);
    assert.strictEqual(createdNotification.status, 'FAILED');
    assert.strictEqual(createdNotification.channel, 'WHATSAPP');
    assert.strictEqual(createdNotification.metadata.jobId, 'job-2');
    assert.strictEqual(createdNotification.metadata.attemptsMade, 1);
    assert.strictEqual(createdNotification.metadata.error, 'WhatsApp provider returned false');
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
          return { id: 'notif-3', ...data };
        },
      },
    } as any;

    const mockWhatsAppProvider = {
      isSimulated: true,
      send: async () => {
        throw new Error('Meta Graph API Gateway Timeout 504');
      },
    } as any;

    const processor = new FeeRemindersProcessor(mockPrisma, mockWhatsAppProvider);
    const job = createMockJob('job-3', 0);

    await assert.rejects(
      async () => {
        await processor.process(job);
      },
      (err: Error) => {
        assert.ok(err.message.includes('Meta Graph API Gateway Timeout 504'));
        return true;
      }
    );

    assert.ok(createdNotification);
    assert.strictEqual(createdNotification.status, 'FAILED');
    assert.strictEqual(createdNotification.channel, 'WHATSAPP');
    assert.strictEqual(createdNotification.metadata.error, 'Meta Graph API Gateway Timeout 504');
  });

  it('deduplicates dispatch and avoids duplicate external WhatsApp if guardian was already DELIVERED', async () => {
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

    const mockWhatsAppProvider = {
      isSimulated: false,
      send: async () => {
        sendCalls++;
        return true;
      },
    } as any;

    const processor = new FeeRemindersProcessor(mockPrisma, mockWhatsAppProvider);
    const job = createMockJob('job-4', 1);

    const result = await processor.process(job);

    assert.strictEqual(sendCalls, 0, 'Should not dispatch external WhatsApp if already DELIVERED');
    assert.strictEqual(result.success, true);
  });

  it('deduplicates dispatch and avoids duplicate external WhatsApp if guardian was already SIMULATED', async () => {
    let sendCalls = 0;
    const mockPrisma = {
      student: {
        findUnique: async () => mockStudent,
      },
      notification: {
        findFirst: async () => ({
          id: 'existing-sim-notif',
          status: 'SENT',
          metadata: { jobId: 'job-4b', attemptsMade: 1, deliveryStatus: 'SIMULATED' },
        }),
      },
    } as any;

    const mockWhatsAppProvider = {
      isSimulated: true,
      send: async () => {
        sendCalls++;
        return true;
      },
    } as any;

    const processor = new FeeRemindersProcessor(mockPrisma, mockWhatsAppProvider);
    const job = createMockJob('job-4b', 1);

    const result = await processor.process(job);

    assert.strictEqual(sendCalls, 0, 'Should not dispatch external WhatsApp if already SIMULATED');
    assert.strictEqual(result.success, true);
  });

  it('updates existing FAILED notification when retry attempt succeeds', async () => {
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

    const mockWhatsAppProvider = {
      isSimulated: true,
      send: async () => true,
    } as any;

    const processor = new FeeRemindersProcessor(mockPrisma, mockWhatsAppProvider);
    const job = createMockJob('job-5', 1); // Second attempt

    const result = await processor.process(job);

    assert.strictEqual(result.success, true);
    assert.ok(updatedNotification);
    assert.strictEqual(updatedNotification.status, 'SENT');
    assert.strictEqual(updatedNotification.channel, 'WHATSAPP');
    assert.strictEqual(updatedNotification.metadata.deliveryStatus, 'SIMULATED');
    assert.strictEqual(updatedNotification.metadata.attemptsMade, 2);
    assert.strictEqual(updatedNotification.metadata.jobId, 'job-5');
  });

  it('skips processing cleanly when student has no guardians', async () => {
    const mockPrisma = {
      student: {
        findUnique: async () => ({ ...mockStudent, guardians: [] }),
      },
    } as any;

    const mockWhatsAppProvider = {
      isSimulated: true,
      send: async () => true,
    } as any;

    const processor = new FeeRemindersProcessor(mockPrisma, mockWhatsAppProvider);
    const job = createMockJob('job-6', 0);

    const result = await processor.process(job);

    assert.strictEqual(result.skipped, true);
    assert.strictEqual(result.reason, 'NO_GUARDIANS');
  });

  it('handles invalid phone numbers cleanly and marks FAILED without crashing', async () => {
    let createdNotification: any = null;
    const mockPrisma = {
      student: {
        findUnique: async () => ({
          ...mockStudent,
          guardians: [{ id: 'g-invalid', name: 'Parent', phone: 'invalid-phone-123' }],
        }),
      },
      notification: {
        findFirst: async () => null,
        create: async ({ data }: any) => {
          createdNotification = data;
          return { id: 'notif-inv', ...data };
        },
      },
    } as any;

    let sendCalled = false;
    const mockWhatsAppProvider = {
      isSimulated: true,
      send: async () => {
        sendCalled = true;
        return true;
      },
    } as any;

    const processor = new FeeRemindersProcessor(mockPrisma, mockWhatsAppProvider);
    const job = createMockJob('job-inv', 0);

    await assert.rejects(
      async () => {
        await processor.process(job);
      },
      (err: Error) => {
        assert.ok(err.message.includes('Failed to deliver fee reminder WhatsApp'));
        return true;
      }
    );

    assert.strictEqual(sendCalled, false, 'Provider should NOT be called for invalid phone format');
    assert.ok(createdNotification);
    assert.strictEqual(createdNotification.status, 'FAILED');
    assert.ok(createdNotification.metadata.error.includes('Invalid phone number format'));
  });

  it('rejects job when branchId is missing or invalid UUID', async () => {
    const mockPrisma = {} as any;
    const mockWhatsAppProvider = {} as any;
    const processor = new FeeRemindersProcessor(mockPrisma, mockWhatsAppProvider);

    const jobMissing = {
      id: 'job-no-branch',
      data: { studentId, installmentId: 'inst-1', amountDue: 500000, dueDate: '2026-11-01' },
    } as any;

    await assert.rejects(
      async () => processor.process(jobMissing),
      (err: Error) => {
        assert.ok(err.message.includes('Invalid branchId provided'));
        return true;
      }
    );

    const jobInvalid = {
      id: 'job-bad-branch',
      data: { branchId: 'bad-branch-id', studentId, installmentId: 'inst-1', amountDue: 500000, dueDate: '2026-11-01' },
    } as any;

    await assert.rejects(
      async () => processor.process(jobInvalid),
      (err: Error) => {
        assert.ok(err.message.includes('Invalid branchId provided'));
        return true;
      }
    );
  });

  it('rejects job when studentId is missing or invalid UUID', async () => {
    const mockPrisma = {} as any;
    const mockWhatsAppProvider = {} as any;
    const processor = new FeeRemindersProcessor(mockPrisma, mockWhatsAppProvider);

    const jobMissing = {
      id: 'job-no-student',
      data: { branchId, installmentId: 'inst-1', amountDue: 500000, dueDate: '2026-11-01' },
    } as any;

    await assert.rejects(
      async () => processor.process(jobMissing),
      (err: Error) => {
        assert.ok(err.message.includes('Invalid studentId provided'));
        return true;
      }
    );

    const jobInvalid = {
      id: 'job-bad-student',
      data: { branchId, studentId: 'not-a-valid-uuid', installmentId: 'inst-1', amountDue: 500000, dueDate: '2026-11-01' },
    } as any;

    await assert.rejects(
      async () => processor.process(jobInvalid),
      (err: Error) => {
        assert.ok(err.message.includes('Invalid studentId provided'));
        return true;
      }
    );
  });

  it('establishes tenantAls context for all database operations with bypassRls: false', async () => {
    let capturedAlsOnStudentLookup: any = null;
    let capturedAlsOnNotificationCreate: any = null;

    const mockPrisma = {
      student: {
        findFirst: async (query: any) => {
          capturedAlsOnStudentLookup = tenantAls.getStore();
          assert.strictEqual(query.where.branchId, branchId);
          return mockStudent;
        },
      },
      notification: {
        findFirst: async () => null,
        create: async ({ data }: any) => {
          capturedAlsOnNotificationCreate = tenantAls.getStore();
          return { id: 'notif-ctx', ...data };
        },
      },
    } as any;

    const mockWhatsAppProvider = {
      isSimulated: true,
      send: async () => true,
    } as any;

    const processor = new FeeRemindersProcessor(mockPrisma, mockWhatsAppProvider);
    const job = createMockJob('job-ctx-check', 0);

    const result = await processor.process(job);
    assert.strictEqual(result.success, true);

    assert.ok(capturedAlsOnStudentLookup, 'tenantAls must be present during student lookup');
    assert.strictEqual(capturedAlsOnStudentLookup.branchId, branchId);
    assert.strictEqual(capturedAlsOnStudentLookup.bypassRls, false);

    assert.ok(capturedAlsOnNotificationCreate, 'tenantAls must be present during notification create');
    assert.strictEqual(capturedAlsOnNotificationCreate.branchId, branchId);
    assert.strictEqual(capturedAlsOnNotificationCreate.bypassRls, false);
  });

  it('skips sending reminder when student does not belong to the job branchId', async () => {
    let providerCalled = false;
    const mockPrisma = {
      student: {
        findFirst: async (query: any) => {
          // If query specifies branchId, and student belongs to another branch, return null
          if (query.where.branchId !== 'other-branch-uuid') {
            return null;
          }
          return mockStudent;
        },
      },
      notification: {
        findFirst: async () => null,
        create: async () => null,
      },
    } as any;

    const mockWhatsAppProvider = {
      send: async () => {
        providerCalled = true;
        return true;
      },
    } as any;

    const processor = new FeeRemindersProcessor(mockPrisma, mockWhatsAppProvider);
    const job = createMockJob('job-mismatch', 0);

    const result = await processor.process(job);

    assert.strictEqual(result.skipped, true);
    assert.strictEqual(result.reason, 'STUDENT_NOT_FOUND');
    assert.strictEqual(providerCalled, false, 'WhatsApp provider must not be invoked if student is not found in branch');
  });

  it('executes concurrent Branch A and Branch B jobs with strictly isolated tenant contexts', async () => {
    const branchB = '44444444-4444-4444-4444-444444444444';
    const contextsSeen: Record<string, string[]> = {
      [branchId]: [],
      [branchB]: [],
    };

    const mockPrisma = {
      student: {
        findFirst: async (query: any) => {
          const currentAls = tenantAls.getStore();
          const targetBranch = query?.where?.branchId;
          if (targetBranch && contextsSeen[targetBranch]) {
            contextsSeen[targetBranch].push(currentAls?.branchId || 'NONE');
          }
          return mockStudent;
        },
      },
      notification: {
        findFirst: async () => null,
        create: async ({ data }: any) => {
          const currentAls = tenantAls.getStore();
          const targetBranch = data?.branchId;
          if (targetBranch && contextsSeen[targetBranch]) {
            contextsSeen[targetBranch].push(currentAls?.branchId || 'NONE');
          }
          return { id: `notif-${data.branchId}`, ...data };
        },
      },
    } as any;

    const mockWhatsAppProvider = {
      isSimulated: true,
      send: async () => true,
    } as any;

    const processor = new FeeRemindersProcessor(mockPrisma, mockWhatsAppProvider);

    const jobA = {
      id: 'job-branch-a',
      attemptsMade: 0,
      data: {
        studentId,
        installmentId: 'inst-a',
        branchId,
        amountDue: 100000,
        dueDate: '2026-11-01',
      },
    } as any;

    const jobB = {
      id: 'job-branch-b',
      attemptsMade: 0,
      data: {
        studentId,
        installmentId: 'inst-b',
        branchId: branchB,
        amountDue: 200000,
        dueDate: '2026-11-01',
      },
    } as any;

    await Promise.all([processor.process(jobA), processor.process(jobB)]);

    assert.ok(contextsSeen[branchId].length >= 2, 'Branch A must have captured ALS context');
    assert.ok(contextsSeen[branchB].length >= 2, 'Branch B must have captured ALS context');
    assert.ok(contextsSeen[branchId].every((id) => id === branchId), 'All queries for branchId must have branchId context');
    assert.ok(contextsSeen[branchB].every((id) => id === branchB), 'All queries for branchB must have branchB context');
  });
});
