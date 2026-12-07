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

  it('embeds valid PNG photo fetched from R2 S3Client and gracefully falls back if photo fetch errors', async () => {
    const minimalPng = Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+X2Z0AAAAASUVORK5CYII=',
      'base64',
    );
    let capturedKey = '';

    const mockPrisma: any = {
      branch: {
        findFirst: async () => ({
          id: branchId,
          name: 'Jaipur Main Campus',
          code: 'JAIP',
          address: '14 MI Road, Jaipur',
          contactPhone: '+91-141-2223344',
          email: 'jaipur@nkc.edu.in',
          city: 'Jaipur',
        }),
      },
      student: {
        findFirst: async () => ({
          ...mockStudentRecord,
          photoUrl: 'r2/students/stu-1/photo.png',
        }),
      },
    };
    const mockS3Client: any = {
      send: async (cmd: any) => {
        capturedKey = cmd.input.Key;
        return {
          Body: {
            transformToByteArray: async () => new Uint8Array(minimalPng),
          },
        };
      },
    };
    const mockConfig: any = { get: () => 'nkc-ims-vault' };

    const service = new IdCardService(mockPrisma, mockS3Client, mockConfig);
    const pdf = await service.generateIdCard(branchId, studentId);
    assert.strictEqual(capturedKey, 'r2/students/stu-1/photo.png');
    assert(Buffer.isBuffer(pdf));
    assert(pdf.length > 1000);

    // Falling back when R2 fails must still produce a valid PDF without crashing
    const failingS3: any = {
      send: async () => {
        throw new Error('R2 temporary timeout');
      },
    };
    const fallbackService = new IdCardService(mockPrisma, failingS3, mockConfig);
    const fallbackPdf = await fallbackService.generateIdCard(branchId, studentId);
    assert(Buffer.isBuffer(fallbackPdf));
    assert(fallbackPdf.length > 500);
  });

  it('bulkGenerateIdCards supports sessionId + courseId + batchId filter objects', async () => {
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
    const pdf = await service.bulkGenerateIdCards(branchId, {
      sessionId: 'sess-2026',
      courseId: 'course-1',
      batchId: 'batch-1',
    });

    assert.strictEqual(capturedWhere.branchId, branchId);
    assert.strictEqual(capturedWhere.deletedAt, null);
    assert.ok(Array.isArray(capturedWhere.AND));
    assert.strictEqual(capturedWhere.AND.length, 3);
    assert(Buffer.isBuffer(pdf));
  });
});
