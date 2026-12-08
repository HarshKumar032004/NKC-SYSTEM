import { describe, it } from 'node:test';
import assert from 'node:assert';
import {
  BadRequestException,
  ForbiddenException,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import * as otplib from 'otplib';
import * as argon2 from 'argon2';
import { createHash } from 'crypto';
import { AuthService } from './auth.service';
import { AuthController } from './auth.controller';

describe('AuthService — Security Sprint S1, SuperAdmin-Only 2FA & MFA Correctness', () => {
  const userId = '11111111-1111-1111-1111-111111111111';
  const superAdminId = '99999999-9999-9999-9999-999999999999';
  const branchId = '22222222-2222-2222-2222-222222222222';

  const baseUser = {
    id: userId,
    email: 'admin@nkc.edu',
    branchId,
    isActive: true,
    role: { id: 'role-1', name: 'BRANCH_ADMIN', isSystem: false },
    mfaSecret: null,
    mfaPendingSecret: null,
    backupCodes: [] as string[],
  };

  const teacherUser = {
    id: '33333333-3333-3333-3333-333333333333',
    email: 'teacher@nkc.edu',
    branchId,
    isActive: true,
    role: { id: 'role-2', name: 'FACULTY', isSystem: true },
    mfaSecret: null,
    mfaPendingSecret: null,
    backupCodes: [] as string[],
  };

  const superAdminUser = {
    id: superAdminId,
    email: 'superadmin@nkc.edu',
    branchId,
    isActive: true,
    role: { id: 'role-sa', name: 'SUPER_ADMIN', isSystem: true },
    mfaEnabled: false,
    mfaSecret: null as string | null,
    mfaPendingSecret: null as string | null,
    backupCodes: [] as string[],
  };

  const createAuthService = (prismaOverrides: any = {}, redisOverrides: any = {}) => {
    const mockPrisma: any = {
      user: {
        findUnique: async () => null,
        update: async () => null,
      },
      auditLog: {
        create: async () => ({ id: 'audit-1' }),
      },
      $queryRaw: async () => [],
      $transaction: async (cb: any) => cb(mockPrisma),
      ...prismaOverrides,
    };

    const mockJwt = {
      sign: (_payload: any) => 'mock-jwt-token',
      verify: (_token: string) => ({ sub: userId, jti: 'mock-jti', iat: Math.floor(Date.now() / 1000) }),
    } as any;

    const mockConfig = {
      get: (k: string) => (k === 'JWT_REFRESH_SECRET' ? 'test-secret' : null),
    } as any;

    const redisStore = new Map<string, string>();
    const mockRedis = {
      get: async (k: string) => redisStore.get(k) || null,
      set: async (k: string, v: string, ...args: any[]) => {
        if (args.includes('NX') && redisStore.has(k)) {
          return null;
        }
        redisStore.set(k, v);
        return 'OK';
      },
      setex: async (k: string, _ttl: number, v: string) => {
        redisStore.set(k, v);
        return 'OK';
      },
      del: async (...keys: string[]) => {
        let count = 0;
        for (const k of keys) {
          if (redisStore.delete(k)) count++;
        }
        return count;
      },
      incr: async (k: string) => {
        const next = Number(redisStore.get(k) || '0') + 1;
        redisStore.set(k, String(next));
        return next;
      },
      expire: async () => 1,
      scan: async (_cursor: string, _matchKw: string, pattern: string) => {
        const prefix = pattern.replace(/\*$/, '');
        const matches = Array.from(redisStore.keys()).filter((k) => k.startsWith(prefix));
        return ['0', matches];
      },
      ...redisOverrides,
    } as any;

    const mockAlerts = {
      sendSecurityAlert: async () => {},
    } as any;

    const mockEmailService = {
      sendEmail: async () => ({ id: 'mock-email-id', simulated: true }),
    } as any;

    return {
      service: new AuthService(mockPrisma, mockJwt, mockConfig, mockRedis, mockAlerts, mockEmailService),
      redisStore,
    };
  };

  it('updates lastLoginAt upon successful password login when MFA is not required', async () => {
    let capturedUserUpdate: any;
    const { service } = createAuthService({
      user: {
        update: async (args: any) => {
          capturedUserUpdate = args;
          return { ...baseUser, ...args.data };
        },
      },
    });

    const result = (await service.login(baseUser)) as any;

    assert(capturedUserUpdate, 'prisma.user.update must be called on full password login');
    assert.strictEqual(capturedUserUpdate.where.id, userId);
    assert(capturedUserUpdate.data.lastLoginAt instanceof Date);
    assert(result.accessToken);
    assert.strictEqual(result.user.id, userId);
  });

  it('bypasses MFA on login for non-SUPER_ADMIN roles (BRANCH_ADMIN, FACULTY, STAFF) even if mfaSecret is set', async () => {
    const updatedIds: string[] = [];
    const { service, redisStore } = createAuthService({
      user: {
        update: async (args: any) => {
          updatedIds.push(args.where.id);
          return { id: args.where.id, ...args.data };
        },
      },
    });

    const branchAdminWithMfa = { ...baseUser, mfaSecret: 'JBSWY3DPEHPK3PXP', mfaEnabled: true };
    const teacherWithMfa = { ...teacherUser, mfaSecret: 'JBSWY3DPEHPK3PXP', mfaEnabled: true };
    const staffWithMfa = {
      id: '44444444-4444-4444-4444-444444444444',
      email: 'staff@nkc.edu',
      branchId,
      isActive: true,
      role: { id: 'role-staff', name: 'STAFF', isSystem: true },
      mfaSecret: 'JBSWY3DPEHPK3PXP',
      mfaEnabled: true,
    };

    for (const nonSaUser of [branchAdminWithMfa, teacherWithMfa, staffWithMfa]) {
      const result = (await service.login(nonSaUser)) as any;
      assert.strictEqual(result.mfa_required, undefined, `Role ${nonSaUser.role.name} must bypass MFA challenge`);
      assert.strictEqual(result.mfaChallengeToken, undefined);
      assert(result.accessToken, `Role ${nonSaUser.role.name} must immediately receive accessToken`);
      assert(result.refreshToken, `Role ${nonSaUser.role.name} must immediately receive refreshToken`);
      assert.strictEqual(result.user.role, nonSaUser.role.name);
      assert(updatedIds.includes(nonSaUser.id), 'lastLoginAt must be updated on direct login');
    }

    assert.strictEqual(redisStore.size, 3, 'Only refresh_token keys should be stored, no mfa_challenge keys');
  });

  it('triggers MFA challenge (and does NOT update lastLoginAt) on password login for SUPER_ADMIN with MFA enabled', async () => {
    let updateCalled = false;
    const { service, redisStore } = createAuthService({
      user: {
        update: async () => {
          updateCalled = true;
        },
      },
    });

    const mfaSuperAdmin = {
      ...superAdminUser,
      mfaEnabled: true,
      mfaSecret: 'JBSWY3DPEHPK3PXP',
    };

    const result = (await service.login(mfaSuperAdmin)) as any;

    assert.strictEqual(result.mfa_required, true);
    assert.strictEqual(result.userId, undefined, 'raw userId must NOT be exposed');
    assert.strictEqual(typeof result.mfaChallengeToken, 'string');
    assert.strictEqual(redisStore.get(`mfa_challenge:${result.mfaChallengeToken}`), superAdminId);
    assert.strictEqual(updateCalled, false, 'prisma.user.update must NOT be called before MFA completion');
  });

  it('updates lastLoginAt and consumes challenge upon successful SUPER_ADMIN MFA verification', async () => {
    const validSecret = otplib.generateSecret();
    const validTotp = otplib.generateSync({ secret: validSecret });

    let capturedUserUpdate: any;
    const { service, redisStore } = createAuthService({
      user: {
        findUnique: async () => ({
          ...superAdminUser,
          mfaEnabled: true,
          mfaSecret: validSecret,
        }),
        update: async (args: any) => {
          capturedUserUpdate = args;
          return { ...superAdminUser, ...args.data };
        },
      },
    });

    const challengeToken = 'valid-challenge-token';
    redisStore.set(`mfa_challenge:${challengeToken}`, superAdminId);

    const result = await service.verifyMfa(challengeToken, validTotp);

    assert(capturedUserUpdate, 'prisma.user.update must be called upon successful MFA verification');
    assert.strictEqual(capturedUserUpdate.where.id, superAdminId);
    assert(capturedUserUpdate.data.lastLoginAt instanceof Date);
    assert(result.accessToken);
    assert.strictEqual(result.user.id, superAdminId);
    assert.strictEqual(result.user.role, 'SUPER_ADMIN');
    assert.strictEqual(redisStore.get(`mfa_challenge:${challengeToken}`), undefined);
  });

  it('rejects non-SUPER_ADMIN users with 403 Forbidden on setupMfa, confirmMfaSetup, verifyMfa, and controller endpoints', async () => {
    const { service, redisStore } = createAuthService({
      user: {
        findUnique: async ({ where }: any) =>
          where.id === teacherUser.id
            ? { ...teacherUser, mfaSecret: 'JBSWY3DPEHPK3PXP', mfaPendingSecret: 'JBSWY3DPEHPK3PXP' }
            : { ...baseUser, mfaSecret: 'JBSWY3DPEHPK3PXP', mfaPendingSecret: 'JBSWY3DPEHPK3PXP' },
      },
    });

    for (const targetId of [userId, teacherUser.id]) {
      await assert.rejects(
        async () => service.setupMfa(targetId),
        (err: any) =>
          err instanceof ForbiddenException &&
          err.message === 'Two-factor authentication is only available for Super Admin accounts.',
      );

      await assert.rejects(
        async () => service.confirmMfaSetup(targetId, '123456'),
        (err: any) =>
          err instanceof ForbiddenException &&
          err.message === 'Two-factor authentication is only available for Super Admin accounts.',
      );

      redisStore.set(`mfa_challenge:non-sa-${targetId}`, targetId);
      await assert.rejects(
        async () => service.verifyMfa(`non-sa-${targetId}`, '123456'),
        (err: any) =>
          err instanceof ForbiddenException &&
          err.message === 'Two-factor authentication is only available for Super Admin accounts.',
      );
      assert.strictEqual(redisStore.get(`mfa_challenge:non-sa-${targetId}`), undefined);
    }

    const controller = new AuthController(service);
    await assert.rejects(
      async () =>
        controller.setupMfa({
          sub: userId,
          email: baseUser.email,
          role: 'BRANCH_ADMIN',
          branchId,
        }),
      (err: any) =>
        err instanceof ForbiddenException &&
        err.message === 'Two-factor authentication is only available for Super Admin accounts.',
    );

    await assert.rejects(
      async () =>
        controller.confirmMfaSetup(
          {
            sub: teacherUser.id,
            email: teacherUser.email,
            role: 'TEACHER',
            branchId,
          },
          { token: '123456' },
        ),
      (err: any) =>
        err instanceof ForbiddenException &&
        err.message === 'Two-factor authentication is only available for Super Admin accounts.',
    );
  });

  it('rejects replayed TOTP token within 90s window for SUPER_ADMIN', async () => {
    const validSecret = otplib.generateSecret();
    const validTotp = otplib.generateSync({ secret: validSecret });

    const { service, redisStore } = createAuthService({
      user: {
        findUnique: async () => ({
          ...superAdminUser,
          mfaEnabled: true,
          mfaSecret: validSecret,
        }),
        update: async () => superAdminUser,
      },
    });

    redisStore.set('mfa_challenge:c1', superAdminId);
    await service.verifyMfa('c1', validTotp);

    redisStore.set('mfa_challenge:c2', superAdminId);
    await assert.rejects(
      async () => service.verifyMfa('c2', validTotp),
      (err: any) => err instanceof UnauthorizedException,
    );
  });

  it('rejects inactive user during MFA verification and invalidates missing challenge', async () => {
    const validSecret = otplib.generateSecret();
    const validTotp = otplib.generateSync({ secret: validSecret });

    const { service, redisStore } = createAuthService({
      user: {
        findUnique: async () => ({
          ...superAdminUser,
          isActive: false,
          mfaSecret: validSecret,
        }),
      },
    });

    await assert.rejects(
      async () => service.verifyMfa('missing-challenge', validTotp),
      (err: any) => err instanceof UnauthorizedException,
    );

    redisStore.set('mfa_challenge:inactive-challenge', superAdminId);
    await assert.rejects(
      async () => service.verifyMfa('inactive-challenge', validTotp),
      (err: any) => err instanceof UnauthorizedException,
    );
  });

  it('consumes backup code atomically via transaction and prevents reuse for SUPER_ADMIN', async () => {
    const backupPlain = 'ABCD1234';
    const backupHash = await argon2.hash(backupPlain);
    let currentUserState = {
      ...superAdminUser,
      mfaEnabled: true,
      mfaSecret: otplib.generateSecret(),
      backupCodes: [backupHash],
    };

    const { service, redisStore } = createAuthService({
      user: {
        findUnique: async () => currentUserState,
        update: async (args: any) => {
          currentUserState = { ...currentUserState, ...args.data };
          return currentUserState;
        },
      },
    });

    redisStore.set('mfa_challenge:b1', superAdminId);
    const result = await service.verifyMfa('b1', backupPlain);
    assert(result.accessToken);
    assert.strictEqual(currentUserState.backupCodes.length, 0);

    redisStore.set('mfa_challenge:b2', superAdminId);
    await assert.rejects(
      async () => service.verifyMfa('b2', backupPlain),
      (err: any) => err instanceof UnauthorizedException,
    );
  });

  it('activates mfaPendingSecret, mfaEnabled=true, and generates 10 backupCodes only via confirmMfaSetup', async () => {
    const pendingSecret = otplib.generateSecret();
    const validTotp = otplib.generateSync({ secret: pendingSecret });
    let currentUserState: any = {
      ...superAdminUser,
      mfaEnabled: false,
      mfaSecret: null,
      mfaPendingSecret: pendingSecret,
      backupCodes: [],
    };

    const { service } = createAuthService({
      user: {
        findUnique: async () => currentUserState,
        update: async (args: any) => {
          currentUserState = { ...currentUserState, ...args.data };
          return currentUserState;
        },
      },
    });

    const res = await service.confirmMfaSetup(superAdminId, validTotp);
    assert.strictEqual(res.success, true);
    assert.strictEqual(res.backupCodes.length, 10);
    assert.strictEqual(currentUserState.mfaEnabled, true);
    assert.strictEqual(currentUserState.mfaSecret, pendingSecret);
    assert.strictEqual(currentUserState.mfaPendingSecret, null);
    assert.strictEqual(currentUserState.backupCodes.length, 10);

    await assert.rejects(
      async () => service.confirmMfaSetup(superAdminId, validTotp),
      (err: any) => err instanceof BadRequestException,
    );
  });

  it('does NOT update lastLoginAt upon failed MFA verification', async () => {
    const validSecret = otplib.generateSecret();
    let updateCalled = false;

    const { service, redisStore } = createAuthService({
      user: {
        findUnique: async () => ({
          ...superAdminUser,
          mfaEnabled: true,
          mfaSecret: validSecret,
        }),
        update: async () => {
          updateCalled = true;
        },
      },
    });

    redisStore.set('mfa_challenge:bad-challenge', superAdminId);
    await assert.rejects(
      async () => service.verifyMfa('bad-challenge', '000000'),
      (err: any) => {
        assert(err instanceof UnauthorizedException);
        assert.strictEqual(err.message, 'Invalid MFA token');
        return true;
      },
    );

    assert.strictEqual(updateCalled, false, 'prisma.user.update must NOT be called on failed MFA');
  });

  it('does NOT update lastLoginAt during token refresh and revokes all sessions on reuse detection', async () => {
    let updateCalled = false;
    const oldJti = 'old-jti-uuid';
    const otherJti = 'other-session-jti';
    const rawRefreshToken = 'sample-refresh-token';
    const hashedRt = await argon2.hash(rawRefreshToken);

    const { service, redisStore } = createAuthService({
      user: {
        findUnique: async () => baseUser,
        update: async () => {
          updateCalled = true;
        },
      },
    });

    redisStore.set(`refresh_token:${userId}:${oldJti}`, hashedRt);
    redisStore.set(`refresh_token:${userId}:${otherJti}`, hashedRt);

    const result = await service.refreshTokens(userId, rawRefreshToken, oldJti);

    assert(result.accessToken);
    assert.strictEqual(updateCalled, false, 'prisma.user.update must NOT be called on background token refresh');

    // Replay oldJti -> must revoke all remaining refresh tokens and set token_invalid_before
    await assert.rejects(
      async () => service.refreshTokens(userId, rawRefreshToken, oldJti),
      (err: any) => err instanceof UnauthorizedException,
    );
    assert.strictEqual(redisStore.get(`refresh_token:${userId}:${otherJti}`), undefined);
    assert(redisStore.get(`token_invalid_before:${userId}`));
  });

  it('enforces IP-independent per-account lockout in validateUser', async () => {
    const wrongHash = await argon2.hash('CorrectPassword@123!');
    const { service } = createAuthService({
      user: {
        findUnique: async () => ({
          ...baseUser,
          passwordHash: wrongHash,
        }),
      },
    });

    for (let i = 0; i < 5; i++) {
      await assert.rejects(
        async () => service.validateUser(baseUser.email, 'WrongPass!', `10.0.0.${i + 1}`),
        (err: any) => err instanceof UnauthorizedException && err.message === 'Invalid credentials',
      );
    }

    // 6th attempt from a brand-new IP must be locked by login_attempts_acct:<email>
    await assert.rejects(
      async () => service.validateUser(baseUser.email, 'CorrectPassword@123!', '192.168.99.99'),
      (err: any) =>
        err instanceof UnauthorizedException &&
        err.message.includes('Account temporarily locked'),
    );
  });

  it('stores SHA-256 hashed reset tokens, dispatches via EmailService, and revokes all sessions on resetPassword', async () => {
    let sentLink = '';
    const { service, redisStore } = createAuthService(
      {
        user: {
          findUnique: async () => baseUser,
          update: async () => baseUser,
        },
      },
      {},
    );
    (service as any).emailService = {
      sendEmail: async (mail: any) => {
        sentLink = mail.text;
        return { id: 're_test_reset', simulated: false };
      },
    };

    await service.forgotPassword(baseUser.email);
    await new Promise((r) => setTimeout(r, 10));

    const match = /token=([a-f0-9-]+)/.exec(sentLink);
    assert(match, 'reset link should contain token');
    const rawToken = match![1];
    const tokenHash = createHash('sha256').update(rawToken).digest('hex');

    assert.strictEqual(redisStore.get(`reset_token:${rawToken}`), undefined);
    assert.strictEqual(redisStore.get(`reset_token:${tokenHash}`), userId);

    redisStore.set(`refresh_token:${userId}:sess-1`, 'hash');
    await service.resetPassword(rawToken, 'UltraSecureNewPass@2026!');

    assert.strictEqual(redisStore.get(`reset_token:${tokenHash}`), undefined);
    assert.strictEqual(redisStore.get(`refresh_token:${userId}:sess-1`), undefined);
    assert(redisStore.get(`token_invalid_before:${userId}`));
  });

  it('bypasses MFA on SUPER_ADMIN login when mfaEnabled=false even if mfaSecret exists', async () => {
    const { service, redisStore } = createAuthService({
      user: {
        update: async () => superAdminUser,
      },
    });

    const result = (await service.login({
      ...superAdminUser,
      mfaEnabled: false,
      mfaSecret: 'JBSWY3DPEHPK3PXP',
    })) as any;

    assert.strictEqual(result.mfa_required, undefined);
    assert(result.accessToken);
    assert.strictEqual(redisStore.size, 1, 'Only refresh token should be saved when MFA disabled');
  });

  it('setupMfa generates canonical RFC 6238 URI + QR code without enabling MFA or overwriting active secret/backupCodes', async () => {
    let updatePayload: any = null;
    const activeSecret = 'ACTIVEBASE32SECRET';
    const existingBackup = ['hashed-code-1'];

    const { service } = createAuthService({
      user: {
        findUnique: async () => ({
          ...superAdminUser,
          mfaEnabled: true,
          mfaSecret: activeSecret,
          backupCodes: existingBackup,
        }),
        update: async (args: any) => {
          updatePayload = args.data;
          return { ...superAdminUser, ...args.data };
        },
      },
    });

    const res = await service.setupMfa(superAdminId);

    assert(res.qrCodeDataUrl.startsWith('data:image/png;base64,'), 'Must return PNG QR data URL');
    assert.strictEqual(typeof res.manualEntryKey, 'string');
    assert(res.manualEntryKey.length >= 16);
    assert(
      res.otpauthUrl.startsWith(`otpauth://totp/NKC%20IMS:superadmin%40nkc.edu?secret=${res.manualEntryKey}`),
    );
    assert(res.otpauthUrl.includes('issuer=NKC%20IMS'));
    assert(res.otpauthUrl.includes('algorithm=SHA1'));
    assert(res.otpauthUrl.includes('digits=6'));
    assert(res.otpauthUrl.includes('period=30'));

    assert.deepStrictEqual(
      updatePayload,
      { mfaPendingSecret: res.manualEntryKey },
      'setupMfa must ONLY write mfaPendingSecret and must NEVER overwrite mfaEnabled, mfaSecret, or backupCodes',
    );
  });

  it('supports +-30s clock-skew tolerance on TOTP verification', async () => {
    const validSecret = otplib.generateSecret();
    const pastEpoch = Math.floor(Date.now() / 1000) - 30;
    const skewedToken = otplib.generateSync({ secret: validSecret, epoch: pastEpoch });

    const { service, redisStore } = createAuthService({
      user: {
        findUnique: async () => ({
          ...superAdminUser,
          mfaEnabled: true,
          mfaSecret: validSecret,
        }),
        update: async () => superAdminUser,
      },
    });

    redisStore.set('mfa_challenge:skew-1', superAdminId);
    const result = await service.verifyMfa('skew-1', skewedToken);
    assert(result.accessToken, 'Token from -1 step (-30s) must verify within +-30s clock tolerance');
  });

  it('enforces SUPER_ADMIN-only access on getMfaStatus & disableMfa and atomically clears MFA + audits disable', async () => {
    const passwordPlain = 'SuperAdmin@2026!';
    const passwordHash = await argon2.hash(passwordPlain);
    const activeSecret = otplib.generateSecret();
    const validTotp = otplib.generateSync({ secret: activeSecret });

    let currentState: any = {
      ...superAdminUser,
      passwordHash,
      mfaEnabled: true,
      mfaSecret: activeSecret,
      mfaPendingSecret: 'PENDING',
      backupCodes: ['hash1', 'hash2'],
    };
    const audits: any[] = [];

    const { service } = createAuthService({
      user: {
        findUnique: async ({ where }: any) =>
          where.id === userId ? { ...baseUser, passwordHash } : currentState,
        update: async (args: any) => {
          currentState = { ...currentState, ...args.data };
          return currentState;
        },
      },
      auditLog: {
        create: async ({ data }: any) => {
          audits.push(data);
          return { id: 'audit-mfa-disable' };
        },
      },
    });

    // Non-SuperAdmin rejected with 403
    await assert.rejects(
      async () => service.getMfaStatus(userId),
      (err: any) => err instanceof ForbiddenException,
    );
    await assert.rejects(
      async () => service.disableMfa(userId, passwordPlain, validTotp),
      (err: any) => err instanceof ForbiddenException,
    );

    const statusBefore = await service.getMfaStatus(superAdminId);
    assert.deepStrictEqual(statusBefore, { mfaEnabled: true, backupCodesRemaining: 2 });

    // Wrong password rejected
    await assert.rejects(
      async () => service.disableMfa(superAdminId, 'WrongPass@123!', validTotp),
      (err: any) => err instanceof UnauthorizedException,
    );

    // Wrong code rejected
    await assert.rejects(
      async () => service.disableMfa(superAdminId, passwordPlain, '000000'),
      (err: any) => err instanceof UnauthorizedException,
    );

    // Valid password + valid TOTP disables MFA cleanly
    const disabled = await service.disableMfa(superAdminId, passwordPlain, validTotp, {
      ip: '127.0.0.1',
      userAgent: 'TestAgent',
    });
    assert.strictEqual(disabled.success, true);
    assert.strictEqual(currentState.mfaEnabled, false);
    assert.strictEqual(currentState.mfaSecret, null);
    assert.strictEqual(currentState.mfaPendingSecret, null);
    assert.deepStrictEqual(currentState.backupCodes, []);
    assert.strictEqual(audits.length, 1);
    assert.ok(audits[0].newData.includes('MFA_DISABLED'));

    const statusAfter = await service.getMfaStatus(superAdminId);
    assert.deepStrictEqual(statusAfter, { mfaEnabled: false, backupCodesRemaining: 0 });
  });

  it('rejects STUDENT role login/refresh with ForbiddenException and issues HTTP session cookies without maxAge/expires', async () => {
    const studentHash = await argon2.hash('StudentPass@2026!');
    const studentUser = {
      id: '77777777-7777-4777-a777-777777777777',
      email: 'student@nkc.edu.in',
      passwordHash: studentHash,
      branchId,
      isActive: true,
      role: { id: 'role-student', name: 'STUDENT', isSystem: true },
    };

    const { service } = createAuthService({
      user: {
        findUnique: async () => studentUser,
      },
    });

    await assert.rejects(
      async () => service.validateUser(studentUser.email, 'StudentPass@2026!', '127.0.0.1'),
      (err: any) =>
        err instanceof ForbiddenException &&
        err.message.includes('Student portal access is not supported here'),
    );

    await assert.rejects(
      async () => service.login(studentUser),
      (err: any) =>
        err instanceof ForbiddenException &&
        err.message.includes('Student portal access is not supported here'),
    );

    const { service: loginService } = createAuthService({
      user: {
        update: async () => baseUser,
      },
    });
    const controller = new AuthController(loginService);
    const cookieCalls: Array<{ name: string; value: string; options: Record<string, any> }> = [];
    const mockReply: any = {
      setCookie: (name: string, value: string, options: Record<string, any>) => {
        cookieCalls.push({ name, value, options });
      },
    };
    const mockReq: any = { ip: '127.0.0.1', headers: { 'user-agent': 'TestBrowser' } };
    (loginService as any).validateUser = async () => ({
      ...baseUser,
      name: 'Campus Admin',
      designation: 'Branch Admin',
    });

    const loginRes = await controller.login(
      { email: baseUser.email, password: 'BranchAdmin@2026!' },
      mockReq,
      mockReply,
    );

    assert.ok('user' in loginRes, 'Expected login response to contain user payload');
    assert.strictEqual(loginRes.user.name, 'Campus Admin');
    assert.strictEqual(cookieCalls.length, 2);
    for (const c of cookieCalls) {
      assert.strictEqual(c.options.httpOnly, true);
      assert.strictEqual(c.options.sameSite, 'lax');
      assert.strictEqual(c.options.path, '/');
      assert.strictEqual('maxAge' in c.options, false, `${c.name} session cookie must omit maxAge`);
      assert.strictEqual('expires' in c.options, false, `${c.name} session cookie must omit expires`);
    }
  });

  it('forgotPassword resolves CORS_ORIGIN fallback when FRONTEND_URL is missing in production, excludes STUDENT, preserves anti-enumeration, and throws 503 on email error', async () => {
    const prevNodeEnv = process.env.NODE_ENV;
    const prevFrontend = process.env.FRONTEND_URL;
    const prevCors = process.env.CORS_ORIGIN;
    try {
      process.env.NODE_ENV = 'production';
      delete process.env.FRONTEND_URL;
      process.env.CORS_ORIGIN = 'https://portal.nkcims.com,http://localhost:3000';

      let sentHtml = '';
      const { service, redisStore } = createAuthService(
        {
          user: {
            findUnique: async () => null,
            findFirst: async ({ where }: any) => {
              if (where?.email?.equals?.toLowerCase() === 'admin@nkc.edu') return baseUser;
              if (where?.email?.equals?.toLowerCase() === 'student@nkc.edu') {
                return { ...baseUser, id: 'stu-user', email: 'student@nkc.edu', role: { name: 'STUDENT' } };
              }
              return null;
            },
            update: async () => baseUser,
          },
        },
        {},
      );
      (service as any).configService = { get: () => undefined };
      let emailCalls = 0;
      (service as any).emailService = {
        sendEmail: async (mail: any) => {
          emailCalls++;
          sentHtml = mail.html;
          return { id: 're_prod_fallback', simulated: false };
        },
      };

      // 1. Unknown email -> generic 200, no email sent
      const unknownRes = await service.forgotPassword('nobody@nkc.edu');
      assert.strictEqual(unknownRes.success, true);
      assert.strictEqual(emailCalls, 0);

      // 2. STUDENT role -> generic 200, no token/email sent
      const studentRes = await service.forgotPassword('Student@nkc.edu');
      assert.strictEqual(studentRes.success, true);
      assert.strictEqual(emailCalls, 0);

      // 3. Valid mixed-case staff email -> falls back cleanly to https CORS_ORIGIN
      const okRes = await service.forgotPassword('  Admin@nkc.edu ');
      assert.strictEqual(okRes.success, true);
      assert.strictEqual(emailCalls, 1);
      assert.ok(sentHtml.includes('https://portal.nkcims.com/reset-password?token='));

      // 4. Provider failure -> rolls back reset token and throws 503 ServiceUnavailableException
      (service as any).emailService = {
        sendEmail: async () => {
          throw new Error('Email delivery failed: Domain not verified');
        },
      };
      await assert.rejects(
        () => service.forgotPassword('admin@nkc.edu'),
        (err: any) =>
          err instanceof ServiceUnavailableException &&
          err.message.includes('Password reset email could not be sent right now'),
      );
      const resetKeysLeft = Array.from(redisStore.keys()).filter((k) => k.startsWith('reset_token:'));
      assert.strictEqual(resetKeysLeft.length, 1, 'Previous successful token remains; failed token cleaned up cleanly');
    } finally {
      process.env.NODE_ENV = prevNodeEnv;
      if (prevFrontend === undefined) delete process.env.FRONTEND_URL;
      else process.env.FRONTEND_URL = prevFrontend;
      if (prevCors === undefined) delete process.env.CORS_ORIGIN;
      else process.env.CORS_ORIGIN = prevCors;
    }
  });
});
