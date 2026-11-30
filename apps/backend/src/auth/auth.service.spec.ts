import { describe, it } from 'node:test';
import assert from 'node:assert';
import { BadRequestException, UnauthorizedException } from '@nestjs/common';
import * as otplib from 'otplib';
import * as argon2 from 'argon2';
import { createHash } from 'crypto';
import { AuthService } from './auth.service';

describe('AuthService — Security Sprint S1, last_login_at Lifecycle & MFA Correctness', () => {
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
    backupCodes: [] as string[],
  };

  const createAuthService = (prismaOverrides: any = {}, redisOverrides: any = {}) => {
    const mockPrisma: any = {
      user: {
        findUnique: async () => null,
        update: async () => null,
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

  it('does NOT update lastLoginAt on password login when MFA is configured and returns mfaChallengeToken', async () => {
    let updateCalled = false;
    const { service, redisStore } = createAuthService({
      user: {
        update: async () => {
          updateCalled = true;
        },
      },
    });

    const mfaUser = {
      ...baseUser,
      mfaSecret: 'JBSWY3DPEHPK3PXP',
    };

    const result = (await service.login(mfaUser)) as any;

    assert.strictEqual(result.mfa_required, true);
    assert.strictEqual(result.userId, undefined, 'raw userId must NOT be exposed');
    assert.strictEqual(typeof result.mfaChallengeToken, 'string');
    assert.strictEqual(redisStore.get(`mfa_challenge:${result.mfaChallengeToken}`), userId);
    assert.strictEqual(updateCalled, false, 'prisma.user.update must NOT be called before MFA completion');
  });

  it('updates lastLoginAt and consumes challenge upon successful MFA verification', async () => {
    const validSecret = otplib.generateSecret();
    const validTotp = otplib.generateSync({ secret: validSecret });

    let capturedUserUpdate: any;
    const { service, redisStore } = createAuthService({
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

    const challengeToken = 'valid-challenge-token';
    redisStore.set(`mfa_challenge:${challengeToken}`, userId);

    const result = await service.verifyMfa(challengeToken, validTotp);

    assert(capturedUserUpdate, 'prisma.user.update must be called upon successful MFA verification');
    assert.strictEqual(capturedUserUpdate.where.id, userId);
    assert(capturedUserUpdate.data.lastLoginAt instanceof Date);
    assert(result.accessToken);
    assert.strictEqual(result.user.id, userId);
    assert.strictEqual(redisStore.get(`mfa_challenge:${challengeToken}`), undefined);
  });

  it('rejects replayed TOTP token within 90s window', async () => {
    const validSecret = otplib.generateSecret();
    const validTotp = otplib.generateSync({ secret: validSecret });

    const { service, redisStore } = createAuthService({
      user: {
        findUnique: async () => ({
          ...baseUser,
          mfaSecret: validSecret,
        }),
        update: async () => baseUser,
      },
    });

    redisStore.set('mfa_challenge:c1', userId);
    await service.verifyMfa('c1', validTotp);

    redisStore.set('mfa_challenge:c2', userId);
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
          ...baseUser,
          isActive: false,
          mfaSecret: validSecret,
        }),
      },
    });

    await assert.rejects(
      async () => service.verifyMfa('missing-challenge', validTotp),
      (err: any) => err instanceof UnauthorizedException,
    );

    redisStore.set('mfa_challenge:inactive-challenge', userId);
    await assert.rejects(
      async () => service.verifyMfa('inactive-challenge', validTotp),
      (err: any) => err instanceof UnauthorizedException,
    );
  });

  it('consumes backup code atomically via transaction and prevents reuse', async () => {
    const backupPlain = 'ABCD1234';
    const backupHash = await argon2.hash(backupPlain);
    let currentUserState = {
      ...baseUser,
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

    redisStore.set('mfa_challenge:b1', userId);
    const result = await service.verifyMfa('b1', backupPlain);
    assert(result.accessToken);
    assert.strictEqual(currentUserState.backupCodes.length, 0);

    redisStore.set('mfa_challenge:b2', userId);
    await assert.rejects(
      async () => service.verifyMfa('b2', backupPlain),
      (err: any) => err instanceof UnauthorizedException,
    );
  });

  it('activates mfaPendingSecret only via authenticated confirmMfaSetup', async () => {
    const pendingSecret = otplib.generateSecret();
    const validTotp = otplib.generateSync({ secret: pendingSecret });
    let currentUserState: any = {
      ...baseUser,
      mfaSecret: null,
      mfaPendingSecret: pendingSecret,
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

    const res = await service.confirmMfaSetup(userId, validTotp);
    assert.strictEqual(res.success, true);
    assert.strictEqual(currentUserState.mfaSecret, pendingSecret);
    assert.strictEqual(currentUserState.mfaPendingSecret, null);

    await assert.rejects(
      async () => service.confirmMfaSetup(userId, validTotp),
      (err: any) => err instanceof BadRequestException,
    );
  });

  it('does NOT update lastLoginAt upon failed MFA verification', async () => {
    const validSecret = otplib.generateSecret();
    let updateCalled = false;

    const { service, redisStore } = createAuthService({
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

    redisStore.set('mfa_challenge:bad-challenge', userId);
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

  it('stores SHA-256 hashed reset tokens and revokes all sessions on resetPassword', async () => {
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
    (service as any).mailerService = {
      sendMail: async (mail: any) => {
        sentLink = mail.text;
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
});
