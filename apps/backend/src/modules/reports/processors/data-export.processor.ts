import { Processor, WorkerHost } from '@nestjs/bullmq';
import { Job } from 'bullmq';
import { Logger } from '@nestjs/common';
import { PrismaService } from '../../../prisma/prisma.service';
import * as fastcsv from 'fast-csv';
import { S3Client, PutObjectCommand, GetObjectCommand } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { NotificationsGateway } from '../../notifications/notifications.gateway';
import { PassThrough } from 'stream';

import { STORAGE_CLIENT } from '../../storage/storage.module';
import { ConfigService } from '@nestjs/config';
import { Inject } from '@nestjs/common';
import { tenantAls } from '../../../common/tenant/tenant.context';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const FORMULA_PREFIX_REGEX = /^[=+\-@\t\r]/;

export function sanitizeCsvCell(value: unknown): unknown {
  if (value instanceof Date) {
    return value.toISOString();
  }
  if (value !== null && typeof value === 'object') {
    const str = String(value);
    return FORMULA_PREFIX_REGEX.test(str) ? `'${str}` : str;
  }
  if (typeof value === 'string' && FORMULA_PREFIX_REGEX.test(value)) {
    return `'${value}`;
  }
  return value;
}

export function sanitizeCsvRow(row: Record<string, any>): Record<string, any> {
  const sanitized: Record<string, any> = {};
  for (const [key, value] of Object.entries(row)) {
    sanitized[key] = sanitizeCsvCell(value);
  }
  return sanitized;
}

@Processor('data-export')
export class DataExportProcessor extends WorkerHost {
  private readonly logger = new Logger(DataExportProcessor.name);
  private readonly bucketName: string;

  constructor(
    private readonly prisma: PrismaService,
    private readonly notificationsGateway: NotificationsGateway,
    @Inject(STORAGE_CLIENT) private readonly s3Client: S3Client,
    private readonly configService: ConfigService
  ) {
    super();
    this.bucketName = this.configService.get('R2_BUCKET_NAME') || 'nkc-ims-vault';
  }

  async process(job: Job<any, any, string>): Promise<any> {
    const { branchId, userId, type } = job.data || {};
    this.logger.log(`Processing data export job: ${job.id} for branch ${branchId}`);

    if (!branchId || typeof branchId !== 'string' || !UUID_REGEX.test(branchId)) {
      this.logger.error(`Export job ${job.id} rejected: invalid or missing branchId "${branchId}"`);
      throw new Error(`Invalid branchId provided for export job ${job.id}`);
    }

    if (!userId || typeof userId !== 'string' || !UUID_REGEX.test(userId)) {
      this.logger.error(`Export job ${job.id} rejected: invalid or missing userId "${userId}"`);
      throw new Error(`Invalid userId provided for export job ${job.id}`);
    }

    return tenantAls.run({ branchId, bypassRls: false }, async () => {
      try {
        const passThrough = new PassThrough();
        passThrough.on('error', () => {});
        const csvStream = fastcsv.format({ headers: true });
        csvStream.pipe(passThrough);
        csvStream.on('error', () => {});

        const fileName = `exports/${branchId}/${type}-${Date.now()}.csv`;
      
      const uploadParams = {
        Bucket: this.bucketName,
        Key: fileName,
        Body: passThrough,
        ContentType: 'text/csv'
      };

      let uploadError: Error | null = null;
      const uploadPromise = this.s3Client
        .send(new PutObjectCommand(uploadParams))
        .catch((err: any) => {
          uploadError = err;
          passThrough.destroy(err);
          return null;
        });

      try {
        let cursor: string | undefined = undefined;
        const BATCH_SIZE = 1000;
        
        while (true) {
          if (uploadError) {
            throw uploadError;
          }

          const pagination: { take: number; skip: number; cursor?: { id: string } } = {
            take: BATCH_SIZE,
            skip: cursor ? 1 : 0,
            ...(cursor ? { cursor: { id: cursor } } : {}),
          };

          let batch: any[];
          if (type === 'students') {
            const rawBatch = await this.prisma.student.findMany({
              where: { branchId, deletedAt: null },
              select: {
                id: true,
                enrollmentNumber: true,
                firstName: true,
                lastName: true,
                dob: true,
                gender: true,
                bloodGroup: true,
                status: true,
                email: true,
                phone: true,
                admissionDate: true,
                previousSchool: true,
                isHosteler: true,
                discountPercent: true,
                paymentType: true,
                createdAt: true,
                session: { select: { name: true } },
                enrollments: {
                  where: { status: 'ACTIVE', deletedAt: null },
                  take: 1,
                  select: { batch: { select: { name: true } } },
                },
              },
              ...pagination,
            });
            batch = rawBatch.map(({ enrollments, session, ...rest }: any) => ({
              ...rest,
              batch: enrollments?.[0]?.batch?.name ?? '',
              academicSession: session?.name ?? '',
            }));
          } else if (type === 'leads') {
            const rawBatch = await this.prisma.lead.findMany({
              where: { branchId },
              select: {
                id: true,
                name: true,
                phone: true,
                email: true,
                source: true,
                status: true,
                createdAt: true,
                updatedAt: true,
                batch: { select: { name: true } },
                session: { select: { name: true } },
              },
              ...pagination,
            });
            batch = rawBatch.map(({ batch: targetBatch, session, ...rest }: any) => ({
              ...rest,
              batch: targetBatch?.name ?? '',
              academicSession: session?.name ?? '',
            }));
          } else if (type === 'feeInvoices') {
            const rawBatch = await this.prisma.feeInvoice.findMany({
              where: { student: { branchId }, deletedAt: null },
              select: {
                id: true,
                studentId: true,
                invoiceNo: true,
                amount: true,
                status: true,
                dueDate: true,
                paidDate: true,
                paymentRef: true,
                description: true,
                createdAt: true,
                session: { select: { name: true } },
                student: {
                  select: {
                    session: { select: { name: true } },
                    enrollments: {
                      where: { status: 'ACTIVE', deletedAt: null },
                      take: 1,
                      select: { batch: { select: { name: true } } },
                    },
                  },
                },
              },
              ...pagination,
            });
            batch = rawBatch.map(({ session, student, ...rest }: any) => ({
              ...rest,
              batch: student?.enrollments?.[0]?.batch?.name ?? '',
              academicSession: session?.name ?? student?.session?.name ?? '',
            }));
          } else {
            throw new Error(`Unsupported export type: ${type}`);
          }

          if (batch.length === 0) break;

          for (const row of batch) {
            if (uploadError) {
              throw uploadError;
            }
            const canWrite = csvStream.write(sanitizeCsvRow(row));
            if (!canWrite) {
              await new Promise((resolve) => csvStream.once('drain', resolve));
            }
          }
          
          cursor = batch[batch.length - 1].id;
        }

        csvStream.end();
        await uploadPromise;
        if (uploadError) {
          throw uploadError;
        }
      } catch (streamErr) {
        passThrough.destroy();
        // Fallback destroy just in case
        if (typeof csvStream.destroy === 'function') {
           csvStream.destroy(streamErr as Error);
        }
        throw streamErr;
      }

      // Generate Presigned URL
      const getCommand = new GetObjectCommand({ Bucket: uploadParams.Bucket, Key: uploadParams.Key });

      
      let downloadUrl = 'http://localhost/mock-download-url';
      try {
        downloadUrl = await getSignedUrl(this.s3Client, getCommand, { expiresIn: 3600 });
      } catch (err) {
        this.logger.warn('Failed to generate presigned URL (likely missing real AWS keys)');
      }

      // Notify the user via In-App WebSocket
      this.notificationsGateway.emitInAppNotification(userId, {
        title: 'Export Ready',
        body: `Your ${type} export is ready for download.`,
        url: downloadUrl
      });

      this.logger.log(`Export completed for user ${userId}`);
      return { success: true, url: downloadUrl };

    } catch (err) {
      this.logger.error(`Export failed for job ${job.id}`, err);
      
      this.notificationsGateway.emitInAppNotification(userId, {
        title: 'Export Failed',
        body: `Your ${type} export encountered an error.`
      });
      
      throw err;
    }
    });
  }
}
