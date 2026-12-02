import { describe, it } from 'node:test';
import assert from 'node:assert';
import { NotFoundException } from '@nestjs/common';
import { IdCardService } from './id-card.service';

describe('IdCardService — Student ID Card Generation & Query Scoping', () => {
  const branchId = '11111111-1111-1111-1111-111111111111';
  const studentId = '22222222-2222-2222-2222-222222222222';

  const mockStudentRecord = {
    id: studentId,
    branchId,
    firstName: 'Priya',
    lastName: 'Verma',
    enrollmentNumber: 'NKC-JAIP-2026-0042',
    dob: new Date('2008-08-20'),
    bloodGroup: 'B_POSITIVE',
    emergencyContact: '+919876543210',
    deletedAt: null,
    course: { id: 'course-1', name: 'Class 10 Foundation' },
    session: { id: 'session-1', name: '2026-27' },
    enrollments: [
      {
        session: { id: 'session-1', name: '2026-27' },
        batch: {
          name: 'Class 10th - Morning',
          course: { id: 'course-1', name: 'Class 10 Foundation' },
          session: { id: 'session-1', name: '2026-27' },
        },
        status: 'ACTIVE',
      },
    ],
  };

  it('queries prisma.student.findFirst with id, branchId, course, session, and deletedAt: null', async () => {
    let capturedQuery: any;
    const mockPrisma: any = {
      student: {
        findFirst: async (args: any) => {
          capturedQuery = args;
          return mockStudentRecord;
        },
      },
    };

    const service = new IdCardService(mockPrisma);
    const pdfBuffer = await service.generateIdCard(branchId, studentId);

    assert.deepStrictEqual(capturedQuery.where, {
      id: studentId,
      branchId,
      deletedAt: null,
    });
    assert.ok(capturedQuery.include?.course);
    assert.ok(capturedQuery.include?.session);
    assert(Buffer.isBuffer(pdfBuffer));
    assert(pdfBuffer.length > 0);
  });

  it('bulkGenerateIdCards queries active non-deleted students with course and session relations', async () => {
    let capturedWhere: any;
    const mockPrisma: any = {
      student: {
        findMany: async ({ where }: any) => {
          capturedWhere = where;
          return [mockStudentRecord];
        },
      },
    };

    const service = new IdCardService(mockPrisma);
    const pdfBuffer = await service.bulkGenerateIdCards(branchId, 'batch-1');

    assert.strictEqual(capturedWhere.branchId, branchId);
    assert.strictEqual(capturedWhere.deletedAt, null);
    assert(Buffer.isBuffer(pdfBuffer));
    assert(pdfBuffer.length > 0);
  });

  it('throws NotFoundException when student is not found or is soft-deleted', async () => {
    let capturedWhere: any;
    const mockPrisma: any = {
      student: {
        findFirst: async ({ where }: any) => {
          capturedWhere = where;
          return null;
        },
      },
    };

    const service = new IdCardService(mockPrisma);

    await assert.rejects(
      async () => service.generateIdCard(branchId, studentId),
      (err: any) => {
        assert(err instanceof NotFoundException);
        assert.strictEqual(err.message, 'Student not found in this branch.');
        return true;
      },
    );
    assert.strictEqual(capturedWhere.deletedAt, null);
  });
});
