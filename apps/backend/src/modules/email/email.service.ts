import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Resend } from 'resend';
import type { EnvVars } from '../../config/env.schema';

export interface SendEmailOptions {
  to: string | string[];
  subject: string;
  html?: string;
  text?: string;
  from?: string;
  redactLogPreview?: boolean;
}

export interface SendStaffCredentialsEmailParams {
  recipientEmail: string;
  fullName: string;
  roleName: string;
  instituteName: string;
  branchName?: string | null;
  temporaryPassword: string;
  requireMfaSetup?: boolean;
}

const ROLE_DISPLAY_NAMES = new Map<string, string>([
  ['SUPER_ADMIN', 'Super Admin'],
  ['BRANCH_ADMIN', 'Branch Admin'],
  ['FACULTY', 'Faculty'],
  ['TEACHER', 'Teacher'],
  ['COUNSELOR', 'Counselor'],
  ['ACCOUNTANT', 'Accountant'],
  ['RECEPTIONIST', 'Receptionist'],
  ['STAFF', 'Staff'],
]);

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function formatRoleLabel(roleName: string): string {
  return (
    ROLE_DISPLAY_NAMES.get(roleName) ??
    roleName
      .split('_')
      .map((part) => part.charAt(0).toUpperCase() + part.slice(1).toLowerCase())
      .join(' ')
  );
}

@Injectable()
export class EmailService {
  private readonly logger = new Logger(EmailService.name);
  private readonly resend: Resend | null;
  private readonly defaultFrom: string;

  constructor(private readonly configService: ConfigService<EnvVars>) {
    const nodeEnv =
      this.configService.get<string>('NODE_ENV') ?? process.env.NODE_ENV ?? 'development';
    const apiKey =
      (this.configService.get<string>('RESEND_API_KEY') ?? process.env.RESEND_API_KEY ?? '').trim();
    this.defaultFrom =
      (this.configService.get<string>('MAIL_FROM') ?? process.env.MAIL_FROM ?? 'noreply@nkcims.com').trim();

    const isMissingOrMock = !apiKey || apiKey.startsWith('mock_');

    if (nodeEnv === 'production' && isMissingOrMock) {
      throw new Error('RESEND_API_KEY must be configured with a live Resend API key in production.');
    }

    if (isMissingOrMock) {
      this.resend = null;
      this.logger.warn(
        'RESEND_API_KEY is missing or uses a mock_ prefix; outgoing emails will log a dev preview instead of calling Resend.',
      );
    } else {
      this.resend = new Resend(apiKey);
    }
  }

  async sendEmail(options: SendEmailOptions): Promise<{ id: string; simulated: boolean }> {
    const from = options.from?.trim() || this.defaultFrom;
    const recipients = Array.isArray(options.to) ? options.to.join(', ') : options.to;

    if (!options.html && !options.text) {
      throw new Error('Email payload must provide either html or text content.');
    }

    if (!this.resend) {
      const preview = options.redactLogPreview
        ? '[redacted sensitive credential content]'
        : (options.text || options.html || '').replace(/\s+/g, ' ').trim().slice(0, 200);
      this.logger.log(
        `[Resend Dev Preview] From: ${from} | To: ${recipients} | Subject: "${options.subject}" | Preview: "${preview}"`,
      );
      return { id: 'dev-preview', simulated: true };
    }

    const payload = options.html
      ? {
          from,
          to: options.to,
          subject: options.subject,
          html: options.html,
          ...(options.text ? { text: options.text } : {}),
        }
      : {
          from,
          to: options.to,
          subject: options.subject,
          text: options.text!,
        };

    try {
      const { data, error } = await this.resend.emails.send(payload);

      if (error) {
        const message = error.message || 'Unknown Resend API error';
        const statusCode = (error as { statusCode?: number }).statusCode;
        this.logger.error(
          `Resend delivery failed for ${recipients} from="${from}" (${error.name ?? 'ResendError'}${statusCode ? ` status=${statusCode}` : ''}): ${message}`,
        );
        throw new Error(`Email delivery failed: ${message}`);
      }

      const emailId = data?.id ?? 'unknown';
      this.logger.log(`Email sent via Resend (id=${emailId}) to ${recipients}`);
      return { id: emailId, simulated: false };
    } catch (err: any) {
      if (err instanceof Error && err.message.startsWith('Email delivery failed:')) {
        throw err;
      }
      const errMsg = err?.message || String(err);
      this.logger.error(`Resend request threw for ${recipients}: ${errMsg}`, err?.stack);
      throw new Error(`Email delivery failed: ${errMsg}`);
    }
  }

  resolveLoginPortalUrl(): string {
    const nodeEnv =
      this.configService.get<string>('NODE_ENV') ?? process.env.NODE_ENV ?? 'development';
    const configuredFrontend = (
      this.configService.get<string>('FRONTEND_URL') ??
      process.env.FRONTEND_URL ??
      ''
    ).trim();

    if (configuredFrontend && /^https?:\/\/[^*]+$/i.test(configuredFrontend)) {
      return `${configuredFrontend.replace(/\/+$/, '')}/login`;
    }

    const configuredCors = (
      this.configService.get<string>('CORS_ORIGIN') ??
      process.env.CORS_ORIGIN ??
      ''
    )
      .split(',')
      .map((origin) => origin.trim())
      .filter((origin) => /^https?:\/\/[^*]+$/i.test(origin));

    const corsOrigin =
      (nodeEnv === 'production'
        ? configuredCors.find((origin) => /^https:\/\//i.test(origin)) ?? configuredCors[0]
        : configuredCors[0]) || 'http://localhost:3000';

    return `${corsOrigin.replace(/\/+$/, '')}/login`;
  }

  async sendStaffCredentialsEmail(
    params: SendStaffCredentialsEmailParams,
  ): Promise<{ id: string; simulated: boolean; loginUrl: string }> {
    const loginUrl = this.resolveLoginPortalUrl();
    const roleLabel = formatRoleLabel(params.roleName);
    const branchLabel = params.branchName?.trim() || 'Assigned Campus';
    const instituteLabel = params.instituteName?.trim() || 'NKC Institute';
    const mfaLineText = params.requireMfaSetup
      ? 'Important: As a Super Admin, please change your temporary password and enable Google Authenticator 2FA immediately after signing in.'
      : 'Important: Please sign in promptly and update your temporary password from Account Settings (and enable 2FA if required by your institute policy).';

    const subject = `${instituteLabel} — Your Staff Portal Login Credentials`;

    const text = [
      `Hello ${params.fullName},`,
      '',
      `Welcome to ${instituteLabel} (${branchLabel}). Your staff account has been created.`,
      '',
      `Assigned Role: ${roleLabel}`,
      `Login Portal: ${loginUrl}`,
      `Email: ${params.recipientEmail}`,
      `Temporary Password: ${params.temporaryPassword}`,
      '',
      mfaLineText,
      '',
      'For your security, do not share this temporary password with anyone.',
    ].join('\n');

    const safeInstitute = escapeHtml(instituteLabel);
    const safeBranch = escapeHtml(branchLabel);
    const safeName = escapeHtml(params.fullName);
    const safeRole = escapeHtml(roleLabel);
    const safeEmail = escapeHtml(params.recipientEmail);
    const safePassword = escapeHtml(params.temporaryPassword);
    const safeLoginUrl = escapeHtml(loginUrl);
    const safeMfaNotice = escapeHtml(mfaLineText);

    const html = `
      <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 600px; margin: 0 auto; padding: 24px; background-color: #f8f7f4; color: #1e293b;">
        <div style="background-color: #ffffff; border: 1px solid #e2e8f0; border-radius: 12px; padding: 28px;">
          <div style="border-bottom: 2px solid #0f766e; padding-bottom: 14px; margin-bottom: 20px;">
            <p style="margin: 0; font-size: 12px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.08em; color: #0f766e;">${safeInstitute}</p>
            <h1 style="margin: 6px 0 0; font-size: 20px; font-weight: 700; color: #0f172a;">Your Staff Portal Account is Ready</h1>
          </div>
          <p style="margin: 0 0 14px; font-size: 14px; line-height: 1.6; color: #334155;">
            Hello <strong>${safeName}</strong>,
          </p>
          <p style="margin: 0 0 18px; font-size: 14px; line-height: 1.6; color: #334155;">
            An administrator has provisioned your staff access for <strong>${safeBranch}</strong> with the <strong>${safeRole}</strong> role. Use the credentials below to sign in:
          </p>
          <div style="background-color: #f8fafc; border: 1px solid #cbd5e1; border-radius: 10px; padding: 16px; margin-bottom: 20px;">
            <table style="width: 100%; border-collapse: collapse; font-size: 13px;">
              <tr>
                <td style="padding: 6px 0; color: #64748b; width: 150px;">Institute / Branch</td>
                <td style="padding: 6px 0; font-weight: 600; color: #0f172a;">${safeInstitute} &middot; ${safeBranch}</td>
              </tr>
              <tr>
                <td style="padding: 6px 0; color: #64748b;">Assigned Role</td>
                <td style="padding: 6px 0; font-weight: 600; color: #0f766e;">${safeRole}</td>
              </tr>
              <tr>
                <td style="padding: 6px 0; color: #64748b;">Login Email</td>
                <td style="padding: 6px 0; font-family: ui-monospace, monospace; font-weight: 600; color: #0f172a;">${safeEmail}</td>
              </tr>
              <tr>
                <td style="padding: 6px 0; color: #64748b;">Temporary Password</td>
                <td style="padding: 6px 0; font-family: ui-monospace, monospace; font-weight: 700; color: #0f172a; letter-spacing: 0.03em;">${safePassword}</td>
              </tr>
            </table>
          </div>
          <div style="margin-bottom: 20px;">
            <a href="${safeLoginUrl}" style="display: inline-block; background-color: #0f766e; color: #ffffff; text-decoration: none; font-size: 14px; font-weight: 600; padding: 10px 20px; border-radius: 8px;">Sign In to Staff Portal</a>
            <p style="margin: 8px 0 0; font-size: 12px; color: #64748b;">Portal URL: <a href="${safeLoginUrl}" style="color: #0f766e;">${safeLoginUrl}</a></p>
          </div>
          <div style="background-color: #fffbeb; border: 1px solid #fde68a; border-radius: 8px; padding: 12px 14px; font-size: 12px; line-height: 1.5; color: #92400e;">
            ${safeMfaNotice}
          </div>
        </div>
      </div>
    `.trim();

    const result = await this.sendEmail({
      to: params.recipientEmail,
      subject,
      text,
      html,
      redactLogPreview: true,
    });

    return {
      ...result,
      loginUrl,
    };
  }
}
