import { describe, it } from 'node:test';
import assert from 'node:assert';
import { BadRequestException, ConflictException, ForbiddenException } from '@nestjs/common';
import { isStrongPassword as validatorIsStrongPassword } from 'class-validator';
import {
  evaluatePasswordStrength,
  generateStaffPassword,
} from '@nkc/shared-types';
import { UsersService } from './users.service';

describe('UsersService — Staff Profile, Role Exclusion & Branch Isolation', () => {
  const branchA = '11111111-1111-4111-a111-111111111111';
  const branchB = '22222222-2222-4222-a222-222222222222';
  const adminRoleId = '33333333-3333-4333-a333-333333333333';
  const teacherRoleId = '44444444-4444-4444-a444-444444444444';
  const studentRoleId = '55555555-5555-4555-a555-555555555555';
  const superAdminRoleId = '66666666-6666-4666-a666-666666666666';

  const superAdminActor = {
    sub: 'aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa',
    email: 'super@nkc.edu.in',
    role: 'SUPER_ADMIN',
    branchId: branchA,
  };

  const branchAdminActor = {
    sub: 'bbbbbbbb-bbbb-4bbb-bbbb-bbbbbbbbbbbb',
    email: 'admin@nkc.edu.in',
    role: 'BRANCH_ADMIN',
    branchId: branchA,
  };

  function createMockPrisma(overrides: any = {}) {
    const roles: Record<string, any> = {
      [adminRoleId]: { id: adminRoleId, name: 'BRANCH_ADMIN' },
      [teacherRoleId]: { id: teacherRoleId, name: 'TEACHER' },
      [studentRoleId]: { id: studentRoleId, name: 'STUDENT' },
      [superAdminRoleId]: { id: superAdminRoleId, name: 'SUPER_ADMIN' },
    };

    const branches: Record<string, any> = {
      [branchA]: { id: branchA, name: 'Main Campus', code: 'MAIN', isActive: true },
      [branchB]: { id: branchB, name: 'North Campus', code: 'NORTH', isActive: true },
    };

    return {
      role: {
        findUnique: async ({ where }: any) => roles[where.id] ?? null,
        findMany: async ({ where }: any) => {
          const all = Object.values(roles);
          if (where?.name?.not === 'STUDENT') {
            return all.filter((r) => r.name !== 'STUDENT');
          }
          return all;
        },
        ...overrides.role,
      },
      branch: {
        findFirst: async ({ where }: any) => {
          const b = branches[where.id];
          if (!b) return null;
          if (where.isActive !== undefined && b.isActive !== where.isActive) return null;
          return b;
        },
        findMany: async ({ where }: any) => {
          const ids: string[] = where?.id?.in || [];
          return ids.map((id) => branches[id]).filter(Boolean);
        },
        ...overrides.branch,
      },
      user: {
        findFirst: async () => null,
        findUnique: async () => null,
        findMany: async () => [],
        create: async ({ data }: any) => ({
          id: 'cccccccc-cccc-4ccc-cccc-cccccccccccc',
          name: data.name,
          phone: data.phone,
          designation: data.designation,
          email: data.email,
          branchId: data.branchId,
          isActive: data.isActive,
          lastLoginAt: null,
          createdAt: new Date(),
          updatedAt: new Date(),
          role: roles[data.roleId],
        }),
        update: async ({ where, data }: any) => ({
          id: where.id,
          name: data.name ?? 'Updated Name',
          phone: data.phone ?? '+919876543210',
          designation: data.designation ?? null,
          email: 'staff@nkc.edu.in',
          branchId: data.branchId ?? branchA,
          isActive: data.isActive ?? true,
          lastLoginAt: null,
          createdAt: new Date(),
          updatedAt: new Date(),
          role: roles[data.roleId ?? teacherRoleId],
        }),
        ...overrides.user,
      },
    } as any;
  }

  it('excludes STUDENT from getRoles()', async () => {
    const service = new UsersService(createMockPrisma());
    const roles = await service.getRoles();
    assert.strictEqual(roles.some((r: any) => r.name === 'STUDENT'), false);
    assert.ok(roles.some((r: any) => r.name === 'TEACHER'));
    assert.ok(roles.some((r: any) => r.name === 'BRANCH_ADMIN'));
  });

  it('rejects assigning STUDENT role during staff creation', async () => {
    const service = new UsersService(createMockPrisma());
    await assert.rejects(
      async () =>
        service.create(
          {
            name: 'Ravi Kumar',
            phone: '+919811112222',
            email: 'ravi@nkc.edu.in',
            password: 'Strong#Password2026!',
            roleId: studentRoleId,
            branchId: branchA,
          },
          superAdminActor,
        ),
      (err: any) =>
        err instanceof BadRequestException &&
        err.message.includes('STUDENT role cannot be assigned'),
    );
  });

  it('throws 409 ConflictException on duplicate staff email', async () => {
    const service = new UsersService(
      createMockPrisma({
        user: {
          findFirst: async () => ({ id: 'existing-user-id' }),
        },
      }),
    );

    await assert.rejects(
      async () =>
        service.create(
          {
            name: 'Priya Singh',
            phone: '+919811113333',
            email: 'priya@nkc.edu.in',
            password: 'Strong#Password2026!',
            roleId: teacherRoleId,
            branchId: branchA,
          },
          superAdminActor,
        ),
      (err: any) =>
        err instanceof ConflictException &&
        err.message === 'This email address is already registered.',
    );
  });

  it('allows SUPER_ADMIN cross-branch staff creation while blocking non-SUPER_ADMIN cross-branch creation', async () => {
    let createdBranchId = '';
    const service = new UsersService(
      createMockPrisma({
        user: {
          create: async ({ data }: any) => {
            createdBranchId = data.branchId;
            return {
              id: 'new-staff-1',
              name: data.name,
              phone: data.phone,
              designation: data.designation,
              email: data.email,
              branchId: data.branchId,
              isActive: true,
              lastLoginAt: null,
              createdAt: new Date(),
              updatedAt: new Date(),
              role: { id: teacherRoleId, name: 'TEACHER' },
            };
          },
        },
      }),
    );

    const created = await service.create(
      {
        name: 'Suresh Nair',
        phone: '+919822223333',
        designation: 'Senior Chemistry Faculty',
        email: 'suresh@nkc.edu.in',
        password: 'Strong#Password2026!',
        roleId: teacherRoleId,
        branchId: branchB,
      },
      superAdminActor,
    );

    assert.strictEqual(createdBranchId, branchB);
    assert.strictEqual(created.branch?.id, branchB);
    assert.strictEqual((created as any).passwordHash, undefined);

    await assert.rejects(
      async () =>
        service.create(
          {
            name: 'Cross Branch Attempt',
            phone: '+919822224444',
            email: 'cross@nkc.edu.in',
            password: 'Strong#Password2026!',
            roleId: teacherRoleId,
            branchId: branchB,
          },
          branchAdminActor,
        ),
      (err: any) => err instanceof ForbiddenException,
    );
  });

  it('blocks BRANCH_ADMIN from assigning SUPER_ADMIN role or modifying other branch staff', async () => {
    const service = new UsersService(
      createMockPrisma({
        user: {
          findUnique: async () => ({
            id: 'other-branch-user',
            branchId: branchB,
            roleId: teacherRoleId,
            role: { id: teacherRoleId, name: 'TEACHER' },
          }),
        },
      }),
    );

    await assert.rejects(
      async () =>
        service.create(
          {
            name: 'Escalation User',
            phone: '+919833334444',
            email: 'escalate@nkc.edu.in',
            password: 'Strong#Password2026!',
            roleId: superAdminRoleId,
            branchId: branchA,
          },
          branchAdminActor,
        ),
      (err: any) => err instanceof ForbiddenException,
    );

    await assert.rejects(
      async () =>
        service.update(
          'other-branch-user',
          { name: 'Tampered' },
          branchA,
          branchAdminActor,
        ),
      (err: any) => err instanceof ForbiddenException,
    );
  });

  it('blocks self-role change and self-deactivation on update()', async () => {
    const service = new UsersService(
      createMockPrisma({
        user: {
          findUnique: async () => ({
            id: branchAdminActor.sub,
            branchId: branchA,
            roleId: adminRoleId,
            role: { id: adminRoleId, name: 'BRANCH_ADMIN' },
          }),
        },
      }),
    );

    await assert.rejects(
      async () =>
        service.update(
          branchAdminActor.sub,
          { roleId: teacherRoleId },
          branchA,
          branchAdminActor,
        ),
      (err: any) => err instanceof ForbiddenException,
    );

    await assert.rejects(
      async () =>
        service.update(
          branchAdminActor.sub,
          { isActive: false },
          branchA,
          branchAdminActor,
        ),
      (err: any) => err instanceof ForbiddenException,
    );
  });

  it('generates RANDOM and EMAIL_REFERENCE passwords that pass 100% of backend rules across edge-case emails', () => {
    const validatorOpts = {
      minLength: 12,
      minLowercase: 1,
      minUppercase: 1,
      minNumbers: 1,
      minSymbols: 1,
    };

    // 25 iterations of RANDOM mode
    const seenRandom = new Set<string>();
    for (let i = 0; i < 25; i += 1) {
      const pw = generateStaffPassword({ mode: 'RANDOM' });
      assert.strictEqual(seenRandom.has(pw), false);
      seenRandom.add(pw);
      const evalRes = evaluatePasswordStrength(pw);
      assert.strictEqual(evalRes.isValid, true, `RANDOM pw failed strength eval: ${pw}`);
      assert.strictEqual(validatorIsStrongPassword(pw, validatorOpts), true, `RANDOM pw failed class-validator: ${pw}`);
      assert.strictEqual(/\s/.test(pw), false);
    }

    // Edge-case emails for EMAIL_REFERENCE mode
    const edgeEmails = [
      { email: 'rahul.verma99@nkc.edu.in', expectedPrefix: 'Rahulv' },
      { email: 'a@b.com', expectedPrefix: 'Staff' },
      { email: '123456@campus.org', expectedPrefix: 'Staff' },
      { email: 'PRIYA_SHARMA@NKC.IN', expectedPrefix: 'Priyas' },
      { email: 'jo@test.in', expectedPrefix: 'Staff' },
      { email: '', expectedPrefix: 'Staff' },
    ];

    for (const { email, expectedPrefix } of edgeEmails) {
      const p1 = generateStaffPassword({ mode: 'EMAIL_REFERENCE', email });
      const p2 = generateStaffPassword({ mode: 'EMAIL_REFERENCE', email });
      assert.notStrictEqual(p1, p2, `EMAIL_REFERENCE must generate unique values for ${email}`);
      assert.ok(p1.startsWith(expectedPrefix), `Expected ${p1} to start with ${expectedPrefix}`);
      assert.strictEqual(evaluatePasswordStrength(p1).isValid, true);
      assert.strictEqual(validatorIsStrongPassword(p1, validatorOpts), true);
      assert.strictEqual(/\s/.test(p1), false);
    }
  });

  it('automatically emails credentials on create(), persists redacted AuditLog, and survives email failure cleanly', async () => {
    const tempPassword = generateStaffPassword({ mode: 'EMAIL_REFERENCE', email: 'meera.rao@nkc.edu.in' });
    const capturedEmails: any[] = [];
    const capturedAudits: any[] = [];

    const mockPrisma = createMockPrisma({
      instituteSettings: {
        findUnique: async () => ({ displayName: 'NKC Premier Academy' }),
      },
      auditLog: {
        create: async ({ data }: any) => {
          capturedAudits.push(data);
          return { id: 'audit-1', ...data };
        },
      },
    });
    mockPrisma.instituteSettings = {
      findUnique: async () => ({ displayName: 'NKC Premier Academy' }),
    };
    mockPrisma.auditLog = {
      create: async ({ data }: any) => {
        capturedAudits.push(data);
        return { id: 'audit-1', ...data };
      },
    };

    const origFetch = globalThis.fetch;
    globalThis.fetch = (async () => new Response('', { status: 200 })) as typeof fetch;

    try {
      const mockEmailService: any = {
        sendStaffCredentialsEmail: async (payload: any) => {
          capturedEmails.push(payload);
          return { id: 're_ok_1', simulated: false, loginUrl: 'https://portal.nkc.edu/login' };
        },
      };

      const serviceOk = new UsersService(mockPrisma, mockEmailService);
      const resOk = await serviceOk.create(
        {
          name: 'Meera Rao',
          phone: '+919876500111',
          email: 'Meera.Rao@nkc.edu.in',
          password: tempPassword,
          roleId: teacherRoleId,
          branchId: branchA,
        },
        superAdminActor,
      );

      assert.strictEqual(capturedEmails.length, 1);
      assert.strictEqual(capturedEmails[0].recipientEmail, 'meera.rao@nkc.edu.in');
      assert.strictEqual(capturedEmails[0].temporaryPassword, tempPassword);
      assert.strictEqual(capturedEmails[0].instituteName, 'NKC Premier Academy');
      assert.strictEqual(capturedEmails[0].roleName, 'TEACHER');
      assert.deepStrictEqual(resOk.credentialEmail, {
        attempted: true,
        sent: true,
        recipient: 'meera.rao@nkc.edu.in',
      });
      assert.strictEqual(capturedAudits.length, 1);
      assert.strictEqual(capturedAudits[0].newData.credentialEmailSent, true);
      assert.ok(
        !JSON.stringify(capturedAudits[0]).includes(tempPassword),
        'AuditLog must NEVER contain plaintext password',
      );
      assert.ok(
        !JSON.stringify(resOk).includes(tempPassword),
        'User create API response must NEVER echo plaintext password',
      );

      // Email provider failure must NOT roll back user creation
      const failingEmailService: any = {
        sendStaffCredentialsEmail: async () => {
          throw new Error('Resend API temporarily unreachable');
        },
      };

      const serviceFail = new UsersService(mockPrisma, failingEmailService);
      const resFail = await serviceFail.create(
        {
          name: 'Arjun Verma',
          phone: '+919876500222',
          email: 'arjun.verma@nkc.edu.in',
          password: tempPassword,
          roleId: teacherRoleId,
          branchId: branchA,
        },
        superAdminActor,
      );

      assert.strictEqual(resFail.id, 'cccccccc-cccc-4ccc-cccc-cccccccccccc');
      assert.deepStrictEqual(resFail.credentialEmail, {
        attempted: true,
        sent: false,
        recipient: 'arjun.verma@nkc.edu.in',
        errorMessage: 'Resend API temporarily unreachable',
      });
      assert.strictEqual(capturedAudits.length, 2);
      assert.strictEqual(capturedAudits[1].newData.credentialEmailSent, false);
      assert.ok(
        !JSON.stringify(capturedAudits[1]).includes(tempPassword),
        'AuditLog must NEVER contain plaintext password on failed email',
      );

      // sendCredentialsEmail = false skips EmailService cleanly
      const serviceSkip = new UsersService(mockPrisma, mockEmailService);
      const resSkip = await serviceSkip.create(
        {
          name: 'Manual Share',
          phone: '+919876500333',
          email: 'manual@nkc.edu.in',
          password: tempPassword,
          roleId: teacherRoleId,
          branchId: branchA,
          sendCredentialsEmail: false,
        },
        superAdminActor,
      );
      assert.strictEqual(capturedEmails.length, 1);
      assert.deepStrictEqual(resSkip.credentialEmail, {
        attempted: false,
        sent: false,
        recipient: 'manual@nkc.edu.in',
      });
    } finally {
      globalThis.fetch = origFetch;
    }
  });
});
