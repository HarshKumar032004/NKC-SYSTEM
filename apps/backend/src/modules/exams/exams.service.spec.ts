import { describe, it } from 'node:test';
import assert from 'node:assert';
import {
  NotFoundException,
  ServiceUnavailableException,
  BadGatewayException,
  InternalServerErrorException,
} from '@nestjs/common';
import { ExamsService } from './exams.service';
import PDFDocument from 'pdfkit';
import { S3Client } from '@aws-sdk/client-s3';

describe('ExamsService — findFirst Scoping & Soft-Delete Model Separation', () => {
  const branchId = '11111111-1111-1111-1111-111111111111';
  const examId = '33333333-3333-3333-3333-333333333333';
  const studentId = '22222222-2222-2222-2222-222222222222';

  const mockExam = {
    id: examId,
    branchId,
    name: 'Mid-Term Physics Exam',
    examDate: new Date('2026-10-10T09:00:00.000Z'),
    status: 'PUBLISHED',
    batch: { id: 'batch-1', name: 'Batch 10A' },
    subjects: [{ id: 'sub-1', name: 'Physics', maxMarks: 100 }],
  };

  const mockStudent = {
    id: studentId,
    branchId,
    firstName: 'Rohan',
    lastName: 'Gupta',
    enrollmentNumber: 'NKC-JAIP-2026-0001',
    deletedAt: null,
  };

  const createService = (prismaOverrides: any = {}, s3Overrides: any = {}) => {
    const mockPrisma = {
      exam: {
        findFirst: async () => null,
      },
      student: {
        findFirst: async () => null,
      },
      examResult: {
        findMany: async () => [],
      },
      ...prismaOverrides,
    } as any;

    const mockRedis = {
      get: async () => null,
      set: async () => 'OK',
      del: async () => 1,
    } as any;

    const mockConfigService = {
      get: (key: string) => (key === 'R2_BUCKET_NAME' ? 'test-bucket' : null),
    } as any;

    const mockS3Client = new S3Client({
      region: 'us-east-1',
      credentials: { accessKeyId: 'test', secretAccessKey: 'test' },
      ...s3Overrides.clientOptions,
    });
    mockS3Client.send = (s3Overrides.send || (async () => ({}))) as any;

    return new ExamsService(mockPrisma, mockRedis, mockConfigService, mockS3Client);
  };

  it('getExam calls prisma.exam.findFirst with { id, branchId } without deletedAt', async () => {
    let capturedWhere: any;
    const service = createService({
      exam: {
        findFirst: async ({ where }: any) => {
          capturedWhere = where;
          return mockExam;
        },
      },
    });

    const result = await service.getExam(branchId, examId);

    assert.deepStrictEqual(capturedWhere, { id: examId, branchId });
    // Explicitly verify Exam model does NOT include deletedAt (it has no deletedAt column)
    assert.strictEqual((capturedWhere as any)?.deletedAt, undefined);
    assert.strictEqual(result.id, examId);
  });

  it('getExam throws NotFoundException when exam is not found or belongs to another branch', async () => {
    const service = createService({
      exam: {
        findFirst: async () => null,
      },
    });

    await assert.rejects(
      async () => service.getExam(branchId, examId),
      (err: any) => {
        assert(err instanceof NotFoundException);
        assert.strictEqual(err.message, 'Exam not found');
        return true;
      },
    );
  });

  it('generateReportCardPdf queries student.findFirst with deletedAt: null and exam.findFirst without deletedAt', async () => {
    let capturedStudentWhere: any;
    let capturedExamWhere: any;

    const service = createService({
      student: {
        findFirst: async ({ where }: any) => {
          capturedStudentWhere = where;
          return mockStudent;
        },
      },
      exam: {
        findFirst: async ({ where }: any) => {
          capturedExamWhere = where;
          return mockExam;
        },
      },
      examResult: {
        findMany: async () => [
          { marksObtained: 95, remarks: 'Top score', subject: { name: 'Physics', maxMarks: 100 } },
        ],
      },
    });

    const report = (await service.generateReportCardPdf(branchId, examId, studentId)) as {
      url: string;
    };

    assert.deepStrictEqual(capturedStudentWhere, {
      id: studentId,
      branchId,
      deletedAt: null,
    });
    assert.deepStrictEqual(capturedExamWhere, {
      id: examId,
      branchId,
    });
    assert.strictEqual((capturedExamWhere as any)?.deletedAt, undefined);
    assert.strictEqual(typeof report.url, 'string');
    assert(report.url.includes(examId));
  });

  it('generateReportCardPdf throws NotFoundException when student is soft-deleted or belongs to another branch', async () => {
    const service = createService({
      student: {
        findFirst: async () => null,
      },
      exam: {
        findFirst: async () => mockExam,
      },
    });

    await assert.rejects(
      async () => service.generateReportCardPdf(branchId, examId, studentId),
      (err: any) => {
        assert(err instanceof NotFoundException);
        assert.strictEqual(err.message, 'Data not found');
        return true;
      },
    );
  });

  it('generateReportCardPdf throws NotFoundException when exam belongs to another branch', async () => {
    const service = createService({
      student: {
        findFirst: async () => mockStudent,
      },
      exam: {
        findFirst: async () => null,
      },
    });

    await assert.rejects(
      async () => service.generateReportCardPdf(branchId, examId, studentId),
      (err: any) => {
        assert(err instanceof NotFoundException);
        assert.strictEqual(err.message, 'Data not found');
        return true;
      },
    );
  });

  it('generateReportCardPdf throws ServiceUnavailableException when R2 upload fails', async () => {
    const service = createService(
      {
        student: { findFirst: async () => mockStudent },
        exam: { findFirst: async () => mockExam },
      },
      {
        send: async () => {
          throw new Error('Connection timeout to Cloudflare R2 endpoint');
        },
      }
    );

    await assert.rejects(
      async () => service.generateReportCardPdf(branchId, examId, studentId),
      (err: any) => {
        assert(err instanceof ServiceUnavailableException);
        assert.strictEqual(
          err.message,
          'Object storage upload failed. Report card generation is temporarily unavailable.'
        );
        return true;
      }
    );
  });

  it('generateReportCardPdf throws BadGatewayException when presigned URL signing fails', async () => {
    const service = createService(
      {
        student: { findFirst: async () => mockStudent },
        exam: { findFirst: async () => mockExam },
      },
      {
        clientOptions: {
          credentials: async () => {
            throw new Error('Signer clock skew or invalid secret key');
          },
        },
      }
    );

    await assert.rejects(
      async () => service.generateReportCardPdf(branchId, examId, studentId),
      (err: any) => {
        assert(err instanceof BadGatewayException);
        assert.strictEqual(err.message, 'Failed to generate secure download link for report card');
        return true;
      }
    );
  });

  it('generateReportCardPdf throws InternalServerErrorException on stream error and does not upload incomplete data', async () => {
    let uploadAttempted = false;
    const service = createService(
      {
        student: { findFirst: async () => mockStudent },
        exam: { findFirst: async () => mockExam },
      },
      {
        send: async () => {
          uploadAttempted = true;
          return {};
        },
      }
    );

    const originalEnd = (PDFDocument.prototype as any).end;
    (PDFDocument.prototype as any).end = function () {
      this.emit('error', new Error('Simulated stream pipeline failure'));
      // Emit 'end' to verify that 'end' does NOT proceed with S3 upload if stream already errored
      this.emit('end');
    };

    try {
      await assert.rejects(
        async () => service.generateReportCardPdf(branchId, examId, studentId),
        (err: any) => {
          assert(err instanceof InternalServerErrorException);
          assert.strictEqual(err.message, 'Failed to generate report card document');
          return true;
        }
      );
      assert.strictEqual(uploadAttempted, false, 'No R2 upload should occur after stream error');
    } finally {
      (PDFDocument.prototype as any).end = originalEnd;
    }
  });

  it('generateReportCardPdf throws InternalServerErrorException on rendering failure', async () => {
    const invalidExam = {
      ...mockExam,
      examDate: {
        toISOString: () => {
          throw new Error('Date conversion fault');
        },
      } as any,
    };

    const service = createService({
      student: { findFirst: async () => mockStudent },
      exam: { findFirst: async () => invalidExam },
    });

    await assert.rejects(
      async () => service.generateReportCardPdf(branchId, examId, studentId),
      (err: any) => {
        assert(err instanceof InternalServerErrorException);
        assert.strictEqual(err.message, 'Failed to generate report card document');
        return true;
      }
    );
  });
});
