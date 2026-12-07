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
import { ExamStatus } from '@prisma/client';
import { EventEmitter2 } from '@nestjs/event-emitter';

import { STORAGE_CLIENT } from '../storage/storage.module';
import { BulkMarksDto, CreateExamDto, ExamResultEntryDto, SaveExamResultsDto } from './dto/exams.dto';
import { resolveGradeFromPercentage, roundPercentage } from '../../common/utils/grading.util';

export { BulkMarksDto, SaveExamResultsDto };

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
              course: { select: { id: true, name: true, code: true } },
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
      course: exam.batch?.course ?? null,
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
        : exam.status === ExamStatus.SCHEDULED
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
              course: { select: { id: true, name: true, code: true } },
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
    const student = await this.prisma.student.findFirst({
      where: { id: studentId, branchId, deletedAt: null },
      include: {
        course: { select: { id: true, name: true } },
        session: { select: { id: true, name: true } },
      },
    });
    const exam = await this.prisma.exam.findFirst({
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
    });

    if (!student || !exam) throw new NotFoundException('Data not found');

    const instituteSettings =
      (await (this.prisma as any).instituteSettings
        ?.findUnique?.({ where: { branchId } })
        .catch(() => null)) ?? null;

    const results = await this.prisma.examResult.findMany({
      where: { examId, studentId },
      include: { subject: true }
    });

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
        const courseName = (student as any).course?.name || null;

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
        if (courseName) {
          doc.text(`Course: ${courseName}`);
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
            course: { select: { id: true, name: true, code: true } },
            session: { select: { id: true, name: true, startDate: true, endDate: true, isCurrent: true } },
          },
        },
        session: { select: { id: true, name: true, startDate: true, endDate: true, isCurrent: true } },
        room: { select: RICH_ROOM_SELECT },
      },
    });
  }

  async listExams(branchId: string, sessionId?: string) {
    return this.prisma.exam.findMany({
      where: {
        branchId,
        ...(sessionId ? { sessionId } : {}),
      },
      include: {
        batch: {
          include: {
            course: { select: { id: true, name: true, code: true } },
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
    const exam = await this.prisma.exam.findFirst({
      where: { id: examId, branchId },
      include: {
        batch: {
          include: {
            course: { select: { id: true, name: true, code: true } },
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
}
