import { Processor, WorkerHost } from '@nestjs/bullmq';
import { Job } from 'bullmq';
import { Logger } from '@nestjs/common';
import { PrismaService } from '../../../prisma/prisma.service';
import { WhatsAppProvider } from '../providers/whatsapp.provider';

@Processor('attendance-alerts')
export class AttendanceAlertsProcessor extends WorkerHost {
  private readonly logger = new Logger(AttendanceAlertsProcessor.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly whatsappProvider: WhatsAppProvider
  ) {
    super();
  }

  async process(job: Job<any, any, string>): Promise<any> {
    const attemptsMade = (job.attemptsMade ?? 0) + 1;
    this.logger.log(`Processing attendance alert job: ${job.id} (attempt ${attemptsMade})`);
    const { studentId, date, branchId } = job.data;

    const student = await this.prisma.student.findUnique({
      where: { id: studentId },
      include: { guardians: true }
    });

    if (!student || !student.guardians.length) {
      this.logger.warn(`No guardians found for student ${studentId} in job ${job.id}`);
      return { skipped: true, reason: 'NO_GUARDIANS' };
    }

    // Assuming we have a template in DB or hardcoded for now
    const message = `Dear Guardian, this is to inform you that ${student.firstName} ${student.lastName} was marked ABSENT on ${date}. Please contact the institute for more details.`;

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
      // If already DELIVERED on a previous attempt, do not re-send external WhatsApp
      if (existingNotification?.status === 'DELIVERED') {
        this.logger.log(
          `Guardian ${guardian.id} already marked DELIVERED for job ${job.id}. Skipping external WhatsApp dispatch.`
        );
        continue;
      }

      // 3. Attempt external dispatch
      let sent = false;
      let providerError: string | null = null;
      try {
        sent = await this.whatsappProvider.send({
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
            channel: 'WHATSAPP',
            title: 'Absence Alert',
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
        `Attendance alert job ${job.id} had ${failedCount} failure(s): ${errors.join('; ')}`
      );
      throw new Error(`Failed to deliver WhatsApp attendance alerts: ${errors.join('; ')}`);
    }

    return { success: true, processedCount: student.guardians.length };
  }
}
