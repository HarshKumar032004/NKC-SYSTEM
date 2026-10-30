import { describe, it } from 'node:test';
import assert from 'node:assert';
import { BadRequestException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { ReportsController } from './reports.controller';
import { TriggerExportSchema, TriggerExportDto } from './dto/export-report.dto';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe';
import { CHECK_POLICIES_KEY } from '../../casl/check-policies.decorator';
import { Action } from '../../casl/action.enum';

describe('ReportsController — Export Endpoint Validation & Authorization', () => {
  const branchId = '11111111-1111-1111-1111-111111111111';
  const userId = '33333333-3333-3333-3333-333333333333';

  it('declares JwtAuthGuard and PoliciesGuard on ReportsController', () => {
    const guards = Reflect.getMetadata('__guards__', ReportsController);
    assert(Array.isArray(guards));
    assert.strictEqual(guards.length, 2);
    assert.strictEqual(guards[0].name, 'JwtAuthGuard');
    assert.strictEqual(guards[1].name, 'PoliciesGuard');
  });

  it('declares CheckPolicies requiring Action.Read on Branch for triggerExport', () => {
    const reflector = new Reflector();
    const handler = ReportsController.prototype.triggerExport;
    const policies = reflector.get(CHECK_POLICIES_KEY, handler);

    assert(Array.isArray(policies));
    assert.strictEqual(policies.length, 1);

    const allowAbility: any = {
      can: (action: string, subject: string) => action === Action.Read && subject === 'Branch',
    };
    const denyAbility: any = {
      can: () => false,
    };

    assert.strictEqual(policies[0](allowAbility), true);
    assert.strictEqual(policies[0](denyAbility), false);
  });

  it('validates TriggerExportSchema and rejects malformed inputs via ZodValidationPipe', () => {
    const pipe = new ZodValidationPipe(TriggerExportSchema);
    const bodyMetadata = { type: 'body' } as const;

    // Missing type
    assert.throws(
      () => pipe.transform({}, bodyMetadata),
      (err: any) => {
        assert(err instanceof BadRequestException);
        return true;
      },
    );

    // Invalid enum type
    assert.throws(
      () => pipe.transform({ type: 'passwords' }, bodyMetadata),
      (err: any) => {
        assert(err instanceof BadRequestException);
        return true;
      },
    );

    // Non-string type
    assert.throws(
      () => pipe.transform({ type: 123 }, bodyMetadata),
      (err: any) => {
        assert(err instanceof BadRequestException);
        return true;
      },
    );

    // Valid types pass through
    const validStudents = pipe.transform({ type: 'students' }, bodyMetadata) as TriggerExportDto;
    assert.strictEqual(validStudents.type, 'students');

    const validLeads = pipe.transform({ type: 'leads' }, bodyMetadata) as TriggerExportDto;
    assert.strictEqual(validLeads.type, 'leads');

    const validInvoices = pipe.transform({ type: 'feeInvoices' }, bodyMetadata) as TriggerExportDto;
    assert.strictEqual(validInvoices.type, 'feeInvoices');
  });

  it('enqueues export with authoritative branchId and userId on valid request', async () => {
    let capturedExportPayload: any = null;
    const mockReportsService: any = {
      triggerDataExport: async (payload: any) => {
        capturedExportPayload = payload;
        return { success: true };
      },
    };

    const controller = new ReportsController(mockReportsService);
    const mockReq = { user: { sub: userId } };
    const exportDto: TriggerExportDto = { type: 'students' };

    const result = await controller.triggerExport(mockReq, exportDto, branchId);

    assert.strictEqual(
      result.message,
      'Export job triggered. You will receive a notification when the download is ready.',
    );
    assert.deepStrictEqual(capturedExportPayload, {
      type: 'students',
      branchId,
      userId,
    });
  });
});
