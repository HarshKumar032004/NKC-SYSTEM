import { Processor, WorkerHost } from '@nestjs/bullmq';
import { Job } from 'bullmq';
import { Logger } from '@nestjs/common';
import { PrismaService } from '../../../prisma/prisma.service';
import { WhatsAppProvider, maskPhoneNumber } from '../providers/whatsapp.provider';
import { normalizePhoneNumber } from '../../attendance/attendance-utils';
import { tenantAls } from '../../../common/tenant/tenant.context';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

@Processor('fee-reminders')
export class FeeRemindersProcessor extends WorkerHost {
  private readonly logger = new Logger(FeeRemindersProcessor.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly whatsappProvider: WhatsAppProvider
  ) {
    super();
  }

  async process(job: Job<any, any, string>): Promise<any> {
    const attemptsMade = (job.attemptsMade ?? 0) + 1;
    this.logger.log(`Processing fee reminder job: ${job.id} (attempt ${attemptsMade})`);

    const { studentId, installmentId, branchId, amountDue, dueDate } = job.data || {};

    if (!branchId || typeof branchId !== 'string' || !UUID_REGEX.test(branchId)) {
      this.logger.error(`Fee reminder job ${job.id} rejected: invalid or missing branchId "${branchId}"`);
      throw new Error(`Invalid branchId provided for fee reminder job ${job.id}`);
    }

    if (!studentId || typeof studentId !== 'string' || !UUID_REGEX.test(studentId)) {
      this.logger.error(`Fee reminder job ${job.id} rejected: invalid or missing studentId "${studentId}"`);
      throw new Error(`Invalid studentId provided for fee reminder job ${job.id}`);
    }

    return tenantAls.run({ branchId, bypassRls: false }, async () => {
      const student = await (this.prisma.student.findFirst
        ? this.prisma.student.findFirst({
            where: { id: studentId, branchId, deletedAt: null },
            include: { guardians: true },
          })
        : this.prisma.student.findUnique({
            where: { id: studentId },
            include: { guardians: true },
          }));

      if (!student || Boolean(student.deletedAt)) {
        this.logger.warn(`Student ${studentId} not found or soft-deleted in branch ${branchId} for job ${job.id}`);
        return { skipped: true, reason: 'STUDENT_NOT_FOUND' };
      }

    if (student.status && student.status !== 'ENROLLED') {
      this.logger.log(`Skipping fee reminder for student ${studentId} with non-enrolled status: ${student.status} (job ${job.id})`);
      return { skipped: true, reason: 'STUDENT_NOT_ENROLLED', status: student.status };
    }

    if (!student.guardians.length) {
      this.logger.warn(`No guardians found for student ${studentId} in job ${job.id}`);
      return { skipped: true, reason: 'NO_GUARDIANS' };
    }

    const message = `Reminder: Fee installment of ${amountDue / 100} is due on ${dueDate} for ${student.firstName}. Please pay to avoid late fees.`;

    let failedCount = 0;
    const errors: string[] = [];

    for (const guardian of student.guardians) {
      if (!guardian.phone) continue;

      const maskedPhone = maskPhoneNumber(guardian.phone);
      const normalizedPhone = normalizePhoneNumber(guardian.phone);

      // 1. Check if a notification already exists for this job, branch, and guardian
      const existingNotification = job.id
        ? await this.prisma.notification.findFirst({
            where: {
              branchId,
              recipientId: guardian.id,
              metadata: {
                path: ['jobId'],
                equals: String(job.id),
              },
            },
          })
        : null;

      // 2. Ambiguous timeout / partial retry safety:
      // If already DELIVERED or SIMULATED on a previous attempt, do not re-send external message
      const isAlreadyDelivered =
        existingNotification?.status === 'DELIVERED' ||
        (existingNotification?.status === 'SENT' &&
          (existingNotification?.metadata as any)?.deliveryStatus === 'SIMULATED');

      if (isAlreadyDelivered) {
        this.logger.log(
          `Guardian ${guardian.id} (${maskedPhone}) already marked delivered/simulated for job ${job.id}. Skipping external dispatch.`
        );
        continue;
      }

      // 3. Attempt external dispatch with normalized phone
      let sent = false;
      let providerError: string | null = null;

      if (!normalizedPhone) {
        sent = false;
        providerError = `Invalid phone number format: "${maskedPhone}"`;
      } else {
        try {
          sent = await this.whatsappProvider.send({
            to: normalizedPhone,
            body: message,
          });
          if (!sent) {
            providerError = 'WhatsApp provider returned false';
          }
        } catch (err: any) {
          sent = false;
          providerError = err?.message || 'Unknown WhatsApp provider error';
        }
      }

      // Delivery Truthfulness:
      // In simulated mode, record as SENT with metadata.deliveryStatus = 'SIMULATED'.
      // Only record DELIVERED if the provider is live and confirmed delivery.
      const isSimulated = (this.whatsappProvider as any)?.isSimulated !== false;
      const status = sent ? (isSimulated ? 'SENT' : 'DELIVERED') : 'FAILED';
      const deliveryStatus = sent ? (isSimulated ? 'SIMULATED' : 'DELIVERED') : 'FAILED';

      // 4. Update existing notification or create new record
      if (existingNotification) {
        await this.prisma.notification.update({
          where: { id: existingNotification.id },
          data: {
            status,
            channel: 'WHATSAPP',
            metadata: {
              ...((existingNotification.metadata as object) || {}),
              jobId: String(job.id),
              attemptsMade,
              lastAttemptAt: new Date().toISOString(),
              deliveryStatus,
              isSimulated: sent ? isSimulated : false,
              error: providerError,
            },
          },
        });
      } else {
        await this.prisma.notification.create({
          data: {
            recipientId: guardian.id,
            recipientType: 'GUARDIAN',
            channel: 'WHATSAPP',
            title: 'Fee Reminder',
            body: message,
            status,
            branchId,
            metadata: {
              jobId: String(job.id),
              attemptsMade,
              lastAttemptAt: new Date().toISOString(),
              deliveryStatus,
              isSimulated: sent ? isSimulated : false,
              error: providerError,
            },
          },
        });
      }

      if (!sent) {
        failedCount++;
        errors.push(`Guardian ${guardian.id} (${maskedPhone}): ${providerError}`);
      }
    }

    if (failedCount > 0) {
      this.logger.error(
        `Fee reminder job ${job.id} had ${failedCount} failure(s): ${errors.join('; ')}`
      );
      throw new Error(`Failed to deliver fee reminder WhatsApp: ${errors.join('; ')}`);
    }

    return { success: true, processedCount: student.guardians.length };
    });
  }
}
