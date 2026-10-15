import { Controller, Get, HttpStatus, Inject, Res } from '@nestjs/common';
import type { FastifyReply } from 'fastify';
import type { HealthCheckResponse, ReadinessCheckResponse } from '@nkc/shared-types';
import { PrismaService } from '../prisma/prisma.service';
import { REDIS_CLIENT } from '../redis/redis.module';
import type { Redis } from 'ioredis';

@Controller(['health', 'api/v1/health'])
export class HealthController {
  private readonly startedAt = Date.now();

  constructor(
    private readonly prisma: PrismaService,
    @Inject(REDIS_CLIENT) private readonly redis: Redis,
  ) {}

  @Get()
  check(): HealthCheckResponse {
    return {
      status: 'ok',
      timestamp: new Date().toISOString(),
      service: 'nkc-backend',
      version: '0.0.1',
      uptimeSeconds: Math.floor((Date.now() - this.startedAt) / 1000),
    };
  }

  @Get('live')
  live(): HealthCheckResponse {
    return {
      status: 'ok',
      timestamp: new Date().toISOString(),
      service: 'nkc-backend',
      version: '0.0.1',
      uptimeSeconds: Math.floor((Date.now() - this.startedAt) / 1000),
    };
  }

  @Get('ready')
  async ready(
    @Res({ passthrough: true }) reply: FastifyReply,
  ): Promise<ReadinessCheckResponse> {
    let hasFailure = false;
    const checks: ReadinessCheckResponse['checks'] = {
      database: { status: 'down' },
      redis: { status: 'down' },
    };

    // 1. PostgreSQL check
    const dbStart = Date.now();
    try {
      await this.checkWithTimeout(
        this.prisma.$queryRaw`SELECT 1`,
        2000,
        'PostgreSQL',
      );
      checks.database = {
        status: 'up',
        latencyMs: Date.now() - dbStart,
      };
    } catch (err: any) {
      hasFailure = true;
      checks.database = {
        status: 'down',
        error: err?.message || 'Database unreachable',
      };
    }

    // 2. Redis check
    const redisStart = Date.now();
    try {
      const pong = await this.checkWithTimeout(
        this.redis.ping(),
        2000,
        'Redis',
      );
      if (pong !== 'PONG') {
        throw new Error(`Unexpected Redis ping response: ${pong}`);
      }
      checks.redis = {
        status: 'up',
        latencyMs: Date.now() - redisStart,
      };
    } catch (err: any) {
      hasFailure = true;
      checks.redis = {
        status: 'down',
        error: err?.message || 'Redis unreachable',
      };
    }

    if (hasFailure) {
      reply.status(HttpStatus.SERVICE_UNAVAILABLE);
    }

    return {
      status: hasFailure ? 'error' : 'ok',
      timestamp: new Date().toISOString(),
      service: 'nkc-backend',
      checks,
    };
  }

  /**
   * Executes a promise with a strict timeout limit.
   * Note: In Node.js, a timeout abandons waiting for the result; it does not cancel
   * the underlying asynchronous operation or socket in PostgreSQL/Redis.
   * Attaches a no-op catch handler to prevent unhandled promise rejections if the
   * underlying operation rejects after the timeout window has expired.
   */
  private async checkWithTimeout<T>(
    promise: Promise<T>,
    timeoutMs: number,
    name: string,
  ): Promise<T> {
    let timer: NodeJS.Timeout;
    promise.catch(() => {});

    const timeoutPromise = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        reject(new Error(`${name} health probe timed out after ${timeoutMs}ms`));
      }, timeoutMs);
    });

    return Promise.race([
      promise.then(
        (res) => {
          clearTimeout(timer);
          return res;
        },
        (err) => {
          clearTimeout(timer);
          throw err;
        },
      ),
      timeoutPromise,
    ]);
  }
}
