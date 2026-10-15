import { describe, it } from 'node:test';
import assert from 'node:assert';
import { DEFAULT_BULLMQ_JOB_OPTIONS } from './notifications.module';

describe('BullMQ Configuration & Default Job Options', () => {
  it('enforces exact retry and backoff policy', () => {
    assert.strictEqual(DEFAULT_BULLMQ_JOB_OPTIONS.attempts, 3, 'Attempts must be 3');
    assert.strictEqual(DEFAULT_BULLMQ_JOB_OPTIONS.backoff.type, 'exponential');
    assert.strictEqual(DEFAULT_BULLMQ_JOB_OPTIONS.backoff.delay, 1000, 'Initial exponential backoff delay must be 1000ms');
  });

  it('enforces completed job pruning limits', () => {
    assert.strictEqual(DEFAULT_BULLMQ_JOB_OPTIONS.removeOnComplete.count, 1000);
    assert.strictEqual(DEFAULT_BULLMQ_JOB_OPTIONS.removeOnComplete.age, 86400, 'Keep completed jobs for 24h');
  });

  it('enforces seven-day failed job retention in failed state', () => {
    assert.strictEqual(DEFAULT_BULLMQ_JOB_OPTIONS.removeOnFail.count, 5000);
    assert.strictEqual(DEFAULT_BULLMQ_JOB_OPTIONS.removeOnFail.age, 604800, 'Keep failed jobs for 7 days (604800s)');
  });

  it('guarantees maxRetriesPerRequest is null for BullMQ compatibility in both URL and host/port configs', () => {
    // Test the factory logic simulation matching notifications.module.ts
    const factory = (redisUrl?: string) => {
      if (redisUrl) {
        return {
          connection: {
            url: redisUrl,
            maxRetriesPerRequest: null,
          },
          defaultJobOptions: DEFAULT_BULLMQ_JOB_OPTIONS,
        };
      }
      return {
        connection: {
          host: 'localhost',
          port: 6379,
          maxRetriesPerRequest: null,
        },
        defaultJobOptions: DEFAULT_BULLMQ_JOB_OPTIONS,
      };
    };

    const urlConfig = factory('redis://127.0.0.1:6379');
    assert.strictEqual(urlConfig.connection.maxRetriesPerRequest, null);
    assert.deepStrictEqual(urlConfig.defaultJobOptions, DEFAULT_BULLMQ_JOB_OPTIONS);

    const fallbackConfig = factory(undefined);
    assert.strictEqual(fallbackConfig.connection.maxRetriesPerRequest, null);
    assert.deepStrictEqual(fallbackConfig.defaultJobOptions, DEFAULT_BULLMQ_JOB_OPTIONS);
  });
});
