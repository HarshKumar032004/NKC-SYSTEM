import { Injectable, NotFoundException, BadRequestException, Inject, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { AlertsService } from '../alerts/alerts.service';
import { PrismaService } from '../../prisma/prisma.service';
import { Prisma, PaymentMethod, PaymentStatus, InstallmentStatus, AuditAction, User } from '@prisma/client';
import PDFDocument from 'pdfkit';
import { S3Client, PutObjectCommand, GetObjectCommand } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { STORAGE_CLIENT } from '../storage/storage.module';
import { maskPii } from '../../utils/mask-pii.util';
import { Redis } from 'ioredis';
import { EventEmitter2 } from '@nestjs/event-emitter';

import { CreateFeeStructureDto } from './dto/fees.dto';

@Injectable()
export class FeesService {
  private readonly logger = new Logger(FeesService.name);
  private readonly bucketName: string;

  constructor(
    private readonly prisma: PrismaService,
    @Inject(STORAGE_CLIENT) private readonly s3Client: S3Client,
    private readonly configService: ConfigService,
    @Inject('REDIS_CLIENT') private readonly redis: Redis,
    private readonly alertsService: AlertsService,
    private readonly eventEmitter: EventEmitter2,
  ) {
    this.bucketName = this.configService.get('R2_BUCKET_NAME') || 'nkc-ims-vault';
  }

  async getFeeStructures(branchId: string, sessionId?: string) {
    return this.prisma.feeStructure.findMany({
      where: {
        branchId,
        isArchived: false,
        ...(sessionId ? { sessionId } : {}),
      },
      include: {
        session: { select: { id: true, name: true, isCurrent: true } },
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  async createFeeStructure(branchId: string, data: CreateFeeStructureDto) {
    const session = await this.prisma.academicSession.findFirst({
      where: { id: data.sessionId, branchId },
      select: { id: true },
    });
    if (!session) {
      throw new NotFoundException('Academic session not found in this branch');
    }

    return this.prisma.feeStructure.create({
      data: {
        name: data.name,
        totalAmount: data.totalAmount,
        sessionId: data.sessionId,
        branchId,
      },
      include: {
        session: { select: { id: true, name: true, isCurrent: true } },
      },
    });
  }

  async getFeeLedger(branchId: string, sessionId?: string) {
    // Lean select: fetch only the fields required by the branch fee ledger
    return this.prisma.student.findMany({
      where: {
        branchId,
        deletedAt: null,
        ...(sessionId ? { sessionId } : {}),
      },
      select: {
        id: true,
        firstName: true,
        lastName: true,
        enrollmentNumber: true,
        phone: true,
        courseId: true,
        sessionId: true,
        course: { select: { id: true, name: true } },
        session: { select: { id: true, name: true, isCurrent: true } },
        feeInstallments: {
          select: {
            id: true,
            feeStructureId: true,
            amountDue: true,
            amountPaid: true,
            dueDate: true,
            status: true,
          },
          orderBy: { dueDate: 'asc' },
        },
      },
      orderBy: { createdAt: 'desc' },
      take: 100,
    });
  }

  async getStudentLedger(studentId: string, branchId: string) {
    const [student, feeInstallments, paymentTransactions] = await Promise.all([
      this.prisma.student.findFirst({
        where: { id: studentId, branchId, deletedAt: null },
        select: {
          id: true,
          firstName: true,
          lastName: true,
          enrollmentNumber: true,
          phone: true,
          email: true,
          status: true,
          isHosteler: true,
          discountPercent: true,
          paymentType: true,
          branchId: true,
          courseId: true,
          sessionId: true,
          course: { select: { id: true, name: true } },
          session: { select: { id: true, name: true, isCurrent: true } },
          createdAt: true,
        },
      }),
      this.prisma.feeInstallment.findMany({
        where: {
          studentId,
          student: { branchId, deletedAt: null },
        },
        select: {
          id: true,
          studentId: true,
          feeStructureId: true,
          dueDate: true,
          amountDue: true,
          amountPaid: true,
          status: true,
          createdAt: true,
          updatedAt: true,
          feeStructure: {
            select: {
              id: true,
              name: true,
              totalAmount: true,
            },
          },
        },
        orderBy: { dueDate: 'asc' },
      }),
      this.prisma.paymentTransaction.findMany({
        where: { studentId, branchId },
        select: {
          id: true,
          studentId: true,
          branchId: true,
          amount: true,
          paymentMethod: true,
          referenceNumber: true,
          status: true,
          createdAt: true,
          receipt: {
            select: {
              id: true,
              receiptNumber: true,
              documentUrl: true,
              createdAt: true,
            },
          },
        },
        orderBy: { createdAt: 'desc' },
      }),
    ]);

    if (!student) throw new NotFoundException('Student not found');
    return {
      ...student,
      feeInstallments,
      paymentTransactions,
    };
  }

  async processPayment(
    studentId: string,
    installmentId: string,
    amount: number, // Must be in cents
    method: PaymentMethod,
    referenceNumber: string | null,
    user: User,
    auditContext?: { ip?: string; userAgent?: string },
    activeBranchId?: string
  ) {
    if (amount <= 0) throw new BadRequestException('Amount must be greater than 0');

    const effectiveBranchId = activeBranchId || user.branchId;
    if (!effectiveBranchId) {
      throw new BadRequestException('Branch ID is required for payment processing');
    }

    let retries = 3;
    while (retries > 0) {
      try {
        const paymentResult = await this.prisma.$transaction(async (tx) => {
          // 1. Fetch Installment
          const installment = await tx.feeInstallment.findFirst({
            where: {
              id: installmentId,
              studentId,
              student: { branchId: effectiveBranchId, deletedAt: null },
            },
          });

          if (!installment) throw new NotFoundException('Fee Installment not found');

          // 2. Validate Amount
          const remainingDue = installment.amountDue - installment.amountPaid;
          
          // Enforce full payment of the remaining installment to prevent underpayment vulnerabilities
          if (amount !== remainingDue) {
            void this.alertsService
              .sendSecurityAlert(
                'Payment Anomaly Detected',
                `A partial payment attempt was made which is disabled by system policy.`,
                { studentId, installmentId, amountAttempted: amount, remainingDue }
              )
              .catch((alertErr) =>
                this.logger.error('Failed to send background payment alert', alertErr)
              );
            throw new BadRequestException(`Partial payments are disabled. Payment amount (${amount}) must exactly match the remaining due (${remainingDue})`);
          }

          // 3 & 4 & 5. Create PaymentTransaction, update Installment, and allocate Receipt sequence concurrently
          const newPaidAmount = installment.amountPaid + amount;
          let newStatus = installment.status;

          if (newPaidAmount === installment.amountDue) {
            newStatus = InstallmentStatus.PAID;
          } else if (newPaidAmount > 0) {
            newStatus = InstallmentStatus.PARTIALLY_PAID;
          }

          const currentYear = new Date().getFullYear();
          const seqKey = `seq:receipt:${effectiveBranchId}:${currentYear}`;

          const resolveReceiptSeq = async () => {
            let seqNum = await this.redis.incr(seqKey);
            if (seqNum === 1) {
              const receiptCount = await tx.receipt.count({
                where: {
                  createdAt: {
                    gte: new Date(`${currentYear}-01-01T00:00:00.000Z`),
                  },
                },
              });
              await this.redis.set(seqKey, receiptCount + 1);
              seqNum = receiptCount + 1;
            }
            return seqNum;
          };

          const [transaction, , seqNumber] = await Promise.all([
            tx.paymentTransaction.create({
              data: {
                studentId,
                branchId: effectiveBranchId,
                amount,
                paymentMethod: method,
                referenceNumber,
                status: PaymentStatus.SUCCESS,
              },
            }),
            tx.feeInstallment.update({
              where: { id: installmentId },
              data: { amountPaid: newPaidAmount, status: newStatus },
            }),
            resolveReceiptSeq(),
          ]);

          const seq = seqNumber.toString().padStart(4, '0');
          const branchCode = effectiveBranchId.substring(0, 4).toUpperCase();
          const receiptNumber = `REC/${branchCode}/${currentYear}/${seq}`;

          // 6 & 7. Create Receipt DB entry and Audit Log concurrently
          const [receipt] = await Promise.all([
            tx.receipt.create({
              data: {
                transactionId: transaction.id,
                receiptNumber,
              },
            }),
            tx.auditLog.create({
              data: {
                userId: user.id,
                action: AuditAction.CREATE,
                entity: 'PaymentTransaction',
                entityId: transaction.id,
                newData: JSON.stringify({ amount, receiptNumber, branchId: effectiveBranchId }),
                ipAddress: auditContext?.ip || null,
                userAgent: auditContext?.userAgent || null,
              },
            }),
          ]);

          return { transaction, receipt };
        }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });

        try {
          this.eventEmitter.emit('dashboard.kpis.invalidate', { branchId: effectiveBranchId });
        } catch {
          // Non-fatal cache invalidation error
        }

        return paymentResult;
      } catch (error: any) {
        // Handle serialization failure (P2034) or unique constraint violation (P2002)
        if (error.code === 'P2034' || error.code === 'P2002') {
          retries--;
          if (retries === 0) {
            throw new BadRequestException('System is experiencing high load. Could not process payment. Please try again.');
          }
          // Loop continues to retry
        } else {
          throw error;
        }
      }
    }
    throw new Error('Unreachable');
  }

  async generateAndUploadReceiptPdf(receiptId: string, studentId: string) {
    const receipt = await this.prisma.receipt.findUnique({
      where: { id: receiptId },
      include: {
        transaction: {
          include: { student: true, branch: true }
        }
      }
    });

    if (!receipt) throw new NotFoundException('Receipt not found');

    const pdfBuffer = await this.buildPdfBuffer(receipt);
    
    // Upload to S3
    const fileKey = `receipts/${receipt.transaction.branchId}/${new Date().getFullYear()}/${receipt.receiptNumber.split('/').join('_')}.pdf`;
    
    await this.s3Client.send(new PutObjectCommand({
      Bucket: this.bucketName,
      Key: fileKey,
      Body: pdfBuffer,
      ContentType: 'application/pdf'
    }));

    // Save only the key to the DB and generate a 1-hour presigned URL concurrently
    const documentUrl = fileKey;

    const [, presignedUrl] = await Promise.all([
      this.prisma.receipt.update({
        where: { id: receiptId },
        data: { documentUrl },
      }),
      getSignedUrl(
        this.s3Client,
        new GetObjectCommand({
          Bucket: this.bucketName,
          Key: fileKey,
        }),
        { expiresIn: 3600 },
      ),
    ]);

    return presignedUrl;
  }

  private buildPdfBuffer(receipt: any): Promise<Buffer> {
    return new Promise((resolve, reject) => {
      try {
        const doc = new PDFDocument({ margin: 50 });
        const buffers: Buffer[] = [];
        doc.on('data', buffers.push.bind(buffers));
        doc.on('end', () => resolve(Buffer.concat(buffers)));

        // Header
        doc.fontSize(20).text('FEE RECEIPT', { align: 'center' });
        doc.moveDown();

        // Branch Info
        doc.fontSize(12).text(`Branch: ${receipt.transaction.branch.name}`);
        doc.text(`Date: ${new Date(receipt.createdAt).toLocaleString()}`);
        doc.text(`Receipt No: ${receipt.receiptNumber}`);
        doc.moveDown();

        // Student Info
        doc.text(`Student Name: ${receipt.transaction.student.firstName} ${receipt.transaction.student.lastName}`);
        doc.text(`Enrollment No: ${receipt.transaction.student.enrollmentNumber}`);
        doc.moveDown();

        // Transaction Details
        doc.text('Payment Details:', { underline: true });
        // amount is in cents, convert to display format
        const displayAmount = (receipt.transaction.amount / 100).toFixed(2);
        doc.text(`Amount Paid: Rs. ${displayAmount}`);
        doc.text(`Payment Method: ${receipt.transaction.paymentMethod}`);
        if (receipt.transaction.referenceNumber) {
          doc.text(`Reference: ${receipt.transaction.referenceNumber}`);
        }
        
        doc.moveDown(4);
        doc.fontSize(10).text('This is a computer-generated receipt and requires no physical signature.', { align: 'center' });

        doc.end();
      } catch (err) {
        reject(err);
      }
    });
  }
}
