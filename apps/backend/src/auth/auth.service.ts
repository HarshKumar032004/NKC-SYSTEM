import {
  Injectable,
  UnauthorizedException,
  ForbiddenException,
  Inject,
  BadRequestException,
  ServiceUnavailableException,
  Logger,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { ConfigService } from '@nestjs/config';
import * as argon2 from 'argon2';
import { Redis } from 'ioredis';
import * as otplib from 'otplib';
import * as qrcode from 'qrcode';
import { randomUUID, randomBytes, createHash } from 'crypto';

import { PrismaService } from '../prisma/prisma.service';
import { AuditAction } from '@prisma/client';
import { checkPwnedPassword } from '../utils/pwned-password.util';
import { EnvVars } from '../config/env.schema';
import { JwtPayload } from './interfaces/jwt-payload.interface';
import { REDIS_CLIENT } from '../redis/redis.module';
import { AlertsService } from '../modules/alerts/alerts.service';
import { EmailService } from '../modules/email/email.service';
import { tenantAls } from '../common/tenant/tenant.context';
import { invalidateAuthUserCache } from '../common/cache/hot-lookup-cache';

const SUPER_ADMIN_ONLY_MFA_MESSAGE =
  'Two-factor authentication is only available for Super Admin accounts.';

const STUDENT_PORTAL_UNSUPPORTED_MESSAGE =
  'Student portal access is not supported here. Please contact your branch administrator.';

const TOTP_ISSUER = 'NKC IMS';
const TOTP_ALGORITHM = 'sha1' as const;
const TOTP_DIGITS = 6 as const;
const TOTP_PERIOD = 30 as const;
const TOTP_EPOCH_TOLERANCE = 30 as const;

@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);

  constructor(
    private prisma: PrismaService,
    private jwtService: JwtService,
    private configService: ConfigService<EnvVars>,
    @Inject(REDIS_CLIENT) private redisClient: Redis,
    private readonly alertsService: AlertsService,
    private readonly emailService: EmailService,
  ) {}

  private isSuperAdmin(user: { role?: { name?: string } | string | null } | null | undefined): boolean {
    if (!user) return false;
    const roleName = typeof user.role === 'string' ? user.role : user.role?.name;
    return roleName === 'SUPER_ADMIN';
  }

  private verifyTotpCode(secret: string, normalizedToken: string): boolean {
    if (!/^\d{6}$/.test(normalizedToken)) {
      return false;
    }
    try {
      const verifyResult: any = otplib.verifySync({
        token: normalizedToken,
        secret,
        algorithm: TOTP_ALGORITHM,
        digits: TOTP_DIGITS,
        period: TOTP_PERIOD,
        epochTolerance: TOTP_EPOCH_TOLERANCE,
      });
      return typeof verifyResult === 'boolean' ? verifyResult : verifyResult?.valid === true;
    } catch {
      return false;
    }
  }

  // 15 mins lockout
  private LOCKOUT_DURATION = 15 * 60;
  private MAX_FAILED_ATTEMPTS = 5;

  private hashToken(token: string): string {
    return createHash('sha256').update(token).digest('hex');
  }

  private async checkAndConsumeTotpReplay(userId: string, token: string): Promise<void> {
    const replayKey = `mfa_used_totp:${userId}:${token}`;
    const acquired = await this.redisClient.set(replayKey, '1', 'EX', 90, 'NX');
    if (!acquired) {
      throw new UnauthorizedException('MFA token has already been used. Please wait for the next code.');
    }
  }

  async revokeAllUserSessions(userId: string): Promise<void> {
    if (typeof this.redisClient.scan === 'function') {
      let cursor = '0';
      do {
        const [nextCursor, keys] = await this.redisClient.scan(
          cursor,
          'MATCH',
          `refresh_token:${userId}:*`,
          'COUNT',
          100,
        );
        cursor = nextCursor;
        if (keys.length > 0) {
          await this.redisClient.del(...keys);
        }
      } while (cursor !== '0');
    }

    const invalidBeforeSec = String(Math.floor(Date.now() / 1000));
    await this.redisClient.set(`token_invalid_before:${userId}`, invalidBeforeSec, 'EX', 604800);
    invalidateAuthUserCache(userId);
  }

  verifyRefreshTokenPayload(refreshToken: string): JwtPayload {
    try {
      const payload = this.jwtService.verify<JwtPayload>(refreshToken, {
        secret: this.configService.get<string>('JWT_REFRESH_SECRET'),
      });
      if (!payload?.sub || !payload?.jti) {
        throw new UnauthorizedException('Invalid refresh token structure');
      }
      return payload;
    } catch {
      throw new UnauthorizedException('Invalid refresh token');
    }
  }

  async validateUser(email: string, pass: string, ip: string): Promise<any> {
    const ipAttemptKey = `login_attempts:${email}:${ip}`;
    const acctAttemptKey = `login_attempts_acct:${email}`;

    const [ipAttempts, acctAttempts] = await Promise.all([
      this.redisClient.get(ipAttemptKey),
      this.redisClient.get(acctAttemptKey),
    ]);

    if (
      (ipAttempts && parseInt(ipAttempts, 10) >= this.MAX_FAILED_ATTEMPTS) ||
      (acctAttempts && parseInt(acctAttempts, 10) >= this.MAX_FAILED_ATTEMPTS)
    ) {
      throw new UnauthorizedException('Account temporarily locked due to too many failed attempts. Try again later.');
    }

    const user = await this.prisma.user.findUnique({
      where: { email },
      include: { role: true },
    });

    // Pre-computed argon2 hash for "dummy_password" to normalize timing
    // $argon2id$v=19$m=65536,t=3,p=4$qQfUjNlM2f3xP4h4X+p3/Q$y5v5h4U8q8z3R6t2z6y5v5h4U8q8z3R6t2z6y5v5h4U
    const DUMMY_HASH = '$argon2id$v=19$m=65536,t=3,p=4$vJ7W0F9mHqWwN9N7qH6z/A$p3lWJgWwT9N2V8u7O3X2F8K7W6L5R5D3W5N9L6F8Z8';

    if (!user || !user.isActive) {
      await Promise.all([
        this.incrementFailedAttempts(ipAttemptKey),
        this.incrementFailedAttempts(acctAttemptKey),
      ]);
      // Perform dummy verify to prevent timing attacks
      try { await argon2.verify(DUMMY_HASH, pass); } catch {}
      throw new UnauthorizedException('Invalid credentials');
    }

    const isPasswordValid = await argon2.verify(user.passwordHash, pass);
    if (!isPasswordValid) {
      await Promise.all([
        this.incrementFailedAttempts(ipAttemptKey),
        this.incrementFailedAttempts(acctAttemptKey),
      ]);
      throw new UnauthorizedException('Invalid credentials');
    }

    // On success, reset attempts
    await Promise.all([
      this.redisClient.del(ipAttemptKey),
      this.redisClient.del(acctAttemptKey),
    ]);

    if (user.role?.name === 'STUDENT') {
      throw new ForbiddenException(STUDENT_PORTAL_UNSUPPORTED_MESSAGE);
    }

    return user;
  }

  private async incrementFailedAttempts(key: string) {
    const count = await this.redisClient.incr(key);
    if (count === 1) {
      await this.redisClient.expire(key, this.LOCKOUT_DURATION);
    }
  }

  async login(user: any, ip?: string, userAgent?: string) {
    if (user?.role?.name === 'STUDENT' || user?.role === 'STUDENT') {
      throw new ForbiddenException(STUDENT_PORTAL_UNSUPPORTED_MESSAGE);
    }

    if (ip && userAgent) {
      const currentDevice = `${ip}|${userAgent}`;
      const lastDevice = await this.redisClient.get(`device:${user.id}`);

      if (lastDevice && lastDevice !== currentDevice) {
        this.logger.warn(`[Security Alert Email Queued] Unrecognized device detected for user ${user.id} (${user.email}). IP: ${ip} | User-Agent: ${userAgent}`);
        // Run asynchronously so it doesn't block the login request if SMTP is slow/failing
        this.alertsService.sendSecurityAlert(
          'Unrecognized Device Login',
          `A new login was detected for your account from an unrecognized device or location.`,
          { ip, userAgent, email: user.email }
        ).catch(e => this.logger.error('Failed to send background alert', e));
      }

      await this.redisClient.set(`device:${user.id}`, currentDevice);
    }

    if (user.role?.name === 'SUPER_ADMIN') {
      this.alertsService.sendSecurityAlert(
        'SUPER_ADMIN Login Detected',
        `A SuperAdmin account (${user.email}) just logged into the system.`,
        { ip, userAgent, timestamp: new Date().toISOString() }
      ).catch(e => this.logger.error('Failed to send background alert', e));
    }

    const hasMfaConfigured = user.mfaEnabled === true && Boolean(user.mfaSecret);
    if (this.isSuperAdmin(user) && hasMfaConfigured) {
      const mfaChallengeToken = randomBytes(32).toString('hex');
      await this.redisClient.set(`mfa_challenge:${mfaChallengeToken}`, user.id, 'EX', 300);
      return { mfa_required: true, mfaChallengeToken };
    }

    await this.prisma.user.update({
      where: { id: user.id },
      data: { lastLoginAt: new Date() },
    });

    return this.generateTokens(user);
  }

  async getMfaStatus(userId: string) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      include: { role: true },
    });
    if (!user || !user.isActive) {
      throw new UnauthorizedException('Access Denied');
    }
    if (!this.isSuperAdmin(user)) {
      throw new ForbiddenException(SUPER_ADMIN_ONLY_MFA_MESSAGE);
    }

    return {
      mfaEnabled: Boolean(user.mfaEnabled && user.mfaSecret),
      backupCodesRemaining: Array.isArray(user.backupCodes) ? user.backupCodes.length : 0,
    };
  }

  async setupMfa(userId: string) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      include: { role: true },
    });
    if (!user || !user.isActive) throw new UnauthorizedException();
    if (!this.isSuperAdmin(user)) {
      throw new ForbiddenException(SUPER_ADMIN_ONLY_MFA_MESSAGE);
    }

    const secret = otplib.generateSecret();
    const encodedIssuer = encodeURIComponent(TOTP_ISSUER);
    const encodedAccount = encodeURIComponent(user.email);
    const otpauthUrl = `otpauth://totp/${encodedIssuer}:${encodedAccount}?secret=${secret}&issuer=${encodedIssuer}&algorithm=SHA1&digits=${TOTP_DIGITS}&period=${TOTP_PERIOD}`;

    const qrCodeDataUrl = await qrcode.toDataURL(otpauthUrl, {
      errorCorrectionLevel: 'M',
      margin: 2,
      width: 256,
      color: {
        dark: '#000000',
        light: '#ffffff',
      },
    });

    // Store ONLY mfaPendingSecret; never overwrite mfaEnabled, mfaSecret, or backupCodes until confirmed
    await this.prisma.user.update({
      where: { id: userId },
      data: {
        mfaPendingSecret: secret,
      },
    });

    return { qrCodeDataUrl, manualEntryKey: secret, otpauthUrl };
  }

  private async checkMfaRateLimit(userId: string): Promise<void> {
    const rateLimitKey = `mfa_attempts:${userId}`;
    const attempts = await this.redisClient.incr(rateLimitKey);
    if (attempts === 1) {
      await this.redisClient.expire(rateLimitKey, 900); // 15 minutes TTL
    }
    if (attempts > 5) {
      this.logger.warn(`[Security Alert Email Queued] Excessive MFA verification attempts for user ${userId}.`);
      await this.alertsService.sendSecurityAlert(
        'Excessive MFA Failures',
        `Multiple failed MFA attempts were detected for this account. Your account may be targeted.`,
        { userId, timestamp: new Date().toISOString() }
      );
      throw new UnauthorizedException('Too many MFA attempts. Please try again later.');
    }
  }

  async confirmMfaSetup(userId: string, token: string) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      include: { role: true },
    });

    if (!user || !user.isActive) {
      throw new UnauthorizedException('Access Denied');
    }

    if (!this.isSuperAdmin(user)) {
      throw new ForbiddenException(SUPER_ADMIN_ONLY_MFA_MESSAGE);
    }

    await this.checkMfaRateLimit(userId);

    if (!user.mfaPendingSecret) {
      throw new BadRequestException('No pending MFA setup found');
    }

    const normalizedToken = token.trim();
    const isValid = this.verifyTotpCode(user.mfaPendingSecret, normalizedToken);
    if (!isValid) {
      throw new UnauthorizedException('Invalid MFA token');
    }

    await this.checkAndConsumeTotpReplay(user.id, normalizedToken);

    const plainBackupCodes = Array.from({ length: 10 }, () =>
      randomBytes(4).toString('hex').toUpperCase(),
    );
    const hashedBackupCodes = await Promise.all(
      plainBackupCodes.map((code) => argon2.hash(code)),
    );

    await this.prisma.user.update({
      where: { id: userId },
      data: {
        mfaEnabled: true,
        mfaSecret: user.mfaPendingSecret,
        mfaPendingSecret: null,
        backupCodes: hashedBackupCodes,
      },
    });

    await this.redisClient.del(`mfa_attempts:${userId}`);
    return { success: true, backupCodes: plainBackupCodes };
  }

  async verifyMfa(mfaChallengeToken: string, token: string) {
    const userId = await this.redisClient.get(`mfa_challenge:${mfaChallengeToken}`);
    if (!userId) {
      throw new UnauthorizedException('Invalid or expired MFA challenge');
    }

    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      include: { role: true }
    });

    if (!user || !user.isActive) {
      throw new UnauthorizedException('Access Denied');
    }

    if (!this.isSuperAdmin(user)) {
      await this.redisClient.del(`mfa_challenge:${mfaChallengeToken}`);
      throw new ForbiddenException(SUPER_ADMIN_ONLY_MFA_MESSAGE);
    }

    // Check per-user rate limit (max 5 attempts per 15 minutes)
    await this.checkMfaRateLimit(userId);

    if (!user.mfaEnabled || !user.mfaSecret) {
      await this.redisClient.del(`mfa_challenge:${mfaChallengeToken}`);
      throw new BadRequestException('MFA not set up for this user');
    }

    const normalizedToken = token.trim();
    const upperBackupCandidate = normalizedToken.toUpperCase();
    const isBackupCandidate = normalizedToken.length === 8 && Array.isArray(user.backupCodes) && user.backupCodes.length > 0;

    if (isBackupCandidate) {
      await this.prisma.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT id FROM users WHERE id = ${userId}::uuid FOR UPDATE`;

        const lockedUser = await tx.user.findUnique({
          where: { id: userId },
          include: { role: true },
        });

        if (!lockedUser || !lockedUser.isActive) {
          throw new UnauthorizedException('Access Denied');
        }

        if (!this.isSuperAdmin(lockedUser)) {
          throw new ForbiddenException(SUPER_ADMIN_ONLY_MFA_MESSAGE);
        }

        let matchedHashIndex = -1;
        if (lockedUser.backupCodes && lockedUser.backupCodes.length > 0) {
          for (let i = 0; i < lockedUser.backupCodes.length; i++) {
            if (
              (await argon2.verify(lockedUser.backupCodes[i], normalizedToken)) ||
              (upperBackupCandidate !== normalizedToken &&
                (await argon2.verify(lockedUser.backupCodes[i], upperBackupCandidate)))
            ) {
              matchedHashIndex = i;
              break;
            }
          }
        }

        if (matchedHashIndex === -1) {
          throw new UnauthorizedException('Invalid MFA token');
        }

        await tx.user.update({
          where: { id: userId },
          data: {
            lastLoginAt: new Date(),
            backupCodes: lockedUser.backupCodes.filter((_, i) => i !== matchedHashIndex),
          },
        });
      });
    } else {
      const isValid = this.verifyTotpCode(user.mfaSecret, normalizedToken);
      if (!isValid) {
        throw new UnauthorizedException('Invalid MFA token');
      }

      await this.checkAndConsumeTotpReplay(user.id, normalizedToken);

      await this.prisma.user.update({
        where: { id: userId },
        data: { lastLoginAt: new Date() },
      });
    }

    // Clear MFA attempts and consume challenge on success
    await Promise.all([
      this.redisClient.del(`mfa_attempts:${userId}`),
      this.redisClient.del(`mfa_challenge:${mfaChallengeToken}`),
    ]);

    return this.generateTokens(user);
  }

  async disableMfa(
    userId: string,
    password: string,
    token: string,
    auditContext?: { ip?: string; userAgent?: string },
  ) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      include: { role: true },
    });

    if (!user || !user.isActive) {
      throw new UnauthorizedException('Access Denied');
    }

    if (!this.isSuperAdmin(user)) {
      throw new ForbiddenException(SUPER_ADMIN_ONLY_MFA_MESSAGE);
    }

    if (!user.mfaEnabled || !user.mfaSecret) {
      throw new BadRequestException('Two-factor authentication is not currently enabled.');
    }

    const passwordValid =
      Boolean(user.passwordHash) && (await argon2.verify(user.passwordHash, password));
    if (!passwordValid) {
      throw new UnauthorizedException('Invalid password');
    }

    await this.checkMfaRateLimit(userId);

    const normalizedToken = token.trim();
    const upperBackupCandidate = normalizedToken.toUpperCase();
    let verified = false;

    if (this.verifyTotpCode(user.mfaSecret, normalizedToken)) {
      await this.checkAndConsumeTotpReplay(user.id, normalizedToken);
      verified = true;
    } else if (
      normalizedToken.length === 8 &&
      Array.isArray(user.backupCodes) &&
      user.backupCodes.length > 0
    ) {
      for (const hash of user.backupCodes) {
        if (
          (await argon2.verify(hash, normalizedToken)) ||
          (upperBackupCandidate !== normalizedToken &&
            (await argon2.verify(hash, upperBackupCandidate)))
        ) {
          verified = true;
          break;
        }
      }
    }

    if (!verified) {
      throw new UnauthorizedException('Invalid authenticator or backup code');
    }

    await this.prisma.$transaction(async (tx) => {
      await tx.user.update({
        where: { id: userId },
        data: {
          mfaEnabled: false,
          mfaSecret: null,
          mfaPendingSecret: null,
          backupCodes: [],
        },
      });

      if ((tx as any).auditLog && typeof (tx as any).auditLog.create === 'function') {
        await (tx as any).auditLog.create({
          data: {
            userId,
            module: 'AUTH',
            action: AuditAction.SECURITY,
            entity: 'User',
            entityId: userId,
            summary: 'Disabled SuperAdmin authenticator 2FA',
            newData: JSON.stringify({ event: 'MFA_DISABLED' }),
            ipAddress: auditContext?.ip || null,
            userAgent: auditContext?.userAgent || null,
          },
        });
      }
    });

    await this.redisClient.del(`mfa_attempts:${userId}`);
    invalidateAuthUserCache(userId);
    return { success: true };
  }

  private async resolveBranchName(branchId?: string | null): Promise<string | null> {
    if (!branchId || !(this.prisma as any)?.branch?.findUnique) {
      return null;
    }
    try {
      const branch = await tenantAls.run(
        { branchId, bypassRls: false },
        async () =>
          await this.prisma.branch.findUnique({
            where: { id: branchId },
            select: { name: true },
          }),
      );
      return branch?.name ?? null;
    } catch {
      return null;
    }
  }

  async generateTokens(user: any) {
    const accessJti = randomUUID();
    const refreshJti = randomUUID();
    const branchName = await this.resolveBranchName(user.branchId);

    const basePayload = {
      sub: user.id,
      email: user.email,
      name: user.name ?? null,
      phone: user.phone ?? null,
      designation: user.designation ?? null,
      role: user.role.name,
      branchId: user.branchId,
      branchName,
      isSystemRole: user.role.isSystem,
    };

    const accessPayload: JwtPayload = {
      ...basePayload,
      jti: accessJti,
    };

    const accessToken = this.jwtService.sign(accessPayload);

    // Embed the JTI in the refresh token payload
    const rtPayload: JwtPayload = {
      ...basePayload,
      jti: refreshJti,
    };
    const refreshToken = this.jwtService.sign(rtPayload, {
      secret: this.configService.get<string>('JWT_REFRESH_SECRET'),
      expiresIn: '7d',
    });

    // Hash the refresh token before storing it in Redis
    const rtHash = await argon2.hash(refreshToken);

    // Store in Redis with 7 days TTL (in seconds: 7 * 24 * 60 * 60 = 604800)
    // Key format: refresh_token:${userId}:${jti}
    const redisKey = `refresh_token:${user.id}:${refreshJti}`;
    await this.redisClient.set(redisKey, rtHash, 'EX', 604800);

    return {
      accessToken,
      refreshToken,
      user: {
        id: user.id,
        email: user.email,
        name: user.name ?? null,
        phone: user.phone ?? null,
        designation: user.designation ?? null,
        role: user.role?.name || user.role,
        branchId: user.branchId,
        branchName,
      },
    };
  }

  async refreshTokens(userId: string, refreshToken: string, oldJti: string, tokenIat?: number) {
    const invalidBeforeRaw = await this.redisClient.get(`token_invalid_before:${userId}`);
    if (invalidBeforeRaw) {
      const invalidBeforeSec = Number(invalidBeforeRaw);
      if (
        !Number.isFinite(invalidBeforeSec) ||
        (typeof tokenIat === 'number' && tokenIat <= invalidBeforeSec)
      ) {
        throw new UnauthorizedException('Access Denied: Session invalidated');
      }
    }

    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      include: { role: true },
    });

    if (!user || !user.isActive) {
      throw new UnauthorizedException('Access Denied');
    }

    if (user.role?.name === 'STUDENT') {
      await this.revokeAllUserSessions(userId);
      throw new ForbiddenException(STUDENT_PORTAL_UNSUPPORTED_MESSAGE);
    }

    const redisKey = `refresh_token:${userId}:${oldJti}`;
    const rtHash = await this.redisClient.get(redisKey);

    if (!rtHash) {
      // Token rotation reuse detection: invalidate all active sessions for this user
      await this.revokeAllUserSessions(userId);
      throw new UnauthorizedException('Access Denied: Token previously used or invalid');
    }

    const rtMatches = await argon2.verify(rtHash, refreshToken);
    if (!rtMatches) {
      throw new UnauthorizedException('Access Denied: Invalid token signature');
    }

    // Delete the old refresh token from Redis (Token Rotation)
    await this.redisClient.del(redisKey);

    // Generate new tokens
    return this.generateTokens(user);
  }

  async logout(userId: string, refreshJti?: string, accessJti?: string) {
    invalidateAuthUserCache(userId);
    const ops: Promise<any>[] = [];
    if (refreshJti) {
      ops.push(this.redisClient.del(`refresh_token:${userId}:${refreshJti}`));
    }
    if (accessJti) {
      ops.push(this.redisClient.set(`revoked_access:${accessJti}`, '1', 'EX', 900));
    }
    if (ops.length > 0) {
      await Promise.all(ops);
    }
    return { success: true };
  }

  // --- Password Recovery --- //

  private resolveFrontendBaseUrl(): string {
    const nodeEnv =
      this.configService.get<string>('NODE_ENV') || process.env.NODE_ENV;
    const configuredFrontendUrl = (
      this.configService.get<string>('FRONTEND_URL') ||
      process.env.FRONTEND_URL ||
      ''
    ).trim();

    if (configuredFrontendUrl) {
      return configuredFrontendUrl.replace(/\/+$/, '');
    }

    // Fall back safely to the first explicit HTTP(S) origin from CORS_ORIGIN
    const configuredCors = (
      this.configService.get<string>('CORS_ORIGIN') ||
      process.env.CORS_ORIGIN ||
      ''
    )
      .split(',')
      .map((origin) => origin.trim())
      .filter((origin) => /^https?:\/\/[^*]+$/i.test(origin));

    const corsOrigin =
      (nodeEnv === 'production'
        ? configuredCors.find((origin) => /^https:\/\//i.test(origin)) ?? configuredCors[0]
        : configuredCors[0]) || '';

    if (corsOrigin) {
      this.logger.warn(
        `FRONTEND_URL is unset; falling back to CORS_ORIGIN (${corsOrigin}) for password reset links.`,
      );
      return corsOrigin.replace(/\/+$/, '');
    }

    if (nodeEnv === 'production') {
      this.logger.error(
        'Cannot build password reset link: neither FRONTEND_URL nor a valid CORS_ORIGIN is configured in production.',
      );
      throw new ServiceUnavailableException(
        'Password reset email could not be sent right now. Please contact your administrator.',
      );
    }

    return 'http://localhost:3000';
  }

  private async runWithBypassRls<T>(fn: () => Promise<T>): Promise<T> {
    const requestId = tenantAls.getStore()?.requestId;
    return tenantAls.run({ bypassRls: true, requestId }, async () => await fn());
  }

  async forgotPassword(email: string) {
    const trimmedEmail = email.trim();
    const normalizedEmail = trimmedEmail.toLowerCase();
    const genericResponse = {
      success: true,
      message: 'If an account exists, a reset link has been sent.',
    };

    const user = await this.runWithBypassRls(async () => {
      let found = await this.prisma.user.findUnique({
        where: { email: trimmedEmail },
        include: { role: true },
      });
      if (!found && trimmedEmail !== normalizedEmail) {
        found = await this.prisma.user.findUnique({
          where: { email: normalizedEmail },
          include: { role: true },
        });
      }
      if (!found && typeof (this.prisma.user as any).findFirst === 'function') {
        found = await this.prisma.user.findFirst({
          where: { email: { equals: trimmedEmail, mode: 'insensitive' } },
          include: { role: true },
        });
      }
      return found;
    });

    // Always return generic success to prevent email enumeration and exclude STUDENT role
    if (!user || !user.isActive || user.role?.name === 'STUDENT') {
      return genericResponse;
    }

    const normalizedBaseUrl = this.resolveFrontendBaseUrl();
    const resetToken = randomUUID() + randomUUID();
    const resetTokenHash = this.hashToken(resetToken);
    const expiresAt = new Date(Date.now() + 900 * 1000);

    // Store SHA-256 hash in Redis (15 mins = 900 seconds) and DB fallback under bypass RLS
    await Promise.all([
      this.redisClient.setex(`reset_token:${resetTokenHash}`, 900, user.id),
      this.runWithBypassRls(() =>
        this.prisma.user.update({
          where: { id: user.id },
          data: {
            resetTokenHash,
            resetTokenExpires: expiresAt,
          },
        }),
      ),
    ]);

    const resetLink = `${normalizedBaseUrl}/reset-password?token=${resetToken}`;
    const fromEmail = (
      this.configService.get<string>('MAIL_FROM') ||
      process.env.MAIL_FROM ||
      'noreply@nkcims.com'
    ).trim();

    try {
      await this.emailService.sendEmail({
        to: user.email || trimmedEmail,
        from: fromEmail,
        subject: 'NKC IMS - Password Reset Request',
        text: `You requested a password reset. Click here: ${resetLink}`,
        html: `
        <h2>Password Reset Request</h2>
        <p>You requested a password reset for your NKC IMS account.</p>
        <p>Please click the link below to reset your password. This link will expire in 15 minutes.</p>
        <a href="${resetLink}">Reset Password</a>
        <p>If you did not request this, please ignore this email.</p>
      `,
      });
    } catch (err: any) {
      this.logger.error(
        `Failed to dispatch password reset email for user ${user.id} (${user.email || trimmedEmail}): ${err?.message || err}`,
        err?.stack,
      );
      await Promise.allSettled([
        this.redisClient.del(`reset_token:${resetTokenHash}`),
        this.runWithBypassRls(() =>
          this.prisma.user.update({
            where: { id: user.id },
            data: { resetTokenHash: null, resetTokenExpires: null },
          }),
        ),
      ]);
      throw new ServiceUnavailableException(
        'Password reset email could not be sent right now. Please contact your administrator.',
      );
    }

    return genericResponse;
  }

  async resetPassword(token: string, newPassword: string) {
    const cleanToken = token.trim();
    const resetTokenHash = this.hashToken(cleanToken);
    const redisUserId = await this.redisClient.get(`reset_token:${resetTokenHash}`);

    const matchedUser = await this.runWithBypassRls(async () => {
      if (redisUserId) {
        return this.prisma.user.findUnique({
          where: { id: redisUserId },
          include: { role: true },
        });
      }
      if (typeof (this.prisma.user as any).findFirst === 'function') {
        return this.prisma.user.findFirst({
          where: {
            resetTokenHash,
            resetTokenExpires: { gt: new Date() },
            isActive: true,
          },
          include: { role: true },
        });
      }
      return null;
    });

    if (!matchedUser || !matchedUser.isActive || matchedUser.role?.name === 'STUDENT') {
      throw new BadRequestException('Invalid or expired reset token');
    }

    const isPwned = await checkPwnedPassword(newPassword);
    if (isPwned) {
      throw new BadRequestException('This password has been exposed in a data breach. Please choose a different, secure password.');
    }

    const passwordHash = await argon2.hash(newPassword);

    await this.runWithBypassRls(async () => {
      await this.prisma.$transaction(async (tx) => {
        await tx.user.update({
          where: { id: matchedUser.id },
          data: {
            passwordHash,
            resetTokenHash: null,
            resetTokenExpires: null,
          },
        });
        await tx.auditLog.create({
          data: {
            userId: matchedUser.id,
            branchId: matchedUser.branchId ?? null,
            module: 'AUTH',
            action: AuditAction.UPDATE,
            entity: 'User',
            entityId: matchedUser.id,
            summary: 'Password updated via password recovery reset token',
          },
        });
      });
    });

    // Invalidate the reset token and revoke all existing sessions
    await this.redisClient.del(`reset_token:${resetTokenHash}`);
    await this.revokeAllUserSessions(matchedUser.id);

    return { success: true, message: 'Password has been successfully reset.' };
  }

  // --- Password Change --- //

  async changePassword(userId: string, currentPassword: string, newPassword: string) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      include: { role: true },
    });
    if (!user || !user.isActive) {
      throw new UnauthorizedException('Access Denied');
    }

    if (user.role?.name === 'STUDENT') {
      await this.revokeAllUserSessions(userId);
      throw new ForbiddenException(STUDENT_PORTAL_UNSUPPORTED_MESSAGE);
    }

    const isPasswordValid = await argon2.verify(user.passwordHash, currentPassword);
    if (!isPasswordValid) {
      throw new BadRequestException('Incorrect current password.');
    }

    const isPwned = await checkPwnedPassword(newPassword);
    if (isPwned) {
      throw new BadRequestException('This new password has been exposed in a data breach. Please choose a different, secure password.');
    }

    const passwordHash = await argon2.hash(newPassword);

    await this.prisma.user.update({
      where: { id: userId },
      data: { passwordHash },
    });

    await this.revokeAllUserSessions(userId);

    return { success: true, message: 'Password changed successfully.' };
  }
}
