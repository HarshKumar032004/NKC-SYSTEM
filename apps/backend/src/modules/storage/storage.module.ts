import { Global, Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { S3Client, type S3ClientConfig } from '@aws-sdk/client-s3';
import type { EnvVars } from '../../config/env.schema';

export const STORAGE_CLIENT = 'STORAGE_CLIENT';

export function resolveR2StorageConfig(
  configService: Pick<ConfigService<EnvVars, true>, 'get'>,
): S3ClientConfig {
  const r2Endpoint = configService.get('R2_ENDPOINT', { infer: true })?.trim() || undefined;
  const s3Endpoint = configService.get('S3_ENDPOINT', { infer: true })?.trim() || undefined;
  const accountId = configService.get('R2_ACCOUNT_ID', { infer: true })?.trim() || undefined;

  const explicitEndpoint = r2Endpoint || s3Endpoint;
  const endpoint =
    explicitEndpoint ||
    (accountId ? `https://${accountId}.r2.cloudflarestorage.com` : undefined);

  if (!endpoint) {
    throw new Error(
      'Cloudflare R2 endpoint is not configured. Set R2_ACCOUNT_ID or R2_ENDPOINT.',
    );
  }

  const region = configService.get('S3_REGION', { infer: true })?.trim() || 'auto';
  const isR2Endpoint = endpoint.includes('.r2.cloudflarestorage.com');

  return {
    region,
    endpoint,
    credentials: {
      accessKeyId: configService.get('R2_ACCESS_KEY_ID', { infer: true }),
      secretAccessKey: configService.get('R2_SECRET_ACCESS_KEY', { infer: true }),
    },
    forcePathStyle: Boolean(explicitEndpoint && !isR2Endpoint),
    // Prevent AWS SDK v3 from injecting x-amz-checksum-crc32 query params on presigned PUT URLs,
    // which causes Cloudflare R2 browser PUT uploads to fail with 403 Forbidden.
    requestChecksumCalculation: 'WHEN_REQUIRED',
    responseChecksumValidation: 'WHEN_REQUIRED',
  };
}

@Global()
@Module({
  providers: [
    {
      provide: STORAGE_CLIENT,
      useFactory: (configService: ConfigService<EnvVars, true>) =>
        new S3Client(resolveR2StorageConfig(configService)),
      inject: [ConfigService],
    },
  ],
  exports: [STORAGE_CLIENT],
})
export class StorageModule {}
