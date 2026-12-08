import { describe, it } from 'node:test';
import assert from 'node:assert';
import { DataExportProcessor, sanitizeCsvCell, sanitizeCsvRow } from './data-export.processor';
import { tenantAls } from '../../../common/tenant/tenant.context';

describe('DataExportProcessor (Tenant Isolation & Safety)', () => {
  const branchA = '11111111-1111-1111-1111-111111111111';
  const branchB = '22222222-2222-2222-2222-222222222222';
  const userId = '33333333-3333-3333-3333-333333333333';

  const createMockJob = (id: string, data: any) =>
    ({
      id,
      data,
    }) as any;

  const createMockServices = (overrides: {
    findManyStudents?: (query: any) => Promise<any[]>;
    uploadReject?: boolean;
  } = {}) => {
    let capturedAlsContext: any = null;

    const mockPrisma: any = {
      student: {
        findMany: async (query: any) => {
          capturedAlsContext = tenantAls.getStore();
          if (overrides.findManyStudents) {
            return overrides.findManyStudents(query);
          }
          if (query?.cursor) return [];
          return [
            { id: 's1', firstName: 'John', lastName: 'Doe', branchId: query?.where?.branchId },
          ];
        },
      },
      lead: {
        findMany: async (query: any) => {
          capturedAlsContext = tenantAls.getStore();
          if (query?.cursor) return [];
          return [{ id: 'l1', name: 'Lead 1', branchId: query?.where?.branchId }];
        },
      },
      feeInvoice: {
        findMany: async (query: any) => {
          capturedAlsContext = tenantAls.getStore();
          if (query?.cursor) return [];
          return [{ id: 'fi1', amount: 5000, branchId: query?.where?.branchId }];
        },
      },
    };

    const mockNotificationsGateway: any = {
      emitInAppNotification: () => {},
    };

    const mockS3Client: any = {
      send: async () => {
        await new Promise((resolve) => setImmediate(resolve));
        if (overrides.uploadReject) {
          throw new Error('S3 upload failure');
        }
        return { ETag: 'mock-etag' };
      },
    };

    const mockConfigService: any = {
      get: (key: string) => {
        if (key === 'R2_BUCKET_NAME') return 'test-bucket';
        return undefined;
      },
    };

    const processor = new DataExportProcessor(
      mockPrisma,
      mockNotificationsGateway,
      mockS3Client,
      mockConfigService,
    );

    return { processor, getCapturedAls: () => capturedAlsContext };
  };

  it('rejects job when branchId is missing', async () => {
    const { processor } = createMockServices();
    const job = createMockJob('job-missing-branch', {
      userId,
      type: 'students',
    });

    await assert.rejects(
      async () => processor.process(job),
      (err: any) => {
        assert(err.message.includes('Invalid branchId provided'));
        return true;
      },
    );
  });

  it('rejects job when branchId is not a valid UUID', async () => {
    const { processor } = createMockServices();
    const job = createMockJob('job-invalid-branch', {
      branchId: 'not-a-uuid-123',
      userId,
      type: 'students',
    });

    await assert.rejects(
      async () => processor.process(job),
      (err: any) => {
        assert(err.message.includes('Invalid branchId provided'));
        return true;
      },
    );
  });

  it('rejects job when userId is missing or not a valid UUID', async () => {
    const { processor } = createMockServices();
    const jobMissing = createMockJob('job-no-user', {
      branchId: branchA,
      type: 'students',
    });

    await assert.rejects(
      async () => processor.process(jobMissing),
      (err: any) => {
        assert(err.message.includes('Invalid userId provided'));
        return true;
      },
    );

    const jobInvalid = createMockJob('job-bad-user', {
      branchId: branchA,
      userId: 'not-a-uuid',
      type: 'students',
    });

    await assert.rejects(
      async () => processor.process(jobInvalid),
      (err: any) => {
        assert(err.message.includes('Invalid userId provided'));
        return true;
      },
    );
  });

  it('establishes tenantAls context for the complete duration of database operations', async () => {
    let callCount = 0;
    const { processor, getCapturedAls } = createMockServices({
      findManyStudents: async (query) => {
        callCount++;
        // First batch returns 1 student, second batch returns 0 to end loop
        if (callCount === 1) {
          return [{ id: 's-10', firstName: 'Alice', branchId: query?.where?.branchId }];
        }
        return [];
      },
    });

    const job = createMockJob('job-valid', {
      branchId: branchA,
      userId,
      type: 'students',
    });

    const result = await processor.process(job);
    assert.strictEqual(result.success, true);

    const alsContext = getCapturedAls();
    assert.ok(alsContext, 'tenantAls must be active during Prisma findMany');
    assert.strictEqual(alsContext.branchId, branchA, 'ALS branchId must match job payload');
    assert.strictEqual(alsContext.bypassRls, false, 'bypassRls must be explicitly false');
  });

  it('executes concurrent Branch A and Branch B jobs with strictly disjoint tenant contexts', async () => {
    const contextsSeen: Record<string, string[]> = {
      [branchA]: [],
      [branchB]: [],
    };

    const mockPrisma: any = {
      student: {
        findMany: async (query: any) => {
          const currentAls = tenantAls.getStore();
          const targetBranch = query?.where?.branchId;
          if (targetBranch && contextsSeen[targetBranch]) {
            contextsSeen[targetBranch].push(currentAls?.branchId || 'NONE');
          }
          return [];
        },
      },
    };

    const mockNotificationsGateway: any = {
      emitInAppNotification: () => {},
    };

    const mockS3Client: any = {
      send: async () => ({ ETag: 'mock-etag' }),
    };

    const mockConfigService: any = {
      get: () => 'test-bucket',
    };

    const processor = new DataExportProcessor(
      mockPrisma,
      mockNotificationsGateway,
      mockS3Client,
      mockConfigService,
    );

    const jobA = createMockJob('job-A', { branchId: branchA, userId, type: 'students' });
    const jobB = createMockJob('job-B', { branchId: branchB, userId, type: 'students' });

    // Run both jobs concurrently
    await Promise.all([processor.process(jobA), processor.process(jobB)]);

    // Verify context isolation: job A queries never saw branchB context, job B queries never saw branchA context
    assert.ok(contextsSeen[branchA].length > 0);
    assert.ok(contextsSeen[branchB].length > 0);
    assert.ok(contextsSeen[branchA].every((id) => id === branchA));
    assert.ok(contextsSeen[branchB].every((id) => id === branchB));
  });

  it('properly cleans up streams and propagates error on upload failure', async () => {
    const { processor } = createMockServices({ uploadReject: true });
    const job = createMockJob('job-fail-stream', {
      branchId: branchA,
      userId,
      type: 'students',
    });

    await assert.rejects(
      async () => processor.process(job),
      (err: any) => {
        assert(err.message.includes('S3 upload failure'));
        return true;
      },
    );
  });

  it('neutralizes CSV formula injection prefixes and scopes feeInvoices via student.branchId and deletedAt: null', async () => {
    assert.strictEqual(sanitizeCsvCell('=CMD|"/C calc"!A0'), "'=CMD|\"/C calc\"!A0");
    assert.strictEqual(sanitizeCsvCell('+1234'), "'+1234");
    assert.strictEqual(sanitizeCsvCell('-SUM(A1:A2)'), "'-SUM(A1:A2)");
    assert.strictEqual(sanitizeCsvCell('@SUM(1+1)'), "'@SUM(1+1)");
    assert.strictEqual(sanitizeCsvCell('\tpayload'), "'\tpayload");
    assert.strictEqual(sanitizeCsvCell('\rpayload'), "'\rpayload");
    assert.strictEqual(sanitizeCsvCell('Normal Student Name'), 'Normal Student Name');

    const row = sanitizeCsvRow({ firstName: '=HYPERLINK("http://x")', status: 'ENROLLED' });
    assert.strictEqual(row.firstName, '\'=HYPERLINK("http://x")');
    assert.strictEqual(row.status, 'ENROLLED');

    let capturedFeeWhere: any = null;
    let capturedFeeSelect: any = null;
    const mockPrisma: any = {
      feeInvoice: {
        findMany: async (query: any) => {
          capturedFeeWhere = query.where;
          capturedFeeSelect = query.select;
          return [];
        },
      },
    };

    const processor = new DataExportProcessor(
      mockPrisma,
      { emitInAppNotification: () => {} } as any,
      { send: async () => ({ ETag: 'ok' }) } as any,
      { get: () => 'test-bucket' } as any,
    );

    await processor.process(
      createMockJob('job-fee-invoices', {
        branchId: branchA,
        userId,
        type: 'feeInvoices',
      }),
    );

    assert.deepStrictEqual(capturedFeeWhere, {
      student: { branchId: branchA },
      deletedAt: null,
    });
    assert.ok(capturedFeeSelect?.invoiceNo);
    assert.ok(capturedFeeSelect?.session);
    assert.ok(capturedFeeSelect?.student);
  });

  it('includes Batch and Academic Session columns cleanly in student/lead/feeInvoice CSV outputs', async () => {
    let uploadedCsv = '';
    const mockPrisma: any = {
      student: {
        findMany: async (query: any) =>
          query?.cursor
            ? []
            : [
                {
                  id: 's1',
                  enrollmentNumber: 'NKC-001',
                  firstName: 'Aarav',
                  lastName: 'Sharma',
                  enrollments: [{ batch: { name: 'NEET Morning' } }],
                  session: { name: '2026-27' },
                },
              ],
      },
    };

    const mockS3Client: any = {
      send: async (cmd: any) => {
        const chunks: Buffer[] = [];
        for await (const chunk of cmd.input.Body) {
          chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
        }
        uploadedCsv = Buffer.concat(chunks).toString('utf8');
        return { ETag: 'ok' };
      },
    };

    const processor = new DataExportProcessor(
      mockPrisma,
      { emitInAppNotification: () => {} } as any,
      mockS3Client,
      { get: () => 'test-bucket' } as any,
    );

    await processor.process(
      createMockJob('job-csv-columns', { branchId: branchA, userId, type: 'students' }),
    );

    assert.ok(uploadedCsv.includes('batch,academicSession'), 'CSV header must include batch and academicSession');
    assert.ok(uploadedCsv.includes('NEET Morning,2026-27'), 'CSV body must include batch and session values');
  });
});
