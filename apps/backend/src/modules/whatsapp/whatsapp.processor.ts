import { Processor, WorkerHost } from '@nestjs/bullmq';
import { Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Job, UnrecoverableError } from 'bullmq';
import { PrismaService } from '../../prisma/prisma.service';
import { tenantAls } from '../../common/tenant/tenant.context';
import type { EnvVars } from '../../config/env.schema';
import { MetaApiError, sendMetaTemplateMessage } from './whatsapp.meta';

export const WHATSAPP_DISPATCH_QUEUE = 'whatsapp-dispatch';

export interface WhatsappDispatchJobData {
  logId: string;
  branchId: string;
  toPhone: string;
  metaTemplateName: string;
  metaLanguage: string;
  bodyParams: string[];
}

@Processor(WHATSAPP_DISPATCH_QUEUE, {
  concurrency: 5,
  limiter: { max: 15, duration: 1000 },
})
export class WhatsappProcessor extends WorkerHost {
  private readonly logger = new Logger(WhatsappProcessor.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly configService: ConfigService<EnvVars>,
  ) {
    super();
  }

  async process(
    job: Job<WhatsappDispatchJobData>,
  ): Promise<{ status: string; metaMessageId?: string; skipped?: boolean }> {
    const {
      logId,
      branchId,
      toPhone,
      metaTemplateName,
      metaLanguage,
      bodyParams,
    } = job.data;

    return tenantAls.run(
      { branchId, bypassRls: false, requestId: `wa-job-${job.id ?? logId}` },
      async () => {
        const logRow = await this.prisma.whatsappLog.findFirst({
          where: { id: logId, branchId },
        });

        if (!logRow) {
          this.logger.warn(`WhatsApp log ${logId} not found in branch ${branchId}; skipping.`);
          return { status: 'SKIPPED', skipped: true };
        }

        if (
          logRow.status === 'SENT' ||
          logRow.status === 'DELIVERED' ||
          logRow.status === 'READ'
        ) {
          return {
            status: logRow.status,
            metaMessageId: logRow.metaMessageId ?? undefined,
            skipped: true,
          };
        }

        const providerMode =
          this.configService.get('WHATSAPP_PROVIDER') === 'CLOUD_API'
            ? 'CLOUD_API'
            : 'MOCK';

        if (providerMode === 'MOCK') {
          const mockMessageId = `mock_${job.id || logId}`;
          await this.prisma.whatsappLog.update({
            where: { id: logId },
            data: {
              providerMode: 'MOCK',
              status: 'SENT',
              metaMessageId: mockMessageId,
              sentAt: new Date(),
              errorMessage: null,
            },
          });
          this.logger.log(
            `[MOCK] WhatsApp message processed for log=${logId} metaMessageId=${mockMessageId}`,
          );
          return { status: 'SENT', metaMessageId: mockMessageId };
        }

        const phoneNumberId = this.configService.get('WHATSAPP_PHONE_NUMBER_ID')?.trim();
        const accessToken = this.configService.get('WHATSAPP_ACCESS_TOKEN')?.trim();

        if (!phoneNumberId || !accessToken) {
          const configError =
            'WhatsApp Cloud API credentials (WHATSAPP_PHONE_NUMBER_ID / WHATSAPP_ACCESS_TOKEN) are missing.';
          await this.prisma.whatsappLog.update({
            where: { id: logId },
            data: {
              providerMode: 'CLOUD_API',
              status: 'FAILED',
              errorMessage: configError,
            },
          });
          throw new UnrecoverableError(configError);
        }

        try {
          const result = await sendMetaTemplateMessage({
            phoneNumberId,
            accessToken,
            toPhone,
            metaTemplateName,
            metaLanguage,
            bodyParams: Array.isArray(bodyParams) ? bodyParams : [],
          });

          await this.prisma.whatsappLog.update({
            where: { id: logId },
            data: {
              providerMode: 'CLOUD_API',
              status: 'SENT',
              metaMessageId: result.metaMessageId,
              sentAt: new Date(),
              errorMessage: null,
            },
          });

          return { status: 'SENT', metaMessageId: result.metaMessageId };
        } catch (err: any) {
          const isMetaErr = err instanceof MetaApiError;
          const message = err?.message || 'WhatsApp dispatch failed';
          const isRetryable = isMetaErr ? err.isRetryable : true;
          const maxAttempts = Number(job.opts?.attempts ?? 3);
          const currentAttempt = Number(job.attemptsMade ?? 0) + 1;
          const exhausted = !isRetryable || currentAttempt >= maxAttempts;

          await this.prisma.whatsappLog.update({
            where: { id: logId },
            data: {
              providerMode: 'CLOUD_API',
              status: exhausted ? 'FAILED' : 'QUEUED',
              errorMessage: message,
            },
          });

          if (!isRetryable) {
            this.logger.warn(
              `Permanent Meta rejection (HTTP ${isMetaErr ? err.httpStatus : 400}) for log=${logId}: ${message}`,
            );
            throw new UnrecoverableError(message);
          }

          this.logger.warn(
            `Transient WhatsApp failure (attempt ${currentAttempt}/${maxAttempts}) for log=${logId}: ${message}`,
          );
          throw err;
        }
      },
    );
  }
}
