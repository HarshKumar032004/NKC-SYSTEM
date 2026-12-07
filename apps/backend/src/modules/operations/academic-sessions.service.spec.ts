import { describe, it } from 'node:test';
import assert from 'node:assert';
import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import { AcademicSessionsService } from './academic-sessions.service';

describe('AcademicSessionsService — CRUD, Current Toggle & Delete Protection', () => {
  const branchId = '11111111-1111-1111-1111-111111111111';
  const sessionId = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';

  const createService = (prismaOverrides: any = {}) => {
    const mockPrisma: any = {
      academicSession: {
        findMany: async () => [],
        findFirst: async () => null,
        create: async ({ data }: any) => ({ id: sessionId, ...data }),
        update: async ({ data }: any) => ({ id: sessionId, ...data }),
        updateMany: async () => ({ count: 1 }),
        delete: async ({ where }: any) => ({ id: where.id }),
      },
      student: { count: async () => 0 },
      batch: { count: async () => 0 },
      enrollment: { count: async () => 0 },
      exam: { count: async () => 0 },
      lead: { count: async () => 0 },
      feeStructure: { count: async () => 0 },
      feeInvoice: { count: async () => 0 },
      $transaction: async (cb: any) => cb(mockPrisma),
      ...prismaOverrides,
    };

    return new AcademicSessionsService(mockPrisma);
  };

  it('rejects session creation when endDate is before or equal to startDate', async () => {
    const service = createService();
    await assert.rejects(
      async () =>
        service.create(branchId, {
          name: '2027-28',
          startDate: '2027-04-01',
          endDate: '2027-03-31',
        }),
      (err: any) => err instanceof BadRequestException,
    );
  });

  it('rejects duplicate session names within the same branch with 409 Conflict', async () => {
    const service = createService({
      academicSession: {
        findFirst: async () => ({ id: sessionId }),
      },
    });

    await assert.rejects(
      async () =>
        service.create(branchId, {
          name: '2026-27',
          startDate: '2026-04-01',
          endDate: '2027-03-31',
        }),
      (err: any) => err instanceof ConflictException,
    );
  });

  it('demotes previous current session transactionally when creating a new isCurrent session', async () => {
    let demoteWhere: any = null;
    let createdData: any = null;

    const service = createService({
      academicSession: {
        findFirst: async () => null,
        updateMany: async ({ where, data }: any) => {
          demoteWhere = { where, data };
          return { count: 1 };
        },
        create: async ({ data }: any) => {
          createdData = data;
          return { id: sessionId, ...data };
        },
      },
    });

    const created = await service.create(branchId, {
      name: '2027-28',
      startDate: '2027-04-01',
      endDate: '2028-03-31',
      isCurrent: true,
    });

    assert.deepStrictEqual(demoteWhere, {
      where: { branchId, isCurrent: true },
      data: { isCurrent: false },
    });
    assert.strictEqual(createdData.isCurrent, true);
    assert.strictEqual(created.name, '2027-28');
  });

  it('refuses deleting a session with 409 Conflict when referenced by students/batches/leads', async () => {
    let deleteCalled = false;
    const service = createService({
      academicSession: {
        findFirst: async () => ({ id: sessionId, name: '2026-27' }),
        delete: async () => {
          deleteCalled = true;
          return { id: sessionId };
        },
      },
      student: { count: async () => 3 },
      batch: { count: async () => 1 },
    });

    await assert.rejects(
      async () => service.remove(branchId, sessionId),
      (err: any) =>
        err instanceof ConflictException &&
        err.message.includes('3 student(s)') &&
        err.message.includes('1 batch(es)'),
    );
    assert.strictEqual(deleteCalled, false);
  });

  it('deletes an unreferenced session cleanly and throws NotFoundException on missing ID', async () => {
    let deletedId = '';
    const service = createService({
      academicSession: {
        findFirst: async ({ where }: any) =>
          where.id === sessionId ? { id: sessionId, name: '2025-26' } : null,
        delete: async ({ where }: any) => {
          deletedId = where.id;
          return { id: where.id };
        },
      },
    });

    const res = await service.remove(branchId, sessionId);
    assert.strictEqual(res.success, true);
    assert.strictEqual(deletedId, sessionId);

    await assert.rejects(
      async () => service.remove(branchId, 'missing-id'),
      (err: any) => err instanceof NotFoundException,
    );
  });

  it('transactionally propagates updated startDate/endDate to linked batches and returns updatedBatchesCount', async () => {
    let capturedBatchUpdateMany: any = null;
    const oldStart = new Date('2026-04-01T00:00:00.000Z');
    const oldEnd = new Date('2027-03-31T00:00:00.000Z');

    const service = createService({
      academicSession: {
        findFirst: async ({ where }: any) => {
          if (where.id === sessionId && !where.NOT) {
            return {
              id: sessionId,
              branchId,
              name: '2026-27',
              startDate: oldStart,
              endDate: oldEnd,
              isCurrent: true,
              isActive: true,
            };
          }
          return null;
        },
        update: async ({ data }: any) => ({
          id: sessionId,
          branchId,
          name: '2026-27',
          startDate: data.startDate ?? oldStart,
          endDate: data.endDate ?? oldEnd,
          isCurrent: true,
          isActive: true,
        }),
        updateMany: async () => ({ count: 0 }),
      },
      batch: {
        count: async () => 0,
        updateMany: async (args: any) => {
          capturedBatchUpdateMany = args;
          return { count: 3 };
        },
      },
    });

    const updated = await service.update(branchId, sessionId, {
      startDate: '2026-05-01',
      endDate: '2027-04-30',
      syncBatchDates: true,
    });

    assert.strictEqual(updated.updatedBatchesCount, 3);
    assert.ok(capturedBatchUpdateMany);
    assert.strictEqual(capturedBatchUpdateMany.where.branchId, branchId);
    assert.strictEqual(capturedBatchUpdateMany.where.sessionId, sessionId);
    assert.strictEqual(
      capturedBatchUpdateMany.data.startDate.toISOString().slice(0, 10),
      '2026-05-01',
    );
    assert.strictEqual(
      capturedBatchUpdateMany.data.endDate.toISOString().slice(0, 10),
      '2027-04-30',
    );
  });
});
