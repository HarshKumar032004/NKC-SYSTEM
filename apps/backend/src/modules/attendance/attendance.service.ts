import {
  Injectable,
  Inject,
  Optional,
  Logger,
  BadRequestException,
  ForbiddenException,
} from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { Redis } from 'ioredis';
import { AttendanceGateway } from './attendance.gateway';
import { AttendanceStatus, User } from '@prisma/client';
import { getDayOfWeekFromDate } from './day-helper';
import { InjectQueue } from '@nestjs/bullmq';
import { Queue } from 'bullmq';
import { Cron } from '@nestjs/schedule';
import { randomUUID } from 'crypto';
import { tenantAls } from '../../common/tenant/tenant.context';
import { isValidCalendarDate, normalizePhoneNumber } from './attendance-utils';

export { isValidCalendarDate, normalizePhoneNumber };

export interface BulkAttendanceDto {
  batchId: string;
  date: string; // ISO date string (YYYY-MM-DD)
  records: {
    studentId: string;
    status: AttendanceStatus;
    remarks?: string;
  }[];
}

function getReservationAge(lastAttemptAt: unknown): number {
  if (typeof lastAttemptAt !== 'string' || !lastAttemptAt.trim()) {
    return Infinity;
  }
  const parsed = Date.parse(lastAttemptAt);
  return Number.isNaN(parsed) ? Infinity : Date.now() - parsed;
}

@Injectable()
export class AttendanceService {
  private readonly logger = new Logger(AttendanceService.name);

  constructor(
    private readonly prisma: PrismaService,
    @Inject('REDIS_CLIENT') private readonly redis: Redis,
    private readonly gateway: AttendanceGateway,
    @Optional() @InjectQueue('attendance-alerts') private readonly attendanceAlertsQueue?: Queue
  ) {}

  /**
   * High-performance bulk attendance upsert.
   */
  async markBulkAttendance(branchId: string, payload: BulkAttendanceDto, user: User) {
    const { batchId, date, records } = payload;
    const dateObj = new Date(date);

    // RBAC: Only ADMINs or the assigned Teacher can mark attendance
    if ((user as any).role !== 'SUPER_ADMIN' && (user as any).role !== 'BRANCH_ADMIN') {
      const now = new Date();
      // Enforce IST time formatting regardless of server OS timezone
      const dateFormatter = new Intl.DateTimeFormat('en-CA', {
        timeZone: 'Asia/Kolkata',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
      });
      const todayISTString = dateFormatter.format(now);
      const reqDateString = dateFormatter.format(dateObj);

      // Ensure they are marking attendance for today
      if (reqDateString !== todayISTString) {
        throw new ForbiddenException('Teachers can only mark attendance for today (IST timezone).');
      }

      const currentDayOfWeek = getDayOfWeekFromDate(new Date(todayISTString));
      const currentTimeStr = now
        .toLocaleTimeString('en-US', { timeZone: 'Asia/Kolkata', hour12: false })
        .substring(0, 5); // "HH:mm"

      const userId = (user as any).id || (user as any).sub;
      const teacherProfile = await this.prisma.teacherProfile.findFirst({
        where: { userId, branchId },
        select: { id: true },
      });

      if (!teacherProfile) {
        throw new ForbiddenException('Teacher profile not found for this branch.');
      }

      // Find the active session for this teacher and batch today
      const session = await this.prisma.timetableSession.findFirst({
        where: {
          teacherId: teacherProfile.id,
          branchId,
          batchId,
          dayOfWeek: currentDayOfWeek,
        },
      });

      if (!session) {
        throw new ForbiddenException('You are not assigned to this class today.');
      }

      // Check time window: startTime to (endTime + 30 mins)
      const parseTime = (timeStr: string) => {
        const [hours, minutes] = timeStr.split(':').map(Number);
        return hours * 60 + minutes;
      };

      const currentMins = parseTime(currentTimeStr);
      const startMins = parseTime(session.startTime);
      const endMins = parseTime(session.endTime) + 30; // Allow marking up to 30 mins after class ends

      if (currentMins < startMins || currentMins > endMins) {
        const endH = Math.floor(endMins / 60) % 24;
        const endM = endMins % 60;
        const endStr = `${endH.toString().padStart(2, '0')}:${endM.toString().padStart(2, '0')}`;
        throw new ForbiddenException(
          `Attendance marking is locked. Window: ${session.startTime} to ${endStr} (IST)`
        );
      }
    }

    // Run rapid upserts in a single interactive transaction
    await this.prisma.$transaction(
      records.map((record) =>
        this.prisma.attendanceRecord.upsert({
          where: {
            studentId_date_batchId: {
              studentId: record.studentId,
              date: dateObj,
              batchId,
            },
          },
          create: {
            studentId: record.studentId,
            batchId,
            branchId,
            date: dateObj,
            status: record.status,
            remarks: record.remarks,
          },
          update: {
            status: record.status,
            remarks: record.remarks,
          },
        })
      )
    );

    // Invalidate/update cache
    const rollup = await this.calculateRollup(branchId, batchId, dateObj);
    const cacheKey = `attendance_rollup:${branchId}:${batchId}:${date}`;
    await this.redis.set(cacheKey, JSON.stringify(rollup), 'EX', 3600); // 1 hour

    // Emit live update
    this.gateway.emitAttendanceUpdate(branchId, batchId, { date, ...rollup });

    // Post-commit absent alert enqueuing strictly outside transaction
    let enqueuedAlerts = 0;
    let enqueueFailures = 0;
    const absentRecords = records.filter((r) => r.status === AttendanceStatus.ABSENT);

    if (this.attendanceAlertsQueue && absentRecords.length > 0) {
      for (const record of absentRecords) {
        const jobId = `attendance_alert__${branchId}__${record.studentId}__${date}`;
        try {
          await this.attendanceAlertsQueue.add(
            'send-absent-alert',
            {
              studentId: record.studentId,
              date,
              branchId,
              correlationId: `bulk_attendance__${branchId}__${batchId}__${date}`,
            },
            { jobId }
          );
          enqueuedAlerts++;
        } catch (err: any) {
          this.logger.warn(
            `[ATTENDANCE_ALERT_ENQUEUE_FAILED] Student ${record.studentId} date ${date}: ${err?.message}`
          );
          enqueueFailures++;
        }
      }
    }

    return { success: true, count: records.length, enqueuedAlerts, enqueueFailures };
  }

  /**
   * Reconciles absent alerts for a given branch and date.
   * Recipient-aware outbox reconciliation using hardened Redis mutex lock.
   */
  async reconcileAbsentAlerts(branchId: string, date: string) {
    if (!isValidCalendarDate(date)) {
      throw new BadRequestException(
        `Invalid calendar date: "${date}". Expected format YYYY-MM-DD within 2000-2099.`
      );
    }

    const lockKey = `lock:attendance_reconciliation:${branchId}:${date}`;
    const token = randomUUID();
    const lockTtlMs = 30000;
    const acquired = await this.redis.set(lockKey, token, 'PX', lockTtlMs, 'NX');

    if (!acquired) {
      this.logger.log(`Reconciliation already in progress for branch ${branchId} on date ${date}`);
      return { success: true, concurrentSkipped: true, message: 'Reconciliation already in progress' };
    }

    let leaseLost = false;
    let heartbeatTimer: NodeJS.Timeout | null = null;
    let isHeartbeatRunning = false;

    // Heartbeat renewal every 10s (non-overlapping)
    heartbeatTimer = setInterval(async () => {
      if (isHeartbeatRunning || leaseLost) return;
      isHeartbeatRunning = true;
      try {
        const extendScript = `
          if redis.call("get", KEYS[1]) == ARGV[1] then
            return redis.call("pexpire", KEYS[1], ARGV[2])
          else
            return 0
          end
        `;
        const result = await this.redis.eval(extendScript, 1, lockKey, token, String(lockTtlMs));
        if (result !== 1) {
          leaseLost = true;
          this.logger.warn(`[LEASE_LOST] Lost Redis lock lease during reconciliation for branch ${branchId}`);
        }
      } catch (err: any) {
        leaseLost = true;
        this.logger.error(`[HEARTBEAT_ERROR] Failed to renew lease for branch ${branchId}: ${err?.message}`);
      } finally {
        isHeartbeatRunning = false;
      }
    }, 10000);

    const checkLockOwner = async (): Promise<boolean> => {
      if (leaseLost) return false;
      try {
        const currentToken = await this.redis.get(lockKey);
        if (currentToken !== token) {
          leaseLost = true;
          return false;
        }
        return true;
      } catch {
        leaseLost = true;
        return false;
      }
    };

    let enqueued = 0;
    let skipped = 0;
    let errors = 0;
    const STALE_RESERVATION_THRESHOLD_MS = 300000; // 5 minutes

    try {
      const absentAttendance = await this.prisma.attendanceRecord.findMany({
        where: {
          branchId,
          date: new Date(date),
          status: AttendanceStatus.ABSENT,
        },
        select: { studentId: true },
      });

      // Deduplicate student IDs
      const uniqueStudentIds = Array.from(new Set(absentAttendance.map((a) => a.studentId)));

      for (const studentId of uniqueStudentIds) {
        if (!(await checkLockOwner())) {
          this.logger.warn(`Halting reconciliation early for branch ${branchId}: lock lease lost`);
          break;
        }

        try {
          const student = await this.prisma.student.findFirst({
            where: { id: studentId, branchId, deletedAt: null },
            include: {
              guardians: {
                orderBy: [{ isPrimary: 'desc' }, { createdAt: 'asc' }],
              },
            },
          });

          if (!student || student.status !== 'ENROLLED' || !student.guardians.length) {
            skipped++;
            continue;
          }

          const seenPhones = new Set<string>();
          let studentNeedsAlert = false;

          for (const guardian of student.guardians) {
            const rawPhone = guardian.phone;
            const normalizedPhone = normalizePhoneNumber(rawPhone);

            // Deduplicate primary vs secondary guardian with identical phone
            if (normalizedPhone) {
              if (seenPhones.has(normalizedPhone)) {
                continue; // Shared phone already covered by primary
              }
              seenPhones.add(normalizedPhone);
            }

            const matchingRecords = await this.prisma.notification.findMany({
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

            // 1. Terminal delivery check across all records
            const hasTerminalDelivery = matchingRecords.some(
              (r) =>
                r.status === 'DELIVERED' ||
                (r.status === 'SENT' && (r.metadata as any)?.deliveryStatus === 'SIMULATED')
            );
            if (hasTerminalDelivery) {
              continue; // Covered
            }

            // 2. Definitive rejection check across active records (e.g. INVALID_PHONE_FORMAT)
            const hasDefinitiveRejection = activeRecords.some(
              (r) => (r.metadata as any)?.failureType === 'DEFINITIVE_REJECTION'
            );
            if (hasDefinitiveRejection) {
              continue; // Permanently suppressed, covered
            }

            // 3. Live reservation check across active records
            const hasLiveReservation = activeRecords.some((r) => {
              if (r.status !== 'QUEUED' || (r.metadata as any)?.isReserved !== true) return false;
              const age = getReservationAge((r.metadata as any)?.lastAttemptAt);
              return age < STALE_RESERVATION_THRESHOLD_MS;
            });
            if (hasLiveReservation) {
              continue; // In-progress live attempt, covered
            }

            // 4. Retry budget exhaustion check
            const evaluationPool = activeRecords.length > 0 ? activeRecords : matchingRecords;
            const maxRecordedAttempts = evaluationPool.reduce((max, r) => {
              const attempts = (r.metadata as Record<string, any>)?.attemptsMade ?? 0;
              return Math.max(max, attempts);
            }, 0);
            const cumulativeAttempts = Math.max(maxRecordedAttempts, evaluationPool.length);
            const isExhausted =
              activeRecords.some((r) => (r.metadata as any)?.isExhausted === true) ||
              cumulativeAttempts >= 3;

            if (isExhausted) {
              continue; // Retry budget exhausted, covered
            }

            // If we reach here, this guardian is uncovered (or transient failure < 3, or stale reservation < 3)
            studentNeedsAlert = true;
            break;
          }

          if (!studentNeedsAlert) {
            skipped++;
            continue;
          }

          // Student needs alert! Check BullMQ job state
          if (!this.attendanceAlertsQueue) {
            skipped++;
            continue;
          }

          const jobId = `attendance_alert__${branchId}__${student.id}__${date}`;
          const existingJob = await this.attendanceAlertsQueue.getJob(jobId);

          if (existingJob) {
            const state = await existingJob.getState();
            if (state === 'active' || state === 'waiting' || state === 'delayed') {
              // In-flight job preserved
              skipped++;
              continue;
            }
            if (state === 'failed' || state === 'completed') {
              try {
                await existingJob.remove();
              } catch (removeErr: any) {
                this.logger.warn(`Failed to remove job ${jobId}: ${removeErr?.message}`);
              }
            }
          }

          await this.attendanceAlertsQueue.add(
            'send-absent-alert',
            {
              studentId: student.id,
              date,
              branchId,
              correlationId: `reconcile__${branchId}__${date}__${student.id}`,
            },
            { jobId, attempts: 1 }
          );
          enqueued++;
        } catch (studentErr: any) {
          errors++;
          this.logger.error(
            `[ReconciliationEnqueueError] Student ${studentId}: ${studentErr?.message}`
          );
        }
      }
    } finally {
      if (heartbeatTimer) clearInterval(heartbeatTimer);
      try {
        const releaseScript = `
          if redis.call("get", KEYS[1]) == ARGV[1] then
            return redis.call("del", KEYS[1])
          else
            return 0
          end
        `;
        await this.redis.eval(releaseScript, 1, lockKey, token);
      } catch (releaseErr: any) {
        this.logger.error(`Error releasing reconciliation lock ${lockKey}: ${releaseErr?.message}`);
      }
    }

    return {
      success: true,
      enqueued,
      skipped,
      errors,
    };
  }

  /**
   * Scheduled cron reconciliation running twice daily at 3:00 PM and 6:00 PM IST.
   */
  @Cron('0 15,18 * * *', { timeZone: 'Asia/Kolkata' })
  async handleScheduledReconciliation() {
    const dateFormatter = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Kolkata',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    });
    const today = dateFormatter.format(new Date());

    let activeBranches: { id: string; name: string }[] = [];
    try {
      activeBranches = await tenantAls.run({ bypassRls: true }, async () =>
        await this.prisma.branch.findMany({
          where: { isActive: true },
          select: { id: true, name: true },
          orderBy: { name: 'asc' },
        })
      );
    } catch (discoveryErr: any) {
      this.logger.error(
        `[ScheduledReconciliation] Active branch discovery failed: ${discoveryErr?.message}`
      );
      return;
    }

    this.logger.log(
      `[ScheduledReconciliation] Starting absent alert reconciliation for ${activeBranches.length} active branches on date ${today}`
    );

    for (const branch of activeBranches) {
      try {
        await tenantAls.run({ branchId: branch.id, bypassRls: false }, async () => {
          const result = await this.reconcileAbsentAlerts(branch.id, today);
          this.logger.log(
            `[ScheduledReconciliation] Branch ${branch.name} (${branch.id}) reconciled: ` +
              `enqueued=${result.enqueued ?? 0}, skipped=${result.skipped ?? 0}, errors=${result.errors ?? 0}`
          );
        });
      } catch (branchErr: any) {
        this.logger.error(
          `[ScheduledReconciliation] Failed reconciliation for branch ${branch.name} (${branch.id}): ${branchErr?.message}`
        );
      }
    }
  }

  /**
   * Retrieves batch attendance statistics. Checks Redis first.
   */
  async getBatchRollup(branchId: string, batchId: string, date: string) {
    const cacheKey = `attendance_rollup:${branchId}:${batchId}:${date}`;
    const cached = await this.redis.get(cacheKey);

    if (cached) {
      return JSON.parse(cached);
    }

    const dateObj = new Date(date);
    const rollup = await this.calculateRollup(branchId, batchId, dateObj);

    await this.redis.set(cacheKey, JSON.stringify(rollup), 'EX', 3600);
    return rollup;
  }

  async getRollupsBatch(branchId: string, batchIds: string[], date: string) {
    if (batchIds.length === 0) {
      return {};
    }

    const keys = batchIds.map((id) => `attendance_rollup:${branchId}:${id}:${date}`);
    const canMget = typeof (this.redis as any)?.mget === 'function';

    if (!canMget) {
      const results = await Promise.all(batchIds.map((id) => this.getBatchRollup(branchId, id, date)));
      const map: Record<string, any> = {};
      batchIds.forEach((id, index) => {
        map[id] = results[index];
      });
      return map;
    }

    const cachedValues = await this.redis.mget(...keys);
    const map: Record<string, any> = {};
    const missingIds: { id: string; key: string }[] = [];

    batchIds.forEach((id, idx) => {
      const raw = cachedValues[idx];
      if (raw) {
        try {
          map[id] = JSON.parse(raw);
          return;
        } catch {
          // Fall through to recompute malformed cache entry
        }
      }
      missingIds.push({ id, key: keys[idx] });
    });

    if (missingIds.length > 0) {
      const dateObj = new Date(date);
      const computed = await Promise.all(
        missingIds.map(async ({ id, key }) => {
          const rollup = await this.calculateRollup(branchId, id, dateObj);
          await this.redis.set(key, JSON.stringify(rollup), 'EX', 3600).catch(() => undefined);
          return { id, rollup };
        }),
      );
      for (const entry of computed) {
        map[entry.id] = entry.rollup;
      }
    }

    return map;
  }

  private async calculateRollup(branchId: string, batchId: string, dateObj: Date) {
    const stats = await this.prisma.attendanceRecord.groupBy({
      by: ['status'],
      where: {
        branchId,
        batchId,
        date: dateObj,
      },
      _count: {
        id: true,
      },
    });

    const rollup = {
      PRESENT: 0,
      ABSENT: 0,
      LATE: 0,
      EXCUSED: 0,
      TOTAL: 0,
    };

    stats.forEach((s) => {
      rollup[s.status] = s._count.id;
      rollup.TOTAL += s._count.id;
    });

    return rollup;
  }

  async getAttendanceRecords(branchId: string, batchId: string, date: string) {
    const dateObj = new Date(date);
    return this.prisma.attendanceRecord.findMany({
      where: {
        branchId,
        batchId,
        date: dateObj,
      },
      select: {
        studentId: true,
        status: true,
        remarks: true,
        createdAt: true,
      },
    });
  }

  async getTeacherSchedule(user: any, dateStr: string, requestedBranchId?: string) {
    const dateObj = new Date(dateStr);
    const dayOfWeek = getDayOfWeekFromDate(dateObj);

    const isAdmin = user.role === 'SUPER_ADMIN' || user.role === 'BRANCH_ADMIN';
    const activeBranchId =
      user.role === 'SUPER_ADMIN' && requestedBranchId ? requestedBranchId : user.branchId;
    const whereClause: any = { dayOfWeek, branchId: activeBranchId };

    if (isAdmin) {
      // Branch administrators remain restricted to their own branch. Super
      // admins may inspect the explicitly selected branch.
    } else {
      const userId = user.id || user.sub;
      const teacherProfile = await this.prisma.teacherProfile.findFirst({
        where: { userId, branchId: activeBranchId },
        select: { id: true },
      });
      if (!teacherProfile) {
        return [];
      }
      whereClause.teacherId = teacherProfile.id;
    }

    return this.prisma.timetableSession.findMany({
      where: whereClause,
      include: {
        batch: {
          select: {
            id: true,
            name: true,
            session: { select: { id: true, name: true, isCurrent: true } },
          },
        },
        room: {
          select: {
            id: true,
            name: true,
            roomType: true,
            floor: true,
            building: true,
            capacity: true,
            isActive: true,
          },
        },
      },
      orderBy: {
        startTime: 'asc',
      },
    });
  }
}
