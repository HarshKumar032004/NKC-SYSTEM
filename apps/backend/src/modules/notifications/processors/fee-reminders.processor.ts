import { Processor, WorkerHost } from '@nestjs/bullmq';
import { Job } from 'bullmq';
import { Logger } from '@nestjs/common';
import { PrismaService } from '../../../prisma/prisma.service';
import { SmsProvider } from '../providers/sms.provider';

@Processor('fee-reminders')
export class FeeRemindersProcessor extends WorkerHost {
  private readonly logger = new Logger(FeeRemindersProcessor.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly smsProvider: SmsProvider
  ) {
    super();
  }

  async process(job: Job<any, any, string>): Promise<any> {
    const attemptsMade = (job.attemptsMade ?? 0) + 1;
    this.logger.log(`Processing fee reminder job: ${job.id} (attempt ${attemptsMade})`);
    
    // In a real cron scenario, this job might just contain { branchId }
    // and the processor scans for all pending installments due in 3 days.
    // For this example, let's assume it passes specific installment data.
    const { studentId, installmentId, branchId, amountDue, dueDate } = job.data;

    const student = await this.prisma.student.findUnique({
      where: { id: studentId },
      include: { guardians: true }
    });

    if (!student || Boolean(student.deletedAt)) {
      this.logger.warn(`Student ${studentId} not found or soft-deleted in job ${job.id}`);
      return { skipped: true, reason: 'STUDENT_NOT_FOUND' };
    }

    // Guard: only active enrolled students should receive automated fee reminders.
    // Note on distributed race condition: There is an unavoidable sub-millisecond network window
    // between this database status check and the external SMS provider HTTP call below. Absolute
    // zero-latency atomicity across a database read and an external third-party API is impossible
    // without 2PC on the provider. Checking status immediately before iterating over guardians, combined
    // with queue-level cancellation of delayed/waiting jobs upon student status change, reduces this window.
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
      // If already DELIVERED on a previous attempt, do not re-send external SMS
      if (existingNotification?.status === 'DELIVERED') {
        this.logger.log(
          `Guardian ${guardian.id} already marked DELIVERED for job ${job.id}. Skipping external SMS dispatch.`
        );
        continue;
      }

      // 3. Attempt external dispatch
      let sent = false;
      let providerError: string | null = null;
      try {
        sent = await this.smsProvider.send({
          to: guardian.phone,
          body: message,
        });
        if (!sent) {
          providerError = 'Provider returned false';
        }
      } catch (err: any) {
        sent = false;
        providerError = err?.message || 'Unknown provider error';
      }

      const status = sent ? 'DELIVERED' : 'FAILED';

      // 4. Update existing notification or create new record
      if (existingNotification) {
        await this.prisma.notification.update({
          where: { id: existingNotification.id },
          data: {
            status,
            metadata: {
              ...((existingNotification.metadata as object) || {}),
              jobId: String(job.id),
              attemptsMade,
              lastAttemptAt: new Date().toISOString(),
              error: providerError,
            },
          },
        });
      } else {
        await this.prisma.notification.create({
          data: {
            recipientId: guardian.id,
            recipientType: 'GUARDIAN',
            channel: 'SMS',
            title: 'Fee Reminder',
            body: message,
            status,
            branchId,
            metadata: {
              jobId: String(job.id),
              attemptsMade,
              lastAttemptAt: new Date().toISOString(),
              error: providerError,
            },
          },
        });
      }

      if (!sent) {
        failedCount++;
        errors.push(`Guardian ${guardian.id} (${guardian.phone}): ${providerError}`);
      }
    }

    if (failedCount > 0) {
      this.logger.error(
        `Fee reminder job ${job.id} had ${failedCount} failure(s): ${errors.join('; ')}`
      );
      throw new Error(`Failed to deliver fee reminder SMS: ${errors.join('; ')}`);
    }

    return { success: true, processedCount: student.guardians.length };
  }
}
