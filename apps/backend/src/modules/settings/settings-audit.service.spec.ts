import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { SettingsService } from './settings.service';
import { SettingsController } from './settings.controller';
import { sanitizeAuditPayload, classifyHttpAuditEvent } from '../audit/audit.sanitizer';
import { AuditService } from '../audit/audit.service';
import { tenantAls } from '../../common/tenant/tenant.context';

describe('SettingsService & AuditService Sprint 4 RBAC & Security', () => {
  it('hydrates InstituteSettings defaults from Branch and enforces admin-only + valid timing on PATCH', async () => {
    let settingsRow: any = null;
    const prisma: any = {
      branch: {
        findUnique: async () => ({
          id: 'b1',
          name: 'Main Campus',
          code: 'MAIN',
          email: 'main@nkc.edu',
          contactPhone: '9999988888',
          address: 'Sector 14',
          city: 'Gurugram',
          state: 'Haryana',
          zipCode: '122001',
        }),
      },
      instituteSettings: {
        findUnique: async () => settingsRow,
        upsert: async ({ create }: any) => {
          settingsRow = { id: 'set-1', ...create };
          return settingsRow;
        },
        update: async ({ data }: any) => {
          settingsRow = { ...settingsRow, ...data };
          return settingsRow;
        },
      },
    };

    const service = new SettingsService(prisma);
    const initial = await service.getInstituteSettings('b1');
    assert.equal(initial.displayName, 'Main Campus');
    assert.equal(initial.receiptPrefix, 'NKC-REC');

    // Non-admin role (ACCOUNTANT / FACULTY) must receive 403
    await assert.rejects(
      () =>
        service.updateInstituteSettings(
          'b1',
          { displayName: 'Hacked Name' },
          { id: 'u2', role: 'ACCOUNTANT', branchId: 'b1' },
        ),
      ForbiddenException,
    );

    // Cross-branch BRANCH_ADMIN must receive 403
    await assert.rejects(
      () =>
        service.updateInstituteSettings(
          'b2',
          { displayName: 'Other Campus' },
          { id: 'u3', role: 'BRANCH_ADMIN', branchId: 'b1' },
        ),
      ForbiddenException,
    );

    // Invalid opening >= closing rejected
    await assert.rejects(
      () =>
        service.updateInstituteSettings(
          'b1',
          { openingTime: '19:00', closingTime: '08:00' },
          { id: 'u1', role: 'BRANCH_ADMIN', branchId: 'b1' },
        ),
      BadRequestException,
    );

    const updated = await service.updateInstituteSettings(
      'b1',
      { displayName: 'NKC Excellence Academy', defaultGracePeriodDays: 10 },
      { id: 'u1', role: 'BRANCH_ADMIN', branchId: 'b1' },
    );
    assert.equal(updated.displayName, 'NKC Excellence Academy');
    assert.equal(updated.defaultGracePeriodDays, 10);

    // SettingsController allows SUPER_ADMIN to GET and PATCH without failing empty @CheckPolicies,
    // while strictly rejecting STUDENT accounts.
    const controller = new SettingsController(service);
    const superAdminView = await controller.getInstituteSettings('b1', {
      id: 'sa-1',
      role: 'SUPER_ADMIN',
    });
    assert.equal(superAdminView.displayName, 'NKC Excellence Academy');

    const superAdminUpdated = await controller.updateInstituteSettings(
      'b1',
      { tagline: 'Multi-Branch Excellence' },
      { id: 'sa-1', role: 'SUPER_ADMIN' },
    );
    assert.equal(superAdminUpdated.tagline, 'Multi-Branch Excellence');

    await assert.rejects(
      () => controller.getInstituteSettings('b1', { id: 'stu-1', role: 'STUDENT' }),
      ForbiddenException,
    );
  });

  it('recursively strips sensitive credentials before persisting AuditLog payloads', () => {
    const clean = sanitizeAuditPayload({
      displayName: 'Branch Alpha',
      password: 'SecretPassword123',
      nested: {
        refreshToken: 'jwt-refresh-abc',
        mfaSecret: 'OTP-SECRET',
        safeField: 'visible',
      },
    }) as Record<string, any>;

    assert.equal(clean.displayName, 'Branch Alpha');
    assert.equal(clean.password, '[REDACTED]');
    assert.equal(clean.nested.refreshToken, '[REDACTED]');
    assert.equal(clean.nested.mfaSecret, '[REDACTED]');
    assert.equal(clean.nested.safeField, 'visible');

    const cls = classifyHttpAuditEvent('PATCH', '/api/v1/settings/institute');
    assert.equal(cls.skip, false);
    assert.equal(cls.module, 'SETTINGS');
    assert.equal(cls.action, 'UPDATE');
  });

  it('locks BRANCH_ADMIN audit log queries to own branch while allowing SUPER_ADMIN All Branches + CSV formula neutralization', async () => {
    const observedStores: Array<{ branchId?: string; bypassRls?: boolean } | undefined> = [];
    const prisma: any = {
      auditLog: {
        findMany: async () => {
          observedStores.push(tenantAls.getStore());
          return [
            {
              id: 'log-1',
              createdAt: new Date('2026-12-01T10:00:00Z'),
              branchId: 'b1',
              branchName: 'Main Branch',
              actorName: '=CMD()',
              actorRole: 'BRANCH_ADMIN',
              module: 'FEES',
              action: 'CREATE',
              entity: 'FeePayment',
              entityId: 'pay-1',
              summary: '+SUM(A1:A2)',
              ipAddress: '127.0.0.1',
              user: { name: '=CMD()', email: 'admin@nkc.edu' },
              branch: { name: 'Main Branch', code: 'MAIN' },
            },
          ];
        },
        count: async () => 1,
        groupBy: async () => [{ userId: 'u1' }],
      },
      branch: {
        findUnique: async () => ({ name: 'Main Branch' }),
      },
      user: {
        findUnique: async () => ({ name: 'Branch Admin', email: 'admin@nkc.edu' }),
      },
    };

    const audit = new AuditService(prisma);

    // BRANCH_ADMIN asking for 'ALL' stays inside own tenantAls store (bypassRls=false)
    await tenantAls.run({ branchId: 'b1', bypassRls: false, requestId: 'r-ba' }, () =>
      audit.findAll({ role: 'BRANCH_ADMIN', branchId: 'b1' }, { targetBranchId: 'ALL' }),
    );
    assert.equal(observedStores[0]?.branchId, 'b1');
    assert.equal(observedStores[0]?.bypassRls, false);

    // BRANCH_ADMIN asking for another specific branch must receive 403
    await assert.rejects(
      () =>
        tenantAls.run({ branchId: 'b1', bypassRls: false, requestId: 'r-ba-2' }, () =>
          audit.findAll({ role: 'BRANCH_ADMIN', branchId: 'b1' }, { targetBranchId: 'b2' }),
        ),
      ForbiddenException,
    );

    // SUPER_ADMIN asking for 'ALL' activates global bypassRls=true
    await tenantAls.run({ branchId: 'b1', bypassRls: false, requestId: 'r-sa' }, () =>
      audit.findAll({ role: 'SUPER_ADMIN', branchId: 'b1' }, { targetBranchId: 'ALL' }),
    );
    assert.equal(observedStores[1]?.bypassRls, true);

    const csv = await audit.exportCsv(
      { role: 'SUPER_ADMIN', branchId: 'b1' },
      { targetBranchId: 'ALL' },
    );
    assert.ok(csv.includes("'=CMD()"));
    assert.ok(csv.includes("'+SUM(A1:A2)"));
  });
});
