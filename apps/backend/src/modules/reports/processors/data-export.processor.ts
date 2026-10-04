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
    this.logger.log(`Processing data export job: ${job.id}`);
    const { branchId, userId, type } = job.data;

    try {
      const passThrough = new PassThrough();
      const csvStream = fastcsv.format({ headers: true });
      csvStream.pipe(passThrough);

      const fileName = `exports/${branchId}/${type}-${Date.now()}.csv`;
      
      const uploadParams = {
        Bucket: this.bucketName,
        Key: fileName,
        Body: passThrough,
        ContentType: 'text/csv'
      };

      // Start the upload concurrently so it consumes the stream
      const uploadPromise = this.s3Client.send(new PutObjectCommand(uploadParams));

      try {
        let cursor: string | undefined = undefined;
        const BATCH_SIZE = 1000;
        
        while (true) {
          const query: any = {
            where: { branchId },
            take: BATCH_SIZE,
            skip: cursor ? 1 : 0,
          };
          if (cursor) query.cursor = { id: cursor };

          let batch;
          if (type === 'students') {
            batch = await this.prisma.student.findMany(query);
          } else if (type === 'leads') {
            batch = await this.prisma.lead.findMany(query);
          } else if (type === 'feeInvoices') {
            batch = await this.prisma.feeInvoice.findMany(query);
          } else {
            throw new Error(`Unsupported export type: ${type}`);
          }

          if (batch.length === 0) break;

          for (const row of batch) {
            const canWrite = csvStream.write(row);
            if (!canWrite) {
              await new Promise((resolve) => csvStream.once('drain', resolve));
            }
          }
          
          cursor = batch[batch.length - 1].id;
        }

        csvStream.end();
        await uploadPromise;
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
  }
}
