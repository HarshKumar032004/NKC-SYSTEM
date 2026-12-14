import { describe, it } from 'node:test';
import assert from 'node:assert';
import * as crypto from 'crypto';
import { UnrecoverableError } from 'bullmq';
import {
  compileTemplateForMeta,
  extractParamsForRetry,
  maskSensitiveIdentifier,
  MetaApiError,
  normalizeIndianPhone,
  resolveStudentParentContact,
  sanitizeMetaErrorMessage,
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

  it('enforces SUPER_ADMIN / BRANCH_ADMIN RBAC and never leaks raw Meta secrets or IDs', async () => {
    const branchId = '11111111-1111-4111-8111-111111111111';
    const secretToken = 'EAAG_SUPER_SECRET_ACCESS_TOKEN_XYZ_987654';
    const appSecret = 'app_secret_super_sensitive_999999';
    const verifyToken = 'verify_token_super_sensitive_888888';
    const phoneNumberId = '104928374654821';
    const wabaId = '908172635443321';

    assert.strictEqual(maskSensitiveIdentifier(phoneNumberId), '****4821');
    assert.strictEqual(maskSensitiveIdentifier(wabaId), '****3321');
    assert.strictEqual(maskSensitiveIdentifier('123'), '****');
    assert.strictEqual(maskSensitiveIdentifier(''), undefined);

    const scrubbed = sanitizeMetaErrorMessage(
      `Bearer ${secretToken} rejected with verify=${verifyToken} and ${appSecret}`,
      [secretToken, appSecret, verifyToken],
    );
    assert.ok(!scrubbed.includes(secretToken));
    assert.ok(!scrubbed.includes(verifyToken));
    assert.ok(!scrubbed.includes(appSecret));

    const storedTemplates = [
      {
        id: 't1',
        branchId,
        category: 'ABSENT',
        title: 'Absent Alert',
        body: 'Hi {{student_name}} ({{batch_name}}) absent on {{date}} at {{institute_name}}.',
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
        findMany: async () => storedTemplates,
        createMany: async () => ({ count: 0 }),
      },
      whatsappLog: {
        findFirst: async () => null,
        count: async () => 0,
        findMany: async () => [],
      },
    };

    const config: any = {
      get: (key: string) => {
        if (key === 'WHATSAPP_PROVIDER') return 'MOCK';
        if (key === 'WHATSAPP_ACCESS_TOKEN') return secretToken;
        if (key === 'WHATSAPP_APP_SECRET') return appSecret;
        if (key === 'WHATSAPP_VERIFY_TOKEN') return verifyToken;
        if (key === 'WHATSAPP_PHONE_NUMBER_ID') return phoneNumberId;
        if (key === 'WHATSAPP_WABA_ID') return wabaId;
        return undefined;
      },
    };

    const mockQueue: any = {
      getJobCounts: async () => ({
        waiting: 2,
        active: 1,
        completed: 14,
        failed: 0,
        delayed: 0,
      }),
    };

    const service = new WhatsappService(mockPrisma, config, undefined, mockQueue);

    for (const deniedRole of ['TEACHER', 'ACCOUNTANT', 'RECEPTIONIST', 'STAFF', 'STUDENT']) {
      await assert.rejects(
        () => service.getSettingsStatus(branchId, false, { id: 'u-x', role: deniedRole }),
        /Only Super Admins or Branch Admins/,
      );
      await assert.rejects(
        () => service.testConnection(branchId, { id: 'u-x', role: deniedRole }),
        /Only Super Admins or Branch Admins/,
      );
      await assert.rejects(
        () => service.syncTemplatesFromMeta(branchId, { id: 'u-x', role: deniedRole }),
        /Only Super Admins or Branch Admins/,
      );
      await assert.rejects(
        () => service.getUsageStats(branchId, undefined, { id: 'u-x', role: deniedRole }),
        /Only Super Admins or Branch Admins/,
      );
    }

    const statusRes = await service.getSettingsStatus(branchId, false, {
      id: 'u-admin',
      role: 'BRANCH_ADMIN',
    });
    assert.strictEqual(statusRes.providerMode, 'MOCK');
    assert.strictEqual(statusRes.connection.status, 'MOCK_ACTIVE');
    assert.strictEqual(statusRes.connection.maskedPhoneNumberId, '****4821');
    assert.strictEqual(statusRes.connection.maskedWabaId, '****3321');
    assert.strictEqual(statusRes.envChecklist.accessToken, true);
    assert.strictEqual(statusRes.envChecklist.appSecret, true);
    assert.strictEqual(statusRes.queue.waiting, 2);
    assert.strictEqual(statusRes.queue.completed, 14);

    const serialized = JSON.stringify(statusRes);
    assert.ok(!serialized.includes(secretToken), 'Raw access token must never appear in response');
    assert.ok(!serialized.includes(appSecret), 'Raw app secret must never appear in response');
    assert.ok(!serialized.includes(verifyToken), 'Raw verify token must never appear in response');
    assert.ok(!serialized.includes(phoneNumberId), 'Full phoneNumberId must never appear unmasked');
    assert.ok(!serialized.includes(wabaId), 'Full wabaId must never appear unmasked');
  });

  it('aggregates monthly usage stats, delivery/read rates, and Meta INR GST cost estimates accurately', async () => {
    const branchId = '11111111-1111-4111-8111-111111111111';
    const month = '2026-12';
    const d1 = new Date('2026-12-05T06:00:00.000Z');
    const d2 = new Date('2026-12-06T06:00:00.000Z');

    const mockLogs = [
      { category: 'ABSENT', status: 'DELIVERED', providerMode: 'CLOUD_API', createdAt: d1 },
      { category: 'ABSENT', status: 'READ', providerMode: 'CLOUD_API', createdAt: d1 },
      { category: 'FEE_DEFAULTER', status: 'SENT', providerMode: 'MOCK', createdAt: d2 },
      { category: 'FINE', status: 'FAILED', providerMode: 'MOCK', createdAt: d2 },
    ];

    const mockPrisma: any = {
      whatsappLog: {
        count: async () => 1,
        findMany: async () => mockLogs,
      },
    };

    const service = new WhatsappService(
      mockPrisma,
      { get: () => 'MOCK' } as any,
    );

    const usage = await service.getUsageStats(branchId, month, {
      id: 'u-sa',
      role: 'SUPER_ADMIN',
    });

    assert.strictEqual(usage.period.month, '2026-12');
    assert.strictEqual(usage.period.startDate, '2026-12-01');
    assert.strictEqual(usage.period.endDate, '2026-12-31');
    assert.strictEqual(usage.totals.todaySent, 1);
    assert.strictEqual(usage.totals.monthTotal, 4);
    assert.strictEqual(usage.totals.sent, 1);
    assert.strictEqual(usage.totals.delivered, 1);
    assert.strictEqual(usage.totals.read, 1);
    assert.strictEqual(usage.totals.failed, 1);
    assert.strictEqual(usage.totals.deliveryRatePercent, 50);
    assert.strictEqual(usage.totals.readRatePercent, 25);
    // 2 non-failed CLOUD_API rows * 0.14 * 1.18 = 0.3304 -> 0.33
    assert.strictEqual(usage.totals.actualEstimatedCostInr, 0.33);
    // 3 total non-failed rows * 0.14 * 1.18 = 0.4956 -> 0.50
    assert.strictEqual(usage.totals.projectedCloudCostInr, 0.5);
    assert.strictEqual(usage.byCategory.length, 6);
    const absentCat = usage.byCategory.find((c) => c.category === 'ABSENT')!;
    assert.strictEqual(absentCat.total, 2);
    assert.strictEqual(absentCat.delivered, 2);
    assert.strictEqual(absentCat.failed, 0);
  });

  it('handles CLOUD_API connection errors and template sync cleanly without throwing 500', async () => {
    const branchId = '11111111-1111-4111-8111-111111111111';
    const storedTemplates = [
      {
        id: 't1',
        branchId,
        category: 'ABSENT',
        title: 'Absent Alert',
        body: 'Hi {{student_name}} ({{batch_name}}) absent on {{date}} at {{institute_name}}.',
        metaTemplateName: 'nkc_absent_v1',
        metaLanguage: 'en',
        variableOrder: ['student_name', 'batch_name', 'date', 'institute_name'],
        metaStatus: 'PENDING',
        metaRejectionNote: null,
        version: 1,
        isActive: true,
        updatedById: null,
        createdAt: new Date(),
        updatedAt: new Date(),
      },
      {
        id: 't2',
        branchId,
        category: 'FEE_DEFAULTER',
        title: 'Fee Reminder',
        body: 'Fee {{due_amount}} due {{due_date}} for {{student_name}} ({{session_name}}) at {{institute_name}}.',
        metaTemplateName: 'nkc_fee_defaulter_v1',
        metaLanguage: 'en',
        variableOrder: ['due_amount', 'due_date', 'student_name', 'session_name', 'institute_name'],
        metaStatus: 'DRAFT',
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
        findMany: async () => storedTemplates,
        createMany: async () => ({ count: 0 }),
        update: async ({ where, data }: any) => {
          const row = storedTemplates.find((t) => t.id === where.id);
          Object.assign(row, data, { updatedAt: new Date() });
          return row;
        },
      },
      whatsappLog: {
        findFirst: async () => null,
      },
    };

    const config: any = {
      get: (key: string) => {
        if (key === 'WHATSAPP_PROVIDER') return 'CLOUD_API';
        if (key === 'WHATSAPP_ACCESS_TOKEN') return 'EAAG_SECRET_TOKEN_12345';
        if (key === 'WHATSAPP_PHONE_NUMBER_ID') return '555666777888999';
        if (key === 'WHATSAPP_WABA_ID') return '111222333444555';
        return undefined;
      },
    };

    const origFetch = globalThis.fetch;
    try {
      // Simulate Meta 401 token error on testConnection — must return structured { ok: false }, never throw 500
      globalThis.fetch = (async () =>
        new Response(
          JSON.stringify({
            error: { message: 'Error validating access token: Session expired', code: 190 },
          }),
          { status: 401, headers: { 'Content-Type': 'application/json' } },
        )) as typeof fetch;

      const service = new WhatsappService(mockPrisma, config);
      const testRes = await service.testConnection(branchId, { id: 'u1', role: 'SUPER_ADMIN' });
      assert.strictEqual(testRes.ok, false);
      assert.strictEqual(testRes.connection.status, 'ERROR');
      assert.ok(testRes.connection.errorMessage?.includes('Session expired'));

      // Simulate Meta message_templates list syncing APPROVED & REJECTED statuses
      globalThis.fetch = (async () =>
        new Response(
          JSON.stringify({
            data: [
              { name: 'nkc_absent_v1', status: 'APPROVED', language: 'en' },
              {
                name: 'nkc_fee_defaulter_v1',
                status: 'REJECTED',
                language: 'en',
                rejected_reason: 'INVALID_FORMAT',
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        )) as typeof fetch;

      const syncRes = await service.syncTemplatesFromMeta(branchId, {
        id: 'u1',
        role: 'BRANCH_ADMIN',
      });
      assert.strictEqual(syncRes.ok, true);
      assert.strictEqual(syncRes.matchedCount, 2);
      assert.strictEqual(syncRes.updatedCount, 2);
      assert.strictEqual(storedTemplates[0].metaStatus, 'APPROVED');
      assert.strictEqual(storedTemplates[1].metaStatus, 'REJECTED');
      assert.strictEqual(storedTemplates[1].metaRejectionNote, 'INVALID_FORMAT');
    } finally {
      globalThis.fetch = origFetch;
    }
  });
});
