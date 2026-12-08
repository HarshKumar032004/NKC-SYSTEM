import { ExtractJwt, Strategy } from 'passport-jwt';
import { PassportStrategy } from '@nestjs/passport';
import { Inject, Injectable, Logger, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Redis } from 'ioredis';
import { EnvVars } from '../../config/env.schema';
import { JwtPayload } from '../interfaces/jwt-payload.interface';
import { PrismaService } from '../../prisma/prisma.service';
import { REDIS_CLIENT } from '../../redis/redis.module';
import { tenantAls } from '../../common/tenant/tenant.context';
import {
  getCachedAuthUser,
  runWithTimeout,
  setCachedAuthUser,
} from '../../common/cache/hot-lookup-cache';

const REDIS_AUTH_CHECK_TIMEOUT_MS = 1200;

@Injectable()
export class JwtStrategy extends PassportStrategy(Strategy) {
  private readonly logger = new Logger(JwtStrategy.name);

  constructor(
    private readonly configService: ConfigService<EnvVars>,
    private readonly prisma: PrismaService,
    @Inject(REDIS_CLIENT) private readonly redisClient: Redis,
  ) {
    super({
      jwtFromRequest: ExtractJwt.fromExtractors([
        (request: any) => {
          if (request?.cookies?.['accessToken']) {
            return request.cookies['accessToken'];
          }
          const authHeader = request?.headers?.authorization;
          if (typeof authHeader === 'string') {
            const match = /^Bearer\s+(.+)$/i.exec(authHeader.trim());
            if (match && match[1]) {
              return match[1].trim();
            }
          }
          return null;
        },
      ]),
      ignoreExpiration: false,
      secretOrKey: configService.get<string>('JWT_ACCESS_SECRET'),
    });
  }

  private async readTokenRevocationState(
    sub: string,
    jti?: string,
  ): Promise<{ isRevoked: boolean; invalidBeforeRaw: string | null }> {
    const invalidBeforeKey = `token_invalid_before:${sub}`;
    const revokedKey = jti ? `revoked_access:${jti}` : null;

    const readOp = (async () => {
      if (revokedKey && typeof (this.redisClient as any).mget === 'function') {
        const [revokedVal, invalidBeforeVal] = await this.redisClient.mget(
          revokedKey,
          invalidBeforeKey,
        );
        return {
          isRevoked: Boolean(revokedVal),
          invalidBeforeRaw: invalidBeforeVal ?? null,
        };
      }

      const [revokedVal, invalidBeforeVal] = await Promise.all([
        revokedKey ? this.redisClient.get(revokedKey) : Promise.resolve(null),
        this.redisClient.get(invalidBeforeKey),
      ]);
      return {
        isRevoked: Boolean(revokedVal),
        invalidBeforeRaw: invalidBeforeVal ?? null,
      };
    })();

    const result = await runWithTimeout(
      readOp,
      REDIS_AUTH_CHECK_TIMEOUT_MS,
      'JwtStrategy Redis token revocation check',
      this.logger,
    );

    if (result.timedOut || result.failed || !result.value) {
      return { isRevoked: false, invalidBeforeRaw: null };
    }
    return result.value;
  }

  async validate(payload: JwtPayload): Promise<JwtPayload> {
    if (!payload?.sub) {
      throw new UnauthorizedException('Invalid token payload');
    }

    const { isRevoked, invalidBeforeRaw } = await this.readTokenRevocationState(
      payload.sub,
      payload.jti,
    );

    if (isRevoked) {
      throw new UnauthorizedException('Access token has been revoked');
    }

    if (invalidBeforeRaw) {
      const invalidBeforeSec = Number(invalidBeforeRaw);
      if (
        !Number.isFinite(invalidBeforeSec) ||
        typeof payload.iat !== 'number' ||
        payload.iat <= invalidBeforeSec
      ) {
        throw new UnauthorizedException('Session has been invalidated');
      }
    }

    const cached = getCachedAuthUser(this.prisma, payload.sub);
    if (cached) {
      if (!cached.isActive) {
        throw new UnauthorizedException('User is not active or deleted');
      }
      if (cached.role !== 'SUPER_ADMIN' && cached.branchId && !cached.branchIsActive) {
        throw new UnauthorizedException('User branch is deactivated');
      }
      return {
        id: cached.id,
        sub: cached.id,
        email: cached.email,
        name: cached.name,
        phone: cached.phone,
        designation: cached.designation,
        role: cached.role,
        branchId: cached.branchId,
        branchName: cached.branchName,
        isSystemRole: cached.isSystemRole,
        jti: payload.jti,
      };
    }

    const user = await this.prisma.user.findUnique({
      where: { id: payload.sub },
      include: {
        role: true,
      },
    });

    if (!user || !user.isActive) {
      throw new UnauthorizedException('User is not active or deleted');
    }

    let branchName: string | null = null;
    let branchIsActive = true;
    if (user.branchId && (this.prisma as any).branch?.findUnique) {
      const branch = await tenantAls.run(
        { branchId: user.branchId, bypassRls: false },
        async () =>
          await this.prisma.branch.findUnique({
            where: { id: user.branchId },
            select: { name: true, isActive: true },
          }),
      );
      branchName = branch?.name ?? null;
      branchIsActive = Boolean(branch?.isActive);
      if (user.role.name !== 'SUPER_ADMIN' && !branch?.isActive) {
        throw new UnauthorizedException('User branch is deactivated');
      }
    }

    setCachedAuthUser(this.prisma, user.id, {
      id: user.id,
      email: user.email,
      name: user.name ?? null,
      phone: user.phone ?? null,
      designation: user.designation ?? null,
      role: user.role.name,
      branchId: user.branchId,
      branchName,
      isSystemRole: user.role.isSystem,
      isActive: user.isActive,
      branchIsActive,
    });

    return {
      id: user.id,
      sub: user.id,
      email: user.email,
      name: user.name ?? null,
      phone: user.phone ?? null,
      designation: user.designation ?? null,
      role: user.role.name,
      branchId: user.branchId,
      branchName,
      isSystemRole: user.role.isSystem,
      jti: payload.jti,
    };
  }
}
