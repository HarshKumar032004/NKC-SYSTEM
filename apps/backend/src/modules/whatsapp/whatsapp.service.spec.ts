import { describe, it } from 'node:test';
import assert from 'node:assert';
import * as crypto from 'crypto';
import { UnrecoverableError } from 'bullmq';
import {
  compileTemplateForMeta,
  extractParamsForRetry,
  MetaApiError,
  normalizeIndianPhone,
  resolveStudentParentContact,
  sanitizeMetaParam,
  verifyMetaWebhookSignature,
} from './whatsapp.meta';
import { WhatsappProcessor } from './whatsapp.processor';
import { WhatsappService } from './whatsapp.service';

describe('WhatsApp Meta Utilities & Guardrails', () => {
  it('normalizes valid Indian mobile numbers to 91XXXXXXXXXX and rejects invalid phones', () => {
    assert.strictEqual(normalizeIndianPhone('9876543210'), '919876543210');
    assert.strictEqual(normalizeIndianPhone('+91 98765-43210'), '919876543210');
    assert.strictEqual(normalizeIndianPhone('09876543210'), '919876543210');
    assert.strictEqual(normalizeIndianPhone('919876543210'), '919876543210');
    assert.strictEqual(normalizeIndianPhone('12345'), null);
    assert.strictEqual(normalizeIndianPhone('0000000000'), null);
    assert.strictEqual(normalizeIndianPhone('1234567890'), null);
    assert.strictEqual(normalizeIndianPhone(''), null);
  });

  it('resolves parent contact strictly by priority: Father -> Mother -> Guardian', () => {
    const both = resolveStudentParentContact({
      firstName: 'Aarav',
      lastName: 'Sharma',
      phone: '9999900000',
      guardians: [
        { name: 'Meera Sharma', relationship: 'Mother', phone: '9876500002', isPrimary: false },
        { name: 'Rajesh Sharma', relationship: 'Father', phone: '9876500001', isPrimary: false },
        { name: 'Uncle Ji', relationship: 'Guardian', phone: '9876500003', isPrimary: true },
      ],
    });
    assert.strictEqual(both.normalizedPhone, '919876500001');
    assert.strictEqual(both.recipientName, 'Rajesh Sharma');

    const motherFallback = resolveStudentParentContact({
      firstName: 'Aarav',
      lastName: 'Sharma',
      guardians: [
        { name: 'Rajesh Sharma', relationship: 'Father', phone: '123', isPrimary: true },
        { name: 'Meera Sharma', relationship: 'Mother', phone: '9876500002', isPrimary: false },
      ],
    });
    assert.strictEqual(motherFallback.normalizedPhone, '919876500002');
    assert.strictEqual(motherFallback.recipientName, 'Meera Sharma');

    const missing = resolveStudentParentContact({
      firstName: 'Aarav',
      lastName: 'Sharma',
      guardians: [],
    });
    assert.strictEqual(missing.normalizedPhone, null);
    assert.ok(missing.skipReason?.includes('Missing'));
  });

  it('compiles named {{variables}} to Meta positional {{1}}..{{N}} and sanitizes params', () => {
    const compiled = compileTemplateForMeta(
      'Dear Parent, {{student_name}} ({{batch_name}}) absent on {{date}} at {{institute_name}}.',
    );
    assert.strictEqual(
      compiled.metaBody,
      'Dear Parent, {{1}} ({{2}}) absent on {{3}} at {{4}}.',
    );
    assert.deepStrictEqual(compiled.variableOrder, [
      'student_name',
      'batch_name',
      'date',
      'institute_name',
    ]);

    const clean = sanitizeMetaParam('Line 1\r\n\tLine   2  ');
    assert.strictEqual(clean, 'Line 1 Line 2');
    assert.strictEqual(sanitizeMetaParam(''), '-');
    assert.strictEqual(sanitizeMetaParam('x'.repeat(300)).length, 250);

    const retried = extractParamsForRetry(
      'Hi {{student_name}}, fee {{due_amount}} due on {{due_date}}.',
      ['student_name', 'due_amount', 'due_date'],
      'Hi Aarav Verma, fee ₹18,500 due on 10 Dec 2026.',
    );
    assert.deepStrictEqual(retried, ['Aarav Verma', '₹18,500', '10 Dec 2026']);
  });

  it('verifies Meta X-Hub-Signature-256 HMAC signatures cleanly', () => {
    const secret = 'test_app_secret_12345';
    const raw = Buffer.from(JSON.stringify({ object: 'whatsapp_business_account', entry: [] }));
    const digest = crypto.createHmac('sha256', secret).update(raw).digest('hex');

    assert.strictEqual(
      verifyMetaWebhookSignature(raw, `sha256=${digest}`, secret),
      true,
    );
    assert.strictEqual(
      verifyMetaWebhookSignature(raw, 'sha256=' + '0'.repeat(64), secret),
      false,
    );
    assert.strictEqual(verifyMetaWebhookSignature(raw, 'invalid', secret), false);
    assert.strictEqual(verifyMetaWebhookSignature(raw, `sha256=${digest}`, ''), false);
  });
});

describe('WhatsappService & WhatsappProcessor', () => {
  it('lazily seeds all 6 templates, validates placeholders, bumps version & blocks non-admin template edits', async () => {
    const storedTemplates: any[] = [];
    const branchId = '11111111-1111-4111-8111-111111111111';

    const mockPrisma: any = {
      whatsappTemplate: {
        findMany: async () => storedTemplates,
        createMany: async ({ data }: any) => {
          for (const item of data) {
            storedTemplates.push({
              id: crypto.randomUUID(),
              ...item,
              createdAt: new Date(),
              updatedAt: new Date(),
            });
          }
          return { count: data.length };
        },
        findUnique: async ({ where }: any) =>
          storedTemplates.find((t) => t.category === where.branchId_category.category) ?? null,
        update: async ({ where, data }: any) => {
          const row = storedTemplates.find((t) => t.id === where.id);
          Object.assign(row, data, { updatedAt: new Date() });
          return row;
        },
      },
    };

    const config: any = {
      get: (key: string) => (key === 'WHATSAPP_PROVIDER' ? 'MOCK' : undefined),
    };

    const service = new WhatsappService(mockPrisma, config);

    const templates = await service.getTemplates(branchId);
    assert.strictEqual(templates.length, 6);
    assert.ok(templates.every((t) => t.metaStatus === 'APPROVED' && t.version === 1));

    await assert.rejects(
      () =>
        service.updateTemplate(
          branchId,
          'ABSENT',
          { body: 'Hello {{student_name}} {{hacked_var}}' },
          { id: 'u1', role: 'ACCOUNTANT' },
        ),
      /Only Super Admins or Branch Admins/,
    );

    await assert.rejects(
      () =>
        service.updateTemplate(
          branchId,
          'ABSENT',
          { body: 'Hello {{student_name}} with {{bad_var}}' },
          { id: 'u1', role: 'BRANCH_ADMIN' },
        ),
      /Disallowed variable/,
    );

    const updated = await service.updateTemplate(
      branchId,
      'ABSENT',
      { body: 'Notice from {{institute_name}}: {{student_name}} ({{batch_name}}) absent on {{date}}.' },
      { id: 'u1', role: 'SUPER_ADMIN' },
    );
    assert.strictEqual(updated.version, 2);
    assert.strictEqual(updated.metaTemplateName, 'nkc_absent_v2');
    assert.deepStrictEqual(updated.variableOrder, [
      'institute_name',
      'student_name',
      'batch_name',
      'date',
    ]);
    assert.strictEqual(updated.metaStatus, 'APPROVED');
  });

  it('previews, skips missing phones, dispatches BullMQ jobs, and processes MOCK jobs to SENT', async () => {
    const branchId = '11111111-1111-4111-8111-111111111111';
    const studentValidId = '22222222-2222-4222-8222-222222222222';
    const studentInvalidId = '33333333-3333-4333-8333-333333333333';
    const createdLogs: any[] = [];
    const queuedBulk: any[] = [];

    const seeded = [
      {
        id: crypto.randomUUID(),
        branchId,
        category: 'ABSENT',
        title: 'Absent Alert',
        body: 'Hi, {{student_name}} ({{batch_name}}) was absent on {{date}} - {{institute_name}}',
        metaTemplateName: 'nkc_absent_v1',
        metaLanguage: 'en',
        variableOrder: ['student_name', 'batch_name', 'date', 'institute_name'],
        metaStatus: 'APPROVED',
        metaRejectionNote: null,
        version: 1,
        isActive: true,
        updatedById: null,
        createdAt: new Date(),
        updatedAt: new Date(),
      },
    ];

    const mockPrisma: any = {
      whatsappTemplate: {
        findMany: async () => seeded,
        createMany: async ({ data }: any) => {
          for (const d of data) {
            seeded.push({ id: crypto.randomUUID(), ...d, createdAt: new Date(), updatedAt: new Date() });
          }
          return { count: data.length };
        },
      },
      branch: {
        findUnique: async () => ({ id: branchId, name: 'NKC Senior Branch' }),
      },
      instituteSettings: {
        findUnique: async () => ({ displayName: 'NKC Academy' }),
      },
      student: {
        findMany: async () => [
          {
            id: studentValidId,
            firstName: 'Riya',
            lastName: 'Verma',
            enrollmentNumber: 'NKC-01',
            phone: null,
            emergencyContactPhone: null,
            guardians: [{ name: 'Sunil Verma', relationship: 'Father', phone: '9876543210', isPrimary: true }],
            enrollments: [{ batchId: 'b1', batch: { id: 'b1', name: 'Class 12 NEET' } }],
          },
          {
            id: studentInvalidId,
            firstName: 'Kabir',
            lastName: 'Rao',
            enrollmentNumber: 'NKC-02',
            phone: null,
            emergencyContactPhone: null,
            guardians: [{ name: 'Parent', relationship: 'Father', phone: '123', isPrimary: true }],
            enrollments: [{ batchId: 'b1', batch: { id: 'b1', name: 'Class 12 NEET' } }],
          },
        ],
      },
      whatsappLog: {
        create: async ({ data }: any) => {
          const row = { id: crypto.randomUUID(), ...data, metaMessageId: null, createdAt: new Date() };
          createdLogs.push(row);
          return row;
        },
        findFirst: async ({ where }: any) => createdLogs.find((l) => l.id === where.id) ?? null,
        update: async ({ where, data }: any) => {
          const row = createdLogs.find((l) => l.id === where.id);
          Object.assign(row, data);
          return row;
        },
      },
      auditLog: {
        create: async () => ({ id: 'audit-1' }),
      },
      $transaction: async (fn: any) => fn(mockPrisma),
    };

    const config: any = {
      get: (key: string) => (key === 'WHATSAPP_PROVIDER' ? 'MOCK' : undefined),
    };
    const mockQueue: any = {
      addBulk: async (jobs: any[]) => {
        queuedBulk.push(...jobs);
      },
    };

    const service = new WhatsappService(mockPrisma, config, undefined, mockQueue);
    const preview = await service.previewDispatch(branchId, {
      category: 'ABSENT',
      studentIds: [studentValidId, studentInvalidId],
      context: { date: '2026-12-13' },
    });

    assert.strictEqual(preview.validCount, 1);
    assert.strictEqual(preview.skippedCount, 1);
    assert.strictEqual(preview.validRecipients[0].normalizedPhone, '919876543210');
    assert.ok(preview.validRecipients[0].renderedMessage.includes('Riya Verma'));
    assert.strictEqual(preview.skippedRecipients[0].studentId, studentInvalidId);

    const dispatched = await service.dispatchBulk(
      branchId,
      {
        category: 'ABSENT',
        studentIds: [studentValidId, studentInvalidId],
        context: { date: '2026-12-13' },
      },
      { id: 'admin-1', role: 'BRANCH_ADMIN', name: 'Admin User' },
    );

    assert.strictEqual(dispatched.queuedCount, 1);
    assert.strictEqual(dispatched.skippedCount, 1);
    assert.strictEqual(queuedBulk.length, 1);

    const processor = new WhatsappProcessor(mockPrisma, config);
    const job = queuedBulk[0];
    const processed = await processor.process({
      id: job.opts.jobId,
      data: job.data,
      attemptsMade: 0,
      opts: job.opts,
    } as any);

    assert.strictEqual(processed.status, 'SENT');
    assert.strictEqual(processed.metaMessageId, `mock_${job.opts.jobId}`);
    assert.strictEqual(createdLogs[0].status, 'SENT');
    assert.strictEqual(createdLogs[0].metaMessageId, `mock_${job.opts.jobId}`);
  });

  it('rejects fee reminders when CASL ability lacks FeeInstallment Read permission', async () => {
    const branchId = '11111111-1111-4111-8111-111111111111';
    const service = new WhatsappService({} as any, { get: () => 'MOCK' } as any);
    const teacherLikeAbility: any = { can: () => false };

    await assert.rejects(
      () =>
        service.previewDispatch(
          branchId,
          { category: 'FEE_DEFAULTER', studentIds: ['22222222-2222-4222-8222-222222222222'] },
          teacherLikeAbility,
        ),
      /You do not have permission to send fee defaulter WhatsApp reminders/,
    );
  });

  it('marks CLOUD_API non-retryable missing config with UnrecoverableError cleanly', async () => {
    const branchId = '11111111-1111-4111-8111-111111111111';
    const logRow: any = { id: 'log-1', branchId, status: 'QUEUED', metaMessageId: null };
    const processor = new WhatsappProcessor(
      {
        whatsappLog: {
          findFirst: async () => logRow,
          update: async ({ data }: any) => Object.assign(logRow, data),
        },
      } as any,
      {
        get: (k: string) => (k === 'WHATSAPP_PROVIDER' ? 'CLOUD_API' : undefined),
      } as any,
    );

    await assert.rejects(
      () =>
        processor.process({
          id: 'job-1',
          data: {
            logId: 'log-1',
            branchId,
            toPhone: '919876543210',
            metaTemplateName: 'nkc_absent_v1',
            metaLanguage: 'en',
            bodyParams: ['Aarav'],
          },
          attemptsMade: 0,
          opts: { attempts: 3 },
        } as any),
      UnrecoverableError,
    );
    assert.strictEqual(logRow.status, 'FAILED');
    assert.ok(MetaApiError);
  });
});
