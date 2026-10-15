import { ValidationPipe } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import helmet from '@fastify/helmet';
import fastifyCookie from '@fastify/cookie';

import { AppModule } from './app.module';
import type { EnvVars } from './config/env.schema';
import { TenantInterceptor } from './common/tenant/tenant.interceptor';
import { SanitizeUserInterceptor } from './common/interceptors/sanitize-user.interceptor';
import { AllExceptionsFilter } from './common/filters/all-exceptions.filter';

// Prisma returns BigInt for raw queries which breaks Fastify JSON serialization
(BigInt.prototype as any).toJSON = function () {
  return Number(this);
};

async function bootstrap(): Promise<void> {
  const configService = new ConfigService<EnvVars>();
  const trustProxyConfig = configService.get('TRUST_PROXY');
  
  let trustProxy: boolean | string | string[] = false;
  if (trustProxyConfig) {
    if (trustProxyConfig.toLowerCase() === 'true') {
      trustProxy = true;
    } else {
      trustProxy = trustProxyConfig.split(',').map((s: string) => s.trim());
    }
  }

  const app = await NestFactory.create<NestFastifyApplication>(
    AppModule,
    new FastifyAdapter({ logger: true, trustProxy }),
  );

  const config = app.get(ConfigService<EnvVars, true>);
  const prefix = config.get('API_PREFIX', { infer: true });
  const port = config.get('PORT', { infer: true });
  const corsOrigin = config.get('CORS_ORIGIN', { infer: true });

  app.setGlobalPrefix(prefix);
  app.useGlobalFilters(new AllExceptionsFilter());
  app.useGlobalInterceptors(
    new TenantInterceptor(),
    new SanitizeUserInterceptor()
  );

  // Register cookie plugin WITHOUT a secret — JWT tokens are cryptographically
  // self-validating (signed by JWT_REFRESH_SECRET), so double-signing is redundant
  // and breaks middleware token verification (signed cookies have an 's:' prefix).
  await app.register(fastifyCookie as any);

  await app.register(helmet as any, {
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        styleSrc: ["'self'", "'unsafe-inline'"],
      },
    },
    crossOriginOpenerPolicy: { policy: 'same-origin' },
    crossOriginEmbedderPolicy: { policy: 'require-corp' },
  });

  const origins = corsOrigin
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);

  app.enableCors({
    origin: origins,
    credentials: true,
    methods: ['GET', 'HEAD', 'PUT', 'PATCH', 'POST', 'DELETE', 'OPTIONS'],
    allowedHeaders: [
      'Content-Type',
      'Authorization',
      'Idempotency-Key',
      'x-branch-id',
      'x-request-id',
    ],
    exposedHeaders: ['x-request-id'],
  });

  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
      transformOptions: { enableImplicitConversion: true },
    }),
  );

  await app.listen(port, '0.0.0.0');
}

void bootstrap();
