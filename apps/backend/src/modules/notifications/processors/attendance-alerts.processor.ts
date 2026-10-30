import { Processor, WorkerHost } from '@nestjs/bullmq';
import { Job } from 'bullmq';
import { Logger } from '@nestjs/common';
import { PrismaService } from '../../../prisma/prisma.service';
import { WhatsAppProvider } from '../providers/whatsapp.provider';
import { NotificationStatus } from '@prisma/client';
import { randomUUID } from 'crypto';
import { tenantAls } from '../../../common/tenant/tenant.context';
import { normalizePhoneNumber } from '../../attendance/attendance-utils';

export const PROVIDER_TIMEOUT_MS = 15000;
export const STALE_RESERVATION_THRESHOLD_MS = 300000; // 5 minutes
const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type ProviderOutcome =
  | {
      outcome: 'SUCCESS';
      deliveryStatus: 'SIMULATED';
      isSimulated: true;
      messageId?: string;
    }
  | {
      outcome: 'DEFINITIVE_REJECTION';
      failureType: 'DEFINITIVE_REJECTION';
      isAmbiguous: false;
      canRetry: false;
      error: string;
    }
  | {
      outcome: 'AMBIGUOUS_TIMEOUT';
      failureType: 'AMBIGUOUS_TIMEOUT';
      isAmbiguous: true;
      canRetry: true;
      error: string;
    }
  | {
      outcome: 'UNCLASSIFIED_FAILURE';
      failureType: 'UNCLASSIFIED_FAILURE';
      isAmbiguous: true;
      canRetry: true;
      isUnclassified: true;
      error: string;
    };

export function resolveProviderOutcome(
  result: { success: boolean; error?: string } | Error | 'TIMEOUT'
): ProviderOutcome {
  if (result === 'TIMEOUT') {
    return {
      outcome: 'AMBIGUOUS_TIMEOUT',
      failureType: 'AMBIGUOUS_TIMEOUT',
      isAmbiguous: true,
      canRetry: true,
      error: `Provider call timed out after ${PROVIDER_TIMEOUT_MS}ms`,
    };
  }
  if (result instanceof Error) {
    return {
      outcome: 'UNCLASSIFIED_FAILURE',
      failureType: 'UNCLASSIFIED_FAILURE',
      isAmbiguous: true,
      canRetry: true,
      isUnclassified: true,
      error: result.message || 'Unknown runtime error during provider dispatch',
    };
  }
  if (result.success) {
    return {
      outcome: 'SUCCESS',
      deliveryStatus: 'SIMULATED',
      isSimulated: true,
    };
  }
  return {
    outcome: 'DEFINITIVE_REJECTION',
    failureType: 'DEFINITIVE_REJECTION',
    isAmbiguous: false,
    canRetry: false,
    error: result.error || 'Provider rejected notification request',
  };
}

function getReservationAge(lastAttemptAt: unknown): number {
  if (typeof lastAttemptAt !== 'string' || !lastAttemptAt.trim()) {
    return Infinity;
  }
  const parsed = Date.parse(lastAttemptAt);
  return Number.isNaN(parsed) ? Infinity : Date.now() - parsed;
}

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
    const { studentId, date, branchId, correlationId } = job.data || {};

    if (!branchId || typeof branchId !== 'string' || !UUID_REGEX.test(branchId)) {
      this.logger.error(`Attendance alert job ${job.id} rejected: invalid or missing branchId "${branchId}"`);
      throw new Error(`Invalid branchId provided for attendance alert job ${job.id}`);
    }

    if (!studentId || typeof studentId !== 'string' || !UUID_REGEX.test(studentId)) {
      this.logger.error(`Attendance alert job ${job.id} rejected: invalid or missing studentId "${studentId}"`);
      throw new Error(`Invalid studentId provided for attendance alert job ${job.id}`);
    }

    return tenantAls.run({ branchId, bypassRls: false }, async () => {
      this.logger.log(`Processing attendance alert job: ${job.id} for student ${studentId} on ${date}`);

      const student = await this.prisma.student.findFirst({
        where: { id: studentId, branchId, deletedAt: null },
        include: {
          guardians: {
            orderBy: [{ isPrimary: 'desc' }, { createdAt: 'asc' }],
          },
        },
      });

      if (!student) {
        this.logger.warn(`Student ${studentId} not found or soft-deleted in branch ${branchId}`);
        return { skipped: true, reason: 'STUDENT_NOT_FOUND' };
      }

      if (student.status !== 'ENROLLED') {
        this.logger.warn(`Student ${studentId} is not actively ENROLLED (status=${student.status})`);
        return { skipped: true, reason: 'STUDENT_NOT_ENROLLED' };
      }

      if (!student.guardians.length) {
        this.logger.warn(`No guardians found for student ${studentId} in job ${job.id}`);
        return { skipped: true, reason: 'NO_GUARDIANS' };
      }

      const message = `Dear Guardian, this is to inform you that ${student.firstName} ${student.lastName} was marked ABSENT on ${date}. Please contact the institute for more details.`;

      const seenPhones = new Set<string>();
      let retriableErrors = 0;
      let definitiveErrors = 0;
      const errorDetails: string[] = [];

      for (const guardian of student.guardians) {
        const rawPhone = guardian.phone;
        const normalizedPhone = normalizePhoneNumber(rawPhone);

        // Invalid phone number format handling: definitive failure, 0 provider calls
        if (!normalizedPhone) {
          this.logger.warn(
            `Guardian ${guardian.id} has invalid phone number format: "${rawPhone}". Recording DEFINITIVE_REJECTION.`
          );

          // Check if invalid phone was already recorded
          const existingInvalidRecord = await this.prisma.notification.findFirst({
            where: {
              branchId,
              recipientId: guardian.id,
              metadata: {
                path: ['date'],
                equals: date,
              },
            },
          });

          if (!existingInvalidRecord) {
            await this.prisma.notification.create({
              data: {
                recipientId: guardian.id,
                recipientType: 'GUARDIAN',
                channel: 'WHATSAPP',
                title: 'Absence Alert',
                body: message,
                status: 'FAILED',
                branchId,
                metadata: {
                  date,
                  studentId,
                  recipientPhone: rawPhone,
                  failureType: 'DEFINITIVE_REJECTION',
                  isAmbiguous: false,
                  canRetry: false,
                  error: 'INVALID_PHONE_FORMAT',
                  correlationId,
                },
              },
            });
          }
          definitiveErrors++;
          continue;
        }

        // Deduplicate primary vs secondary guardian sharing identical phone
        if (seenPhones.has(normalizedPhone)) {
          this.logger.log(
            `Phone ${normalizedPhone} already messaged for primary guardian. Skipping secondary guardian ${guardian.id}.`
          );
          continue;
        }
        seenPhones.add(normalizedPhone);

        // Concurrency-Safe Atomic Attempt Reservation inside Transaction
        const reservationResult = await this.prisma.$transaction(async (tx) => {
          // 1. Transaction-scoped PostgreSQL advisory lock
          await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${branchId}), hashtext(${`${guardian.id}:${date}`}))`;

          // 2. Re-evaluate all matching records under the advisory lock
          const matchingRecords = await tx.notification.findMany({
            where: {
              branchId,
              recipientId: guardian.id,
              metadata: {
                path: ['date'],
                equals: date,
              },
            },
            orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
          });

          const activeRecords = matchingRecords.filter(
            (r) => (r.metadata as Record<string, any>)?.supersededBy == null
          );

          // 3. Precedence 1: Terminal Delivery check across ALL matching records
          const hasTerminalDelivery = matchingRecords.some(
            (r) =>
              r.status === 'DELIVERED' ||
              (r.status === 'SENT' && (r.metadata as any)?.deliveryStatus === 'SIMULATED')
          );
          if (hasTerminalDelivery) {
            return { shouldDispatch: false as const, reason: 'ALREADY_DELIVERED' };
          }

          // 4. Precedence 2: Definitive Rejection check across active records
          const hasDefinitiveRejection = activeRecords.some(
            (r) => (r.metadata as any)?.failureType === 'DEFINITIVE_REJECTION'
          );
          if (hasDefinitiveRejection) {
            return { shouldDispatch: false as const, reason: 'DEFINITIVE_REJECTION' };
          }

          // 5. Precedence 3: Live Reservation Guard across ALL active records
          const reservedActiveRecords = activeRecords.filter(
            (r) => r.status === 'QUEUED' && (r.metadata as any)?.isReserved === true
          );
          const hasLiveReservation = reservedActiveRecords.some(
            (r) => getReservationAge((r.metadata as any)?.lastAttemptAt) < STALE_RESERVATION_THRESHOLD_MS
          );
          if (hasLiveReservation) {
            return { shouldDispatch: false as const, reason: 'IN_PROGRESS' };
          }

          // 6. Monotonic Cumulative Attempt Consolidation
          const evaluationPool = activeRecords.length > 0 ? activeRecords : matchingRecords;
          const maxRecordedAttempts = evaluationPool.reduce((max, r) => {
            const attempts = (r.metadata as Record<string, any>)?.attemptsMade ?? 0;
            return Math.max(max, attempts);
          }, 0);
          const cumulativeAttempts = Math.max(maxRecordedAttempts, evaluationPool.length);

          const newReservationToken = randomUUID();
          const newAttemptNumber = cumulativeAttempts + 1;
          const nowIso = new Date().toISOString();

          // 7. Deterministic Multiple Stale Reservation Handling
          if (reservedActiveRecords.length > 0) {
            // All reserved records are stale!
            if (cumulativeAttempts >= 3) {
              // Neutralize all stale reservations to FAILED with isExhausted: true
              for (const rec of reservedActiveRecords) {
                const m = (rec.metadata as Record<string, any>) || {};
                await tx.notification.update({
                  where: { id: rec.id },
                  data: {
                    status: 'FAILED',
                    metadata: {
                      ...m,
                      isReserved: false,
                      reservationToken: null,
                      isExhausted: true,
                    },
                  },
                });
              }
              return { shouldDispatch: false as const, reason: 'CAP_EXHAUSTED' };
            }

            // Under cap (< 3): Take over reservedActiveRecords[0] as authoritative
            const authoritativeRecord = reservedActiveRecords[0];
            const authMeta = (authoritativeRecord.metadata as Record<string, any>) || {};
            await tx.notification.update({
              where: { id: authoritativeRecord.id },
              data: {
                status: 'QUEUED',
                metadata: {
                  ...authMeta,
                  attemptsMade: newAttemptNumber,
                  isReserved: true,
                  reservationToken: newReservationToken,
                  lastAttemptAt: nowIso,
                },
              },
            });

            // Neutralize secondary stale records (slice(1))
            for (const secondary of reservedActiveRecords.slice(1)) {
              const secMeta = (secondary.metadata as Record<string, any>) || {};
              await tx.notification.update({
                where: { id: secondary.id },
                data: {
                  status: 'FAILED',
                  metadata: {
                    ...secMeta,
                    isReserved: false,
                    reservationToken: null,
                    failureType: 'UNCLASSIFIED_FAILURE',
                    isUnclassified: true,
                    canRetry: false,
                    supersededBy: authoritativeRecord.id,
                  },
                },
              });
            }

            return {
              shouldDispatch: true as const,
              recordId: authoritativeRecord.id,
              reservationToken: newReservationToken,
              attemptsMade: newAttemptNumber,
            };
          }

          // 8. Normal Reservation (no reserved records)
          if (cumulativeAttempts >= 3) {
            return { shouldDispatch: false as const, reason: 'CAP_EXHAUSTED' };
          }

          // If activeRecords exist, take over activeRecords[0]
          if (activeRecords.length > 0) {
            const targetRecord = activeRecords[0];
            const targetMeta = (targetRecord.metadata as Record<string, any>) || {};
            await tx.notification.update({
              where: { id: targetRecord.id },
              data: {
                status: 'QUEUED',
                metadata: {
                  ...targetMeta,
                  attemptsMade: newAttemptNumber,
                  isReserved: true,
                  reservationToken: newReservationToken,
                  lastAttemptAt: nowIso,
                },
              },
            });
            return {
              shouldDispatch: true as const,
              recordId: targetRecord.id,
              reservationToken: newReservationToken,
              attemptsMade: newAttemptNumber,
            };
          }

          // Otherwise create a new Notification record
          const newRecord = await tx.notification.create({
            data: {
              recipientId: guardian.id,
              recipientType: 'GUARDIAN',
              channel: 'WHATSAPP',
              title: 'Absence Alert',
              body: message,
              status: 'QUEUED',
              branchId,
              metadata: {
                date,
                studentId,
                recipientPhone: normalizedPhone,
                attemptsMade: newAttemptNumber,
                isReserved: true,
                reservationToken: newReservationToken,
                lastAttemptAt: nowIso,
                correlationId,
              },
            },
          });

          return {
            shouldDispatch: true as const,
            recordId: newRecord.id,
            reservationToken: newReservationToken,
            attemptsMade: newAttemptNumber,
          };
        });

        if (!reservationResult.shouldDispatch) {
          this.logger.log(
            `Skipping dispatch for guardian ${guardian.id}: reason=${reservationResult.reason}`
          );
          continue;
        }

        // Call provider outside database transaction with client timeout via Promise.race
        let outcome: ProviderOutcome;
        try {
          const timeoutPromise = new Promise<never>((_, reject) =>
            setTimeout(() => reject(new Error('PROVIDER_TIMEOUT')), PROVIDER_TIMEOUT_MS)
          );
          const sendPromise = this.whatsappProvider.send({
            to: normalizedPhone,
            body: message,
            metadata: {
              correlationId,
              branchId,
              guardianId: guardian.id,
              studentId: student.id,
              date,
            },
          });

          const sendResult = await Promise.race([sendPromise, timeoutPromise]);
          outcome = resolveProviderOutcome(
            sendResult ? { success: true } : { success: false, error: 'Provider rejected message payload' }
          );
        } catch (err: any) {
          if (err?.message === 'PROVIDER_TIMEOUT') {
            outcome = resolveProviderOutcome('TIMEOUT');
          } else {
            outcome = resolveProviderOutcome(err instanceof Error ? err : new Error(String(err)));
          }
        }

        // Narrow metadata by outcome
        let status: NotificationStatus;
        let updateMetadata: Record<string, any>;

        switch (outcome.outcome) {
          case 'SUCCESS':
            status = 'SENT';
            updateMetadata = {
              deliveryStatus: 'SIMULATED',
              isSimulated: true,
              isReserved: false,
              reservationToken: null,
              error: null,
            };
            break;
          case 'DEFINITIVE_REJECTION':
            status = 'FAILED';
            updateMetadata = {
              failureType: 'DEFINITIVE_REJECTION',
              isAmbiguous: false,
              canRetry: false,
              isReserved: false,
              reservationToken: null,
              error: outcome.error,
            };
            definitiveErrors++;
            break;
          case 'AMBIGUOUS_TIMEOUT':
            status = 'FAILED';
            updateMetadata = {
              failureType: 'AMBIGUOUS_TIMEOUT',
              isAmbiguous: true,
              canRetry: true,
              isReserved: false,
              reservationToken: null,
              error: outcome.error,
              isExhausted: reservationResult.attemptsMade >= 3,
            };
            if (reservationResult.attemptsMade < 3) {
              retriableErrors++;
              errorDetails.push(`Guardian ${guardian.id}: ${outcome.error}`);
            }
            break;
          case 'UNCLASSIFIED_FAILURE':
            status = 'FAILED';
            updateMetadata = {
              failureType: 'UNCLASSIFIED_FAILURE',
              isAmbiguous: true,
              canRetry: true,
              isUnclassified: true,
              isReserved: false,
              reservationToken: null,
              error: outcome.error,
              isExhausted: reservationResult.attemptsMade >= 3,
            };
            if (reservationResult.attemptsMade < 3) {
              retriableErrors++;
              errorDetails.push(`Guardian ${guardian.id}: ${outcome.error}`);
            }
            break;
        }

        // Ownership-Aware Conditional Persistence (Fenced Token Write)
        const currentRecord = await this.prisma.notification.findUnique({
          where: { id: reservationResult.recordId },
        });
        const existingMeta = (currentRecord?.metadata as Record<string, any>) || {};

        const updateResult = await this.prisma.notification.updateMany({
          where: {
            id: reservationResult.recordId,
            branchId,
            metadata: {
              path: ['reservationToken'],
              equals: reservationResult.reservationToken,
            },
          },
          data: {
            status,
            metadata: {
              ...existingMeta,
              ...updateMetadata,
            },
          },
        });

        if (updateResult.count === 0) {
          this.logger.warn(
            `[FENCED_WRITE_DISCARDED] Worker with token ${reservationResult.reservationToken} was superseded for record ${reservationResult.recordId}`
          );
        }
      }

      // If there are retriable errors below the retry cap, rethrow to BullMQ for backoff
      if (retriableErrors > 0) {
        throw new Error(
          `Attendance alert job ${job.id} had ${retriableErrors} retriable failure(s): ${errorDetails.join('; ')}`
        );
      }

      return {
        success: true,
        guardiansProcessed: student.guardians.length,
        definitiveErrors,
      };
    });
  }
}
