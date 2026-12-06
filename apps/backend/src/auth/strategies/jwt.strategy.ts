import { ExtractJwt, Strategy } from 'passport-jwt';
import { PassportStrategy } from '@nestjs/passport';
import { Inject, Injectable, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Redis } from 'ioredis';
import { EnvVars } from '../../config/env.schema';
import { JwtPayload } from '../interfaces/jwt-payload.interface';
import { PrismaService } from '../../prisma/prisma.service';
import { REDIS_CLIENT } from '../../redis/redis.module';
import { tenantAls } from '../../common/tenant/tenant.context';

@Injectable()
export class JwtStrategy extends PassportStrategy(Strategy) {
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

  async validate(payload: JwtPayload): Promise<JwtPayload> {
    if (!payload?.sub) {
      throw new UnauthorizedException('Invalid token payload');
    }

    if (payload.jti) {
      const isRevoked = await this.redisClient.get(`revoked_access:${payload.jti}`);
      if (isRevoked) {
        throw new UnauthorizedException('Access token has been revoked');
      }
    }

    const invalidBeforeRaw = await this.redisClient.get(`token_invalid_before:${payload.sub}`);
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
      if (user.role.name !== 'SUPER_ADMIN' && !branch?.isActive) {
        throw new UnauthorizedException('User branch is deactivated');
      }
    }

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
