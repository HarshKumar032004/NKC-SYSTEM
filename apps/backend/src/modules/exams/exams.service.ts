import {
  Injectable,
  Inject,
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

import { STORAGE_CLIENT } from '../storage/storage.module';
import { BulkMarksDto, CreateExamDto } from './dto/exams.dto';

export { BulkMarksDto };

@Injectable()
export class ExamsService {
  private readonly logger = new Logger(ExamsService.name);

  constructor(
    private readonly prisma: PrismaService,
    @Inject('REDIS_CLIENT') private readonly redis: Redis,
    private readonly configService: ConfigService,
    @Inject(STORAGE_CLIENT) private readonly s3Client: S3Client
  ) {}

  async saveMarks(branchId: string, examId: string, payload: BulkMarksDto) {
    const subject = await this.prisma.examSubject.findFirst({
      where: {
        id: payload.subjectId,
        examId,
        exam: { branchId },
      },
    });
    
    if (!subject) {
      throw new BadRequestException('Invalid subject for this exam.');
    }

    const uniqueStudentIds = Array.from(new Set(payload.marks.map((record) => record.studentId)));
    if (uniqueStudentIds.length > 0) {
      const validStudents = await this.prisma.student.findMany({
        where: {
          id: { in: uniqueStudentIds },
          branchId,
          deletedAt: null,
        },
        select: { id: true },
      });
      if (validStudents.length !== uniqueStudentIds.length) {
        throw new BadRequestException('One or more students do not belong to this branch.');
      }
    }

    // Validate marks
    for (const record of payload.marks) {
      if (record.marksObtained < 0 || record.marksObtained > subject.maxMarks) {
        throw new BadRequestException(`Marks for student ${record.studentId} exceed maximum allowed (${subject.maxMarks}).`);
      }
    }

    await this.prisma.$transaction(
      payload.marks.map(record =>
        this.prisma.examResult.upsert({
          where: {
            examId_studentId_subjectId: {
              examId,
              studentId: record.studentId,
              subjectId: payload.subjectId,
            }
          },
          create: {
            examId,
            studentId: record.studentId,
            subjectId: payload.subjectId,
            marksObtained: record.marksObtained,
            remarks: record.remarks,
          },
          update: {
            marksObtained: record.marksObtained,
            remarks: record.remarks,
          }
        })
      )
    );

    // Invalidate the rankings cache so it gets recalculated on next fetch
    await this.redis.del(`exam_rankings:${branchId}:${examId}`);

    return { success: true, count: payload.marks.length };
  }

  async calculateRankings(branchId: string, examId: string) {
    const cacheKey = `exam_rankings:${branchId}:${examId}`;
    const cached = await this.redis.get(cacheKey);
    if (cached) return JSON.parse(cached);

    const exam = await this.prisma.exam.findUnique({
      where: { id: examId, branchId },
      include: { subjects: true }
    });

    if (!exam) throw new NotFoundException('Exam not found');

    const results = await this.prisma.examResult.findMany({
      where: { examId, student: { branchId, deletedAt: null } },
      include: { subject: true, student: true }
    });

    // Group by student
    const studentAggregates: Record<string, { total: number, name: string }> = {};
    
    results.forEach(r => {
      if (!studentAggregates[r.studentId]) {
        studentAggregates[r.studentId] = { total: 0, name: `${r.student.firstName} ${r.student.lastName}` };
      }
      studentAggregates[r.studentId].total += r.marksObtained;
    });

    const students = Object.values(studentAggregates).sort((a, b) => b.total - a.total);
    
    let highest = 0;
    let lowest = exam.totalMarks;
    let totalSum = 0;

    students.forEach((s, idx) => {
      highest = Math.max(highest, s.total);
      lowest = Math.min(lowest, s.total);
      totalSum += s.total;
    });

    const average = students.length > 0 ? (totalSum / students.length) : 0;
    
    // Sort array to find median
    const sortedTotals = students.map(s => s.total).sort((a, b) => a - b);
    const mid = Math.floor(sortedTotals.length / 2);
    const median = sortedTotals.length % 2 !== 0 ? sortedTotals[mid] : ((sortedTotals[mid - 1] + sortedTotals[mid]) / 2);

    const rankings = {
      highest,
      lowest,
      average,
      median,
      students
    };

    await this.redis.set(cacheKey, JSON.stringify(rankings), 'EX', 3600); // cache for 1 hour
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
          doc.text(`${r.subject.name}: ${r.marksObtained} / ${r.subject.maxMarks}`);
          totalObtained += r.marksObtained;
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
    const { name, batchId, sessionId, examDate, subjects, invigilatorId } = payload;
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

    const session = await this.prisma.academicSession.findFirst({
      where: { id: effectiveSessionId, branchId },
      select: { id: true },
    });
    if (!session) {
      throw new NotFoundException('Selected academic session does not exist in this branch');
    }

    const totalMarks = subjects.reduce((sum, s) => sum + s.maxMarks, 0);

    return this.prisma.exam.create({
      data: {
        name,
        batchId,
        sessionId: effectiveSessionId,
        branchId,
        invigilatorId: invigilatorId || null,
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
        session: { select: { id: true, name: true, isCurrent: true } },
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
        batch: true,
        subjects: true,
        session: { select: { id: true, name: true, isCurrent: true } },
      },
      orderBy: { examDate: 'desc' },
      take: 100
    });
  }

  async getExam(branchId: string, examId: string) {
    const exam = await this.prisma.exam.findFirst({
      where: { id: examId, branchId },
      include: {
        batch: true,
        subjects: true,
        session: { select: { id: true, name: true, isCurrent: true } },
      },
    });
    if (!exam) throw new NotFoundException('Exam not found');
    return exam;
  }
}
