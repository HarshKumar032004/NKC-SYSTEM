import { describe, it } from 'node:test';
import assert from 'node:assert';
import { UnauthorizedException } from '@nestjs/common';
import * as otplib from 'otplib';
import * as argon2 from 'argon2';
import { AuthService } from './auth.service';

describe('AuthService — last_login_at Lifecycle & MFA Correctness', () => {
  const userId = '11111111-1111-1111-1111-111111111111';
  const branchId = '22222222-2222-2222-2222-222222222222';

  const baseUser = {
    id: userId,
    email: 'admin@nkc.edu',
    branchId,
    isActive: true,
    role: { id: 'role-1', name: 'BRANCH_ADMIN', isSystem: false },
    mfaSecret: null,
    mfaPendingSecret: null,
    backupCodes: [],
  };

  const createAuthService = (prismaOverrides: any = {}, redisOverrides: any = {}) => {
    const mockPrisma = {
      user: {
        findUnique: async () => null,
        update: async () => null,
      },
      ...prismaOverrides,
    } as any;

    const mockJwt = {
      sign: (payload: any) => 'mock-jwt-token',
    } as any;

    const mockConfig = {
      get: (k: string) => (k === 'JWT_REFRESH_SECRET' ? 'test-secret' : null),
    } as any;

    const redisStore = new Map<string, string>();
    const mockRedis = {
      get: async (k: string) => redisStore.get(k) || null,
      set: async (k: string, v: string) => {
        redisStore.set(k, v);
        return 'OK';
      },
      del: async (k: string) => {
        redisStore.delete(k);
        return 1;
      },
      incr: async (k: string) => 1,
      expire: async () => 1,
      ...redisOverrides,
    } as any;

    const mockAlerts = {
      sendSecurityAlert: async () => {},
    } as any;

    const mockMailer = {
      sendMail: async () => {},
    } as any;

    return {
      service: new AuthService(mockPrisma, mockJwt, mockConfig, mockRedis, mockAlerts, mockMailer),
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

  it('does NOT update lastLoginAt on password login when MFA is configured (returns mfa_required)', async () => {
    let updateCalled = false;
    const { service } = createAuthService({
      user: {
        update: async () => {
          updateCalled = true;
        },
      },
    });

    const mfaUser = {
      ...baseUser,
      mfaSecret: 'JBSWY3DPEHPK3PXP', // Valid Base32 secret configured
    };

    const result = (await service.login(mfaUser)) as any;

    assert.strictEqual(result.mfa_required, true);
    assert.strictEqual(result.userId, userId);
    assert.strictEqual(updateCalled, false, 'prisma.user.update must NOT be called before MFA completion');
  });

  it('updates lastLoginAt upon successful MFA verification', async () => {
    const validSecret = otplib.generateSecret();
    const validTotp = otplib.generateSync({ secret: validSecret });

    let capturedUserUpdate: any;
    const { service } = createAuthService({
      user: {
        findUnique: async () => ({
          ...baseUser,
          mfaSecret: validSecret,
        }),
        update: async (args: any) => {
          capturedUserUpdate = args;
          return { ...baseUser, ...args.data };
        },
      },
    });

    const result = await service.verifyMfa(userId, validTotp);

    assert(capturedUserUpdate, 'prisma.user.update must be called upon successful MFA verification');
    assert.strictEqual(capturedUserUpdate.where.id, userId);
    assert(capturedUserUpdate.data.lastLoginAt instanceof Date);
    assert(result.accessToken);
  });

  it('does NOT update lastLoginAt upon failed MFA verification', async () => {
    const validSecret = otplib.generateSecret();
    let updateCalled = false;

    const { service } = createAuthService({
      user: {
        findUnique: async () => ({
          ...baseUser,
          mfaSecret: validSecret,
        }),
        update: async () => {
          updateCalled = true;
        },
      },
    });

    await assert.rejects(
      async () => service.verifyMfa(userId, '000000'), // Invalid TOTP code
      (err: any) => {
        assert(err instanceof UnauthorizedException);
        assert.strictEqual(err.message, 'Invalid MFA token');
        return true;
      },
    );

    assert.strictEqual(updateCalled, false, 'prisma.user.update must NOT be called on failed MFA');
  });

  it('does NOT update lastLoginAt during token refresh (refreshTokens)', async () => {
    let updateCalled = false;
    const oldJti = 'old-jti-uuid';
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

    // Populate Redis with existing token hash
    redisStore.set(`refresh_token:${userId}:${oldJti}`, hashedRt);

    const result = await service.refreshTokens(userId, rawRefreshToken, oldJti);

    assert(result.accessToken);
    assert.strictEqual(updateCalled, false, 'prisma.user.update must NOT be called on background token refresh');
  });
});
