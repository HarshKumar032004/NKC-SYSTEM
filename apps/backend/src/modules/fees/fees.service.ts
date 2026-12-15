import {
  Injectable,
  NotFoundException,
  BadRequestException,
  ConflictException,
  Inject,
  Logger,
  Optional,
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
  FeeSplitHead,
  BankTransactionSourceType,
  AuditAction,
  User,
} from '@prisma/client';
import { S3Client, PutObjectCommand, GetObjectCommand } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { STORAGE_CLIENT } from '../storage/storage.module';
import { maskPii } from '../../utils/mask-pii.util';
import { Redis } from 'ioredis';
import { EventEmitter2 } from '@nestjs/event-emitter';

import {
  AssignFeePlanDto,
  CreateFeeStructureDto,
  UnifiedCollectFeeDto,
  UpdateFeeStructureDto,
  UpdateReceiptNumberDto,
} from './dto/fees.dto';
import {
  calculateAdmissionFeeItem,
  calculateFeePlan,
  computeInstallmentHeadBalances,
  computeTillPresentMonthDues,
  resolveEffectiveInstallmentStatus,
  type StudentHeadSummary,
} from './fee-calculator.util';
import { computeStudentCarryoverSummary } from './carryover-dues.util';
import { buildNkcMoneyReceiptPdf } from './nkc-receipt-pdf.util';
import { BankAccountsService } from '../bank-accounts/bank-accounts.service';
import { UtrValidationService } from '../../common/finance/utr-validation.service';
import { CashLedgerService } from '../cash-ledger/cash-ledger.service';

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
    @Optional() private readonly bankAccountsService?: BankAccountsService,
    @Optional() private readonly utrValidation?: UtrValidationService,
    @Optional() private readonly cashLedgerService?: CashLedgerService,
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
      data.hostelAcFee !== undefined ||
      data.hostelNonAcFee !== undefined ||
      data.messAmount !== undefined ||
      data.laundryFee !== undefined ||
      data.otherAmount !== undefined;

    const tuitionAmount = hasComponentBreakdown
      ? (data.tuitionAmount ?? 0)
      : (data.totalAmount ?? 0);
    const hostelAcFee = data.hostelAcFee ?? 0;
    const hostelNonAcFee = data.hostelNonAcFee ?? 0;
    const hostelAmount = data.hostelAmount ?? 0;
    const messAmount = data.messAmount ?? 0;
    const laundryFee = data.laundryFee ?? 0;
    const otherAmount = data.otherAmount ?? 0;
    const effectiveCatalogHostel =
      hostelAmount > 0 ? hostelAmount : Math.max(hostelAcFee, hostelNonAcFee);
    const totalAmount = tuitionAmount + effectiveCatalogHostel + messAmount + laundryFee + otherAmount;

    const admissionTuitionAmount = data.admissionTuitionAmount ?? 0;
    const admissionHostelAmount = data.admissionHostelAmount ?? 0;
    const admissionMessAmount = data.admissionMessAmount ?? 0;
    const admissionOtherAmount = data.admissionOtherAmount ?? 0;
    const admissionTotal =
      admissionTuitionAmount +
      admissionHostelAmount +
      admissionMessAmount +
      admissionOtherAmount;

    if (totalAmount <= 0 && admissionTotal <= 0) {
      throw new BadRequestException(
        'Fee structure must have a regular or admission-time amount greater than 0',
      );
    }

    return this.prisma.feeStructure.create({
      data: {
        name: data.name,
        totalAmount,
        tuitionAmount,
        hostelAmount,
        hostelAcFee,
        hostelNonAcFee,
        messAmount,
        laundryFee,
        otherAmount,
        admissionTuitionAmount,
        admissionHostelAmount,
        admissionMessAmount,
        admissionOtherAmount,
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
      data.hostelAcFee !== undefined ||
      data.hostelNonAcFee !== undefined ||
      data.messAmount !== undefined ||
      data.laundryFee !== undefined ||
      data.otherAmount !== undefined;

    const tuitionAmount = hasComponentBreakdown
      ? (data.tuitionAmount ?? existing.tuitionAmount)
      : data.totalAmount !== undefined
        ? Math.max(0, data.totalAmount - existing.hostelAmount - existing.messAmount - existing.otherAmount)
        : existing.tuitionAmount;
    const hostelAmount = data.hostelAmount ?? existing.hostelAmount;
    const hostelAcFee = data.hostelAcFee ?? (existing as any).hostelAcFee ?? 0;
    const hostelNonAcFee = data.hostelNonAcFee ?? (existing as any).hostelNonAcFee ?? 0;
    const messAmount = data.messAmount ?? existing.messAmount;
    const laundryFee = data.laundryFee ?? (existing as any).laundryFee ?? 0;
    const otherAmount = data.otherAmount ?? existing.otherAmount;
    const effectiveCatalogHostel =
      hostelAmount > 0 ? hostelAmount : Math.max(hostelAcFee, hostelNonAcFee);
    const totalAmount = tuitionAmount + effectiveCatalogHostel + messAmount + laundryFee + otherAmount;

    const admissionTuitionAmount =
      data.admissionTuitionAmount ?? existing.admissionTuitionAmount ?? 0;
    const admissionHostelAmount =
      data.admissionHostelAmount ?? existing.admissionHostelAmount ?? 0;
    const admissionMessAmount =
      data.admissionMessAmount ?? existing.admissionMessAmount ?? 0;
    const admissionOtherAmount =
      data.admissionOtherAmount ?? existing.admissionOtherAmount ?? 0;
    const admissionTotal =
      admissionTuitionAmount +
      admissionHostelAmount +
      admissionMessAmount +
      admissionOtherAmount;

    if (totalAmount <= 0 && admissionTotal <= 0) {
      throw new BadRequestException(
        'Fee structure must have a regular or admission-time amount greater than 0',
      );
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
        hostelAcFee,
        hostelNonAcFee,
        messAmount,
        laundryFee,
        otherAmount,
        admissionTuitionAmount,
        admissionHostelAmount,
        admissionMessAmount,
        admissionOtherAmount,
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
          hostelRoomType: true,
          hasLaundry: true,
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
    const effectiveHostelRoomType =
      dto.hostelRoomType ?? (student as any).hostelRoomType ?? null;
    const effectiveHasLaundry =
      dto.hasLaundry ?? Boolean((student as any).hasLaundry);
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
      ((feeStructure as any).hostelAcFee ?? 0) > 0 ||
      ((feeStructure as any).hostelNonAcFee ?? 0) > 0 ||
      feeStructure.messAmount > 0 ||
      ((feeStructure as any).laundryFee ?? 0) > 0 ||
      feeStructure.otherAmount > 0
        ? feeStructure.tuitionAmount
        : feeStructure.totalAmount;

    const plan = calculateFeePlan({
      tuitionAmount: tuitionBase,
      hostelAmount: feeStructure.hostelAmount,
      hostelAcFee: (feeStructure as any).hostelAcFee ?? 0,
      hostelNonAcFee: (feeStructure as any).hostelNonAcFee ?? 0,
      hostelRoomType: effectiveHostelRoomType,
      messAmount: feeStructure.messAmount,
      laundryFee: (feeStructure as any).laundryFee ?? 0,
      hasLaundry: effectiveHasLaundry,
      otherAmount: feeStructure.otherAmount,
      isHosteler: effectiveIsHosteler,
      discountPercent: effectiveDiscount,
      installmentsCount: effectiveInstallmentsCount,
      firstDueDate: dto.firstDueDate ? new Date(dto.firstDueDate) : new Date(),
      intervalDays: effectiveIntervalDays,
      structureName: feeStructure.name,
    });

    const admissionFeeItem =
      dto.includeAdmissionFee !== false
        ? calculateAdmissionFeeItem({
            admissionTuitionAmount: (feeStructure as any).admissionTuitionAmount ?? 0,
            admissionHostelAmount: (feeStructure as any).admissionHostelAmount ?? 0,
            admissionMessAmount: (feeStructure as any).admissionMessAmount ?? 0,
            admissionOtherAmount: (feeStructure as any).admissionOtherAmount ?? 0,
            isHosteler: effectiveIsHosteler,
            discountPercent: effectiveDiscount,
            dueDate: dto.firstDueDate ? new Date(dto.firstDueDate) : new Date(),
            structureName: feeStructure.name,
          })
        : null;

    const created = await this.prisma.$transaction(async (tx) => {
      if (dto.replaceUnpaid) {
        const planInstallments = await tx.feeInstallment.findMany({
          where: {
            studentId: student.id,
            OR: [
              {
                chargeType: {
                  in: [
                    FeeChargeType.TUITION_INSTALLMENT,
                    FeeChargeType.HOSTEL_MESS,
                    FeeChargeType.COMBINED_INSTALLMENT,
                  ],
                },
              },
              { isAdmissionFee: true },
            ],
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

      const totalTuitionRebate =
        plan.discountAmount + (admissionFeeItem?.discountAmount ?? 0);

      if (
        dto.isHosteler !== undefined ||
        dto.hostelRoomType !== undefined ||
        dto.hasLaundry !== undefined ||
        dto.discountPercent !== undefined
      ) {
        await tx.student.update({
          where: { id: student.id },
          data: {
            ...(dto.isHosteler !== undefined ? { isHosteler: dto.isHosteler } : {}),
            ...(dto.hostelRoomType !== undefined ? { hostelRoomType: dto.hostelRoomType } : {}),
            ...(dto.hasLaundry !== undefined ? { hasLaundry: dto.hasLaundry } : {}),
            ...(dto.discountPercent !== undefined
              ? {
                  discountPercent: dto.discountPercent,
                  tuitionDiscountPercent: dto.discountPercent,
                }
              : {}),
            tuitionDiscountAmount: totalTuitionRebate,
            paymentType: effectiveInstallmentsCount > 1 ? PaymentType.INSTALLMENT : PaymentType.LUMP_SUM,
          },
        });
      }

      const allInstallmentsToInsert = [
        ...(admissionFeeItem
          ? [
              {
                studentId: student.id,
                feeStructureId: feeStructure.id,
                sessionId: resolvedSessionId,
                dueDate: admissionFeeItem.dueDate,
                amountDue: admissionFeeItem.amountDue,
                amountPaid: 0,
                status: admissionFeeItem.status,
                chargeType: admissionFeeItem.chargeType,
                installmentNumber: admissionFeeItem.installmentNumber,
                totalInstallments: admissionFeeItem.totalInstallments,
                label: admissionFeeItem.label,
                baseAmount: admissionFeeItem.baseAmount,
                tuitionComponent: admissionFeeItem.tuitionComponent,
                hostelComponent: admissionFeeItem.hostelComponent,
                messComponent: admissionFeeItem.messComponent,
                otherComponent: admissionFeeItem.otherComponent,
                isAdmissionFee: true,
                discountPercent: admissionFeeItem.discountPercent,
                discountAmount: admissionFeeItem.discountAmount,
              },
            ]
          : []),
        ...plan.installments.map((item) => ({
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
          otherComponent: item.otherComponent,
          isAdmissionFee: false,
          discountPercent: item.discountPercent,
          discountAmount: item.discountAmount,
        })),
      ];

      if (allInstallmentsToInsert.length === 0) {
        return [];
      }

      await tx.feeInstallment.createMany({
        data: allInstallmentsToInsert,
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
            summary: `Assigned fee plan "${feeStructure.name}" (${allInstallmentsToInsert.length} installments, ₹${((plan.netTotal + (admissionFeeItem?.amountDue ?? 0)) / 100).toLocaleString('en-IN')})`,
            newData: {
              structureId: feeStructure.id,
              structureName: feeStructure.name,
              sessionId: resolvedSessionId,
              installmentsCreated: allInstallmentsToInsert.length,
              grossTotal: plan.grossTotal + (admissionFeeItem?.baseAmount ?? 0),
              tuitionDiscountPercent: effectiveDiscount,
              tuitionDiscountAmount: totalTuitionRebate,
              netTotal: plan.netTotal + (admissionFeeItem?.amountDue ?? 0),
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
      admissionFeeItem,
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
          rollNumber: true,
          academicLevel: true,
          phone: true,
          address: true,
          city: true,
          isHosteler: true,
          discountPercent: true,
          tuitionDiscountPercent: true,
          tuitionDiscountAmount: true,
          branch: {
            select: {
              id: true,
              name: true,
              receiptDisplayName: true,
              academicLevel: true,
            },
          },
          guardians: {
            orderBy: { isPrimary: 'desc' },
            select: {
              id: true,
              name: true,
              relationship: true,
              phone: true,
              isPrimary: true,
            },
          },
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
              tuitionComponent: true,
              hostelComponent: true,
              messComponent: true,
              otherComponent: true,
              isAdmissionFee: true,
              discountAmount: true,
              paymentSplits: {
                select: { feeHead: true, amount: true },
              },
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
      const headSummary = computeInstallmentHeadBalances(shapedInstallments);
      const tillPresentMonth = computeTillPresentMonthDues(
        shapedInstallments,
        headSummary,
        now,
      );
      const tuitionDiscountPct = Number(
        (student as any).tuitionDiscountPercent ?? student.discountPercent ?? 0,
      );
      const tuitionDiscountAmt =
        Number((student as any).tuitionDiscountAmount || 0) ||
        headSummary.tuitionDiscountTotal;
      return {
        ...student,
        feeInstallments: shapedInstallments,
        tuitionDiscountPercent: tuitionDiscountPct,
        tuitionDiscountAmount: tuitionDiscountAmt,
        grossTuitionFee: headSummary.tuitionGrossTotal,
        netTuitionFee: headSummary.tuitionTotalNet,
        headBreakdown: {
          tuitionPending: headSummary.tuitionPending,
          hostelPending: headSummary.hostelPending,
          messPending: headSummary.messPending,
          otherPending: headSummary.otherPending,
          remainingHostelMessTillPresentMonth:
            tillPresentMonth.remainingHostelMessTillPresentMonth,
          remainingOtherFeeTillPresentMonth:
            tillPresentMonth.remainingOtherFeeTillPresentMonth,
        },
        remainingHostelMessTillPresentMonth:
          tillPresentMonth.remainingHostelMessTillPresentMonth,
        remainingOtherFeeTillPresentMonth:
          tillPresentMonth.remainingOtherFeeTillPresentMonth,
        tillPresentMonth,
        hasPreviousSessionDues: carryover.hasPreviousSessionDues,
        previousSessionDueAmount: carryover.previousSessionDueAmount,
        previousSessionDueBreakdown: carryover.previousSessionDueBreakdown,
        currentSessionDueAmount: carryover.currentSessionDueAmount,
        totalCombinedDueAmount: carryover.totalCombinedDueAmount,
      };
    });
  }

  async getFeesSummary(branchId: string, sessionId?: string) {
    const ledgerRows = await this.getFeeLedger(branchId, sessionId);
    let totalNetFees = 0;
    let totalCollected = 0;
    let totalPending = 0;
    let remainingHostelMessTillPresentMonth = 0;
    let remainingOtherFeeTillPresentMonth = 0;
    let defaulterCount = 0;

    for (const student of ledgerRows) {
      let studentHasDue = false;
      for (const inst of student.feeInstallments ?? []) {
        if (inst.status === ('WAIVED' as InstallmentStatus)) continue;
        totalNetFees += Number(inst.amountDue || 0);
        totalCollected += Number(inst.amountPaid || 0);
        const rem = Math.max(0, Number(inst.amountDue || 0) - Number(inst.amountPaid || 0));
        totalPending += rem;
        if (inst.status === InstallmentStatus.OVERDUE) {
          studentHasDue = true;
        }
      }
      if (studentHasDue || student.hasPreviousSessionDues) {
        defaulterCount += 1;
      }
      remainingHostelMessTillPresentMonth +=
        student.remainingHostelMessTillPresentMonth ?? 0;
      remainingOtherFeeTillPresentMonth +=
        student.remainingOtherFeeTillPresentMonth ?? 0;
    }

    return {
      studentCount: ledgerRows.length,
      defaulterCount,
      totalNetFees,
      totalCollected,
      totalPending,
      remainingHostelMessTillPresentMonth,
      remainingOtherFeeTillPresentMonth,
    };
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
          rollNumber: true,
          academicLevel: true,
          phone: true,
          emergencyContactPhone: true,
          status: true,
          isHosteler: true,
          branch: {
            select: {
              id: true,
              name: true,
              receiptDisplayName: true,
              academicLevel: true,
            },
          },
          guardians: {
            orderBy: { isPrimary: 'desc' },
            select: {
              id: true,
              name: true,
              relationship: true,
              phone: true,
              isPrimary: true,
            },
          },
          discountPercent: true,
          tuitionDiscountPercent: true,
          tuitionDiscountAmount: true,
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
              baseAmount: true,
              tuitionComponent: true,
              hostelComponent: true,
              messComponent: true,
              otherComponent: true,
              discountAmount: true,
              paymentSplits: {
                select: { feeHead: true, amount: true },
              },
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
        const headSummary = computeInstallmentHeadBalances(shapedInstallments);
        const tillPresentMonth = computeTillPresentMonthDues(
          shapedInstallments,
          headSummary,
          now,
        );
        return {
          ...student,
          feeInstallments: shapedInstallments,
          ...carryover,
          isCarryoverDefaulter: carryover.hasPreviousSessionDues,
          remainingHostelMessTillPresentMonth:
            tillPresentMonth.remainingHostelMessTillPresentMonth,
          remainingOtherFeeTillPresentMonth:
            tillPresentMonth.remainingOtherFeeTillPresentMonth,
          tillPresentMonth,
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
          tuitionDiscountPercent: true,
          tuitionDiscountAmount: true,
          paymentType: true,
          address: true,
          city: true,
          state: true,
          pincode: true,
          branchId: true,
          branch: {
            select: {
              id: true,
              name: true,
              receiptDisplayName: true,
              academicLevel: true,
              address: true,
              city: true,
              state: true,
              zipCode: true,
              contactPhone: true,
            },
          },
          rollNumber: true,
          academicLevel: true,
          guardians: {
            orderBy: { isPrimary: 'desc' },
            select: { id: true, name: true, relationship: true, phone: true, isPrimary: true },
          },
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
          otherComponent: true,
          isAdmissionFee: true,
          discountPercent: true,
          discountAmount: true,
          paymentSplits: {
            select: {
              id: true,
              feeHead: true,
              amount: true,
              bankAccountId: true,
              utrNumber: true,
            },
          },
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
              admissionTuitionAmount: true,
              admissionHostelAmount: true,
              admissionMessAmount: true,
              admissionOtherAmount: true,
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
          receiptDate: true,
          transactionDate: true,
          status: true,
          createdAt: true,
          receipt: {
            select: {
              id: true,
              receiptNumber: true,
              documentUrl: true,
              receiptDate: true,
              transactionDate: true,
              receiptBranchId: true,
              receiptBranchName: true,
              receiptBranch: {
                select: {
                  id: true,
                  name: true,
                  receiptDisplayName: true,
                  academicLevel: true,
                  address: true,
                  city: true,
                  state: true,
                  zipCode: true,
                  contactPhone: true,
                },
              },
              receivedFrom: true,
              studentAddressSnapshot: true,
              batchNameSnapshot: true,
              sessionNameSnapshot: true,
              paymentModeLabel: true,
              utrChequeNumbers: true,
              remainingTuitionFee: true,
              remainingHostelFee: true,
              remainingMessFee: true,
              remainingOtherFee: true,
              remainingHostelMessTillPresentMonth: true,
              remainingOtherFeeTillPresentMonth: true,
              collectedByName: true,
              remarks: true,
              createdAt: true,
              splits: {
                select: {
                  id: true,
                  feeHead: true,
                  amount: true,
                  bankAccountId: true,
                  utrNumber: true,
                  bankAccount: {
                    select: { id: true, accountNumber: true, accountLabel: true },
                  },
                },
              },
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

    const headSummary = computeInstallmentHeadBalances(feeInstallments);
    const tillPresentMonth = computeTillPresentMonthDues(
      feeInstallments,
      headSummary,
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
        acc.otherTotal += (inst as any).otherComponent ?? 0;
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
        grossTuitionFee: headSummary.tuitionGrossTotal,
        netTuitionFee: headSummary.tuitionTotalNet,
        tuitionDiscountPercent: Number(
          (student as any).tuitionDiscountPercent ?? student.discountPercent ?? 0,
        ),
        tuitionDiscountAmount:
          Number((student as any).tuitionDiscountAmount || 0) ||
          headSummary.tuitionDiscountTotal,
        hostelTotal: 0,
        messTotal: 0,
        otherTotal: 0,
        inventoryChargesTotal: 0,
        finesTotal: 0,
        overdueCount: 0,
        hasPreviousSessionDues: carryover.hasPreviousSessionDues,
        previousSessionDueAmount: carryover.previousSessionDueAmount,
        previousSessionDueBreakdown: carryover.previousSessionDueBreakdown,
        currentSessionDueAmount: carryover.currentSessionDueAmount,
        totalCombinedDueAmount: carryover.totalCombinedDueAmount,
        remainingHostelMessTillPresentMonth:
          tillPresentMonth.remainingHostelMessTillPresentMonth,
        remainingOtherFeeTillPresentMonth:
          tillPresentMonth.remainingOtherFeeTillPresentMonth,
      },
    );
    summary.balanceDue = Math.max(0, summary.netTotal - summary.totalPaid);

    return {
      ...student,
      tuitionDiscountPercent: summary.tuitionDiscountPercent,
      tuitionDiscountAmount: summary.tuitionDiscountAmount,
      grossTuitionFee: summary.grossTuitionFee,
      netTuitionFee: summary.netTuitionFee,
      headBreakdown: {
        tuitionPending: headSummary.tuitionPending,
        hostelPending: headSummary.hostelPending,
        messPending: headSummary.messPending,
        otherPending: headSummary.otherPending,
        remainingHostelMessTillPresentMonth:
          tillPresentMonth.remainingHostelMessTillPresentMonth,
        remainingOtherFeeTillPresentMonth:
          tillPresentMonth.remainingOtherFeeTillPresentMonth,
        perInstallment: headSummary.perInstallment,
      },
      summary,
      remainingHostelMessTillPresentMonth:
        tillPresentMonth.remainingHostelMessTillPresentMonth,
      remainingOtherFeeTillPresentMonth:
        tillPresentMonth.remainingOtherFeeTillPresentMonth,
      tillPresentMonth,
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
            include: {
              student: {
                select: { firstName: true, lastName: true, enrollmentNumber: true },
              },
            },
          });

          if (!installment) throw new NotFoundException('Fee Installment not found');

          if (method !== PaymentMethod.CASH && referenceNumber?.trim() && this.utrValidation) {
            await this.utrValidation.assertNoDuplicateUtrs({
              client: tx,
              utrValues: [referenceNumber],
            });
          }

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
            method === PaymentMethod.CASH && this.cashLedgerService
              ? this.cashLedgerService.recordAutoSyncInTx(tx, {
                  branchId: effectiveBranchId,
                  direction: 'INFLOW',
                  entryType: 'RECEIVED',
                  category:
                    installment.chargeType === FeeChargeType.HOSTEL_MESS
                      ? 'HOSTEL_MESS'
                      : installment.chargeType === ('FINE' as FeeChargeType)
                        ? 'FINE'
                        : 'FEE_COLLECTION',
                  amount,
                  description: `Fee Receipt ${receiptNumber} — ${installment.label || 'Fee Installment'}`,
                  partyName: (installment as any).student
                    ? `${(installment as any).student.firstName} ${(installment as any).student.lastName}`.trim()
                    : null,
                  referenceType: 'FEE_PAYMENT',
                  referenceId: transaction.id,
                  recordedById: user.id,
                })
              : Promise.resolve(null),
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

  async getNextReceiptNumber() {
    const seq = await (this.prisma as any).receiptSequence?.findUnique?.({
      where: { scopeKey: 'GLOBAL' },
    });
    const lastNumber = Number(seq?.lastNumber ?? 1000);
    return {
      lastNumber,
      nextReceiptNumber: String(lastNumber + 1),
    };
  }

  private async allocateOrValidateReceiptNumberInTx(
    tx: any,
    requestedNumber?: string | null,
  ): Promise<string> {
    let currentLastNumber = 1000;

    if (typeof tx.$queryRaw === 'function') {
      const seqRows = await tx.$queryRaw<Array<{ id: string; last_number: number }>>`
        SELECT "id", "last_number"
        FROM "receipt_sequences"
        WHERE "scope_key" = 'GLOBAL'
        FOR UPDATE
      `;
      if (Array.isArray(seqRows) && seqRows.length > 0) {
        currentLastNumber = Number(seqRows[0].last_number ?? 1000);
      } else if (typeof tx.receiptSequence?.upsert === 'function') {
        const upserted = await tx.receiptSequence.upsert({
          where: { scopeKey: 'GLOBAL' },
          create: { scopeKey: 'GLOBAL', lastNumber: 1000 },
          update: {},
        });
        currentLastNumber = Number(upserted.lastNumber ?? 1000);
      }
    } else if (typeof tx.receiptSequence?.findUnique === 'function') {
      const seq = await tx.receiptSequence.findUnique({ where: { scopeKey: 'GLOBAL' } });
      currentLastNumber = Number(seq?.lastNumber ?? 1000);
    }

    const trimmed = requestedNumber?.trim();
    if (trimmed) {
      const duplicate = await tx.receipt.findUnique({
        where: { receiptNumber: trimmed },
        select: { id: true },
      });
      if (duplicate) {
        throw new ConflictException(
          `Receipt number "${trimmed}" is already in use. Please enter a unique receipt number.`,
        );
      }
      if (/^\d+$/.test(trimmed)) {
        const parsed = parseInt(trimmed, 10);
        if (parsed > currentLastNumber && typeof tx.receiptSequence?.upsert === 'function') {
          await tx.receiptSequence.upsert({
            where: { scopeKey: 'GLOBAL' },
            create: { scopeKey: 'GLOBAL', lastNumber: parsed },
            update: { lastNumber: parsed },
          });
        }
      }
      return trimmed;
    }

    let candidate = currentLastNumber + 1;
    // Skip past any manually-claimed higher receipt numbers cleanly
    while (candidate < currentLastNumber + 100) {
      const collision = await tx.receipt.findUnique({
        where: { receiptNumber: String(candidate) },
        select: { id: true },
      });
      if (!collision) break;
      candidate += 1;
    }

    if (typeof tx.receiptSequence?.upsert === 'function') {
      await tx.receiptSequence.upsert({
        where: { scopeKey: 'GLOBAL' },
        create: { scopeKey: 'GLOBAL', lastNumber: candidate },
        update: { lastNumber: candidate },
      });
    }

    return String(candidate);
  }

  async collectUnifiedPayment(
    branchId: string,
    dto: UnifiedCollectFeeDto,
    user: User,
    auditContext?: { ip?: string; userAgent?: string },
  ) {
    const activeSplits = (dto.splits ?? [])
      .map((s) => ({
        feeHead: s.feeHead,
        amount: Math.round(Number(s.amount || 0)),
        bankAccountId: s.bankAccountId?.trim() || null,
        utrNumber: s.utrNumber?.trim() || null,
      }))
      .filter((s) => s.amount > 0);

    if (activeSplits.length === 0) {
      throw new BadRequestException('Enter at least one positive split fee amount to collect.');
    }

    const totalCollected = activeSplits.reduce((sum, s) => sum + s.amount, 0);
    const receiptDate = new Date(dto.receiptDate);
    if (Number.isNaN(receiptDate.getTime())) {
      throw new BadRequestException('Invalid receiptDate');
    }
    const transactionDate = dto.transactionDate ? new Date(dto.transactionDate) : null;
    if (transactionDate && Number.isNaN(transactionDate.getTime())) {
      throw new BadRequestException('Invalid transactionDate');
    }

    let retries = 3;
    while (retries > 0) {
      try {
        const result = await this.prisma.$transaction(
          async (tx) => {
            const student = await tx.student.findFirst({
              where: { id: dto.studentId, branchId, deletedAt: null },
              include: {
                branch: {
                  select: { id: true, name: true, receiptDisplayName: true, address: true },
                },
                session: { select: { id: true, name: true } },
                enrollments: {
                  where: { status: 'ACTIVE', deletedAt: null },
                  take: 1,
                  include: {
                    batch: { select: { id: true, name: true } },
                    session: { select: { id: true, name: true } },
                  },
                },
                guardians: {
                  orderBy: { isPrimary: 'desc' },
                  take: 1,
                },
              },
            });

            if (!student) {
              throw new NotFoundException('Student not found in this branch');
            }

            const unpaidInstallments = await tx.feeInstallment.findMany({
              where: {
                studentId: student.id,
                status: { in: ['PENDING', 'PARTIALLY_PAID', 'OVERDUE'] },
              },
              include: {
                paymentSplits: {
                  select: { feeHead: true, amount: true },
                },
              },
              orderBy: [
                { dueDate: 'asc' },
                { isAdmissionFee: 'desc' },
                { createdAt: 'asc' },
              ],
            });

            const headSummaryBefore = computeInstallmentHeadBalances(unpaidInstallments);

            const requestedByHead: Record<FeeSplitHead, number> = {
              TUITION: 0,
              HOSTEL: 0,
              MESS: 0,
              OTHER: 0,
            };
            for (const split of activeSplits) {
              requestedByHead[split.feeHead] += split.amount;
            }

            const headChecks: Array<{ head: FeeSplitHead; label: string; pending: number }> = [
              { head: FeeSplitHead.TUITION, label: 'Tuition Fee', pending: headSummaryBefore.tuitionPending },
              { head: FeeSplitHead.HOSTEL, label: 'Hostel Fee', pending: headSummaryBefore.hostelPending },
              { head: FeeSplitHead.MESS, label: 'Mess Fee', pending: headSummaryBefore.messPending },
              { head: FeeSplitHead.OTHER, label: 'Other Fee', pending: headSummaryBefore.otherPending },
            ];
            for (const chk of headChecks) {
              if (requestedByHead[chk.head] > chk.pending) {
                throw new BadRequestException(
                  `Entered ${chk.label} payment (₹${(requestedByHead[chk.head] / 100).toLocaleString('en-IN')}) exceeds remaining ${chk.label} due (₹${(chk.pending / 100).toLocaleString('en-IN')}).`,
                );
              }
            }

            // Track mutable remaining balances per installment for FIFO allocation
            const mutablePerInst = new Map<
              string,
              {
                inst: (typeof unpaidInstallments)[number];
                TUITION: number;
                HOSTEL: number;
                MESS: number;
                OTHER: number;
                addedPaid: number;
              }
            >();
            for (const inst of unpaidInstallments) {
              const rem = headSummaryBefore.perInstallment[inst.id];
              mutablePerInst.set(inst.id, {
                inst,
                TUITION: rem?.tuitionRemaining ?? 0,
                HOSTEL: rem?.hostelRemaining ?? 0,
                MESS: rem?.messRemaining ?? 0,
                OTHER: rem?.otherRemaining ?? 0,
                addedPaid: 0,
              });
            }

            const splitRecordsToInsert: Array<{
              branchId: string;
              feeHead: FeeSplitHead;
              amount: number;
              bankAccountId: string | null;
              utrNumber: string | null;
              installmentId: string;
            }> = [];

            for (const split of activeSplits) {
              let remainingToAllocate = split.amount;
              for (const inst of unpaidInstallments) {
                if (remainingToAllocate <= 0) break;
                const tracker = mutablePerInst.get(inst.id)!;
                const availableInHead = tracker[split.feeHead];
                if (availableInHead <= 0) continue;

                const take = Math.min(availableInHead, remainingToAllocate);
                tracker[split.feeHead] -= take;
                tracker.addedPaid += take;
                remainingToAllocate -= take;

                splitRecordsToInsert.push({
                  branchId,
                  feeHead: split.feeHead,
                  amount: take,
                  bankAccountId: split.bankAccountId,
                  utrNumber: split.utrNumber,
                  installmentId: inst.id,
                });
              }
              if (remainingToAllocate > 0) {
                throw new BadRequestException(
                  `Unable to allocate full ${split.feeHead} amount across pending installments.`,
                );
              }
            }

            // Resolve Receipt Branch Name cleanly
            let resolvedReceiptBranchId = dto.receiptBranchId || branchId;
            let resolvedReceiptBranchName = dto.receiptBranchName?.trim() || null;
            if (!resolvedReceiptBranchName) {
              const selectedBranch =
                resolvedReceiptBranchId === student.branch.id
                  ? student.branch
                  : await tx.branch.findUnique({
                      where: { id: resolvedReceiptBranchId },
                      select: { id: true, name: true, receiptDisplayName: true },
                    });
              if (!selectedBranch) {
                resolvedReceiptBranchId = branchId;
                resolvedReceiptBranchName =
                  student.branch.receiptDisplayName || student.branch.name;
              } else {
                resolvedReceiptBranchName =
                  (selectedBranch as any).receiptDisplayName || selectedBranch.name;
              }
            }

            const receiptNumber = await this.allocateOrValidateReceiptNumberInTx(
              tx,
              dto.receiptNumber,
            );

            // Build combined UTR/Cheque summary and validate global UTR uniqueness
            const utrParts = new Set<string>();
            if (dto.utrChequeNumbers?.trim()) {
              utrParts.add(dto.utrChequeNumbers.trim());
            }
            for (const split of activeSplits) {
              if (split.utrNumber) utrParts.add(split.utrNumber);
            }
            const combinedReferenceNo = Array.from(utrParts).join(', ') || null;

            if (dto.paymentMode !== PaymentMethod.CASH && this.utrValidation && utrParts.size > 0) {
              await this.utrValidation.assertNoDuplicateUtrs({
                client: tx,
                utrValues: Array.from(utrParts),
              });
            }

            const transaction = await tx.paymentTransaction.create({
              data: {
                studentId: student.id,
                branchId,
                amount: totalCollected,
                paymentMethod: dto.paymentMode,
                referenceNumber: combinedReferenceNo,
                status: PaymentStatus.SUCCESS,
                receiptDate,
                transactionDate,
              },
            });

            // Persist installment updates + sync fines
            const touchedFineInstallmentIds: string[] = [];
            for (const tracker of mutablePerInst.values()) {
              if (tracker.addedPaid <= 0) continue;
              const newPaid = tracker.inst.amountPaid + tracker.addedPaid;
              const newStatus =
                newPaid >= tracker.inst.amountDue
                  ? InstallmentStatus.PAID
                  : InstallmentStatus.PARTIALLY_PAID;

              await tx.feeInstallment.update({
                where: { id: tracker.inst.id },
                data: {
                  amountPaid: newPaid,
                  status: newStatus,
                },
              });

              if (
                newStatus === InstallmentStatus.PAID &&
                tracker.inst.chargeType === ('FINE' as FeeChargeType)
              ) {
                touchedFineInstallmentIds.push(tracker.inst.id);
              }
            }

            if (
              touchedFineInstallmentIds.length > 0 &&
              typeof (tx as any).studentFineComplaint?.updateMany === 'function'
            ) {
              await (tx as any).studentFineComplaint.updateMany({
                where: { feeInstallmentId: { in: touchedFineInstallmentIds } },
                data: {
                  status: 'PAID',
                  resolvedById: user.id,
                  resolvedAt: new Date(),
                  resolutionRemarks: `Paid via receipt ${receiptNumber}`,
                },
              });
            }

            const remainingTuitionFee = Math.max(
              0,
              headSummaryBefore.tuitionPending - requestedByHead.TUITION,
            );
            const remainingHostelFee = Math.max(
              0,
              headSummaryBefore.hostelPending - requestedByHead.HOSTEL,
            );
            const remainingMessFee = Math.max(
              0,
              headSummaryBefore.messPending - requestedByHead.MESS,
            );
            const remainingOtherFee = Math.max(
              0,
              headSummaryBefore.otherPending - requestedByHead.OTHER,
            );

            // Compute Till-Present-Month remaining dues dynamically from post-split installment balances
            const postPaymentHeadSummary: StudentHeadSummary = {
              ...headSummaryBefore,
              tuitionPending: remainingTuitionFee,
              hostelPending: remainingHostelFee,
              messPending: remainingMessFee,
              otherPending: remainingOtherFee,
              totalPending:
                remainingTuitionFee + remainingHostelFee + remainingMessFee + remainingOtherFee,
              perInstallment: {},
            };
            for (const [instId, tracker] of mutablePerInst.entries()) {
              postPaymentHeadSummary.perInstallment[instId] = {
                installmentId: instId,
                tuitionRemaining: tracker.TUITION,
                hostelRemaining: tracker.HOSTEL,
                messRemaining: tracker.MESS,
                otherRemaining: tracker.OTHER,
                totalRemaining:
                  tracker.TUITION + tracker.HOSTEL + tracker.MESS + tracker.OTHER,
              };
            }
            const tillPresentMonthAfter = computeTillPresentMonthDues(
              unpaidInstallments,
              postPaymentHeadSummary,
              new Date(),
            );

            const activeEnrollment = student.enrollments?.[0];
            const batchNameSnapshot = activeEnrollment?.batch?.name || null;
            const sessionNameSnapshot =
              activeEnrollment?.session?.name || student.session?.name || null;
            const primaryGuardian = student.guardians?.[0];
            const defaultReceivedFrom = primaryGuardian?.name
              ? `${primaryGuardian.name} (${student.firstName} ${student.lastName})`
              : `${student.firstName} ${student.lastName}`;
            const defaultAddress = [
              student.address,
              student.city,
              student.state,
              student.pincode,
            ]
              .filter(Boolean)
              .join(', ');
            const collectorName = (user as any).name || user.email || 'Accounts Officer';

            const receipt = await tx.receipt.create({
              data: {
                transactionId: transaction.id,
                receiptNumber,
                receiptDate,
                transactionDate,
                receiptBranchId: resolvedReceiptBranchId,
                receiptBranchName: resolvedReceiptBranchName,
                receivedFrom: dto.receivedFrom?.trim() || defaultReceivedFrom,
                studentAddressSnapshot: dto.address?.trim() || defaultAddress || null,
                batchNameSnapshot,
                sessionNameSnapshot,
                paymentModeLabel: dto.paymentMode,
                utrChequeNumbers: combinedReferenceNo,
                remainingTuitionFee,
                remainingHostelFee,
                remainingMessFee,
                remainingOtherFee,
                remainingHostelMessTillPresentMonth:
                  tillPresentMonthAfter.remainingHostelMessTillPresentMonth,
                remainingOtherFeeTillPresentMonth:
                  tillPresentMonthAfter.remainingOtherFeeTillPresentMonth,
                collectedById: user.id,
                collectedByName: collectorName,
                remarks: dto.remarks?.trim() || null,
              },
            });

            await (tx as any).feePaymentSplit.createMany({
              data: splitRecordsToInsert.map((row) => ({
                ...row,
                transactionId: transaction.id,
                receiptId: receipt.id,
              })),
            });

            // Credit selected Bank Accounts atomically
            const bankCreditedSummary: Array<{
              bankAccountId: string;
              accountNumber: string;
              accountLabel: string;
              amount: number;
              feeHead: string;
            }> = [];
            if (this.bankAccountsService) {
              for (const split of activeSplits) {
                if (!split.bankAccountId) continue;
                const moved = await this.bankAccountsService.recordMovementInTx(tx, {
                  branchId,
                  bankAccountId: split.bankAccountId,
                  direction: 'CREDIT',
                  amount: split.amount,
                  sourceType: BankTransactionSourceType.FEE_PAYMENT,
                  sourceId: transaction.id,
                  referenceNo: split.utrNumber || combinedReferenceNo || receiptNumber,
                  remarks: `Receipt #${receiptNumber} (${split.feeHead}) — ${student.firstName} ${student.lastName}`,
                  recordedById: user.id,
                });
                bankCreditedSummary.push({
                  bankAccountId: moved.account.id,
                  accountNumber: moved.account.accountNumber,
                  accountLabel: moved.account.accountLabel,
                  amount: split.amount,
                  feeHead: split.feeHead,
                });
              }
            }

            // Auto-sync Cash collection to Cash Ledger inside same DB transaction
            if (dto.paymentMode === PaymentMethod.CASH && this.cashLedgerService) {
              const pureHostelMess =
                requestedByHead.HOSTEL + requestedByHead.MESS > 0 &&
                requestedByHead.TUITION === 0 &&
                requestedByHead.OTHER === 0;
              await this.cashLedgerService.recordAutoSyncInTx(tx, {
                branchId,
                direction: 'INFLOW',
                entryType: 'RECEIVED',
                category: pureHostelMess ? 'HOSTEL_MESS' : 'FEE_COLLECTION',
                amount: totalCollected,
                description: `Fee Receipt #${receiptNumber} — ${student.firstName} ${student.lastName} (${student.enrollmentNumber})`,
                partyName: `${student.firstName} ${student.lastName}`.trim(),
                referenceType: 'FEE_PAYMENT',
                referenceId: transaction.id,
                recordedById: user.id,
                transactionDate: receiptDate,
              });
            }

            const totalRemainingAfter =
              remainingTuitionFee +
              remainingHostelFee +
              remainingMessFee +
              remainingOtherFee;

            await tx.auditLog.create({
              data: {
                userId: user.id,
                branchId,
                studentId: student.id,
                actorName: collectorName,
                actorRole: (user as any).role || null,
                module: 'FEES',
                action: AuditAction.PAYMENT,
                entity: 'Receipt',
                entityId: receipt.id,
                summary: `Collected ₹${(totalCollected / 100).toLocaleString('en-IN')} via Receipt #${receiptNumber} (${resolvedReceiptBranchName}) — Remaining ₹${(totalRemainingAfter / 100).toLocaleString('en-IN')}`,
                oldData: {
                  totalPendingBefore: headSummaryBefore.totalPending,
                  tuitionPendingBefore: headSummaryBefore.tuitionPending,
                  hostelPendingBefore: headSummaryBefore.hostelPending,
                  messPendingBefore: headSummaryBefore.messPending,
                  otherPendingBefore: headSummaryBefore.otherPending,
                },
                newData: {
                  receiptId: receipt.id,
                  receiptNumber,
                  receiptBranchName: resolvedReceiptBranchName,
                  collectedAmount: totalCollected,
                  totalRequiredAmount: headSummaryBefore.totalPending,
                  remainingDue: totalRemainingAfter,
                  remainingTuitionFee,
                  remainingHostelFee,
                  remainingMessFee,
                  remainingOtherFee,
                  remainingHostelMessTillPresentMonth:
                    tillPresentMonthAfter.remainingHostelMessTillPresentMonth,
                  remainingOtherFeeTillPresentMonth:
                    tillPresentMonthAfter.remainingOtherFeeTillPresentMonth,
                  paymentMethod: dto.paymentMode,
                  referenceNumber: combinedReferenceNo,
                  splits: requestedByHead,
                  bankAccountsCredited: bankCreditedSummary,
                },
                metadata: {
                  receiptNumber,
                  collectedAmount: totalCollected,
                  remainingDue: totalRemainingAfter,
                  paymentMethod: dto.paymentMode,
                },
                ipAddress: auditContext?.ip || null,
                userAgent: auditContext?.userAgent || null,
              },
            });

            const savedSplits = await (tx as any).feePaymentSplit.findMany({
              where: { receiptId: receipt.id },
              include: {
                bankAccount: {
                  select: { id: true, accountNumber: true, accountLabel: true },
                },
              },
            });

            return {
              transaction,
              receipt: {
                ...receipt,
                splits: savedSplits.map((s: any) => ({
                  id: s.id,
                  feeHead: s.feeHead,
                  amount: s.amount,
                  bankAccountId: s.bankAccountId ?? null,
                  accountNumber: s.bankAccount?.accountNumber ?? null,
                  accountLabel: s.bankAccount?.accountLabel ?? null,
                  utrNumber: s.utrNumber ?? null,
                  installmentId: s.installmentId ?? null,
                })),
              },
              headBreakdownAfter: {
                tuitionPending: remainingTuitionFee,
                hostelPending: remainingHostelFee,
                messPending: remainingMessFee,
                otherPending: remainingOtherFee,
                remainingHostelMessTillPresentMonth:
                  tillPresentMonthAfter.remainingHostelMessTillPresentMonth,
                remainingOtherFeeTillPresentMonth:
                  tillPresentMonthAfter.remainingOtherFeeTillPresentMonth,
              },
            };
          },
          { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
        );

        try {
          this.eventEmitter.emit('dashboard.kpis.invalidate', { branchId });
        } catch {
          // Non-fatal
        }

        let documentUrl: string | null = null;
        try {
          documentUrl = await this.generateAndUploadReceiptPdf(
            result.receipt.id,
            dto.studentId,
          );
        } catch (pdfErr: any) {
          this.logger.warn(
            `Non-fatal receipt R2 upload skipped for #${result.receipt.receiptNumber}: ${pdfErr?.message}`,
          );
        }

        return {
          transaction: result.transaction,
          receipt: {
            ...result.receipt,
            documentUrl,
          },
          headBreakdownAfter: result.headBreakdownAfter,
        };
      } catch (error: any) {
        if (error?.code === 'P2034' || error?.code === 'P2002') {
          retries -= 1;
          if (retries === 0) {
            throw new ConflictException(
              'Concurrent payment or duplicate receipt number detected. Please verify receipt number and retry.',
            );
          }
        } else {
          throw error;
        }
      }
    }
    throw new Error('Unreachable');
  }

  async updateReceiptNumber(
    receiptId: string,
    branchId: string,
    dto: UpdateReceiptNumberDto,
    user: User,
    auditContext?: { ip?: string; userAgent?: string },
  ) {
    const newNumber = dto.receiptNumber.trim();
    if (!newNumber) {
      throw new BadRequestException('Receipt number cannot be empty');
    }

    return this.prisma.$transaction(async (tx) => {
      const existing = await tx.receipt.findFirst({
        where: {
          id: receiptId,
          transaction: { branchId },
        },
        include: {
          transaction: { select: { studentId: true, branchId: true } },
        },
      });
      if (!existing) {
        throw new NotFoundException('Receipt not found in this branch');
      }
      if (existing.receiptNumber === newNumber) {
        return existing;
      }

      const collision = await tx.receipt.findFirst({
        where: {
          receiptNumber: newNumber,
          id: { not: receiptId },
        },
        select: { id: true },
      });
      if (collision) {
        throw new ConflictException(`Receipt number "${newNumber}" is already assigned to another receipt.`);
      }

      const updated = await tx.receipt.update({
        where: { id: receiptId },
        data: {
          receiptNumber: newNumber,
          documentUrl: null, // Invalidate stale PDF object key
        },
      });

      if (/^\d+$/.test(newNumber) && typeof (tx as any).receiptSequence?.findUnique === 'function') {
        const parsed = parseInt(newNumber, 10);
        const seq = await (tx as any).receiptSequence.findUnique({
          where: { scopeKey: 'GLOBAL' },
        });
        if (!seq || parsed > Number(seq.lastNumber ?? 0)) {
          await (tx as any).receiptSequence.upsert({
            where: { scopeKey: 'GLOBAL' },
            create: { scopeKey: 'GLOBAL', lastNumber: parsed },
            update: { lastNumber: parsed },
          });
        }
      }

      await tx.auditLog.create({
        data: {
          userId: user.id,
          branchId,
          studentId: existing.transaction.studentId,
          actorName: (user as any).name || user.email || null,
          actorRole: (user as any).role || null,
          module: 'FEES',
          action: AuditAction.UPDATE,
          entity: 'Receipt',
          entityId: receiptId,
          summary: `Edited receipt number from ${existing.receiptNumber} to ${newNumber}`,
          oldData: { receiptNumber: existing.receiptNumber },
          newData: { receiptNumber: newNumber },
          ipAddress: auditContext?.ip || null,
          userAgent: auditContext?.userAgent || null,
        },
      });

      return updated;
    });
  }

  async getReceiptPdfBuffer(receiptId: string, branchId: string) {
    const receipt = await this.prisma.receipt.findFirst({
      where: {
        id: receiptId,
        transaction: { branchId },
      },
      include: {
        receiptBranch: {
          select: {
            id: true,
            name: true,
            receiptDisplayName: true,
            academicLevel: true,
            address: true,
            city: true,
            state: true,
            zipCode: true,
            contactPhone: true,
          },
        },
        splits: {
          include: {
            bankAccount: { select: { id: true, accountNumber: true, accountLabel: true } },
          },
        },
        transaction: {
          include: {
            student: {
              include: {
                session: { select: { id: true, name: true } },
                enrollments: {
                  where: { status: 'ACTIVE', deletedAt: null },
                  take: 1,
                  include: {
                    batch: { select: { id: true, name: true } },
                    session: { select: { id: true, name: true } },
                  },
                },
                guardians: {
                  orderBy: { isPrimary: 'desc' },
                  take: 1,
                },
              },
            },
            branch: true,
          },
        },
      },
    });

    if (!receipt) {
      throw new NotFoundException('Receipt not found in this branch');
    }

    const instituteSettings =
      (await (this.prisma as any).instituteSettings
        ?.findUnique?.({ where: { branchId: receipt.transaction.branchId } })
        .catch(() => null)) ?? null;

    const buffer = await this.buildPdfBuffer(receipt, instituteSettings);
    const sanitizedNum = receipt.receiptNumber.replace(/[^a-zA-Z0-9_-]/g, '_');
    return {
      buffer,
      receiptNumber: receipt.receiptNumber,
      fileName: `NKC-Receipt-${sanitizedNum}.pdf`,
    };
  }

  async generateAndUploadReceiptPdf(receiptId: string, studentId: string) {
    const receipt = await this.prisma.receipt.findUnique({
      where: { id: receiptId },
      include: {
        receiptBranch: {
          select: {
            id: true,
            name: true,
            receiptDisplayName: true,
            academicLevel: true,
            address: true,
            city: true,
            state: true,
            zipCode: true,
            contactPhone: true,
          },
        },
        splits: {
          include: {
            bankAccount: { select: { id: true, accountNumber: true, accountLabel: true } },
          },
        },
        transaction: {
          include: {
            student: {
              include: {
                session: { select: { id: true, name: true } },
                enrollments: {
                  where: { status: 'ACTIVE', deletedAt: null },
                  take: 1,
                  include: {
                    batch: { select: { id: true, name: true } },
                    session: { select: { id: true, name: true } },
                  },
                },
                guardians: {
                  orderBy: { isPrimary: 'desc' },
                  take: 1,
                },
              },
            },
            branch: true,
          },
        },
      },
    });

    if (!receipt) throw new NotFoundException('Receipt not found');

    const instituteSettings =
      (await (this.prisma as any).instituteSettings
        ?.findUnique?.({ where: { branchId: receipt.transaction.branchId } })
        .catch(() => null)) ?? null;

    const pdfBuffer = await this.buildPdfBuffer(receipt, instituteSettings);

    // Upload to R2/S3
    const fileKey = `receipts/${receipt.transaction.branchId}/${new Date().getFullYear()}/${receipt.receiptNumber.split('/').join('_')}.pdf`;

    await this.s3Client.send(
      new PutObjectCommand({
        Bucket: this.bucketName,
        Key: fileKey,
        Body: pdfBuffer,
        ContentType: 'application/pdf',
      }),
    );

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
    const student = receipt.transaction?.student ?? {};
    const branch = receipt.receiptBranch || receipt.transaction?.branch || {};
    const enrollment = student.enrollments?.[0];
    const guardian = student.guardians?.[0];

    const fallbackAddress = [
      student.address,
      student.city,
      student.state,
      student.pincode,
    ]
      .filter(Boolean)
      .join(', ');

    const splits = Array.isArray(receipt.splits)
      ? receipt.splits.map((s: any) => ({
          feeHead: s.feeHead,
          amount: s.amount,
          accountNumber: s.bankAccount?.accountNumber ?? null,
          accountLabel: s.bankAccount?.accountLabel ?? null,
          utrNumber: s.utrNumber ?? null,
        }))
      : [];

    const branchAddress = [branch.address, branch.city, branch.state, branch.zipCode]
      .filter(Boolean)
      .join(', ');

    return buildNkcMoneyReceiptPdf({
      receiptNumber: receipt.receiptNumber,
      receiptDate: receipt.receiptDate || receipt.createdAt || new Date(),
      transactionDate: receipt.transactionDate || receipt.transaction?.transactionDate || null,
      branchName:
        receipt.receiptBranchName ||
        branch.receiptDisplayName ||
        branch.name ||
        'Main Campus',
      branchAddress: branchAddress || null,
      branchAcademicLevel: branch.academicLevel ?? student.academicLevel ?? null,
      branchPhone: branch.contactPhone ?? null,
      receivedFrom:
        receipt.receivedFrom ||
        (guardian?.name
          ? `${guardian.name} (${student.firstName || ''} ${student.lastName || ''})`.trim()
          : `${student.firstName || ''} ${student.lastName || ''}`.trim() || 'Student'),
      studentName: `${student.firstName || ''} ${student.lastName || ''}`.trim() || 'Student',
      enrollmentNumber: student.enrollmentNumber || 'N/A',
      rollNumber: student.rollNumber || null,
      batchName: receipt.batchNameSnapshot || enrollment?.batch?.name || null,
      sessionName:
        receipt.sessionNameSnapshot ||
        enrollment?.session?.name ||
        student.session?.name ||
        null,
      address: receipt.studentAddressSnapshot || fallbackAddress || null,
      totalAmountPaise: receipt.transaction?.amount ?? 0,
      paymentMode: receipt.paymentModeLabel || receipt.transaction?.paymentMethod || 'CASH',
      utrChequeNumbers: receipt.utrChequeNumbers || receipt.transaction?.referenceNumber || null,
      splits,
      remainingTuitionFee: receipt.remainingTuitionFee ?? 0,
      remainingHostelFee: receipt.remainingHostelFee ?? 0,
      remainingMessFee: receipt.remainingMessFee ?? 0,
      remainingOtherFee: receipt.remainingOtherFee ?? 0,
      remainingHostelMessTillPresentMonth:
        (receipt as any).remainingHostelMessTillPresentMonth ??
        (receipt.remainingHostelFee ?? 0) + (receipt.remainingMessFee ?? 0),
      remainingOtherFeeTillPresentMonth:
        (receipt as any).remainingOtherFeeTillPresentMonth ?? (receipt.remainingOtherFee ?? 0),
      collectedByName: receipt.collectedByName || null,
      remarks: receipt.remarks || null,
      instituteSettings,
      logoBuffer: null,
    });
  }
}
