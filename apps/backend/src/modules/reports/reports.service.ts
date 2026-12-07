import { Injectable, Logger, Inject } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { InjectQueue } from '@nestjs/bullmq';
import { Queue } from 'bullmq';
import { Cron, CronExpression } from '@nestjs/schedule';
import { OnEvent } from '@nestjs/event-emitter';
import { Redis } from 'ioredis';
import { REDIS_CLIENT } from '../../redis/redis.module';
import { roundPercentage } from '../../common/utils/grading.util';

@Injectable()
export class ReportsService {
  private readonly logger = new Logger(ReportsService.name);
  static readonly KPI_CACHE_PREFIX = 'dashboard:kpis:';
  static readonly KPI_CACHE_TTL = 60; // 60 seconds short-TTL cache

  constructor(
    private readonly prisma: PrismaService,
    @InjectQueue('data-export') private readonly exportQueue: Queue,
    @Inject(REDIS_CLIENT) private readonly redis: Redis,
  ) {}

  async getDashboardKpis(branchId: string) {
    const cacheKey = `${ReportsService.KPI_CACHE_PREFIX}${branchId}`;

    // 1. Attempt cache retrieval
    try {
      const cached = await this.redis.get(cacheKey);
      if (cached) {
        this.logger.debug(`Cache HIT for dashboard KPIs: ${branchId}`);
        return JSON.parse(cached);
      }
    } catch (err: any) {
      this.logger.warn(`Redis KPI cache read error for branch ${branchId}: ${err?.message}`);
    }

    // 2. Cache miss: compute KPIs
    try {
      const startOfMonth = new Date();
      startOfMonth.setDate(1);
      startOfMonth.setHours(0, 0, 0, 0);

      const days = ['SUNDAY', 'MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY', 'FRIDAY', 'SATURDAY'];
      const currentDay = days[new Date().getDay()] as any;

      const [
        financialSummary,
        academicFunnel,
        attendanceTrends,
        totalStudents,
        activeLeads,
        feeInvoices,
        upcomingExams,
        todayClasses,
        pendingFees,
        recentNotices,
        recentAdmissions
      ] = await Promise.all([
        this.prisma.$queryRaw`SELECT * FROM mv_branch_financial_summary WHERE branch_id = ${branchId}::uuid ORDER BY month ASC LIMIT 12;`,
        this.prisma.$queryRaw`SELECT * FROM mv_academic_funnel WHERE branch_id = ${branchId}::uuid;`,
        this.prisma.$queryRaw`SELECT * FROM mv_attendance_trends WHERE branch_id = ${branchId}::uuid ORDER BY week ASC LIMIT 12;`,
        this.prisma.student.count({ where: { branchId, status: 'ENROLLED', deletedAt: null } }),
        this.prisma.lead.count({ where: { branchId, status: { in: ['NEW', 'CONTACTED'] } } }),
        this.prisma.feeInvoice.findMany({ where: { student: { branchId, deletedAt: null }, deletedAt: null, status: 'PAID', paidDate: { gte: startOfMonth } }, select: { amount: true } }),
        this.prisma.exam.findMany({ where: { branchId, examDate: { gte: new Date() }, status: 'SCHEDULED' }, orderBy: { examDate: 'asc' }, take: 3, select: { id: true, name: true, examDate: true, batch: { select: { id: true, name: true } } } }),
        this.prisma.timetableSession.findMany({
          where: { branchId, dayOfWeek: currentDay },
          orderBy: { startTime: 'asc' },
          select: {
            id: true,
            startTime: true,
            endTime: true,
            batch: {
              select: {
                id: true,
                name: true,
                session: { select: { id: true, name: true, isCurrent: true } },
              },
            },
            teacher: { select: { name: true } },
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
        }),
        this.prisma.feeInvoice.findMany({ where: { student: { branchId, deletedAt: null }, deletedAt: null, status: 'PENDING' }, orderBy: { amount: 'desc' }, take: 5, select: { id: true, amount: true, dueDate: true, student: { select: { firstName: true, lastName: true } } } }),
        this.prisma.notice.findMany({ where: { createdBy: { branchId } }, orderBy: { publishedAt: 'desc' }, take: 3, select: { id: true, title: true, body: true, audience: true, publishedAt: true, expiresAt: true } }),
        this.prisma.student.findMany({ where: { branchId, status: 'ENROLLED', deletedAt: null }, orderBy: { admissionDate: 'desc' }, take: 5, select: { id: true, firstName: true, lastName: true, admissionDate: true, enrollments: { where: { deletedAt: null }, select: { batch: { select: { name: true } } } } } })
      ]);

      const revenueThisMonth = feeInvoices.reduce((sum, inv) => sum + Number(inv.amount), 0);

      const result = {
        financialSummary,
        academicFunnel,
        attendanceTrends,
        realtime: {
          totalStudents,
          activeLeads,
          revenueThisMonth,
          upcomingExams,
          todayClasses,
          pendingFees,
          recentNotices,
          recentAdmissions
        }
      };

      // Store in Redis with short TTL
      try {
        await this.redis.set(cacheKey, JSON.stringify(result), 'EX', ReportsService.KPI_CACHE_TTL);
        this.logger.debug(`Cached dashboard KPIs for branch: ${branchId} (TTL: ${ReportsService.KPI_CACHE_TTL}s)`);
      } catch (err: any) {
        this.logger.warn(`Redis KPI cache write error for branch ${branchId}: ${err?.message}`);
      }

      return result;
    } catch (err) {
      this.logger.error('Failed to query KPIs. Ensure materialized views are created.', err);
      // Fallback for UI during dev if view is not migrated yet
      
      // We still want to return real-time stats even if views fail
      try {
        const startOfMonth = new Date();
        startOfMonth.setDate(1);
        startOfMonth.setHours(0, 0, 0, 0);

        const days = ['SUNDAY', 'MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY', 'FRIDAY', 'SATURDAY'];
        const currentDay = days[new Date().getDay()] as any;

        const [
          totalStudents,
          activeLeads,
          feeInvoices,
          upcomingExams,
          todayClasses,
          pendingFees,
          recentNotices,
          recentAdmissions
        ] = await Promise.all([
          this.prisma.student.count({ where: { branchId, status: 'ENROLLED', deletedAt: null } }),
          this.prisma.lead.count({ where: { branchId, status: { in: ['NEW', 'CONTACTED'] } } }),
          this.prisma.feeInvoice.findMany({ where: { student: { branchId, deletedAt: null }, deletedAt: null, status: 'PAID', paidDate: { gte: startOfMonth } }, select: { amount: true } }),
          this.prisma.exam.findMany({ where: { branchId, examDate: { gte: new Date() }, status: 'SCHEDULED' }, orderBy: { examDate: 'asc' }, take: 3, select: { id: true, name: true, examDate: true, batch: { select: { id: true, name: true } } } }),
          this.prisma.timetableSession.findMany({
            where: { branchId, dayOfWeek: currentDay },
            orderBy: { startTime: 'asc' },
            select: {
              id: true,
              startTime: true,
              endTime: true,
              batch: {
                select: {
                  id: true,
                  name: true,
                  session: { select: { id: true, name: true, isCurrent: true } },
                },
              },
              teacher: { select: { name: true } },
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
          }),
          this.prisma.feeInvoice.findMany({ where: { student: { branchId, deletedAt: null }, deletedAt: null, status: 'PENDING' }, orderBy: { amount: 'desc' }, take: 5, select: { id: true, amount: true, dueDate: true, student: { select: { firstName: true, lastName: true } } } }),
          this.prisma.notice.findMany({ where: { createdBy: { branchId } }, orderBy: { publishedAt: 'desc' }, take: 3, select: { id: true, title: true, body: true, audience: true, publishedAt: true, expiresAt: true } }),
          this.prisma.student.findMany({ where: { branchId, status: 'ENROLLED', deletedAt: null }, orderBy: { admissionDate: 'desc' }, take: 5, select: { id: true, firstName: true, lastName: true, admissionDate: true, enrollments: { where: { deletedAt: null }, select: { batch: { select: { name: true } } } } } })
        ]);

        const revenueThisMonth = feeInvoices.reduce((sum, inv) => sum + Number(inv.amount), 0);

        const fallbackResult = {
          financialSummary: [],
          academicFunnel: [],
          attendanceTrends: [],
          realtime: {
            totalStudents,
            activeLeads,
            revenueThisMonth,
            upcomingExams,
            todayClasses,
            pendingFees,
            recentNotices,
            recentAdmissions
          }
        };

        // Also cache fallback results for shorter duration (60s) or normal TTL
        try {
          await this.redis.set(cacheKey, JSON.stringify(fallbackResult), 'EX', 60);
        } catch {
          // ignore cache write error on fallback
        }

        return fallbackResult;
      } catch (innerErr) {
        return {
          financialSummary: [],
          academicFunnel: [],
          attendanceTrends: [],
          realtime: {
            totalStudents: 0,
            activeLeads: 0,
            revenueThisMonth: 0,
            upcomingExams: [],
            todayClasses: [],
            pendingFees: [],
            recentNotices: [],
            recentAdmissions: []
          }
        };
      }
    }
  }

  @OnEvent('dashboard.kpis.invalidate', { async: true })
  async handleKpisInvalidateEvent(payload?: { branchId?: string }): Promise<void> {
    await this.invalidateDashboardKpis(payload?.branchId);
  }

  async invalidateDashboardKpis(branchId?: string): Promise<void> {
    try {
      if (branchId) {
        const cacheKey = `${ReportsService.KPI_CACHE_PREFIX}${branchId}`;
        await this.redis.del(cacheKey);
        this.logger.debug(`Invalidated dashboard KPI cache for branch: ${branchId}`);
      } else {
        // Safe cursor-based iteration: never assume a single scan returns all keys
        let cursor = '0';
        let totalDeleted = 0;
        do {
          const [nextCursor, keys] = await this.redis.scan(
            cursor,
            'MATCH',
            `${ReportsService.KPI_CACHE_PREFIX}*`,
            'COUNT',
            100
          );
          cursor = nextCursor;
          if (keys.length > 0) {
            await this.redis.del(...keys);
            totalDeleted += keys.length;
          }
        } while (cursor !== '0');
        this.logger.debug(`Invalidated all dashboard KPI caches (${totalDeleted} keys deleted)`);
      }
    } catch (err: any) {
      this.logger.warn(`Failed to invalidate dashboard KPI cache: ${err?.message}`);
    }
  }

  async triggerDataExport(payload: any) {
    this.logger.log(`Queueing data export for user ${payload.userId}`);
    await this.exportQueue.add('export-job', payload);
  }

  async getAcademicPerformance(branchId: string, sessionId?: string, batchId?: string) {
    const exams = await this.prisma.exam.findMany({
      where: {
        branchId,
        ...(sessionId ? { sessionId } : {}),
        ...(batchId ? { batchId } : {}),
      },
      include: {
        session: { select: { id: true, name: true, isCurrent: true } },
        batch: {
          select: {
            id: true,
            name: true,
            course: { select: { id: true, name: true, code: true } },
            _count: { select: { enrollments: { where: { status: 'ACTIVE', deletedAt: null } } } },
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
          },
        },
        subjects: true,
        results: {
          where: {
            student: { branchId, deletedAt: null },
          },
          include: {
            subject: { select: { id: true, name: true, maxMarks: true, passingMarks: true } },
          },
        },
      },
      orderBy: { examDate: 'desc' },
      take: 100,
    });

    const subjectStatsMap = new Map<
      string,
      {
        subjectName: string;
        examIds: Set<string>;
        attempts: number;
        passedCount: number;
        pctSum: number;
      }
    >();

    let totalStudentsEvaluated = 0;
    let totalPassedStudents = 0;
    let pctSumAllExams = 0;
    let totalResultRows = 0;

    const examSummaries = exams.map((exam) => {
      const totalExamMax = exam.subjects.reduce((sum, s) => sum + s.maxMarks, 0) || exam.totalMarks;
      const byStudent = new Map<
        string,
        { totalObtained: number; passedAll: boolean }
      >();

      for (const r of exam.results) {
        totalResultRows += 1;
        const isAbsent = Boolean((r as any).isAbsent);
        const obtained = isAbsent ? 0 : Number(r.marksObtained ?? 0);
        const subjPassed = !isAbsent && obtained >= r.subject.passingMarks;

        const st = byStudent.get(r.studentId) ?? { totalObtained: 0, passedAll: true };
        st.totalObtained += obtained;
        if (!subjPassed) st.passedAll = false;
        byStudent.set(r.studentId, st);

        const subjKey = r.subject.name.trim().toLowerCase();
        const subjStat = subjectStatsMap.get(subjKey) ?? {
          subjectName: r.subject.name,
          examIds: new Set<string>(),
          attempts: 0,
          passedCount: 0,
          pctSum: 0,
        };
        subjStat.examIds.add(exam.id);
        subjStat.attempts += 1;
        if (subjPassed) subjStat.passedCount += 1;
        subjStat.pctSum += roundPercentage(obtained, r.subject.maxMarks);
        subjectStatsMap.set(subjKey, subjStat);
      }

      const studentEntries = Array.from(byStudent.values());
      const evaluated = studentEntries.length;
      const percentages = studentEntries.map((s) => roundPercentage(s.totalObtained, totalExamMax));
      const passed = studentEntries.filter((s) => s.passedAll).length;
      const avgPct =
        evaluated > 0
          ? Math.round((percentages.reduce((a, b) => a + b, 0) / evaluated) * 10) / 10
          : 0;
      const highestPct = evaluated > 0 ? Math.max(...percentages) : 0;
      const lowestPct = evaluated > 0 ? Math.min(...percentages) : 0;
      const passRate = evaluated > 0 ? Math.round((passed / evaluated) * 1000) / 10 : 0;

      totalStudentsEvaluated += evaluated;
      totalPassedStudents += passed;
      pctSumAllExams += percentages.reduce((a, b) => a + b, 0);

      return {
        examId: exam.id,
        name: exam.name,
        examDate: exam.examDate,
        status: exam.status,
        totalMarks: totalExamMax,
        session: exam.session ?? null,
        batch: exam.batch
          ? { id: exam.batch.id, name: exam.batch.name }
          : null,
        course: exam.batch?.course ?? null,
        room: exam.room ?? null,
        enrolledCount: exam.batch?._count?.enrollments ?? 0,
        studentsEvaluated: evaluated,
        passCount: passed,
        passRate,
        averagePercentage: avgPct,
        highestPercentage: highestPct,
        lowestPercentage: lowestPct,
      };
    });

    const subjectAverages = Array.from(subjectStatsMap.values())
      .map((s) => ({
        subjectName: s.subjectName,
        examCount: s.examIds.size,
        attempts: s.attempts,
        averagePercentage: s.attempts > 0 ? Math.round((s.pctSum / s.attempts) * 10) / 10 : 0,
        passRate: s.attempts > 0 ? Math.round((s.passedCount / s.attempts) * 1000) / 10 : 0,
      }))
      .sort((a, b) => b.averagePercentage - a.averagePercentage);

    const overallAveragePercentage =
      totalStudentsEvaluated > 0
        ? Math.round((pctSumAllExams / totalStudentsEvaluated) * 10) / 10
        : 0;
    const overallPassRate =
      totalStudentsEvaluated > 0
        ? Math.round((totalPassedStudents / totalStudentsEvaluated) * 1000) / 10
        : 0;

    return {
      summary: {
        totalExams: exams.length,
        evaluatedSubmissions: totalStudentsEvaluated,
        totalResultRows,
        averagePercentage: overallAveragePercentage,
        passRate: overallPassRate,
      },
      exams: examSummaries,
      subjectAverages,
    };
  }

  @Cron(CronExpression.EVERY_HOUR)
  async refreshMaterializedViews() {
    this.logger.log('Starting hourly refresh of materialized views...');
    try {
      // Check if views exist before trying to refresh to prevent noisy errors
      const result: { matviewname: string }[] = await this.prisma.$queryRawUnsafe(`
        SELECT matviewname FROM pg_matviews WHERE matviewname = 'mv_branch_financial_summary';
      `);
      
      if (result.length === 0) {
        this.logger.warn('Materialized views do not exist yet. Skipping refresh.');
        return;
      }

      // CONCURRENTLY requires a unique index on the materialized view
      await this.prisma.$executeRawUnsafe(`REFRESH MATERIALIZED VIEW CONCURRENTLY mv_branch_financial_summary;`);
      await this.prisma.$executeRawUnsafe(`REFRESH MATERIALIZED VIEW CONCURRENTLY mv_academic_funnel;`);
      await this.prisma.$executeRawUnsafe(`REFRESH MATERIALIZED VIEW CONCURRENTLY mv_attendance_trends;`);
      this.logger.log('Materialized views refreshed successfully.');

      // Invalidate all cached dashboard KPIs so fresh materialized views are served immediately
      await this.invalidateDashboardKpis();
    } catch (err: any) {
      if (err.code === 'P2010' && err.message.includes('42P01')) {
        this.logger.warn('Materialized views missing (42P01). Run migrations.');
      } else {
        this.logger.error('Failed to refresh materialized views.', err);
      }
    }
  }
}
