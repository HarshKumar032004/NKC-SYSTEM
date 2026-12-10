import {
  Injectable,
  Inject,
  Optional,
  BadRequestException,
  NotFoundException,
  ServiceUnavailableException,
  BadGatewayException,
  InternalServerErrorException,
  Logger,
} from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { Redis } from 'ioredis';
import { S3Client, PutObjectCommand, GetObjectCommand } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import PDFDocument from 'pdfkit';
import { ConfigService } from '@nestjs/config';
import { AuditAction, ExamStatus } from '@prisma/client';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { Cron, CronExpression } from '@nestjs/schedule';
import { tenantAls } from '../../common/tenant/tenant.context';

import { STORAGE_CLIENT } from '../storage/storage.module';
import {
  BulkMarksDto,
  CreateExamDto,
  ExamResultEntryDto,
  SaveExamResultsDto,
  UploadCsvMarksDto,
} from './dto/exams.dto';
import { resolveGradeFromPercentage, roundPercentage } from '../../common/utils/grading.util';
import {
  generateMarksCsvTemplate,
  getIstTodayStartAsUtcDate,
  validateAndMapCsvMarksRows,
} from './exam-analytics.util';

export { BulkMarksDto, SaveExamResultsDto, UploadCsvMarksDto };

const RICH_ROOM_SELECT = {
  id: true,
  name: true,
  capacity: true,
  roomType: true,
  floor: true,
  building: true,
  facilities: true,
  isActive: true,
  isArchived: true,
} as const;

@Injectable()
export class ExamsService {
  private readonly logger = new Logger(ExamsService.name);
  private readonly examSyncTimestamps = new Map<string, number>();

  constructor(
    private readonly prisma: PrismaService,
    @Inject('REDIS_CLIENT') private readonly redis: Redis,
    private readonly configService: ConfigService,
    @Inject(STORAGE_CLIENT) private readonly s3Client: S3Client,
    @Optional() private readonly eventEmitter?: EventEmitter2,
  ) {}

  async getMarksRoster(branchId: string, examId: string) {
    const gradeScaleDelegate = (this.prisma as any).gradeScale;
    const [exam, existingResults, gradeScales] = await Promise.all([
      this.prisma.exam.findFirst({
        where: { id: examId, branchId },
        include: {
          session: {
            select: { id: true, name: true, startDate: true, endDate: true, isCurrent: true },
          },
          batch: {
            include: {
              session: {
                select: { id: true, name: true, startDate: true, endDate: true, isCurrent: true },
              },
            },
          },
          room: { select: RICH_ROOM_SELECT },
          subjects: { orderBy: { name: 'asc' } },
        },
      }),
      this.prisma.examResult.findMany({
        where: {
          examId,
          student: { branchId, deletedAt: null },
        },
      }),
      gradeScaleDelegate?.findMany
        ? gradeScaleDelegate.findMany({ where: { branchId } })
        : Promise.resolve([]),
    ]);

    if (!exam) {
      throw new NotFoundException('Exam not found in this branch');
    }

    const enrollments = await this.prisma.enrollment.findMany({
      where: {
        batchId: exam.batchId,
        status: 'ACTIVE',
        deletedAt: null,
        ...(exam.sessionId
          ? { OR: [{ sessionId: exam.sessionId }, { sessionId: null }] }
          : {}),
        student: {
          branchId,
          deletedAt: null,
          status: 'ENROLLED',
        },
      },
      include: {
        student: {
          select: {
            id: true,
            firstName: true,
            lastName: true,
            enrollmentNumber: true,
            email: true,
            phone: true,
          },
        },
      },
      orderBy: [
        { student: { firstName: 'asc' } },
        { student: { lastName: 'asc' } },
        { student: { enrollmentNumber: 'asc' } },
      ],
    });

    const resultMap = new Map<string, (typeof existingResults)[number]>();
    for (const r of existingResults) {
      resultMap.set(`${r.studentId}:${r.subjectId}`, r);
    }

    const totalExamMaxMarks = exam.subjects.reduce((sum, s) => sum + s.maxMarks, 0) || exam.totalMarks;

    const rosterStudents = enrollments.map((enrollment, idx) => {
      const st = enrollment.student;
      const resultsBySubject: Record<
        string,
        {
          marksObtained: number;
          isAbsent: boolean;
          remarks: string | null;
        }
      > = {};

      let totalObtained = 0;
      let enteredSubjectsCount = 0;
      let passedEntered = true;

      for (const subj of exam.subjects) {
        const res = resultMap.get(`${st.id}:${subj.id}`);
        if (res) {
          const isAbsent = Boolean((res as any).isAbsent);
          const marksObtained = isAbsent ? 0 : Number(res.marksObtained);
          Object.defineProperty(resultsBySubject, subj.id, {
            value: {
              marksObtained,
              isAbsent,
              remarks: res.remarks ?? null,
            },
            enumerable: true,
            configurable: true,
          });
          enteredSubjectsCount += 1;
          totalObtained += marksObtained;
          if (isAbsent || marksObtained < subj.passingMarks) {
            passedEntered = false;
          }
        }
      }

      const percentage = roundPercentage(totalObtained, totalExamMaxMarks);
      const allSubjectsEntered = exam.subjects.length > 0 && enteredSubjectsCount === exam.subjects.length;

      return {
        id: st.id,
        rollOrder: idx + 1,
        firstName: st.firstName,
        lastName: st.lastName,
        enrollmentNumber: st.enrollmentNumber,
        results: resultsBySubject,
        enteredSubjectsCount,
        totalObtained: Math.round(totalObtained * 100) / 100,
        totalMaxMarks: totalExamMaxMarks,
        percentage,
        grade: enteredSubjectsCount > 0 ? resolveGradeFromPercentage(percentage, gradeScales) : null,
        passed: enteredSubjectsCount > 0 ? passedEntered : null,
        allSubjectsEntered,
      };
    });

    return {
      exam: {
        id: exam.id,
        name: exam.name,
        examDate: exam.examDate,
        totalMarks: totalExamMaxMarks,
        status: exam.status,
        batchId: exam.batchId,
        sessionId: exam.sessionId ?? exam.batch?.sessionId ?? null,
        roomId: exam.roomId ?? null,
      },
      session: exam.session ?? exam.batch?.session ?? null,
      batch: exam.batch
        ? { id: exam.batch.id, name: exam.batch.name }
        : null,
      room: exam.room ?? null,
      subjects: exam.subjects,
      students: rosterStudents,
    };
  }

  private async persistExamEntries(
    branchId: string,
    examId: string,
    entries: ExamResultEntryDto[],
    publish?: boolean,
  ) {
    const exam = await this.prisma.exam.findFirst({
      where: { id: examId, branchId },
      include: { subjects: true },
    });
    if (!exam) {
      throw new NotFoundException('Exam not found in this branch');
    }

    const subjectById = new Map(exam.subjects.map((s) => [s.id, s]));
    for (const entry of entries) {
      const subject = subjectById.get(entry.subjectId);
      if (!subject) {
        throw new BadRequestException(`Subject ${entry.subjectId} does not belong to exam "${exam.name}".`);
      }
      const isAbsent = Boolean(entry.isAbsent);
      const numericMarks = isAbsent ? 0 : Number(entry.marksObtained);
      if (!Number.isFinite(numericMarks) || numericMarks < 0 || numericMarks > subject.maxMarks) {
        throw new BadRequestException(
          `Marks for student ${entry.studentId} in "${subject.name}" must be between 0 and ${subject.maxMarks}.`,
        );
      }
    }

    const uniqueStudentIds = Array.from(new Set(entries.map((record) => record.studentId)));
    if (uniqueStudentIds.length > 0) {
      const validStudents = await this.prisma.student.findMany({
        where: {
          id: { in: uniqueStudentIds },
          branchId,
          deletedAt: null,
        },
        select: { id: true, firstName: true, lastName: true },
      });
      if (validStudents.length !== uniqueStudentIds.length) {
        throw new BadRequestException('One or more students do not belong to this branch or have been deleted.');
      }

      const enrollmentDelegate = (this.prisma as any).enrollment;
      if (enrollmentDelegate?.findMany) {
        const activeEnrollments = await enrollmentDelegate.findMany({
          where: {
            batchId: exam.batchId,
            studentId: { in: uniqueStudentIds },
            status: 'ACTIVE',
            deletedAt: null,
          },
          select: { studentId: true },
        });
        const enrolledSet = new Set(activeEnrollments.map((e: any) => e.studentId));
        const unenrolled = validStudents.filter((s) => !enrolledSet.has(s.id));
        if (unenrolled.length > 0) {
          throw new BadRequestException(
            `Student "${unenrolled[0].firstName} ${unenrolled[0].lastName}" is not actively enrolled in this exam's batch.`,
          );
        }
      }
    }

    const nextStatus =
      publish === true
        ? ExamStatus.PUBLISHED
        : exam.status === ExamStatus.SCHEDULED || exam.status === ExamStatus.DONE
          ? ExamStatus.MARKING
          : exam.status;

    await this.prisma.$transaction(async (tx) => {
      for (const entry of entries) {
        const isAbsent = Boolean(entry.isAbsent);
        const marksValue = isAbsent ? 0 : Math.round(Number(entry.marksObtained) * 100) / 100;
        await tx.examResult.upsert({
          where: {
            examId_studentId_subjectId: {
              examId,
              studentId: entry.studentId,
              subjectId: entry.subjectId,
            },
          },
          create: {
            examId,
            studentId: entry.studentId,
            subjectId: entry.subjectId,
            marksObtained: marksValue,
            isAbsent,
            remarks: entry.remarks ?? null,
          },
          update: {
            marksObtained: marksValue,
            isAbsent,
            remarks: entry.remarks ?? null,
          },
        });
      }

      if (nextStatus !== exam.status && (tx as any).exam?.update) {
        await (tx as any).exam.update({
          where: { id: examId },
          data: { status: nextStatus },
        });
      }
    });

    await this.redis.del(`exam_rankings:${branchId}:${examId}`);
    try {
      this.eventEmitter?.emit('dashboard.kpis.invalidate', { branchId });
    } catch {
      // Non-fatal invalidation failure
    }

    return { success: true, count: entries.length, status: nextStatus };
  }

  async saveMarks(branchId: string, examId: string, payload: BulkMarksDto) {
    const entries: ExamResultEntryDto[] = payload.marks.map((record) => ({
      studentId: record.studentId,
      subjectId: payload.subjectId,
      marksObtained: record.marksObtained,
      isAbsent: record.isAbsent,
      remarks: record.remarks,
    }));
    return this.persistExamEntries(branchId, examId, entries, payload.publish);
  }

  async saveExamResults(branchId: string, examId: string, payload: SaveExamResultsDto) {
    return this.persistExamEntries(branchId, examId, payload.entries, payload.publish);
  }

  async calculateRankings(branchId: string, examId: string) {
    const cacheKey = `exam_rankings:${branchId}:${examId}`;
    const cached = await this.redis.get(cacheKey);
    if (cached) return JSON.parse(cached);

    const gradeScaleDelegate = (this.prisma as any).gradeScale;
    const [exam, results, gradeScales] = await Promise.all([
      this.prisma.exam.findFirst({
        where: { id: examId, branchId },
        include: {
          subjects: true,
          session: { select: { id: true, name: true, isCurrent: true } },
          batch: {
            select: {
              id: true,
              name: true,
            },
          },
          room: { select: RICH_ROOM_SELECT },
        },
      }),
      this.prisma.examResult.findMany({
        where: { examId, student: { branchId, deletedAt: null } },
        include: { subject: true, student: true },
      }),
      gradeScaleDelegate?.findMany
        ? gradeScaleDelegate.findMany({ where: { branchId } })
        : Promise.resolve([]),
    ]);

    if (!exam) throw new NotFoundException('Exam not found');

    const totalExamMaxMarks = exam.subjects.reduce((sum, s) => sum + s.maxMarks, 0) || exam.totalMarks;

    const studentMap = new Map<
      string,
      {
        id: string;
        enrollmentNumber: string;
        name: string;
        total: number;
        maxMarks: number;
        passed: boolean;
        absentCount: number;
        subjectResults: Array<{
          subjectId: string;
          subjectName: string;
          marksObtained: number;
          maxMarks: number;
          passingMarks: number;
          isAbsent: boolean;
          passed: boolean;
        }>;
      }
    >();

    for (const r of results) {
      const existing = studentMap.get(r.studentId) ?? {
        id: r.studentId,
        enrollmentNumber: r.student.enrollmentNumber,
        name: `${r.student.firstName} ${r.student.lastName}`.trim(),
        total: 0,
        maxMarks: totalExamMaxMarks,
        passed: true,
        absentCount: 0,
        subjectResults: [],
      };
      const isAbsent = Boolean((r as any).isAbsent);
      const obtained = isAbsent ? 0 : Number(r.marksObtained ?? 0);
      const subjectPassed = !isAbsent && obtained >= r.subject.passingMarks;
      if (!subjectPassed) existing.passed = false;
      if (isAbsent) existing.absentCount += 1;
      existing.total += obtained;
      existing.subjectResults.push({
        subjectId: r.subjectId,
        subjectName: r.subject.name,
        marksObtained: obtained,
        maxMarks: r.subject.maxMarks,
        passingMarks: r.subject.passingMarks,
        isAbsent,
        passed: subjectPassed,
      });
      studentMap.set(r.studentId, existing);
    }

    const sortedStudents = Array.from(studentMap.values())
      .sort((a, b) => b.total - a.total)
      .map((s, idx) => {
        const roundedTotal = Math.round(s.total * 100) / 100;
        const percentage = roundPercentage(roundedTotal, s.maxMarks);
        return {
          ...s,
          rank: idx + 1,
          total: roundedTotal,
          percentage,
          grade: resolveGradeFromPercentage(percentage, gradeScales),
        };
      });

    let highest = 0;
    let lowest = sortedStudents.length > 0 ? totalExamMaxMarks : 0;
    let totalSum = 0;

    for (const s of sortedStudents) {
      highest = Math.max(highest, s.total);
      lowest = Math.min(lowest, s.total);
      totalSum += s.total;
    }

    const average = sortedStudents.length > 0 ? Math.round((totalSum / sortedStudents.length) * 100) / 100 : 0;

    const sortedTotals = sortedStudents.map((s) => s.total).sort((a, b) => a - b);
    let median = 0;
    if (sortedTotals.length > 0) {
      const mid = Math.floor(sortedTotals.length / 2);
      median =
        sortedTotals.length % 2 !== 0
          ? sortedTotals[mid]
          : (sortedTotals[mid - 1] + sortedTotals[mid]) / 2;
    }

    const rankings = {
      highest,
      lowest,
      average,
      median: Math.round(median * 100) / 100,
      students: sortedStudents,
    };

    await this.redis.set(cacheKey, JSON.stringify(rankings), 'EX', 3600);
    return rankings;
  }

  async generateReportCardPdf(branchId: string, examId: string, studentId: string) {
    const [student, exam, instituteSettings, results] = await Promise.all([
      this.prisma.student.findFirst({
        where: { id: studentId, branchId, deletedAt: null },
        include: {
          session: { select: { id: true, name: true } },
        },
      }),
      this.prisma.exam.findFirst({
        where: { id: examId, branchId },
        include: {
          subjects: true,
          session: { select: { id: true, name: true } },
          batch: {
            select: {
              id: true,
              name: true,
              session: { select: { id: true, name: true } },
            },
          },
        },
      }),
      (this.prisma as any).instituteSettings
        ?.findUnique?.({ where: { branchId } })
        .catch(() => null) ?? Promise.resolve(null),
      this.prisma.examResult.findMany({
        where: { examId, studentId },
        include: { subject: true },
      }),
    ]);

    if (!student || !exam) throw new NotFoundException('Data not found');

    return new Promise((resolve, reject) => {
      let isSettled = false;
      let timer: NodeJS.Timeout | null = null;

      const safeReject = (err: any) => {
        if (!isSettled) {
          isSettled = true;
          if (timer) clearTimeout(timer);
          reject(err);
        }
      };
      const safeResolve = (val: any) => {
        if (!isSettled) {
          isSettled = true;
          if (timer) clearTimeout(timer);
          resolve(val);
        }
      };

      timer = setTimeout(() => {
        safeReject(new InternalServerErrorException('Report card generation timed out'));
      }, 30000);
      if (typeof timer.unref === 'function') {
        timer.unref();
      }

      const doc = new PDFDocument({ margin: 50 });
      const buffers: Buffer[] = [];

      doc.on('data', buffers.push.bind(buffers));

      doc.on('error', (pdfErr: any) => {
        this.logger.error(`PDF generation stream error: ${pdfErr?.message}`, pdfErr?.stack);
        safeReject(new InternalServerErrorException('Failed to generate report card document'));
      });

      doc.on('end', async () => {
        // Guard against post-rejection execution (e.g. if stream error fired before end)
        if (isSettled) return;

        try {
          const pdfData = Buffer.concat(buffers);
          const fileKey = `report-cards/${branchId}/${examId}/${studentId}.pdf`;
          
          try {
            await this.s3Client.send(new PutObjectCommand({
              Bucket: this.configService.get('R2_BUCKET_NAME') || 'nkc-ims-vault',
              Key: fileKey,
              Body: pdfData,
              ContentType: 'application/pdf',
            }));
          } catch (uploadErr: any) {
            this.logger.error(`Failed to upload report card to R2: ${uploadErr?.message}`, uploadErr?.stack);
            return safeReject(
              new ServiceUnavailableException(
                'Object storage upload failed. Report card generation is temporarily unavailable.'
              )
            );
          }

          if (isSettled) return;

          try {
            const url = await getSignedUrl(
              this.s3Client,
              new GetObjectCommand({
                Bucket: this.configService.get('R2_BUCKET_NAME') || 'nkc-ims-vault',
                Key: fileKey
              }),
              { expiresIn: 3600 }
            );

            safeResolve({ url });
          } catch (signingErr: any) {
            this.logger.error(`Failed to generate presigned URL for report card: ${signingErr?.message}`, signingErr?.stack);
            return safeReject(
              new BadGatewayException('Failed to generate secure download link for report card')
            );
          }
        } catch (endErr: any) {
          this.logger.error(`Unexpected report card processing error: ${endErr?.message}`, endErr?.stack);
          safeReject(new InternalServerErrorException('Failed to generate report card document'));
        }
      });

      try {
        // Draw PDF
        const sessionName =
          (exam as any).session?.name ||
          (exam as any).batch?.session?.name ||
          (student as any).session?.name ||
          null;
        const batchName = (exam as any).batch?.name || null;

        if (instituteSettings?.displayName) {
          doc.fontSize(16).text(instituteSettings.displayName, { align: 'center' });
          const metaLine = [
            instituteSettings.address,
            instituteSettings.supportPhone,
            instituteSettings.supportEmail,
          ]
            .filter(Boolean)
            .join(' • ');
          if (metaLine) {
            doc.fontSize(9).text(metaLine, { align: 'center' });
          }
          doc.moveDown(0.4);
        }
        doc.fontSize(20).text('Report Card', { align: 'center' });
        doc.moveDown();
        doc.fontSize(14).text(`Name: ${student.firstName} ${student.lastName}`);
        doc.text(`Enrollment No: ${student.enrollmentNumber}`);
        if (batchName) {
          doc.text(`Batch: ${batchName}`);
        }
        if (sessionName) {
          doc.text(`Academic Session: ${sessionName}`);
        }
        doc.text(`Exam: ${exam.name} (${exam.examDate.toISOString().split('T')[0]})`);
        doc.moveDown();

        doc.fontSize(12);
        let totalObtained = 0;
        results.forEach(r => {
          if ((r as any).isAbsent) {
            doc.text(`${r.subject.name}: Absent / ${r.subject.maxMarks}`);
          } else {
            doc.text(`${r.subject.name}: ${r.marksObtained} / ${r.subject.maxMarks}`);
            totalObtained += r.marksObtained;
          }
        });

        doc.moveDown();
        doc.fontSize(14).text(`Total: ${totalObtained} / ${exam.totalMarks}`);
        
        const percentage = exam.totalMarks > 0 ? (totalObtained / exam.totalMarks) * 100 : 0;
        doc.text(`Percentage: ${percentage.toFixed(2)}%`);

        doc.end();
      } catch (renderErr: any) {
        this.logger.error(`Failed to render report card PDF: ${renderErr?.message}`, renderErr?.stack);
        safeReject(new InternalServerErrorException('Failed to generate report card document'));
      }
    });
  }

  // Basic CRUD for frontend
  async createExam(branchId: string, payload: CreateExamDto) {
    const { name, batchId, sessionId, examDate, subjects, invigilatorId, roomId } = payload;
    for (const s of subjects) {
      if (s.passingMarks > s.maxMarks) {
        throw new BadRequestException(`Passing marks for subject "${s.name}" cannot exceed max marks (${s.maxMarks}).`);
      }
    }

    const batch = await this.prisma.batch.findFirst({
      where: { id: batchId, branchId },
      select: { id: true, sessionId: true },
    });
    if (!batch) {
      throw new NotFoundException('Selected batch does not exist in this branch');
    }

    const effectiveSessionId = sessionId || batch.sessionId;
    if (!effectiveSessionId) {
      throw new BadRequestException(
        'Academic Session (sessionId) is required because the selected batch has no linked session.',
      );
    }

    const [session, room] = await Promise.all([
      this.prisma.academicSession.findFirst({
        where: { id: effectiveSessionId, branchId },
        select: { id: true },
      }),
      roomId
        ? this.prisma.room.findFirst({
            where: { id: roomId, branchId, isArchived: false },
            select: { id: true, isActive: true, name: true },
          })
        : Promise.resolve(null),
    ]);
    if (!session) {
      throw new NotFoundException('Selected academic session does not exist in this branch');
    }
    if (roomId && !room) {
      throw new NotFoundException('Selected room does not exist in this branch');
    }
    if (room && !room.isActive) {
      throw new BadRequestException(`Room "${room.name}" is currently inactive and cannot host an exam.`);
    }

    const totalMarks = subjects.reduce((sum, s) => sum + s.maxMarks, 0);
    this.examSyncTimestamps.delete(branchId);

    return this.prisma.exam.create({
      data: {
        name,
        batchId,
        sessionId: effectiveSessionId,
        branchId,
        invigilatorId: invigilatorId || null,
        roomId: roomId || null,
        examDate: new Date(examDate),
        totalMarks,
        status: ExamStatus.SCHEDULED,
        subjects: {
          create: subjects.map((s) => ({
            name: s.name,
            maxMarks: s.maxMarks,
            passingMarks: s.passingMarks
          }))
        }
      },
      include: {
        subjects: true,
        batch: {
          include: {
            session: { select: { id: true, name: true, startDate: true, endDate: true, isCurrent: true } },
          },
        },
        session: { select: { id: true, name: true, startDate: true, endDate: true, isCurrent: true } },
        room: { select: RICH_ROOM_SELECT },
      },
    });
  }

  /**
   * Automatically marks overdue SCHEDULED exams (strictly before today in IST Asia/Kolkata) as DONE.
   * Respects a 30-second branch cooldown when invoked from read endpoints unless force = true.
   */
  async syncOverdueScheduledExams(
    branchId?: string,
    options?: { force?: boolean; now?: Date },
  ): Promise<number> {
    const updateManyFn = (this.prisma as any).exam?.updateMany;
    if (typeof updateManyFn !== 'function') {
      return 0;
    }

    const cacheKey = branchId || '__ALL__';
    const now = options?.now ?? new Date();
    if (!options?.force && branchId) {
      const lastSync = this.examSyncTimestamps.get(cacheKey);
      if (lastSync && Date.now() - lastSync < 30_000) {
        return 0;
      }
    }

    const istTodayStart = getIstTodayStartAsUtcDate(now);
    const res = await this.prisma.exam.updateMany({
      where: {
        ...(branchId ? { branchId } : {}),
        status: ExamStatus.SCHEDULED,
        examDate: { lt: istTodayStart },
      },
      data: {
        status: ExamStatus.DONE,
      },
    });

    if (branchId) {
      this.examSyncTimestamps.set(cacheKey, Date.now());
    }
    return Number(res?.count ?? 0);
  }

  /**
   * Hourly + midnight-IST cron sweep converting any past-date SCHEDULED exam across all branches to DONE.
   */
  @Cron('5 0 * * *', { timeZone: 'Asia/Kolkata' })
  @Cron(CronExpression.EVERY_HOUR)
  async handleScheduledExamAutoDoneSweep() {
    try {
      const updatedCount = await tenantAls.run(
        { bypassRls: true, requestId: `cron-exam-done-${Date.now()}` },
        async () => this.syncOverdueScheduledExams(undefined, { force: true }),
      );
      if (updatedCount > 0) {
        this.logger.log(`[ExamAutoDone] Transitioned ${updatedCount} past-date SCHEDULED exam(s) to DONE.`);
      }
    } catch (err: any) {
      this.logger.warn(`[ExamAutoDone] Cron sweep skipped: ${err?.message}`);
    }
  }

  async listExams(branchId: string, sessionId?: string, status?: ExamStatus) {
    await this.syncOverdueScheduledExams(branchId);

    return this.prisma.exam.findMany({
      where: {
        branchId,
        ...(sessionId ? { sessionId } : {}),
        ...(status ? { status } : {}),
      },
      include: {
        batch: {
          include: {
            session: { select: { id: true, name: true, startDate: true, endDate: true, isCurrent: true } },
          },
        },
        subjects: true,
        session: { select: { id: true, name: true, startDate: true, endDate: true, isCurrent: true } },
        room: { select: RICH_ROOM_SELECT },
        _count: { select: { results: true } },
      },
      orderBy: { examDate: 'desc' },
      take: 100
    });
  }

  async getExam(branchId: string, examId: string) {
    await this.syncOverdueScheduledExams(branchId);

    const exam = await this.prisma.exam.findFirst({
      where: { id: examId, branchId },
      include: {
        batch: {
          include: {
            session: { select: { id: true, name: true, startDate: true, endDate: true, isCurrent: true } },
          },
        },
        subjects: true,
        session: { select: { id: true, name: true, startDate: true, endDate: true, isCurrent: true } },
        room: { select: RICH_ROOM_SELECT },
      },
    });
    if (!exam) throw new NotFoundException('Exam not found');
    return exam;
  }

  /**
   * Generates a UTF-8 CSV template pre-populated with every enrolled student in the exam's Session + Batch.
   */
  async getMarksTemplateCsv(branchId: string, examId: string, subjectId?: string) {
    const roster = await this.getMarksRoster(branchId, examId);
    if (subjectId && !roster.subjects.some((s) => s.id === subjectId)) {
      throw new BadRequestException('Selected subject does not belong to this exam.');
    }

    const csvContent = generateMarksCsvTemplate({
      exam: {
        id: roster.exam.id,
        name: roster.exam.name,
        subjects: roster.subjects,
      },
      students: roster.students,
      subjectId,
    });
    const safeSlug = roster.exam.name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 48);

    return {
      filename: `${safeSlug || 'exam'}-marks-template.csv`,
      csvContent,
    };
  }

  /**
   * Parses, validates (dryRun preview), and atomically saves bulk exam marks from CSV with AuditLog recording.
   */
  async uploadMarksCsv(
    branchId: string,
    examId: string,
    dto: UploadCsvMarksDto,
    actor?: { id?: string; name?: string | null; email?: string | null; role?: string | null; ip?: string; userAgent?: string },
  ) {
    const roster = await this.getMarksRoster(branchId, examId);
    if (dto.subjectId && !roster.subjects.some((s) => s.id === dto.subjectId)) {
      throw new BadRequestException('Selected subject does not belong to this exam.');
    }

    const parsed = validateAndMapCsvMarksRows({
      csvContent: dto.csvContent,
      subjects: roster.subjects,
      rosterStudents: roster.students,
      explicitSubjectId: dto.subjectId,
    });

    const dryRun = dto.dryRun !== false;
    const totalExamMaxMarks =
      roster.subjects.reduce((sum, s) => sum + s.maxMarks, 0) || roster.exam.totalMarks;

    if (dryRun) {
      return {
        examId: roster.exam.id,
        examTitle: roster.exam.name,
        maxMarks: totalExamMaxMarks,
        dryRun: true,
        totalRows: parsed.previewRows.length,
        validCount: parsed.validCount,
        errorCount: parsed.errorCount,
        committedCount: 0,
        status: roster.exam.status,
        previewRows: parsed.previewRows,
      };
    }

    if (parsed.errorCount > 0 && !dto.skipInvalid) {
      const sampleErrors = parsed.previewRows
        .filter((r) => !r.valid)
        .slice(0, 3)
        .map((r) => `Row ${r.rowNumber}: ${r.error}`)
        .join(' | ');
      throw new BadRequestException(
        `CSV contains ${parsed.errorCount} validation error(s). ${sampleErrors}`,
      );
    }

    if (parsed.validEntries.length === 0) {
      throw new BadRequestException('No valid student marks rows found to save.');
    }

    const saveResult = await this.persistExamEntries(
      branchId,
      examId,
      parsed.validEntries,
      dto.publish,
    );

    if (actor?.id && typeof (this.prisma as any).auditLog?.create === 'function') {
      const uniqueStudentsUpdated = new Set(parsed.validEntries.map((e) => e.studentId)).size;
      await (this.prisma as any).auditLog.create({
        data: {
          userId: actor.id,
          branchId,
          actorName: actor.name || actor.email || 'Staff',
          actorRole: actor.role ?? null,
          module: 'EXAMS',
          action: AuditAction.EXAM_MARKS_CSV_UPLOADED,
          entity: 'Exam',
          entityId: examId,
          summary: `Uploaded CSV marks for "${roster.exam.name}" (${uniqueStudentsUpdated} student(s), ${parsed.validEntries.length} subject mark entries)`,
          newData: {
            examId,
            examName: roster.exam.name,
            batchId: roster.batch?.id ?? roster.exam.batchId,
            batchName: roster.batch?.name ?? null,
            fileName: dto.fileName || 'marks.csv',
            countUpdated: parsed.validEntries.length,
            studentsUpdated: uniqueStudentsUpdated,
            status: saveResult.status,
          },
          ipAddress: actor.ip ?? null,
          userAgent: actor.userAgent ?? null,
        },
      });
    }

    return {
      examId: roster.exam.id,
      examTitle: roster.exam.name,
      maxMarks: totalExamMaxMarks,
      dryRun: false,
      totalRows: parsed.previewRows.length,
      validCount: parsed.validCount,
      errorCount: parsed.errorCount,
      committedCount: parsed.validEntries.length,
      status: saveResult.status,
      previewRows: parsed.previewRows,
    };
  }
}
