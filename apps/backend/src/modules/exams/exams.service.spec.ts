import { describe, it } from 'node:test';
import assert from 'node:assert';
import {
  BadRequestException,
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

  it('getMarksRoster returns enrolled batch roster joined with saved marks, session/batch/room context', async () => {
    const service = createService({
      exam: {
        findFirst: async () => ({
          ...mockExam,
          batchId: 'batch-1',
          sessionId: 'session-1',
          totalMarks: 100,
          session: { id: 'session-1', name: '2026-27', startDate: new Date(), endDate: new Date(), isCurrent: true },
          batch: {
            id: 'batch-1',
            name: 'Batch 10A',
            sessionId: 'session-1',
            session: { id: 'session-1', name: '2026-27', startDate: new Date(), endDate: new Date(), isCurrent: true },
          },
          room: { id: 'room-1', name: 'Room 101', roomType: 'CLASSROOM', floor: '1st', building: 'Main', capacity: 40 },
          subjects: [{ id: 'sub-1', name: 'Physics', maxMarks: 100, passingMarks: 35 }],
        }),
      },
      enrollment: {
        findMany: async () => [
          {
            student: {
              id: studentId,
              firstName: 'Rohan',
              lastName: 'Gupta',
              enrollmentNumber: 'NKC-001',
              email: null,
              phone: '9876543210',
            },
          },
        ],
      },
      examResult: {
        findMany: async () => [
          {
            id: 'res-1',
            examId,
            studentId,
            subjectId: 'sub-1',
            marksObtained: 84.5,
            isAbsent: false,
            remarks: 'Consistent',
          },
        ],
      },
    });

    const roster = await service.getMarksRoster(branchId, examId);
    assert.strictEqual(roster.session?.name, '2026-27');
    assert.strictEqual(roster.batch?.name, 'Batch 10A');
    assert.strictEqual(roster.room?.name, 'Room 101');
    assert.strictEqual(roster.students.length, 1);
    assert.strictEqual(roster.students[0].results['sub-1'].marksObtained, 84.5);
    assert.strictEqual(roster.students[0].percentage, 84.5);
    assert.strictEqual(roster.students[0].grade, 'A');
    assert.strictEqual(roster.students[0].passed, true);
  });

  it('saveExamResults enforces batch enrollment, rejects out-of-bounds marks, supports isAbsent, and updates status to MARKING', async () => {
    let updatedStatus: string | null = null;
    let upsertedData: any[] = [];

    const mockPrisma: any = {
      exam: {
        findFirst: async () => ({
          id: examId,
          branchId,
          batchId: 'batch-1',
          name: 'Mid-Term',
          status: 'SCHEDULED',
          totalMarks: 100,
          subjects: [{ id: 'sub-1', name: 'Physics', maxMarks: 100, passingMarks: 35 }],
        }),
        update: async ({ data }: any) => {
          updatedStatus = data.status;
          return { id: examId, status: data.status };
        },
      },
      student: {
        findMany: async ({ where }: any) =>
          (where.id.in as string[]).map((id) => ({ id, firstName: 'Rohan', lastName: 'Gupta' })),
      },
      enrollment: {
        findMany: async () => [{ studentId }],
      },
      examResult: {
        upsert: async ({ create }: any) => {
          upsertedData.push(create);
          return create;
        },
      },
      $transaction: async (fn: any) => fn(mockPrisma),
    };

    const service = createService(mockPrisma);

    await assert.rejects(
      async () =>
        service.saveExamResults(branchId, examId, {
          entries: [{ studentId, subjectId: 'sub-1', marksObtained: 120 }],
        }),
      (err: any) => err instanceof BadRequestException && err.message.includes('between 0 and 100'),
    );

    await assert.rejects(
      async () =>
        service.saveExamResults(branchId, examId, {
          entries: [{ studentId: 'other-student', subjectId: 'sub-1', marksObtained: 50 }],
        }),
      (err: any) => err instanceof BadRequestException && err.message.includes('not actively enrolled'),
    );

    const res = await service.saveExamResults(branchId, examId, {
      entries: [{ studentId, subjectId: 'sub-1', marksObtained: 80, isAbsent: true, remarks: 'Medical leave' }],
    });

    assert.strictEqual(res.status, 'MARKING');
    assert.strictEqual(updatedStatus, 'MARKING');
    assert.strictEqual(upsertedData[0].isAbsent, true);
    assert.strictEqual(upsertedData[0].marksObtained, 0);
  });

  it('calculateRankings includes student id, enrollmentNumber, percentage, grade, passed, and handles empty results safely', async () => {
    const service = createService({
      exam: {
        findFirst: async () => ({
          ...mockExam,
          totalMarks: 100,
          subjects: [{ id: 'sub-1', name: 'Physics', maxMarks: 100, passingMarks: 35 }],
        }),
      },
      examResult: {
        findMany: async () => [
          {
            examId,
            studentId,
            subjectId: 'sub-1',
            marksObtained: 92,
            isAbsent: false,
            student: { id: studentId, firstName: 'Rohan', lastName: 'Gupta', enrollmentNumber: 'NKC-001' },
            subject: { id: 'sub-1', name: 'Physics', maxMarks: 100, passingMarks: 35 },
          },
        ],
      },
    });

    const rankings = await service.calculateRankings(branchId, examId);
    assert.strictEqual(rankings.students.length, 1);
    assert.strictEqual(rankings.students[0].id, studentId);
    assert.strictEqual(rankings.students[0].enrollmentNumber, 'NKC-001');
    assert.strictEqual(rankings.students[0].percentage, 92);
    assert.strictEqual(rankings.students[0].grade, 'A+');
    assert.strictEqual(rankings.students[0].passed, true);
    assert.strictEqual(rankings.median, 92);
  });

  it('syncOverdueScheduledExams marks strictly past-date SCHEDULED exams as DONE while keeping today & future SCHEDULED', async () => {
    let capturedWhere: any;
    let capturedData: any;
    const service = createService({
      exam: {
        updateMany: async ({ where, data }: any) => {
          capturedWhere = where;
          capturedData = data;
          return { count: 2 };
        },
      },
    });

    // At 01:00 IST on 2026-12-11 (which is 2026-12-10T19:30:00.000Z in UTC),
    // today in IST is 2026-12-11 -> lt 2026-12-11T00:00:00.000Z
    const istEarlyMorning = new Date('2026-12-10T19:30:00.000Z');
    const count = await service.syncOverdueScheduledExams(branchId, {
      force: true,
      now: istEarlyMorning,
    });

    assert.strictEqual(count, 2);
    assert.strictEqual(capturedData.status, 'DONE');
    assert.strictEqual(capturedWhere.branchId, branchId);
    assert.strictEqual(capturedWhere.status, 'SCHEDULED');
    assert.strictEqual(
      capturedWhere.examDate.lt.toISOString(),
      '2026-12-11T00:00:00.000Z',
    );
  });

  it('generates marks CSV template with formula protection and validates + commits bulk CSV upload with AuditLog', async () => {
    const upserted: any[] = [];
    const auditLogs: any[] = [];
    let updatedStatus: string | null = null;

    const studentAId = '22222222-2222-2222-2222-222222222222';
    const studentBId = '44444444-4444-4444-4444-444444444444';

    const mockPrisma: any = {
      exam: {
        findFirst: async () => ({
          id: examId,
          branchId,
          batchId: 'batch-1',
          sessionId: 'sess-1',
          name: 'NEET Mock Test 1',
          examDate: new Date('2026-12-01'),
          totalMarks: 100,
          status: 'DONE',
          subjects: [{ id: 'sub-1', name: 'Physics', maxMarks: 100, passingMarks: 35 }],
          batch: { id: 'batch-1', name: 'NEET Morning', sessionId: 'sess-1', session: { id: 'sess-1', name: '2026-27' } },
          session: { id: 'sess-1', name: '2026-27' },
          room: null,
        }),
        update: async ({ data }: any) => {
          updatedStatus = data.status;
          return { id: examId, status: data.status };
        },
      },
      examResult: {
        findMany: async () => [],
        upsert: async ({ create }: any) => {
          upserted.push(create);
          return create;
        },
      },
      enrollment: {
        findMany: async () => [
          {
            studentId: studentAId,
            student: {
              id: studentAId,
              firstName: '=Aarav',
              lastName: 'Sharma',
              enrollmentNumber: 'NKC-001',
              email: null,
              phone: null,
            },
          },
          {
            studentId: studentBId,
            student: {
              id: studentBId,
              firstName: 'Meera',
              lastName: 'Patel',
              enrollmentNumber: 'NKC-002',
              email: null,
              phone: null,
            },
          },
        ],
      },
      student: {
        findMany: async ({ where }: any) =>
          (where.id.in as string[]).map((id) => ({ id, firstName: 'Student', lastName: id.slice(0, 4) })),
      },
      auditLog: {
        create: async ({ data }: any) => {
          auditLogs.push(data);
          return { id: 'audit-1', ...data };
        },
      },
      $transaction: async (cb: any) => cb(mockPrisma),
    };

    const service = createService(mockPrisma);

    const tpl = await service.getMarksTemplateCsv(branchId, examId);
    assert.ok(tpl.csvContent.includes('enrollment_no,roll_no,student_name,marks_obtained,max_marks,absent,remarks'));
    assert.ok(tpl.csvContent.includes("'=Aarav Sharma"), 'CSV template must neutralize leading = formula prefix');
    assert.ok(tpl.csvContent.includes('NKC-002'));

    // Dry-run validation catching out-of-range, unknown enrollment, duplicate, and ABSENT
    const dryRunRes = await service.uploadMarksCsv(branchId, examId, {
      dryRun: true,
      csvContent: [
        'enrollment_no,marks_obtained,absent,remarks',
        'NKC-001,88,NO,Good work',
        'NKC-002,120,NO,Exceeds max marks',
        'UNKNOWN-99,50,NO,Not enrolled',
        'NKC-001,75,NO,Duplicate row',
      ].join('\n'),
    });

    assert.strictEqual(dryRunRes.dryRun, true);
    assert.strictEqual(dryRunRes.validCount, 1);
    assert.strictEqual(dryRunRes.errorCount, 3);
    assert.strictEqual(upserted.length, 0, 'Dry-run must not write DB rows');

    // Commit valid CSV including YES absent flag
    const commitRes = await service.uploadMarksCsv(
      branchId,
      examId,
      {
        dryRun: false,
        fileName: 'neet-mock-1.csv',
        csvContent: [
          'enrollment_no,marks_obtained,absent,remarks',
          'NKC-001,88.5,NO,Improved mechanics',
          'NKC-002,,YES,Medical leave',
        ].join('\n'),
      },
      { id: 'user-admin', name: 'Principal', role: 'SUPER_ADMIN' },
    );

    assert.strictEqual(commitRes.committedCount, 2);
    assert.strictEqual(commitRes.status, 'MARKING');
    assert.strictEqual(updatedStatus, 'MARKING');
    assert.strictEqual(upserted[0].marksObtained, 88.5);
    assert.strictEqual(upserted[1].isAbsent, true);
    assert.strictEqual(upserted[1].marksObtained, 0);
    assert.strictEqual(auditLogs.length, 1);
    assert.strictEqual(auditLogs[0].action, 'EXAM_MARKS_CSV_UPLOADED');
  });
});
