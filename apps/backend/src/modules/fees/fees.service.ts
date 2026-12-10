import {
  Injectable,
  NotFoundException,
  BadRequestException,
  ConflictException,
  Inject,
  Logger,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { AlertsService } from '../alerts/alerts.service';
import { PrismaService } from '../../prisma/prisma.service';
import {
  Prisma,
  PaymentMethod,
  PaymentStatus,
  PaymentType,
  InstallmentStatus,
  FeeChargeType,
  AuditAction,
  User,
} from '@prisma/client';
import PDFDocument from 'pdfkit';
import { S3Client, PutObjectCommand, GetObjectCommand } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { STORAGE_CLIENT } from '../storage/storage.module';
import { maskPii } from '../../utils/mask-pii.util';
import { Redis } from 'ioredis';
import { EventEmitter2 } from '@nestjs/event-emitter';

import {
  AssignFeePlanDto,
  CreateFeeStructureDto,
  UpdateFeeStructureDto,
} from './dto/fees.dto';
import {
  calculateFeePlan,
  resolveEffectiveInstallmentStatus,
} from './fee-calculator.util';
import { computeStudentCarryoverSummary } from './carryover-dues.util';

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

  async getFeeStructures(branchId: string, sessionId?: string, batchId?: string) {
    return this.prisma.feeStructure.findMany({
      where: {
        branchId,
        isArchived: false,
        ...(sessionId ? { sessionId } : {}),
        ...(batchId ? { batchId } : {}),
      },
      include: {
        session: { select: { id: true, name: true, isCurrent: true } },
        batch: { select: { id: true, name: true } },
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  async createFeeStructure(branchId: string, data: CreateFeeStructureDto) {
    const [session, course, batch] = await Promise.all([
      this.prisma.academicSession.findFirst({
        where: { id: data.sessionId, branchId },
        select: { id: true },
      }),
      data.courseId
        ? this.prisma.course.findFirst({
            where: { id: data.courseId, branchId },
            select: { id: true },
          })
        : Promise.resolve(null),
      data.batchId
        ? this.prisma.batch.findFirst({
            where: {
              id: data.batchId,
              branchId,
            },
            select: { id: true },
          })
        : Promise.resolve(null),
    ]);

    if (!session) {
      throw new NotFoundException('Academic session not found in this branch');
    }
    if (data.courseId && !course) {
      throw new NotFoundException('Course not found in this branch');
    }
    if (data.batchId && !batch) {
      throw new NotFoundException('Batch not found in this branch');
    }

    const hasComponentBreakdown =
      data.tuitionAmount !== undefined ||
      data.hostelAmount !== undefined ||
      data.messAmount !== undefined ||
      data.otherAmount !== undefined;

    const tuitionAmount = hasComponentBreakdown
      ? (data.tuitionAmount ?? 0)
      : (data.totalAmount ?? 0);
    const hostelAmount = data.hostelAmount ?? 0;
    const messAmount = data.messAmount ?? 0;
    const otherAmount = data.otherAmount ?? 0;
    const totalAmount = tuitionAmount + hostelAmount + messAmount + otherAmount;

    if (totalAmount <= 0) {
      throw new BadRequestException('Fee structure total amount must be greater than 0');
    }

    return this.prisma.feeStructure.create({
      data: {
        name: data.name,
        totalAmount,
        tuitionAmount,
        hostelAmount,
        messAmount,
        otherAmount,
        defaultInstallments: data.defaultInstallments ?? 1,
        installmentIntervalDays: data.installmentIntervalDays ?? 30,
        courseId: data.courseId || null,
        batchId: data.batchId || null,
        sessionId: data.sessionId,
        branchId,
      },
      include: {
        session: { select: { id: true, name: true, isCurrent: true } },
        batch: { select: { id: true, name: true } },
      },
    });
  }

  async updateFeeStructure(id: string, branchId: string, data: UpdateFeeStructureDto) {
    const existing = await this.prisma.feeStructure.findFirst({
      where: { id, branchId },
    });
    if (!existing) {
      throw new NotFoundException('Fee structure not found');
    }

    if (data.sessionId) {
      const session = await this.prisma.academicSession.findFirst({
        where: { id: data.sessionId, branchId },
        select: { id: true },
      });
      if (!session) {
        throw new NotFoundException('Academic session not found in this branch');
      }
    }

    if (data.courseId) {
      const course = await this.prisma.course.findFirst({
        where: { id: data.courseId, branchId },
        select: { id: true },
      });
      if (!course) {
        throw new NotFoundException('Course not found in this branch');
      }
    }

    if (data.batchId) {
      const batch = await this.prisma.batch.findFirst({
        where: {
          id: data.batchId,
          branchId,
        },
        select: { id: true },
      });
      if (!batch) {
        throw new NotFoundException('Batch not found in this branch');
      }
    }

    const hasComponentBreakdown =
      data.tuitionAmount !== undefined ||
      data.hostelAmount !== undefined ||
      data.messAmount !== undefined ||
      data.otherAmount !== undefined;

    const tuitionAmount = hasComponentBreakdown
      ? (data.tuitionAmount ?? existing.tuitionAmount)
      : data.totalAmount !== undefined
        ? Math.max(0, data.totalAmount - existing.hostelAmount - existing.messAmount - existing.otherAmount)
        : existing.tuitionAmount;
    const hostelAmount = data.hostelAmount ?? existing.hostelAmount;
    const messAmount = data.messAmount ?? existing.messAmount;
    const otherAmount = data.otherAmount ?? existing.otherAmount;
    const totalAmount = tuitionAmount + hostelAmount + messAmount + otherAmount;

    if (totalAmount <= 0) {
      throw new BadRequestException('Fee structure total amount must be greater than 0');
    }

    return this.prisma.feeStructure.update({
      where: { id },
      data: {
        ...(data.name !== undefined ? { name: data.name } : {}),
        ...(data.sessionId !== undefined ? { sessionId: data.sessionId } : {}),
        ...(data.courseId !== undefined ? { courseId: data.courseId } : {}),
        ...(data.batchId !== undefined ? { batchId: data.batchId } : {}),
        ...(data.defaultInstallments !== undefined ? { defaultInstallments: data.defaultInstallments } : {}),
        ...(data.installmentIntervalDays !== undefined
          ? { installmentIntervalDays: data.installmentIntervalDays }
          : {}),
        ...(data.isArchived !== undefined ? { isArchived: data.isArchived } : {}),
        tuitionAmount,
        hostelAmount,
        messAmount,
        otherAmount,
        totalAmount,
      },
      include: {
        session: { select: { id: true, name: true, isCurrent: true } },
        batch: { select: { id: true, name: true } },
      },
    });
  }

  async assignFeePlan(
    branchId: string,
    dto: AssignFeePlanDto,
    user?: User,
    auditContext?: { ip?: string; userAgent?: string },
  ) {
    const [student, feeStructure] = await Promise.all([
      this.prisma.student.findFirst({
        where: { id: dto.studentId, branchId, deletedAt: null },
        select: {
          id: true,
          firstName: true,
          lastName: true,
          sessionId: true,
          isHosteler: true,
          discountPercent: true,
        },
      }),
      this.prisma.feeStructure.findFirst({
        where: { id: dto.feeStructureId, branchId, isArchived: false },
      }),
    ]);

    if (!student) {
      throw new NotFoundException('Student not found in this branch');
    }
    if (!feeStructure) {
      throw new NotFoundException('Fee structure not found in this branch');
    }

    const effectiveIsHosteler = dto.isHosteler ?? student.isHosteler;
    const effectiveDiscount =
      dto.discountPercent !== undefined
        ? dto.discountPercent
        : Number(student.discountPercent ?? 0);
    const effectiveInstallmentsCount =
      dto.installmentsCount ?? feeStructure.defaultInstallments ?? 1;
    const effectiveIntervalDays =
      dto.intervalDays ?? feeStructure.installmentIntervalDays ?? 30;
    const resolvedSessionId = feeStructure.sessionId ?? student.sessionId ?? null;

    const tuitionBase =
      feeStructure.tuitionAmount > 0 ||
      feeStructure.hostelAmount > 0 ||
      feeStructure.messAmount > 0 ||
      feeStructure.otherAmount > 0
        ? feeStructure.tuitionAmount
        : feeStructure.totalAmount;

    const plan = calculateFeePlan({
      tuitionAmount: tuitionBase,
      hostelAmount: feeStructure.hostelAmount,
      messAmount: feeStructure.messAmount,
      otherAmount: feeStructure.otherAmount,
      isHosteler: effectiveIsHosteler,
      discountPercent: effectiveDiscount,
      installmentsCount: effectiveInstallmentsCount,
      firstDueDate: dto.firstDueDate ? new Date(dto.firstDueDate) : new Date(),
      intervalDays: effectiveIntervalDays,
      structureName: feeStructure.name,
    });

    const created = await this.prisma.$transaction(async (tx) => {
      if (dto.replaceUnpaid) {
        const planInstallments = await tx.feeInstallment.findMany({
          where: {
            studentId: student.id,
            chargeType: {
              in: [
                FeeChargeType.TUITION_INSTALLMENT,
                FeeChargeType.HOSTEL_MESS,
                FeeChargeType.COMBINED_INSTALLMENT,
              ],
            },
          },
          select: { id: true, amountPaid: true },
        });
        if (planInstallments.some((inst) => inst.amountPaid > 0)) {
          throw new ConflictException(
            'Cannot replace an active fee plan after payments have been recorded. Collect remaining installments or record an adjustment instead.',
          );
        }
        if (planInstallments.length > 0) {
          await tx.feeInstallment.deleteMany({
            where: {
              id: { in: planInstallments.map((inst) => inst.id) },
            },
          });
        }
      }

      if (dto.isHosteler !== undefined || dto.discountPercent !== undefined) {
        await tx.student.update({
          where: { id: student.id },
          data: {
            ...(dto.isHosteler !== undefined ? { isHosteler: dto.isHosteler } : {}),
            ...(dto.discountPercent !== undefined
              ? { discountPercent: dto.discountPercent }
              : {}),
            paymentType: effectiveInstallmentsCount > 1 ? PaymentType.INSTALLMENT : PaymentType.LUMP_SUM,
          },
        });
      }

      if (plan.installments.length === 0) {
        return [];
      }

      await tx.feeInstallment.createMany({
        data: plan.installments.map((item) => ({
          studentId: student.id,
          feeStructureId: feeStructure.id,
          sessionId: resolvedSessionId,
          dueDate: item.dueDate,
          amountDue: item.amountDue,
          amountPaid: 0,
          status: item.status,
          chargeType: item.chargeType,
          installmentNumber: item.installmentNumber,
          totalInstallments: item.totalInstallments,
          label: item.label,
          baseAmount: item.baseAmount,
          tuitionComponent: item.tuitionComponent,
          hostelComponent: item.hostelComponent,
          messComponent: item.messComponent,
          discountPercent: item.discountPercent,
          discountAmount: item.discountAmount,
        })),
      });

      const createdInstallments = await tx.feeInstallment.findMany({
        where: { studentId: student.id, feeStructureId: feeStructure.id },
        orderBy: { dueDate: 'asc' },
      });

      if (user?.id && typeof (tx as any).auditLog?.create === 'function') {
        await (tx as any).auditLog.create({
          data: {
            userId: user.id,
            branchId,
            studentId: student.id,
            actorName: (user as any).name || user.email || null,
            actorRole: (user as any).role || null,
            module: 'FEES',
            action: AuditAction.CREATE,
            entity: 'FeeInstallment',
            entityId: student.id,
            summary: `Assigned fee plan "${feeStructure.name}" (${plan.installments.length} installments, ₹${(plan.netTotal / 100).toLocaleString('en-IN')})`,
            newData: {
              structureId: feeStructure.id,
              structureName: feeStructure.name,
              sessionId: resolvedSessionId,
              installmentsCreated: plan.installments.length,
              grossTotal: plan.grossTotal,
              discountPercent: effectiveDiscount,
              netTotal: plan.netTotal,
              isHosteler: effectiveIsHosteler,
            },
            ipAddress: auditContext?.ip || null,
            userAgent: auditContext?.userAgent || null,
          },
        });
      }

      return createdInstallments;
    });

    return {
      plan,
      installmentsCreated: created.length,
      installments: created,
    };
  }

  private async resolveBranchSessions(branchId: string, sessionId?: string) {
    const sessions = await this.prisma.academicSession.findMany({
      where: { branchId },
      select: { id: true, name: true, startDate: true, isCurrent: true },
      orderBy: { startDate: 'desc' },
    });
    const selectedSession = sessionId
      ? sessions.find((s) => s.id === sessionId) ?? null
      : null;
    const currentSession = sessions.find((s) => s.isCurrent) ?? sessions[0] ?? null;
    return {
      referenceSession: selectedSession ?? currentSession,
      selectedSession,
      currentSession,
    };
  }

  async getFeeLedger(branchId: string, sessionId?: string) {
    const [{ referenceSession }, students] = await Promise.all([
      this.resolveBranchSessions(branchId, sessionId),
      this.prisma.student.findMany({
        where: {
          branchId,
          deletedAt: null,
          ...(sessionId
            ? {
                OR: [
                  { sessionId },
                  { enrollments: { some: { sessionId, deletedAt: null } } },
                  { feeInstallments: { some: { sessionId } } },
                ],
              }
            : {}),
        },
        select: {
          id: true,
          firstName: true,
          lastName: true,
          enrollmentNumber: true,
          phone: true,
          isHosteler: true,
          discountPercent: true,
          sessionId: true,
          session: { select: { id: true, name: true, startDate: true, isCurrent: true } },
          enrollments: {
            where: { status: 'ACTIVE', deletedAt: null },
            take: 1,
            select: {
              id: true,
              batchId: true,
              sessionId: true,
              batch: { select: { id: true, name: true } },
            },
          },
          feeInstallments: {
            select: {
              id: true,
              feeStructureId: true,
              sessionId: true,
              amountDue: true,
              amountPaid: true,
              dueDate: true,
              status: true,
              chargeType: true,
              installmentNumber: true,
              totalInstallments: true,
              label: true,
              baseAmount: true,
              discountAmount: true,
              session: { select: { id: true, name: true, startDate: true, isCurrent: true } },
              feeStructure: {
                select: {
                  id: true,
                  name: true,
                  sessionId: true,
                  session: { select: { id: true, name: true, startDate: true, isCurrent: true } },
                },
              },
            },
            orderBy: { dueDate: 'asc' },
          },
        },
        orderBy: { createdAt: 'desc' },
        take: 100,
      }),
    ]);

    const now = new Date();
    return students.map((student) => {
      const shapedInstallments = student.feeInstallments.map((inst) => ({
        ...inst,
        status: resolveEffectiveInstallmentStatus(
          inst.status,
          inst.dueDate,
          inst.amountDue,
          inst.amountPaid,
          now,
        ),
      }));
      const carryover = computeStudentCarryoverSummary(
        shapedInstallments,
        referenceSession ?? student.session ?? null,
        student.session ?? null,
        now,
      );
      return {
        ...student,
        feeInstallments: shapedInstallments,
        hasPreviousSessionDues: carryover.hasPreviousSessionDues,
        previousSessionDueAmount: carryover.previousSessionDueAmount,
        previousSessionDueBreakdown: carryover.previousSessionDueBreakdown,
        currentSessionDueAmount: carryover.currentSessionDueAmount,
        totalCombinedDueAmount: carryover.totalCombinedDueAmount,
      };
    });
  }

  async getDefaulters(branchId: string, sessionId?: string) {
    const [{ referenceSession }, students] = await Promise.all([
      this.resolveBranchSessions(branchId, sessionId),
      this.prisma.student.findMany({
        where: {
          branchId,
          deletedAt: null,
          feeInstallments: {
            some: {
              status: { in: ['PENDING', 'PARTIALLY_PAID', 'OVERDUE'] },
            },
          },
        },
        select: {
          id: true,
          firstName: true,
          lastName: true,
          enrollmentNumber: true,
          phone: true,
          status: true,
          isHosteler: true,
          sessionId: true,
          session: { select: { id: true, name: true, startDate: true, isCurrent: true } },
          enrollments: {
            where: { status: 'ACTIVE', deletedAt: null },
            take: 1,
            select: {
              id: true,
              batchId: true,
              sessionId: true,
              batch: { select: { id: true, name: true } },
            },
          },
          feeInstallments: {
            select: {
              id: true,
              feeStructureId: true,
              sessionId: true,
              amountDue: true,
              amountPaid: true,
              dueDate: true,
              status: true,
              chargeType: true,
              label: true,
              session: { select: { id: true, name: true, startDate: true, isCurrent: true } },
              feeStructure: {
                select: {
                  id: true,
                  name: true,
                  sessionId: true,
                  session: { select: { id: true, name: true, startDate: true, isCurrent: true } },
                },
              },
            },
            orderBy: { dueDate: 'asc' },
          },
        },
        orderBy: { createdAt: 'desc' },
        take: 250,
      }),
    ]);

    const now = new Date();
    return students
      .map((student) => {
        const shapedInstallments = student.feeInstallments.map((inst) => ({
          ...inst,
          status: resolveEffectiveInstallmentStatus(
            inst.status,
            inst.dueDate,
            inst.amountDue,
            inst.amountPaid,
            now,
          ),
        }));
        const carryover = computeStudentCarryoverSummary(
          shapedInstallments,
          referenceSession ?? student.session ?? null,
          student.session ?? null,
          now,
        );
        return {
          ...student,
          feeInstallments: shapedInstallments,
          ...carryover,
          isCarryoverDefaulter: carryover.hasPreviousSessionDues,
        };
      })
      .filter((entry) => entry.hasOverdue || entry.hasPreviousSessionDues)
      .sort((a, b) => b.totalCombinedDueAmount - a.totalCombinedDueAmount);
  }

  async getStudentLedger(studentId: string, branchId: string) {
    const [student, rawInstallments, paymentTransactions, branchSessions] = await Promise.all([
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
          sessionId: true,
          session: { select: { id: true, name: true, startDate: true, isCurrent: true } },
          enrollments: {
            where: { status: 'ACTIVE', deletedAt: null },
            take: 1,
            select: {
              id: true,
              batchId: true,
              sessionId: true,
              batch: { select: { id: true, name: true } },
            },
          },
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
          sessionId: true,
          dueDate: true,
          amountDue: true,
          amountPaid: true,
          status: true,
          chargeType: true,
          installmentNumber: true,
          totalInstallments: true,
          label: true,
          baseAmount: true,
          tuitionComponent: true,
          hostelComponent: true,
          messComponent: true,
          discountPercent: true,
          discountAmount: true,
          createdAt: true,
          updatedAt: true,
          session: {
            select: { id: true, name: true, startDate: true, isCurrent: true },
          },
          feeStructure: {
            select: {
              id: true,
              name: true,
              sessionId: true,
              totalAmount: true,
              tuitionAmount: true,
              hostelAmount: true,
              messAmount: true,
              otherAmount: true,
              defaultInstallments: true,
              session: {
                select: { id: true, name: true, startDate: true, isCurrent: true },
              },
            },
          },
          inventoryIssuance: {
            select: {
              id: true,
              quantity: true,
              unitPrice: true,
              totalAmount: true,
              isPaid: true,
              issuedAt: true,
              item: {
                select: { id: true, name: true, sku: true, category: true, unit: true },
              },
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
      typeof (this.prisma as any).academicSession?.findFirst === 'function'
        ? this.prisma.academicSession.findFirst({
            where: { branchId, isCurrent: true },
            select: { id: true, name: true, startDate: true, isCurrent: true },
          })
        : Promise.resolve(null),
    ]);

    if (!student) throw new NotFoundException('Student not found');

    const now = new Date();
    const feeInstallments = rawInstallments.map((inst) => ({
      ...inst,
      status: resolveEffectiveInstallmentStatus(
        inst.status,
        inst.dueDate,
        inst.amountDue,
        inst.amountPaid,
        now,
      ),
    }));

    const carryover = computeStudentCarryoverSummary(
      feeInstallments,
      branchSessions ?? student.session ?? null,
      student.session ?? null,
      now,
    );

    const summary = feeInstallments.reduce(
      (acc, inst) => {
        if (inst.status === ('WAIVED' as InstallmentStatus)) {
          return acc;
        }
        const gross = inst.baseAmount > 0 ? inst.baseAmount : inst.amountDue;
        acc.grossTotal += gross;
        acc.discountTotal += inst.discountAmount;
        acc.netTotal += inst.amountDue;
        acc.totalPaid += inst.amountPaid;
        acc.tuitionTotal += inst.tuitionComponent;
        acc.hostelTotal += inst.hostelComponent;
        acc.messTotal += inst.messComponent;
        if (inst.chargeType === FeeChargeType.INVENTORY_ITEM) {
          acc.inventoryChargesTotal += inst.amountDue;
        }
        if (inst.chargeType === ('FINE' as FeeChargeType)) {
          acc.finesTotal += inst.amountDue;
        }
        if (inst.status === InstallmentStatus.OVERDUE) {
          acc.overdueCount += 1;
        }
        return acc;
      },
      {
        grossTotal: 0,
        discountTotal: 0,
        netTotal: 0,
        totalPaid: 0,
        balanceDue: 0,
        tuitionTotal: 0,
        hostelTotal: 0,
        messTotal: 0,
        inventoryChargesTotal: 0,
        finesTotal: 0,
        overdueCount: 0,
        hasPreviousSessionDues: carryover.hasPreviousSessionDues,
        previousSessionDueAmount: carryover.previousSessionDueAmount,
        previousSessionDueBreakdown: carryover.previousSessionDueBreakdown,
        currentSessionDueAmount: carryover.currentSessionDueAmount,
        totalCombinedDueAmount: carryover.totalCombinedDueAmount,
      },
    );
    summary.balanceDue = Math.max(0, summary.netTotal - summary.totalPaid);

    return {
      ...student,
      summary,
      hasPreviousSessionDues: carryover.hasPreviousSessionDues,
      previousSessionDueAmount: carryover.previousSessionDueAmount,
      previousSessionDueBreakdown: carryover.previousSessionDueBreakdown,
      currentSessionDueAmount: carryover.currentSessionDueAmount,
      totalCombinedDueAmount: carryover.totalCombinedDueAmount,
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

          if (installment.status === ('WAIVED' as InstallmentStatus)) {
            throw new BadRequestException('This installment has been waived and cannot be collected.');
          }

          // 2. Validate Amount (allow partial or full payments up to remaining due)
          const remainingDue = installment.amountDue - installment.amountPaid;

          if (remainingDue <= 0) {
            throw new BadRequestException('This installment is already fully paid');
          }

          if (amount > remainingDue) {
            void this.alertsService
              .sendSecurityAlert(
                'Payment Anomaly Detected',
                `A payment attempt exceeded the remaining installment balance.`,
                { studentId, installmentId, amountAttempted: amount, remainingDue },
              )
              .catch((alertErr) =>
                this.logger.error('Failed to send background payment alert', alertErr),
              );
            throw new BadRequestException(
              `Payment amount (${amount}) cannot exceed remaining due (${remainingDue})`,
            );
          }

          // 3 & 4 & 5. Create PaymentTransaction, update Installment, and allocate Receipt sequence concurrently
          const newPaidAmount = installment.amountPaid + amount;
          const newStatus =
            newPaidAmount >= installment.amountDue
              ? InstallmentStatus.PAID
              : InstallmentStatus.PARTIALLY_PAID;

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

          // 6 & 7. Create Receipt DB entry, sync linked Fine record (if any), and write Student-linked Audit Log concurrently
          const nextRemainingDue = Math.max(0, installment.amountDue - newPaidAmount);
          const syncFinePromise =
            newStatus === InstallmentStatus.PAID &&
            typeof (tx as any).studentFineComplaint?.updateMany === 'function'
              ? (tx as any).studentFineComplaint.updateMany({
                  where: { feeInstallmentId: installmentId },
                  data: {
                    status: 'PAID',
                    resolvedById: user.id,
                    resolvedAt: new Date(),
                    resolutionRemarks: `Paid via receipt ${receiptNumber}`,
                  },
                })
              : Promise.resolve();

          const [receipt] = await Promise.all([
            tx.receipt.create({
              data: {
                transactionId: transaction.id,
                receiptNumber,
              },
            }),
            syncFinePromise,
            tx.auditLog.create({
              data: {
                userId: user.id,
                branchId: effectiveBranchId,
                studentId,
                actorName: (user as any).name || user.email || null,
                actorRole: (user as any).role || null,
                module: 'FEES',
                action: AuditAction.PAYMENT,
                entity: 'PaymentTransaction',
                entityId: transaction.id,
                summary: `Collected ₹${(amount / 100).toLocaleString('en-IN')} (${receiptNumber}) for ${installment.label || 'Fee Installment'} — Remaining ₹${(nextRemainingDue / 100).toLocaleString('en-IN')}`,
                oldData: {
                  amountPaid: installment.amountPaid,
                  status: installment.status,
                  remainingDue,
                },
                newData: {
                  collectedAmount: amount,
                  totalRequiredAmount: installment.amountDue,
                  previouslyPaid: installment.amountPaid,
                  newTotalPaid: newPaidAmount,
                  remainingDue: nextRemainingDue,
                  status: newStatus,
                  installmentId: installment.id,
                  installmentLabel: installment.label || 'Fee Installment',
                  chargeType: installment.chargeType,
                  receiptNumber,
                  branchId: effectiveBranchId,
                  paymentMethod: method,
                  referenceNumber,
                },
                metadata: {
                  collectedAmount: amount,
                  requiredAmount: installment.amountDue,
                  remainingDue: nextRemainingDue,
                  paymentMethod: method,
                  receiptNumber,
                },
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

    const instituteSettings =
      (await (this.prisma as any).instituteSettings
        ?.findUnique?.({ where: { branchId: receipt.transaction.branchId } })
        .catch(() => null)) ?? null;

    const pdfBuffer = await this.buildPdfBuffer(receipt, instituteSettings);
    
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

  private buildPdfBuffer(receipt: any, instituteSettings?: any): Promise<Buffer> {
    return new Promise((resolve, reject) => {
      try {
        const doc = new PDFDocument({ margin: 50 });
        const buffers: Buffer[] = [];
        doc.on('data', buffers.push.bind(buffers));
        doc.on('end', () => resolve(Buffer.concat(buffers)));

        // Header
        const headerTitle =
          instituteSettings?.displayName || receipt.transaction.branch?.name || 'NKC INSTITUTE';
        doc.fontSize(18).text(headerTitle, { align: 'center' });
        if (instituteSettings?.tagline) {
          doc.fontSize(10).text(instituteSettings.tagline, { align: 'center' });
        }
        const contactLine = [
          instituteSettings?.address,
          instituteSettings?.supportPhone,
          instituteSettings?.supportEmail,
        ]
          .filter(Boolean)
          .join(' • ');
        if (contactLine) {
          doc.fontSize(9).text(contactLine, { align: 'center' });
        }
        doc.moveDown(0.5);
        doc.fontSize(16).text('FEE RECEIPT', { align: 'center' });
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
