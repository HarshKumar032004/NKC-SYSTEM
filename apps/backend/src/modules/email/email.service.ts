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
      const preview = (options.text || options.html || '').replace(/\s+/g, ' ').trim().slice(0, 200);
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
}
