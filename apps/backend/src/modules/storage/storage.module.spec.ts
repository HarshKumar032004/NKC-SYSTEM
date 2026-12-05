import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { ConfigService } from '@nestjs/config';
import { S3Client, PutObjectCommand } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { resolveR2StorageConfig } from './storage.module';
import { envValidationSchema, type EnvVars } from '../../config/env.schema';

describe('StorageModule — Cloudflare R2 S3Client & Presigned PUT Configuration', () => {
  const createMockConfig = (
    values: Record<string, string | undefined>,
  ): Pick<ConfigService<EnvVars, true>, 'get'> =>
    ({
      get: ((key: keyof EnvVars) => values[String(key)]) as ConfigService<EnvVars, true>['get'],
    });

  it('defaults endpoint strictly to https://${R2_ACCOUNT_ID}.r2.cloudflarestorage.com with region auto when R2_ENDPOINT is omitted', () => {
    const config = resolveR2StorageConfig(
      createMockConfig({
        R2_ACCOUNT_ID: 'cf-acct-12345',
        R2_ACCESS_KEY_ID: 'r2-key',
        R2_SECRET_ACCESS_KEY: 'r2-secret',
      }),
    );

    assert.strictEqual(config.endpoint, 'https://cf-acct-12345.r2.cloudflarestorage.com');
    assert.strictEqual(config.region, 'auto');
    assert.strictEqual(config.forcePathStyle, false);
    assert.strictEqual(config.requestChecksumCalculation, 'WHEN_REQUIRED');
    assert.strictEqual(config.responseChecksumValidation, 'WHEN_REQUIRED');
    assert.ok(!String(config.endpoint).includes('supabase'), 'Must never fall back to Supabase');
  });

  it('uses explicit R2_ENDPOINT when provided and preserves path-style only for non-R2 S3 overrides', () => {
    const r2Config = resolveR2StorageConfig(
      createMockConfig({
        R2_ENDPOINT: 'https://custom-acct.r2.cloudflarestorage.com',
        R2_ACCOUNT_ID: 'ignored-acct',
        R2_ACCESS_KEY_ID: 'r2-key',
        R2_SECRET_ACCESS_KEY: 'r2-secret',
        S3_REGION: 'auto',
      }),
    );

    assert.strictEqual(r2Config.endpoint, 'https://custom-acct.r2.cloudflarestorage.com');
    assert.strictEqual(r2Config.forcePathStyle, false);

    const minioConfig = resolveR2StorageConfig(
      createMockConfig({
        S3_ENDPOINT: 'http://localhost:9000',
        R2_ACCESS_KEY_ID: 'minio-key',
        R2_SECRET_ACCESS_KEY: 'minio-secret',
      }),
    );

    assert.strictEqual(minioConfig.endpoint, 'http://localhost:9000');
    assert.strictEqual(minioConfig.region, 'auto');
    assert.strictEqual(minioConfig.forcePathStyle, true);
  });

  it('throws clear configuration error when neither R2_ACCOUNT_ID nor endpoint is set', () => {
    assert.throws(
      () =>
        resolveR2StorageConfig(
          createMockConfig({
            R2_ACCESS_KEY_ID: 'r2-key',
            R2_SECRET_ACCESS_KEY: 'r2-secret',
          }),
        ),
      /Cloudflare R2 endpoint is not configured/,
    );
  });

  it('generates browser-compatible presigned PUT URLs without x-amz-checksum-crc32 or extra signed headers', async () => {
    const s3Client = new S3Client(
      resolveR2StorageConfig(
        createMockConfig({
          R2_ACCOUNT_ID: 'cf-acct-12345',
          R2_ACCESS_KEY_ID: 'r2-key',
          R2_SECRET_ACCESS_KEY: 'r2-secret',
        }),
      ),
    );

    const command = new PutObjectCommand({
      Bucket: 'nkc-ims-vault',
      Key: 'r2/students/student-1/photos/photo-1',
      ContentType: 'image/jpeg',
    });

    const signedUrl = await getSignedUrl(s3Client, command, { expiresIn: 300 });
    const parsed = new URL(signedUrl);

    assert.strictEqual(parsed.hostname, 'nkc-ims-vault.cf-acct-12345.r2.cloudflarestorage.com');
    assert.strictEqual(parsed.searchParams.has('x-amz-checksum-crc32'), false);
    assert.strictEqual(parsed.searchParams.has('x-amz-sdk-checksum-algorithm'), false);
    assert.strictEqual(parsed.searchParams.get('X-Amz-SignedHeaders'), 'host');
  });

  it('envValidationSchema accepts optional R2_ENDPOINT and defaults S3_REGION to auto', () => {
    const validated = envValidationSchema.validate({
      NODE_ENV: 'production',
      DATABASE_URL: 'postgresql://u:p@localhost:5432/db',
      JWT_ACCESS_SECRET: 'a'.repeat(32),
      JWT_REFRESH_SECRET: 'b'.repeat(32),
      REDIS_HOST: 'localhost',
      REDIS_PORT: 6379,
      R2_ACCOUNT_ID: 'cf-acct-12345',
      R2_ENDPOINT: 'https://cf-acct-12345.r2.cloudflarestorage.com',
      R2_ACCESS_KEY_ID: 'k',
      R2_SECRET_ACCESS_KEY: 's',
      RESEND_API_KEY: 're_live_123',
    });

    assert.ifError(validated.error);
    assert.strictEqual(validated.value.S3_REGION, 'auto');
    assert.strictEqual(validated.value.R2_ENDPOINT, 'https://cf-acct-12345.r2.cloudflarestorage.com');
  });
});
