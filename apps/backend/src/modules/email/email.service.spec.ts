import { describe, it } from 'node:test';
import assert from 'node:assert';
import { EmailService } from './email.service';
import { envValidationSchema } from '../../config/env.schema';

describe('EmailService — Resend Integration & Dev Preview Mode', () => {
  it('logs a clean dev preview without crashing when RESEND_API_KEY is missing in development/test', async () => {
    const mockConfig = {
      get: (key: string) => {
        if (key === 'NODE_ENV') return 'test';
        if (key === 'RESEND_API_KEY') return '';
        if (key === 'MAIL_FROM') return 'noreply@nkcims.com';
        return undefined;
      },
    } as any;

    const service = new EmailService(mockConfig);
    const result = await service.sendEmail({
      to: 'student@example.com',
      subject: 'Test Preview',
      text: 'Hello from dev preview',
    });

    assert.strictEqual(result.simulated, true);
    assert.strictEqual(result.id, 'dev-preview');
  });

  it('logs a clean dev preview when RESEND_API_KEY starts with mock_ in non-production', async () => {
    const mockConfig = {
      get: (key: string) => {
        if (key === 'NODE_ENV') return 'development';
        if (key === 'RESEND_API_KEY') return 'mock_resend_key_123';
        if (key === 'MAIL_FROM') return 'noreply@nkcims.com';
        return undefined;
      },
    } as any;

    const service = new EmailService(mockConfig);
    const result = await service.sendEmail({
      to: 'admin@example.com',
      subject: 'Mock Key Test',
      html: '<p>Testing mock prefix</p>',
    });

    assert.strictEqual(result.simulated, true);
  });

  it('throws clear error in production if RESEND_API_KEY is missing or mock_', () => {
    const mockConfig = {
      get: (key: string) => {
        if (key === 'NODE_ENV') return 'production';
        if (key === 'RESEND_API_KEY') return 'mock_key';
        return undefined;
      },
    } as any;

    assert.throws(
      () => new EmailService(mockConfig),
      /RESEND_API_KEY must be configured with a live Resend API key in production/,
    );
  });

  it('inspects { data, error } from resend.emails.send and returns id on success', async () => {
    const mockConfig = {
      get: (key: string) => {
        if (key === 'NODE_ENV') return 'production';
        if (key === 'RESEND_API_KEY') return 're_live_test_123456';
        if (key === 'MAIL_FROM') return 'noreply@nkcims.com';
        return undefined;
      },
    } as any;

    const service = new EmailService(mockConfig);
    let capturedPayload: any = null;
    (service as any).resend = {
      emails: {
        send: async (payload: any) => {
          capturedPayload = payload;
          return { data: { id: 're_email_abc123' }, error: null };
        },
      },
    };

    const result = await service.sendEmail({
      to: 'user@nkc.edu.in',
      subject: 'Reset Password',
      text: 'Click link',
      html: '<p>Click link</p>',
    });

    assert.strictEqual(result.id, 're_email_abc123');
    assert.strictEqual(result.simulated, false);
    assert.strictEqual(capturedPayload.from, 'noreply@nkcims.com');
    assert.strictEqual(capturedPayload.to, 'user@nkc.edu.in');
    assert.strictEqual(capturedPayload.subject, 'Reset Password');
  });

  it('throws clear error when Resend returns an { error } payload', async () => {
    const mockConfig = {
      get: (key: string) => {
        if (key === 'NODE_ENV') return 'production';
        if (key === 'RESEND_API_KEY') return 're_live_test_123456';
        if (key === 'MAIL_FROM') return 'noreply@nkcims.com';
        return undefined;
      },
    } as any;

    const service = new EmailService(mockConfig);
    (service as any).resend = {
      emails: {
        send: async () => ({
          data: null,
          error: { name: 'validation_error', message: 'Domain not verified', statusCode: 403 },
        }),
      },
    };

    await assert.rejects(
      () =>
        service.sendEmail({
          to: 'user@nkc.edu.in',
          subject: 'Alert',
          text: 'Test',
        }),
      /Email delivery failed: Domain not verified/,
    );
  });

  it('envValidationSchema requires RESEND_API_KEY in production while keeping legacy SMTP vars optional', () => {
    const base = {
      DATABASE_URL: 'postgresql://u:p@localhost:5432/db',
      JWT_ACCESS_SECRET: 'a'.repeat(32),
      JWT_REFRESH_SECRET: 'b'.repeat(32),
      R2_ACCESS_KEY_ID: 'k',
      R2_SECRET_ACCESS_KEY: 's',
      REDIS_HOST: 'localhost',
      REDIS_PORT: 6379,
    };

    const devRes = envValidationSchema.validate({ ...base, NODE_ENV: 'development' });
    assert.ifError(devRes.error);

    const prodMissingResend = envValidationSchema.validate({ ...base, NODE_ENV: 'production' });
    assert.ok(prodMissingResend.error, 'Production without RESEND_API_KEY must fail validation');

    const prodValid = envValidationSchema.validate({
      ...base,
      NODE_ENV: 'production',
      RESEND_API_KEY: 're_live_123456',
    });
    assert.ifError(prodValid.error);
    assert.strictEqual(prodValid.value.MAIL_FROM, 'noreply@nkcims.com');
  });

  it('sendStaffCredentialsEmail formats HTML-safe welcome email with Login URL and redacts password in dev preview logs', async () => {
    const loggedMessages: string[] = [];
    const mockConfig = {
      get: (key: string) => {
        if (key === 'NODE_ENV') return 'development';
        if (key === 'RESEND_API_KEY') return 'mock_resend_key';
        if (key === 'MAIL_FROM') return 'noreply@nkcims.com';
        if (key === 'FRONTEND_URL') return 'https://ims.nkcinstitute.in/';
        return undefined;
      },
    } as any;

    const service = new EmailService(mockConfig);
    (service as any).logger = {
      log: (msg: string) => loggedMessages.push(msg),
      warn: () => {},
      error: () => {},
    };

    const secretPw = 'Rahul@84K#92<test>';
    const previewRes = await service.sendStaffCredentialsEmail({
      recipientEmail: 'rahul@nkc.edu.in',
      fullName: 'Rahul Verma',
      roleName: 'BRANCH_ADMIN',
      instituteName: 'NKC & Co Academy',
      branchName: 'Main Campus',
      temporaryPassword: secretPw,
      requireMfaSetup: false,
    });

    assert.strictEqual(previewRes.simulated, true);
    assert.strictEqual(previewRes.loginUrl, 'https://ims.nkcinstitute.in/login');
    assert.ok(loggedMessages.length >= 1);
    assert.ok(
      loggedMessages.every((line) => !line.includes(secretPw)),
      'Dev preview log MUST NEVER leak temporary password in logs',
    );

    // Also test live Resend payload escaping
    let sentPayload: any = null;
    (service as any).resend = {
      emails: {
        send: async (payload: any) => {
          sentPayload = payload;
          return { data: { id: 're_welcome_1' }, error: null };
        },
      },
    };

    const liveRes = await service.sendStaffCredentialsEmail({
      recipientEmail: 'rahul@nkc.edu.in',
      fullName: 'Rahul <Admin>',
      roleName: 'SUPER_ADMIN',
      instituteName: 'NKC Institute',
      branchName: 'Main Campus',
      temporaryPassword: secretPw,
      requireMfaSetup: true,
    });

    assert.strictEqual(liveRes.id, 're_welcome_1');
    assert.strictEqual(sentPayload.to, 'rahul@nkc.edu.in');
    assert.ok(sentPayload.html.includes('Super Admin'));
    assert.ok(sentPayload.html.includes('https://ims.nkcinstitute.in/login'));
    assert.ok(sentPayload.html.includes('Rahul@84K#92&lt;test&gt;'));
    assert.ok(sentPayload.text.includes(secretPw));
    assert.ok(sentPayload.html.includes('Google Authenticator 2FA'));
  });
});
