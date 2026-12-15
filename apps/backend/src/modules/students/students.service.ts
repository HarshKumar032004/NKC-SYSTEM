import { Injectable, NotFoundException, BadRequestException, Inject, Optional, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectQueue } from '@nestjs/bullmq';
import { Queue } from 'bullmq';
import { PrismaService } from '../../prisma/prisma.service';
import { S3Client, PutObjectCommand, GetObjectCommand, HeadObjectCommand } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { TransferBatchDto, UpdateStudentStatusDto } from '@nkc/shared-types';
import { User, AuditAction, PaymentType, Prisma } from '@prisma/client';
import { STORAGE_CLIENT } from '../storage/storage.module';
import { Redis } from 'ioredis';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { maskPii } from '../../utils/mask-pii.util';
import { buildStudentExamHistory } from '../../common/utils/grading.util';
import { computeStudentExamPerformanceSummary } from '../exams/exam-analytics.util';
import {
  getCachedPresignedUrl,
  invalidateCachedPresignedUrl,
  setCachedPresignedUrl,
} from '../../common/cache/hot-lookup-cache';
import {
  calculateAdmissionFeeItem,
  calculateFeePlan,
  computeInstallmentHeadBalances,
  resolveEffectiveInstallmentStatus,
} from '../fees/fee-calculator.util';
import { computeStudentCarryoverSummary } from '../fees/carryover-dues.util';
import {
  fetchStudentKitEligibility,
  issueAdmissionKitSelectionsInTx,
} from '../operations/admission-kit.util';
import { buildAuditFieldChanges } from '../audit/audit.sanitizer';
import * as crypto from 'crypto';
import {
  generateNextStudentIdentifiersInTx,
  previewNextStudentIdentifiers,
} from './student-identifiers.util';
import {
  ALLOWED_UPLOAD_MIMES,
  BackendCreateStudentDto,
  BackendStudentFilterQueryDto,
  BackendUpdateStudentDto,
  MAX_UPLOAD_SIZE_BYTES,
} from './dto/students.dto';

/**
 * Clamps date addition across month boundaries so that days exceeding the target month's
 * maximum days (e.g. Jan 31 + 1 month) are clamped to the final valid day of the target month
 * (e.g. Feb 28 in non-leap year or Feb 29 in leap year) instead of overflowing into the subsequent month.
 * Preserves the caller's date object without mutation and preserves hours, minutes, seconds, milliseconds.
 */
export function addMonthsClamped(date: Date, months: number): Date {
  if (Number.isNaN(date.getTime())) {
    throw new RangeError('Invalid date provided to addMonthsClamped');
  }
  if (!Number.isInteger(months) || months < 0) {
    throw new RangeError(`Unsupported month offset: ${months}. Expected non-negative integer.`);
  }
  if (months === 0) {
    return new Date(date.getTime());
  }

  const result = new Date(date.getTime());
  const originalDay = result.getDate();

  // Set day to 1 before modifying month to prevent JavaScript internal overflow
  result.setDate(1);
  result.setMonth(result.getMonth() + months);

  // Find the last day of the resulting month
  const maxDaysInTargetMonth = new Date(
    result.getFullYear(),
    result.getMonth() + 1,
    0
  ).getDate();

  // Clamp to the smaller of originalDay or maxDaysInTargetMonth
  result.setDate(Math.min(originalDay, maxDaysInTargetMonth));

  return result;
}

@Injectable()
export class StudentsService {
  private readonly logger = new Logger(StudentsService.name);
  private readonly bucketName: string;

  constructor(
    private readonly prisma: PrismaService,
    @Inject(STORAGE_CLIENT) private readonly s3Client: S3Client,
    private readonly configService: ConfigService,
    @Inject('REDIS_CLIENT') private readonly redis: Redis,
    private readonly eventEmitter: EventEmitter2,
    @Optional() @InjectQueue('fee-reminders') private readonly feeRemindersQueue?: Queue,
  ) {
    this.bucketName = this.configService.get('R2_BUCKET_NAME') || 'nkc-ims-vault';
  }



  private async signPhotoUrl(photoUrl: string | null): Promise<string | null> {
    if (!photoUrl) return null;
    if (photoUrl.startsWith('r2/')) {
      const cached = getCachedPresignedUrl(this.s3Client, this.bucketName, photoUrl);
      if (cached) {
        return cached;
      }
      const command = new GetObjectCommand({
        Bucket: this.bucketName,
        Key: photoUrl,
      });
      const signedUrl = await getSignedUrl(this.s3Client, command, { expiresIn: 3600 });
      if (signedUrl) {
        setCachedPresignedUrl(this.s3Client, this.bucketName, photoUrl, signedUrl);
      }
      return signedUrl;
    }
    return photoUrl;
  }

  private async logAudit(
    tx: any,
    user: User | string,
    action: AuditAction,
    entityId: string,
    oldData: any,
    newData: any,
    auditContext?: { ip?: string; userAgent?: string; branchId?: string },
  ) {
    const userId = typeof user === 'string' ? user : user.id;
    const actorName =
      typeof user === 'string' ? null : (user as any).name || user.email || null;
    const actorRole = typeof user === 'string' ? null : (user as any).role || null;
    const resolvedBranchId =
      auditContext?.branchId || newData?.branchId || oldData?.branchId || null;
    const studentName =
      newData?.firstName && newData?.lastName
        ? `${newData.firstName} ${newData.lastName}`
        : null;
    const summary =
      action === AuditAction.CREATE
        ? `Admitted student ${studentName || entityId}`
        : newData?.operation === 'TRANSFER_BATCH'
          ? 'Transferred student batch enrollment'
          : newData?.operation === 'STATUS_UPDATE'
            ? `Updated student lifecycle status to ${newData.newStatus}`
            : `Updated student profile ${studentName || entityId}`;

    const changes =
      action === AuditAction.UPDATE &&
      newData?.operation !== 'TRANSFER_BATCH' &&
      newData?.operation !== 'STATUS_UPDATE'
        ? buildAuditFieldChanges(oldData, newData, [
            { key: 'firstName', label: 'First Name' },
            { key: 'lastName', label: 'Last Name' },
            { key: 'phone', label: 'Phone Number' },
            { key: 'email', label: 'Email' },
            { key: 'gender', label: 'Gender' },
            { key: 'dob', label: 'Date of Birth' },
            { key: 'address', label: 'Address' },
            { key: 'city', label: 'City' },
            { key: 'state', label: 'State' },
            { key: 'pincode', label: 'Pincode' },
            { key: 'academicLevel', label: 'Academic Level' },
            { key: 'isHosteler', label: 'Hosteler' },
            { key: 'hostelRoomType', label: 'Hostel Room Type' },
            { key: 'hasLaundry', label: 'Laundry Service' },
            { key: 'rollNumber', label: 'Roll Number' },
            { key: 'paymentType', label: 'Payment Type' },
            { key: 'discountPercent', label: 'Discount %' },
            { key: 'sessionId', label: 'Academic Session' },
            { key: 'status', label: 'Status' },
          ])
        : newData?.operation === 'STATUS_UPDATE'
          ? [
              {
                field: 'status',
                label: 'Student Status',
                before: oldData?.previousStatus ?? null,
                after: newData?.newStatus ?? null,
              },
            ]
          : newData?.operation === 'TRANSFER_BATCH'
            ? [
                {
                  field: 'batchId',
                  label: 'Batch Transfer',
                  before: oldData?.previousBatchId ?? null,
                  after: newData?.targetBatchId ?? null,
                },
              ]
            : [];

    const isUuid =
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(entityId);

    await tx.auditLog.create({
      data: {
        userId,
        branchId: resolvedBranchId,
        ...(isUuid ? { studentId: entityId } : {}),
        ...(actorName ? { actorName } : {}),
        ...(actorRole ? { actorRole } : {}),
        module: 'STUDENTS',
        action,
        entity: 'Student',
        entityId,
        summary,
        oldData: oldData ? JSON.stringify(oldData) : null,
        newData: newData ? JSON.stringify(newData) : null,
        ...(changes.length > 0 ? { metadata: { changes } } : {}),
        ipAddress: auditContext?.ip || null,
        userAgent: auditContext?.userAgent || null,
      },
    });
  }

  async getNextIdentifiers(
    branchId: string,
    query: { batchId?: string; sessionId?: string; admissionDate?: string },
  ) {
    const [batch, session] = await Promise.all([
      query.batchId
        ? this.prisma.batch.findFirst({
            where: { id: query.batchId, branchId },
            select: { id: true, name: true, sessionId: true },
          })
        : Promise.resolve(null),
      query.sessionId
        ? this.prisma.academicSession.findFirst({
            where: { id: query.sessionId, branchId },
            select: { id: true, name: true, startDate: true, endDate: true },
          })
        : this.prisma.academicSession.findFirst({
            where: { branchId, isCurrent: true },
            select: { id: true, name: true, startDate: true, endDate: true },
          }),
    ]);

    return previewNextStudentIdentifiers(this.prisma, {
      admissionDate: query.admissionDate ?? new Date(),
      batchName: batch?.name ?? null,
      session,
    });
  }

  async createStudent(dto: BackendCreateStudentDto, activeBranchId: string, user: User, auditContext?: { ip?: string; userAgent?: string }) {
    const [batch, course, academicSession, branch] = await Promise.all([
      this.prisma.batch.findFirst({
        where: { id: dto.batchId, branchId: activeBranchId },
        select: { id: true, name: true, sessionId: true },
      }),
      dto.courseId
        ? this.prisma.course.findFirst({
            where: { id: dto.courseId, branchId: activeBranchId },
            select: { id: true },
          })
        : Promise.resolve({ id: 'skip' }),
      this.prisma.academicSession.findFirst({
        where: { id: dto.sessionId, branchId: activeBranchId },
        select: { id: true, name: true, startDate: true, endDate: true },
      }),
      this.prisma.branch.findUnique({
        where: { id: activeBranchId },
        select: { id: true, academicLevel: true },
      }),
    ]);

    if (!batch) throw new BadRequestException('Invalid batch ID');
    if (dto.courseId && !course) throw new NotFoundException('Selected course does not exist in this branch');
    if (!academicSession) throw new NotFoundException('Selected academic session does not exist in this branch');
    if (!branch) throw new BadRequestException('Branch not found');

    const resolvedIsHosteler = Boolean(dto.isHosteler);
    const resolvedHostelRoomType = resolvedIsHosteler ? (dto.hostelRoomType ?? null) : null;
    const resolvedHasLaundry = resolvedIsHosteler ? Boolean(dto.hasLaundry) : false;
    const resolvedAcademicLevel =
      dto.academicLevel ?? ((branch as any).academicLevel as any) ?? 'SENIOR';

    const createdStudent = await this.prisma.$transaction(async (tx) => {
      const identifiers =
        dto.enrollmentNumber && dto.rollNumber
          ? null
          : await generateNextStudentIdentifiersInTx(tx, {
              admissionDate: dto.admissionDate ?? new Date(),
              batchName: (batch as any).name ?? null,
              session: academicSession as any,
            });
      const enrollmentNumber = dto.enrollmentNumber?.trim() || identifiers!.enrollmentNumber;
      const rollNumber = dto.rollNumber?.trim() || identifiers!.rollNumber;

      const student = await tx.student.create({
        data: {
          enrollmentNumber,
          rollNumber,
          firstName: dto.firstName,
          lastName: dto.lastName,
          dob: dto.dob,
          gender: dto.gender,
          bloodGroup: dto.bloodGroup,
          category: dto.category || null,
          nationality: dto.nationality || null,
          branchId: activeBranchId, // Enforced tenant isolation
          courseId: dto.courseId ?? null,
          sessionId: dto.sessionId,
          academicLevel: resolvedAcademicLevel,
          photoUrl: dto.photoUrl || null,
          address: dto.address || null,
          city: dto.city || null,
          state: dto.state || null,
          pincode: dto.pincode || null,
          emergencyContactName: dto.emergencyContactName || null,
          emergencyContactPhone: dto.emergencyContactPhone || null,
          email: dto.email || null,
          phone: dto.phone || null,
          aadharNumber: dto.aadharNumber || null,
          admissionDate: dto.admissionDate,
          previousSchool: dto.previousSchool || null,
          isHosteler: resolvedIsHosteler,
          hostelRoomType: resolvedHostelRoomType,
          hasLaundry: resolvedHasLaundry,
          discountPercent: dto.discountPercent,
          tuitionDiscountPercent: dto.discountPercent ?? 0,
          paymentType: dto.paymentType,
          admittedById: user?.id ?? null,
          guardians: {
            create: dto.guardians.map((g: any) => ({
              name: g.name,
              relationship: g.relationship,
              phone: g.phone,
              email: g.email,
              occupation: g.occupation,
              isPrimary: g.isPrimary,
            })),
          },
          enrollments: {
            create: {
              batchId: dto.batchId,
              sessionId: dto.sessionId,
              status: 'ACTIVE',
            },
          },
        },
        include: {
          guardians: true,
          enrollments: true,
          course: { select: { id: true, name: true, code: true } },
          session: { select: { id: true, name: true, isCurrent: true } },
        },
      });

      // Create Fee Installments based on selected fee structures
      let structureIncludesBoarding = false;
      let totalTuitionDiscountAmount = 0;
      if (dto.feeStructureIds && dto.feeStructureIds.length > 0) {
        const structures = await tx.feeStructure.findMany({
          where: { id: { in: dto.feeStructureIds }, branchId: activeBranchId }
        });
        
        const installmentsToCreate: any[] = [];
        const now = new Date();
        
        for (const struct of structures) {
          const tuitionAmt = (struct as any).tuitionAmount ?? 0;
          const hostelAmt = (struct as any).hostelAmount ?? 0;
          const hostelAcFee = (struct as any).hostelAcFee ?? 0;
          const hostelNonAcFee = (struct as any).hostelNonAcFee ?? 0;
          const messAmt = (struct as any).messAmount ?? 0;
          const laundryFee = (struct as any).laundryFee ?? 0;
          const otherAmt = (struct as any).otherAmount ?? 0;
          const defaultInst = (struct as any).defaultInstallments ?? 1;
          const intervalDays = (struct as any).installmentIntervalDays ?? 30;
          const hasUnifiedPlan =
            hostelAmt > 0 ||
            hostelAcFee > 0 ||
            hostelNonAcFee > 0 ||
            messAmt > 0 ||
            laundryFee > 0 ||
            otherAmt > 0 ||
            defaultInst > 1 ||
            (dto.installmentsCount ?? 0) > 1;

          const admissionItem = calculateAdmissionFeeItem({
            admissionTuitionAmount: (struct as any).admissionTuitionAmount ?? 0,
            admissionHostelAmount: (struct as any).admissionHostelAmount ?? 0,
            admissionMessAmount: (struct as any).admissionMessAmount ?? 0,
            admissionOtherAmount: (struct as any).admissionOtherAmount ?? 0,
            isHosteler: Boolean(dto.isHosteler),
            discountPercent: dto.discountPercent ?? 0,
            dueDate: now,
            structureName: struct.name,
          });
          if (admissionItem) {
            totalTuitionDiscountAmount += admissionItem.discountAmount;
            installmentsToCreate.push({
              studentId: student.id,
              feeStructureId: struct.id,
              sessionId: (struct as any).sessionId ?? dto.sessionId ?? null,
              dueDate: admissionItem.dueDate,
              amountDue: admissionItem.amountDue,
              amountPaid: 0,
              status: admissionItem.status,
              chargeType: admissionItem.chargeType,
              installmentNumber: admissionItem.installmentNumber,
              totalInstallments: admissionItem.totalInstallments,
              label: admissionItem.label,
              baseAmount: admissionItem.baseAmount,
              tuitionComponent: admissionItem.tuitionComponent,
              hostelComponent: admissionItem.hostelComponent,
              messComponent: admissionItem.messComponent,
              otherComponent: admissionItem.otherComponent,
              isAdmissionFee: true,
              discountPercent: admissionItem.discountPercent,
              discountAmount: admissionItem.discountAmount,
            });
          }

          if (hostelAmt > 0 || hostelAcFee > 0 || hostelNonAcFee > 0 || messAmt > 0) {
            structureIncludesBoarding = true;
          }

          if (hasUnifiedPlan) {
            const firstDueDate = new Date(now.getTime());
            firstDueDate.setDate(firstDueDate.getDate() + 15);
            const resolvedCount =
              dto.installmentsCount ??
              (dto.paymentType === 'INSTALLMENT' ? Math.max(2, defaultInst) : defaultInst);

            const plan = calculateFeePlan({
              tuitionAmount: tuitionAmt > 0 ? tuitionAmt : struct.totalAmount,
              hostelAmount: hostelAmt,
              hostelAcFee,
              hostelNonAcFee,
              hostelRoomType: resolvedHostelRoomType,
              messAmount: messAmt,
              laundryFee,
              hasLaundry: resolvedHasLaundry,
              otherAmount: otherAmt,
              isHosteler: resolvedIsHosteler,
              discountPercent: dto.discountPercent ?? 0,
              installmentsCount: resolvedCount,
              firstDueDate,
              intervalDays,
              structureName: struct.name,
            });
            totalTuitionDiscountAmount += plan.discountAmount;

            for (const item of plan.installments) {
              installmentsToCreate.push({
                studentId: student.id,
                feeStructureId: struct.id,
                sessionId: (struct as any).sessionId ?? dto.sessionId ?? null,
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
              });
            }
          } else {
            const structAmount = struct.totalAmount; // cents
            const discountPct = dto.discountPercent || 0;
            const discountAmt = Math.round((structAmount * discountPct) / 100);
            const discountedAmount = Math.max(0, structAmount - discountAmt);
            totalTuitionDiscountAmount += discountAmt;

            if (dto.paymentType === 'INSTALLMENT') {
              // Split into 2 installments
              const halfFee = Math.floor(discountedAmount / 2);
              const halfBase = Math.floor(structAmount / 2);
              installmentsToCreate.push({
                studentId: student.id,
                feeStructureId: struct.id,
                sessionId: (struct as any).sessionId ?? dto.sessionId ?? null,
                amountDue: halfFee,
                dueDate: addMonthsClamped(now, 1),
                chargeType: 'TUITION_INSTALLMENT',
                installmentNumber: 1,
                totalInstallments: 2,
                label: `${struct.name} — Installment 1 of 2`,
                baseAmount: halfBase,
                tuitionComponent: halfBase,
                discountPercent: discountPct,
                discountAmount: Math.max(0, halfBase - halfFee),
              });
              installmentsToCreate.push({
                studentId: student.id,
                feeStructureId: struct.id,
                sessionId: (struct as any).sessionId ?? dto.sessionId ?? null,
                amountDue: discountedAmount - halfFee,
                dueDate: addMonthsClamped(now, 4),
                chargeType: 'TUITION_INSTALLMENT',
                installmentNumber: 2,
                totalInstallments: 2,
                label: `${struct.name} — Installment 2 of 2`,
                baseAmount: structAmount - halfBase,
                tuitionComponent: structAmount - halfBase,
                discountPercent: discountPct,
                discountAmount: Math.max(0, (structAmount - halfBase) - (discountedAmount - halfFee)),
              });
            } else {
              // Lump sum - single installment
              const lumpDueDate = new Date(now.getTime());
              lumpDueDate.setDate(lumpDueDate.getDate() + 15);
              installmentsToCreate.push({
                studentId: student.id,
                feeStructureId: struct.id,
                sessionId: (struct as any).sessionId ?? dto.sessionId ?? null,
                amountDue: discountedAmount,
                dueDate: lumpDueDate, // 15 days from now
                chargeType: 'TUITION_INSTALLMENT',
                installmentNumber: 1,
                totalInstallments: 1,
                label: `${struct.name} (Full Fee)`,
                baseAmount: structAmount,
                tuitionComponent: structAmount,
                discountPercent: discountPct,
                discountAmount: discountAmt,
              });
            }
          }
        }
        
        if (installmentsToCreate.length > 0) {
          await tx.feeInstallment.createMany({ data: installmentsToCreate });
        }
        if (totalTuitionDiscountAmount > 0 && typeof tx.student?.update === 'function') {
          await tx.student.update({
            where: { id: student.id },
            data: { tuitionDiscountAmount: totalTuitionDiscountAmount },
          });
        }
      }

      if (dto.isHosteler && !structureIncludesBoarding) {
        await this.ensureBoardingInstallments(tx, student.id, activeBranchId, dto.paymentType, dto.sessionId);
      }

      if (dto.leadId) {
        const lead = await tx.lead.findFirst({
          where: { id: dto.leadId, branchId: activeBranchId },
          select: { id: true }
        });
        if (!lead) {
          throw new NotFoundException('Lead not found in this branch');
        }

        await tx.lead.update({
          where: { id: dto.leadId },
          data: { status: 'CONVERTED' }
        });
      }

      if (dto.isHosteler && typeof (tx as any).studentHostelStay?.create === 'function') {
        await (tx as any).studentHostelStay.create({
          data: {
            branchId: activeBranchId,
            studentId: student.id,
            sessionId: dto.sessionId ?? null,
            checkInDate: dto.admissionDate ?? new Date(),
            status: 'ACTIVE_HOSTELER',
            remarks: 'Checked in at admission',
            recordedById: user.id,
          },
        });
      }

      if (dto.admissionKitSelections && dto.admissionKitSelections.length > 0) {
        const actorName = (user as any)?.name || user?.email || 'Staff';
        await issueAdmissionKitSelectionsInTx(tx, {
          branchId: activeBranchId,
          studentId: student.id,
          studentName: `${student.firstName} ${student.lastName}`.trim(),
          sessionId: dto.sessionId ?? null,
          issuerId: user.id,
          issuerName: actorName,
          actorRole: (user as any)?.role ?? null,
          admissionTakenById: user.id,
          admissionTakenByName: actorName,
          selections: dto.admissionKitSelections,
          isAdmissionTime: true,
          ip: auditContext?.ip ?? null,
          userAgent: auditContext?.userAgent ?? null,
        });
      }

      const [, signedPhotoUrl] = await Promise.all([
        this.logAudit(tx, user, 'CREATE', student.id, null, student, auditContext),
        this.signPhotoUrl(student.photoUrl),
      ]);
      student.photoUrl = signedPhotoUrl;
      return student;
    }, { timeout: 15000 });

    try {
      this.eventEmitter.emit('dashboard.kpis.invalidate', { branchId: activeBranchId });
    } catch {
      // Non-fatal cache invalidation error
    }

    return createdStudent;
  }

  async findAll(query: BackendStudentFilterQueryDto, activeBranchId: string) {
    const where: any = {
      branchId: activeBranchId,
      deletedAt: null,
    };

    if (query.status) {
      where.status = query.status;
    }

    if (query.sessionId) {
      where.sessionId = query.sessionId;
    }

    if (query.courseId) {
      where.courseId = query.courseId;
    }

    if (query.search) {
      where.OR = [
        { firstName: { contains: query.search, mode: 'insensitive' } },
        { lastName: { contains: query.search, mode: 'insensitive' } },
        { enrollmentNumber: { contains: query.search, mode: 'insensitive' } },
        { rollNumber: { contains: query.search, mode: 'insensitive' } },
        { phone: { contains: query.search, mode: 'insensitive' } },
        { city: { contains: query.search, mode: 'insensitive' } },
      ];
    }

    if (query.batchId) {
      where.enrollments = {
        some: { batchId: query.batchId },
      };
    }

    if ((query as any).isHosteler !== undefined) {
      where.isHosteler = String((query as any).isHosteler) === 'true';
    }

    if ((query as any).feeStatus) {
      if ((query as any).feeStatus === 'OVERDUE' || (query as any).feeStatus === 'PENDING') {
        where.feeInstallments = { some: { status: (query as any).feeStatus } };
      } else if ((query as any).feeStatus === 'PAID') {
        where.feeInstallments = { every: { status: 'PAID' } };
      }
    }

    const takeLimit = query.take ? Number(query.take) : 100;
    const sessionDelegate = (this.prisma as any).academicSession;
    const installmentDelegate = (this.prisma as any).feeInstallment;

    const [students, branchCurrentSession] = await Promise.all([
      this.prisma.student.findMany({
        where,
        take: takeLimit + 1, // Fetch one extra to determine if there are more
        ...(query.cursor ? { skip: 1, cursor: { id: query.cursor } } : {}),
        orderBy: [
          { createdAt: 'desc' },
          { id: 'asc' }
        ],
        select: {
          id: true,
          firstName: true,
          lastName: true,
          email: true,
          enrollmentNumber: true,
          rollNumber: true,
          academicLevel: true,
          phone: true,
          gender: true,
          bloodGroup: true,
          category: true,
          nationality: true,
          address: true,
          city: true,
          state: true,
          pincode: true,
          status: true,
          isHosteler: true,
          hostelRoomType: true,
          hasLaundry: true,
          courseId: true,
          sessionId: true,
          createdAt: true,
          branch: { select: { id: true, name: true, academicLevel: true } },
          course: { select: { id: true, name: true, code: true } },
          session: { select: { id: true, name: true, startDate: true, isCurrent: true } },
          guardians: {
            where: { isPrimary: true },
            take: 1,
            select: { name: true, phone: true, relationship: true },
          },
          enrollments: {
            select: {
              id: true,
              status: true,
              sessionId: true,
              batch: { select: { id: true, name: true } },
            },
          },
        },
      }),
      sessionDelegate?.findFirst
        ? sessionDelegate
            .findFirst({
              where: { branchId: activeBranchId, isCurrent: true },
              select: { id: true, name: true, startDate: true, isCurrent: true },
            })
            .catch(() => null)
        : Promise.resolve(null),
    ]);

    const hasMore = students.length > takeLimit;
    const pageRows = hasMore ? students.slice(0, -1) : students;
    const nextCursor = hasMore ? pageRows[pageRows.length - 1].id : null;

    let installmentsByStudent = new Map<string, any[]>();
    if (pageRows.length > 0 && installmentDelegate?.findMany) {
      const studentIds = pageRows.map((s) => s.id);
      const rawInstallments = await installmentDelegate.findMany({
        where: {
          studentId: { in: studentIds },
          status: { in: ['PENDING', 'PARTIALLY_PAID', 'OVERDUE'] },
        },
        select: {
          id: true,
          studentId: true,
          amountDue: true,
          amountPaid: true,
          dueDate: true,
          status: true,
          chargeType: true,
          sessionId: true,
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
      });
      installmentsByStudent = new Map<string, any[]>();
      for (const inst of rawInstallments) {
        const list = installmentsByStudent.get(inst.studentId) ?? [];
        list.push(inst);
        installmentsByStudent.set(inst.studentId, list);
      }
    }

    const now = new Date();
    const data = pageRows.map((student) => {
      const carryover = computeStudentCarryoverSummary(
        installmentsByStudent.get(student.id) ?? [],
        branchCurrentSession ?? (student as any).session ?? null,
        (student as any).session ?? null,
        now,
      );
      return {
        ...student,
        hasPreviousSessionDues: carryover.hasPreviousSessionDues,
        previousSessionDueAmount: carryover.previousSessionDueAmount,
        previousSessionDueBreakdown: carryover.previousSessionDueBreakdown,
        totalCombinedDueAmount: carryover.totalCombinedDueAmount,
      };
    });

    return {
      data,
      meta: {
        hasMore,
        nextCursor,
      },
    };
  }

  async findOne(id: string, activeBranchId: string) {
    const gradeScaleDelegate = (this.prisma as any).gradeScale;
    const issuanceDelegate = (this.prisma as any).inventoryIssuance;
    const installmentDelegate = (this.prisma as any).feeInstallment;
    const sessionDelegate = (this.prisma as any).academicSession;
    const hostelStayDelegate = (this.prisma as any).studentHostelStay;
    const fineComplaintDelegate = (this.prisma as any).studentFineComplaint;

    const [
      student,
      audits,
      gradeScales,
      rawIssuances,
      rawInstallments,
      branchCurrentSession,
      hostelStays,
      finesComplaints,
    ] = await Promise.all([
      this.prisma.student.findFirst({
        where: { id, branchId: activeBranchId, deletedAt: null },
        include: {
          branch: { select: { id: true, name: true, academicLevel: true } },
          course: { select: { id: true, name: true, code: true } },
          session: { select: { id: true, name: true, startDate: true, endDate: true, isCurrent: true } },
          guardians: {
            select: {
              id: true,
              name: true,
              relationship: true,
              phone: true,
              email: true,
              occupation: true,
              isPrimary: true,
            },
            orderBy: [{ isPrimary: 'desc' }, { createdAt: 'asc' }],
          },
          enrollments: {
            include: {
              batch: {
                include: {
                  session: { select: { id: true, name: true, startDate: true, endDate: true, isCurrent: true } },
                },
              },
            },
          },
          documents: {
            select: {
              id: true,
              fileName: true,
              uploadedAt: true,
              sizeBytes: true,
            },
          },
          examResults: {
            select: {
              id: true,
              marksObtained: true,
              isAbsent: true,
              remarks: true,
              examId: true,
              subjectId: true,
              exam: {
                select: {
                  id: true,
                  name: true,
                  examDate: true,
                  totalMarks: true,
                  status: true,
                  session: { select: { id: true, name: true, isCurrent: true } },
                  batch: {
                    select: {
                      id: true,
                      name: true,
                      course: { select: { id: true, name: true, code: true } },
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
                },
              },
              subject: {
                select: {
                  id: true,
                  name: true,
                  maxMarks: true,
                  passingMarks: true,
                },
              },
            },
          },
        },
      }),
      this.prisma.auditLog.findMany({
        where: {
          branchId: activeBranchId,
          OR: [{ studentId: id }, { entity: 'Student', entityId: id }],
        },
        orderBy: { createdAt: 'desc' },
        take: 30,
        select: {
          id: true,
          module: true,
          action: true,
          entity: true,
          entityId: true,
          studentId: true,
          actorName: true,
          actorRole: true,
          summary: true,
          oldData: true,
          newData: true,
          metadata: true,
          createdAt: true,
          user: { select: { id: true, name: true, email: true, role: { select: { name: true } } } },
        },
      }),
      gradeScaleDelegate?.findMany
        ? gradeScaleDelegate.findMany({ where: { branchId: activeBranchId } })
        : Promise.resolve([]),
      issuanceDelegate?.findMany
        ? issuanceDelegate.findMany({
            where: { studentId: id, branchId: activeBranchId },
            include: {
              item: { select: { id: true, name: true, sku: true, category: true, unit: true, price: true } },
              kitItem: {
                select: {
                  id: true,
                  name: true,
                  category: true,
                  subjectName: true,
                  parent: { select: { id: true, name: true, subjectName: true } },
                },
              },
              session: { select: { id: true, name: true } },
              issuedBy: { select: { id: true, name: true, email: true } },
              admissionTakenBy: { select: { id: true, name: true, email: true } },
              feeInstallment: {
                select: { id: true, amountDue: true, amountPaid: true, status: true, dueDate: true },
              },
            },
            orderBy: { issuedAt: 'desc' },
          })
        : Promise.resolve([]),
      installmentDelegate?.findMany
        ? installmentDelegate.findMany({
            where: { studentId: id, student: { branchId: activeBranchId, deletedAt: null } },
            select: {
              id: true,
              amountDue: true,
              amountPaid: true,
              dueDate: true,
              status: true,
              chargeType: true,
              baseAmount: true,
              tuitionComponent: true,
              hostelComponent: true,
              messComponent: true,
              otherComponent: true,
              isAdmissionFee: true,
              discountAmount: true,
              sessionId: true,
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
          })
        : Promise.resolve([]),
      sessionDelegate?.findFirst
        ? sessionDelegate
            .findFirst({
              where: { branchId: activeBranchId, isCurrent: true },
              select: { id: true, name: true, startDate: true, isCurrent: true },
            })
            .catch(() => null)
        : Promise.resolve(null),
      hostelStayDelegate?.findMany
        ? hostelStayDelegate.findMany({
            where: { studentId: id, branchId: activeBranchId },
            include: {
              session: { select: { id: true, name: true } },
              recordedBy: { select: { id: true, name: true, email: true } },
              updatedBy: { select: { id: true, name: true, email: true } },
            },
            orderBy: [{ checkInDate: 'desc' }, { createdAt: 'desc' }],
          })
        : Promise.resolve([]),
      fineComplaintDelegate?.findMany
        ? fineComplaintDelegate.findMany({
            where: { studentId: id, branchId: activeBranchId },
            include: {
              session: { select: { id: true, name: true } },
              recordedBy: { select: { id: true, name: true, email: true } },
              resolvedBy: { select: { id: true, name: true, email: true } },
              feeInstallment: {
                select: { id: true, amountDue: true, amountPaid: true, status: true, dueDate: true },
              },
            },
            orderBy: [{ incidentDate: 'desc' }, { createdAt: 'desc' }],
          })
        : Promise.resolve([]),
    ]);

    if (!student) {
      throw new NotFoundException(`Student with ID ${id} not found in your branch`);
    }

    const now = new Date();
    const issuedInventory = (rawIssuances as any[]).map((issuance) =>
      issuance.feeInstallment
        ? {
            ...issuance,
            feeInstallment: {
              ...issuance.feeInstallment,
              status: resolveEffectiveInstallmentStatus(
                issuance.feeInstallment.status,
                issuance.feeInstallment.dueDate,
                issuance.feeInstallment.amountDue,
                issuance.feeInstallment.amountPaid,
                now,
              ),
            },
          }
        : issuance,
    );

    const { exams: examHistory, summary: performanceSummary } = buildStudentExamHistory(
      student.examResults as any[],
      gradeScales,
    );

    const carryover = computeStudentCarryoverSummary(
      rawInstallments as any[],
      (branchCurrentSession as any) ?? (student as any).session ?? null,
      (student as any).session ?? null,
      now,
    );
    const headSummary = computeInstallmentHeadBalances(rawInstallments as any[]);
    const tuitionDiscountPct = Number(
      (student as any).tuitionDiscountPercent ?? (student as any).discountPercent ?? 0,
    );
    const tuitionDiscountAmt =
      Number((student as any).tuitionDiscountAmount || 0) ||
      headSummary.tuitionDiscountTotal;

    const shapedStudent = {
      ...student,
      tuitionDiscountPercent: tuitionDiscountPct,
      tuitionDiscountAmount: tuitionDiscountAmt,
      grossTuitionFee: headSummary.tuitionGrossTotal,
      netTuitionFee: headSummary.tuitionTotalNet,
      headBreakdown: {
        tuitionPending: headSummary.tuitionPending,
        hostelPending: headSummary.hostelPending,
        messPending: headSummary.messPending,
        otherPending: headSummary.otherPending,
      },
      hasPreviousSessionDues: carryover.hasPreviousSessionDues,
      previousSessionDueAmount: carryover.previousSessionDueAmount,
      previousSessionDueBreakdown: carryover.previousSessionDueBreakdown,
      currentSessionDueAmount: carryover.currentSessionDueAmount,
      totalCombinedDueAmount: carryover.totalCombinedDueAmount,
      hostelStays,
      finesComplaints,
      photoUrl: await this.signPhotoUrl(student.photoUrl),
      guardians: student.guardians.map(g => ({
        id: g.id,
        name: g.name,
        relationship: g.relationship,
        phone: g.phone,
        email: g.email ?? null,
        occupation: g.occupation ?? null,
        isPrimary: Boolean(g.isPrimary),
      })),
      documents: student.documents.map(doc => ({
        id: doc.id,
        fileName: doc.fileName,
        uploadedAt: doc.uploadedAt,
        sizeBytes: doc.sizeBytes
      })),
      examResults: student.examResults.map(result => ({
        id: result.id,
        marksObtained: result.marksObtained,
        isAbsent: Boolean((result as any).isAbsent),
        remarks: (result as any).remarks ?? null,
        examId: result.examId,
        subjectId: (result as any).subjectId,
        exam: {
          id: (result.exam as any).id ?? result.examId,
          name: result.exam.name,
          examDate: result.exam.examDate,
          totalMarks: (result.exam as any).totalMarks,
          status: (result.exam as any).status,
          session: (result.exam as any).session ?? null,
          batch: (result.exam as any).batch ?? null,
          room: (result.exam as any).room ?? null,
        },
        subject: {
          id: (result.subject as any).id,
          name: result.subject.name,
          maxMarks: result.subject.maxMarks,
          passingMarks: (result.subject as any).passingMarks,
        },
      })),
      examHistory,
      performanceSummary,
      issuedInventory,
      auditHistory: audits
    };

    return shapedStudent;
  }

  async getStudentInventory(id: string, activeBranchId: string) {
    const student = await this.prisma.student.findFirst({
      where: { id, branchId: activeBranchId, deletedAt: null },
      select: { id: true },
    });
    if (!student) {
      throw new NotFoundException(`Student with ID ${id} not found in your branch`);
    }

    const issuances = await this.prisma.inventoryIssuance.findMany({
      where: { studentId: id, branchId: activeBranchId },
      include: {
        item: { select: { id: true, name: true, sku: true, category: true, unit: true, price: true } },
        kitItem: {
          select: {
            id: true,
            name: true,
            category: true,
            subjectName: true,
            parent: { select: { id: true, name: true, subjectName: true } },
          },
        },
        session: { select: { id: true, name: true } },
        issuedBy: { select: { id: true, name: true, email: true } },
        admissionTakenBy: { select: { id: true, name: true, email: true } },
        feeInstallment: {
          select: { id: true, amountDue: true, amountPaid: true, status: true, dueDate: true },
        },
      },
      orderBy: { issuedAt: 'desc' },
    });

    const now = new Date();
    return issuances.map((issuance) =>
      issuance.feeInstallment
        ? {
            ...issuance,
            feeInstallment: {
              ...issuance.feeInstallment,
              status: resolveEffectiveInstallmentStatus(
                issuance.feeInstallment.status,
                issuance.feeInstallment.dueDate,
                issuance.feeInstallment.amountDue,
                issuance.feeInstallment.amountPaid,
                now,
              ),
            },
          }
        : issuance,
    );
  }

  async getStudentKitEligibility(id: string, activeBranchId: string) {
    return fetchStudentKitEligibility(this.prisma, id, activeBranchId);
  }

  async getPerformance(id: string, activeBranchId: string) {
    const gradeScaleDelegate = (this.prisma as any).gradeScale;
    const [student, gradeScales] = await Promise.all([
      this.prisma.student.findFirst({
        where: { id, branchId: activeBranchId, deletedAt: null },
        select: {
          id: true,
          firstName: true,
          lastName: true,
          enrollmentNumber: true,
          examResults: {
            select: {
              id: true,
              marksObtained: true,
              isAbsent: true,
              remarks: true,
              examId: true,
              subjectId: true,
              exam: {
                select: {
                  id: true,
                  name: true,
                  examDate: true,
                  totalMarks: true,
                  status: true,
                  session: { select: { id: true, name: true, isCurrent: true } },
                  batch: {
                    select: {
                      id: true,
                      name: true,
                      course: { select: { id: true, name: true, code: true } },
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
                },
              },
              subject: {
                select: {
                  id: true,
                  name: true,
                  maxMarks: true,
                  passingMarks: true,
                },
              },
            },
          },
        },
      }),
      gradeScaleDelegate?.findMany
        ? gradeScaleDelegate.findMany({ where: { branchId: activeBranchId } })
        : Promise.resolve([]),
    ]);

    if (!student) {
      throw new NotFoundException(`Student with ID ${id} not found in your branch`);
    }

    const { exams, summary } = buildStudentExamHistory(
      student.examResults as any[],
      gradeScales,
    );

    return {
      student: {
        id: student.id,
        firstName: student.firstName,
        lastName: student.lastName,
        enrollmentNumber: student.enrollmentNumber,
      },
      summary,
      exams,
    };
  }

  async getStudentExamPerformance(id: string, activeBranchId: string) {
    const student = await this.prisma.student.findFirst({
      where: { id, branchId: activeBranchId, deletedAt: null },
      select: { id: true },
    });
    if (!student) {
      throw new NotFoundException(`Student with ID ${id} not found in your branch`);
    }

    const studentExamIdsRows = await this.prisma.examResult.findMany({
      where: {
        studentId: id,
        student: { branchId: activeBranchId, deletedAt: null },
      },
      distinct: ['examId'],
      select: { examId: true },
    });

    const examIds = studentExamIdsRows.map((r) => r.examId);
    if (examIds.length === 0) {
      return computeStudentExamPerformanceSummary(id, [], []);
    }

    const [exams, allResults] = await Promise.all([
      this.prisma.exam.findMany({
        where: { branchId: activeBranchId, id: { in: examIds } },
        select: {
          id: true,
          name: true,
          examDate: true,
          totalMarks: true,
          session: { select: { id: true, name: true } },
          batch: { select: { id: true, name: true } },
          subjects: { select: { id: true, name: true, maxMarks: true } },
        },
      }),
      this.prisma.examResult.findMany({
        where: {
          examId: { in: examIds },
          student: { branchId: activeBranchId, deletedAt: null },
        },
        select: {
          examId: true,
          studentId: true,
          subjectId: true,
          marksObtained: true,
          isAbsent: true,
          subject: { select: { id: true, name: true, maxMarks: true } },
        },
      }),
    ]);

    return computeStudentExamPerformanceSummary(id, exams, allResults);
  }

  async update(id: string, dto: BackendUpdateStudentDto, activeBranchId: string, user: User, auditContext?: { ip?: string; userAgent?: string }) {
    const [student, course, academicSession] = await Promise.all([
      this.prisma.student.findFirst({
        where: { id, branchId: activeBranchId, deletedAt: null },
        include: { guardians: true },
      }),
      dto.courseId
        ? this.prisma.course.findFirst({
            where: { id: dto.courseId, branchId: activeBranchId },
            select: { id: true },
          })
        : Promise.resolve({ id: 'skip' }),
      dto.sessionId
        ? this.prisma.academicSession.findFirst({
            where: { id: dto.sessionId, branchId: activeBranchId },
            select: { id: true },
          })
        : Promise.resolve({ id: 'skip' }),
    ]);

    if (!student) {
      throw new NotFoundException(`Student not found in your branch`);
    }
    if (dto.courseId && !course) {
      throw new NotFoundException('Selected course does not exist in this branch');
    }
    if (dto.sessionId && !academicSession) {
      throw new NotFoundException('Selected academic session does not exist in this branch');
    }

    return await this.prisma.$transaction(async (tx) => {
      const dataToUpdate = { ...dto } as any;
      const incomingGuardians = dataToUpdate.guardians;
      
      delete dataToUpdate.guardians;
      delete dataToUpdate.enrollments;
      delete dataToUpdate.batchId;
      delete dataToUpdate.skills;
      delete dataToUpdate.feeStructureIds;
      delete dataToUpdate.leadId;
      if (dataToUpdate.discountPercent !== undefined) {
        dataToUpdate.tuitionDiscountPercent = dataToUpdate.discountPercent;
      }
      
      if (incomingGuardians && Array.isArray(incomingGuardians)) {
        if (incomingGuardians.length === 0) {
          throw new BadRequestException('A student must have at least one guardian.');
        }

        const existingGuardians = await tx.guardian.findMany({ where: { studentId: id } });
        const existingIds = existingGuardians.map((g: any) => g.id);
        const incomingWithId = incomingGuardians.filter((g: any) => g.id);
        
        // Ownership validation: reject if incoming ID doesn't belong to this student
        const invalidIds = incomingWithId.filter((g: any) => !existingIds.includes(g.id)).map((g: any) => g.id);
        if (invalidIds.length > 0) {
          throw new BadRequestException(`Guardian with ID ${invalidIds[0]} does not belong to this student.`);
        }

        // Validate primary guardian invariant: exactly one primary guardian
        const primaryCount = incomingGuardians.filter((g: any) => Boolean(g.isPrimary)).length;
        if (primaryCount > 1) {
          throw new BadRequestException('Only one guardian can be designated as the primary guardian.');
        }

        // If none is marked primary, auto-default the first guardian
        const normalizedGuardians = incomingGuardians.map((g: any, index: number) => ({
          ...g,
          isPrimary: primaryCount === 1 ? Boolean(g.isPrimary) : index === 0,
        }));

        const toCreate = normalizedGuardians.filter((g: any) => !g.id);
        const toUpdate = normalizedGuardians.filter((g: any) => g.id && existingIds.includes(g.id));
        const incomingIdsSet = new Set(toUpdate.map((g: any) => g.id));
        const toDeleteIds = existingIds.filter((extId: string) => !incomingIdsSet.has(extId));

        if (toDeleteIds.length > 0) {
          await tx.guardian.deleteMany({
            where: { id: { in: toDeleteIds }, studentId: id },
          });
        }

        await Promise.all([
          ...toUpdate.map((g: any) =>
            tx.guardian.update({
              where: { id: g.id },
              data: {
                name: g.name.trim(),
                relationship: g.relationship.trim(),
                phone: g.phone.trim(),
                email: g.email?.trim() || null,
                occupation: g.occupation?.trim() || null,
                isPrimary: g.isPrimary,
              },
            }),
          ),
          ...toCreate.map((g: any) =>
            tx.guardian.create({
              data: {
                studentId: id,
                name: g.name.trim(),
                relationship: g.relationship.trim(),
                phone: g.phone.trim(),
                email: g.email?.trim() || null,
                occupation: g.occupation?.trim() || null,
                isPrimary: g.isPrimary,
              },
            }),
          ),
        ]);
      }

      if (dataToUpdate.isHosteler === false) {
        dataToUpdate.hostelRoomType = null;
        dataToUpdate.hasLaundry = false;
      }

      if (dataToUpdate.isHosteler === true && student.isHosteler === false) {
        await this.ensureBoardingInstallments(
          tx,
          id,
          activeBranchId,
          (dataToUpdate.paymentType || student.paymentType) as PaymentType,
          dataToUpdate.sessionId ?? student.sessionId ?? undefined,
        );
      }

      const updatedStudent = await tx.student.update({
        where: { id },
        data: dataToUpdate,
        include: {
          guardians: true,
          enrollments: true,
          course: { select: { id: true, name: true, code: true } },
          session: { select: { id: true, name: true, isCurrent: true } },
        },
      });

      if (dataToUpdate.photoUrl !== undefined && student.photoUrl && dataToUpdate.photoUrl !== student.photoUrl) {
        invalidateCachedPresignedUrl(this.bucketName, student.photoUrl);
      }
      await this.logAudit(tx, user, AuditAction.UPDATE, student.id, student, updatedStudent, auditContext);
      updatedStudent.photoUrl = await this.signPhotoUrl(updatedStudent.photoUrl);
      return updatedStudent;
    });
  }

  async transferBatch(
    studentId: string,
    dto: TransferBatchDto,
    activeBranchId: string,
    user: User,
    auditContext?: { ip?: string; userAgent?: string }
  ) {
    const [student, targetBatch, existingTargetEnrollment] = await Promise.all([
      this.prisma.student.findFirst({
        where: { id: studentId, branchId: activeBranchId, deletedAt: null },
        include: { enrollments: true },
      }),
      this.prisma.batch.findUnique({
        where: { id: dto.targetBatchId },
        select: { id: true, branchId: true, isActive: true, sessionId: true },
      }),
      this.prisma.enrollment.findUnique({
        where: {
          studentId_batchId: {
            studentId,
            batchId: dto.targetBatchId,
          },
        },
      }),
    ]);

    if (!student) {
      throw new NotFoundException(`Student not found in your branch`);
    }

    if (student.status !== 'ENROLLED') {
      throw new BadRequestException(`Cannot transfer batch for inactive student (${student.status}). Reactivate student first.`);
    }

    if (!targetBatch) {
      throw new NotFoundException(`Target batch not found`);
    }

    // Cross-branch check: Target batch must belong to the active branch
    if (targetBatch.branchId !== activeBranchId) {
      throw new BadRequestException('Target batch belongs to a different branch. Cross-branch batch transfers are not permitted.');
    }

    if (!targetBatch.isActive) {
      throw new BadRequestException('Cannot transfer to an inactive batch.');
    }

    // Check if student is already active in this batch
    const currentActiveEnrollment = student.enrollments.find((e) => e.status === 'ACTIVE' && e.deletedAt === null);
    if (currentActiveEnrollment && currentActiveEnrollment.batchId === dto.targetBatchId) {
      throw new BadRequestException('Student is already actively enrolled in this batch.');
    }

    if (existingTargetEnrollment && existingTargetEnrollment.status === 'COMPLETED') {
      throw new BadRequestException('Student has already completed this batch. Re-enrollment into a completed batch is not allowed.');
    }

    const effectiveSessionId = targetBatch.sessionId ?? student.sessionId ?? null;

    return await this.prisma.$transaction(async (tx) => {
      // 1. Deactivate old active enrollment
      if (currentActiveEnrollment) {
        await tx.enrollment.update({
          where: { id: currentActiveEnrollment.id },
          data: { status: 'TRANSFERRED' },
        });
      }

      // 2. Safely activate target batch enrollment
      let targetEnrollment: any;
      if (existingTargetEnrollment) {
        // Re-enrolling in previously attended (TRANSFERRED/DROPPED) batch:
        // PRESERVE original enrolledAt timestamp!
        targetEnrollment = await tx.enrollment.update({
          where: { id: existingTargetEnrollment.id },
          data: {
            status: 'ACTIVE',
            deletedAt: null,
            ...(existingTargetEnrollment.sessionId ? {} : { sessionId: effectiveSessionId }),
          },
        });
      } else {
        // Brand-new batch enrollment
        targetEnrollment = await tx.enrollment.create({
          data: {
            studentId,
            batchId: dto.targetBatchId,
            sessionId: effectiveSessionId,
            status: 'ACTIVE',
            enrolledAt: new Date(),
          },
        });
      }

      // 3. Append-only Audit Log
      await this.logAudit(
        tx,
        user,
        AuditAction.UPDATE,
        student.id,
        {
          operation: 'TRANSFER_BATCH',
          branchId: student.branchId || activeBranchId,
          previousBatchId: currentActiveEnrollment?.batchId || null,
          previousEnrollmentStatus: currentActiveEnrollment?.status || null,
        },
        {
          operation: 'TRANSFER_BATCH',
          branchId: student.branchId || activeBranchId,
          targetBatchId: dto.targetBatchId,
          reEnrolledInPriorBatch: Boolean(existingTargetEnrollment),
          originalEnrolledAt: targetEnrollment.enrolledAt,
          remarks: dto.remarks || null,
        },
        { ...auditContext, branchId: student.branchId || activeBranchId },
      );

      return await tx.student.findUnique({
        where: { id: studentId },
        include: {
          enrollments: {
            include: { batch: { include: { course: true } } },
            orderBy: { enrolledAt: 'desc' },
          },
        },
      });
    });
  }

  async updateStatus(
    studentId: string,
    dto: UpdateStudentStatusDto,
    activeBranchId: string,
    user: User,
    auditContext?: { ip?: string; userAgent?: string }
  ) {
    const student = await this.prisma.student.findFirst({
      where: { id: studentId, branchId: activeBranchId, deletedAt: null },
      include: { enrollments: true },
    });

    if (!student) {
      throw new NotFoundException(`Student not found in your branch`);
    }

    if (student.status === dto.status) {
      throw new BadRequestException(`Student is already in ${dto.status} status.`);
    }

    // Allowed transition validation
    const allowedTransitions: Record<string, string[]> = {
      ENROLLED: ['SUSPENDED', 'ALUMNI', 'WITHDRAWN'],
      SUSPENDED: ['ENROLLED', 'WITHDRAWN'],
      ALUMNI: ['ENROLLED'],
      WITHDRAWN: ['ENROLLED'],
    };

    const permitted = allowedTransitions[student.status] || [];
    if (!permitted.includes(dto.status)) {
      throw new BadRequestException(`Transition from ${student.status} to ${dto.status} is not allowed.`);
    }

    const updatedStudent = await this.prisma.$transaction(async (tx) => {
      // 1. Update student status
      const updated = await tx.student.update({
        where: { id: studentId },
        data: { status: dto.status },
        include: { enrollments: true, guardians: true },
      });

      // 2. Cascade enrollments non-destructively:
      // Invariant: Historical financial records (FeeInvoice, FeeInstallment, PaymentTransaction) are completely untouched.
      if (dto.status === 'WITHDRAWN') {
        // Cascade all active enrollments to DROPPED
        await tx.enrollment.updateMany({
          where: { studentId, status: 'ACTIVE', deletedAt: null },
          data: { status: 'DROPPED' },
        });
      } else if (dto.status === 'ALUMNI') {
        // Cascade all active enrollments to COMPLETED
        await tx.enrollment.updateMany({
          where: { studentId, status: 'ACTIVE', deletedAt: null },
          data: { status: 'COMPLETED' },
        });
      }
      // Note: When transitioning to SUSPENDED, enrollments remain intact.
      // When transitioning to ENROLLED from WITHDRAWN or ALUMNI (re-admission),
      // historical DROPPED/COMPLETED enrollments are strictly preserved and NOT reactivated.

      // 3. Append-only Audit Log
      await this.logAudit(
        tx,
        user,
        AuditAction.UPDATE,
        student.id,
        {
          operation: 'STATUS_UPDATE',
          branchId: student.branchId || activeBranchId,
          previousStatus: student.status,
        },
        {
          operation: 'STATUS_UPDATE',
          branchId: student.branchId || activeBranchId,
          newStatus: dto.status,
          remarks: dto.remarks || null,
        },
        { ...auditContext, branchId: student.branchId || activeBranchId },
      );

      return updated;
    });

    // 4. Cancel pending automated fee reminders if student is suspended or withdrawn.
    // Independence guarantee: executed outside the database transaction in a standalone try/catch.
    // Any Redis or queue error is logged as a warning and cannot fail or roll back the committed status transition.
    if (dto.status === 'SUSPENDED' || dto.status === 'WITHDRAWN') {
      try {
        await this.cancelPendingFeeReminders(studentId);
      } catch (queueErr: any) {
        this.logger.warn(`Failed to cancel pending fee-reminder jobs for student ${studentId}: ${queueErr?.message}`);
      }
    }

    updatedStudent.photoUrl = await this.signPhotoUrl(updatedStudent.photoUrl);
    return updatedStudent;
  }

  async cancelPendingFeeReminders(studentId: string): Promise<number> {
    if (!this.feeRemindersQueue) return 0;
    try {
      const jobs = await this.feeRemindersQueue.getJobs(['delayed', 'waiting']);
      let cancelledCount = 0;
      for (const job of jobs) {
        if (job.data?.studentId === studentId) {
          await job.remove();
          cancelledCount++;
        }
      }
      if (cancelledCount > 0) {
        this.logger.log(`Cancelled ${cancelledCount} pending fee reminder job(s) for student ${studentId}`);
      }
      return cancelledCount;
    } catch (err: any) {
      this.logger.warn(`Error scanning fee-reminders queue for student ${studentId}: ${err?.message}`);
      return 0;
    }
  }


  async generateUploadIntent(studentId: string, fileMeta: { fileName: string; mimeType: string; sizeBytes: number }, activeBranchId: string, isPhoto = false) {
    // Verify student exists and belongs to branch
    const student = await this.prisma.student.findFirst({
      where: { 
        id: studentId, 
        branchId: activeBranchId, 
        deletedAt: null 
      },
    });
    if (!student) throw new NotFoundException('Student not found');

    // Validate MIME type
    if (!ALLOWED_UPLOAD_MIMES.includes(fileMeta.mimeType as any)) {
      throw new BadRequestException('Unsupported file type');
    }

    // Validate size (10MB limit)
    if (!Number.isInteger(fileMeta.sizeBytes) || fileMeta.sizeBytes < 1 || fileMeta.sizeBytes > MAX_UPLOAD_SIZE_BYTES) {
      throw new BadRequestException('File size must be between 1 byte and 10MB');
    }

    // Generate secure fileKey
    const uuid = crypto.randomUUID();
    const folder = isPhoto ? 'photos' : 'documents';
    const fileKey = `r2/students/${studentId}/${folder}/${uuid}`;

    const command = new PutObjectCommand({
      Bucket: this.bucketName,
      Key: fileKey,
      ContentType: fileMeta.mimeType,
    });

    const uploadUrl = await getSignedUrl(this.s3Client, command, { expiresIn: 300 });

    return { uploadUrl, fileKey };
  }

  async confirmDocumentUpload(studentId: string, fileKey: string, documentType: string, activeBranchId: string) {
    const student = await this.prisma.student.findFirst({
      where: { 
        id: studentId, 
        branchId: activeBranchId, 
        deletedAt: null 
      },
    });
    if (!student) throw new NotFoundException('Student not found');

    // Ensure the fileKey actually belongs to this student to prevent cross-student linking
    if (!fileKey.startsWith(`r2/students/${studentId}/`)) {
      throw new BadRequestException('Invalid file key for this student');
    }

    // Verify the object exists in R2 and fetch its metadata
    try {
      const headResult = await this.s3Client.send(new HeadObjectCommand({
        Bucket: this.bucketName,
        Key: fileKey,
      }));

      const contentLength = headResult.ContentLength ?? 0;
      const contentType = headResult.ContentType ?? '';

      if (contentLength < 1 || contentLength > MAX_UPLOAD_SIZE_BYTES) {
        throw new BadRequestException('Uploaded file size is invalid or exceeds the 10MB limit');
      }
      if (!ALLOWED_UPLOAD_MIMES.includes(contentType as any)) {
        throw new BadRequestException('Uploaded file MIME type is not permitted');
      }

      // Create document record if it's not a photo
      if (fileKey.includes('/documents/')) {
        const document = await this.prisma.document.create({
          data: {
            studentId,
            fileName: documentType,
            fileKey,
            mimeType: contentType,
            sizeBytes: contentLength,
          },
        });
        return { document };
      } else {
        // If it's a photo, invalidate any prior entry and return the confirmed key so frontend can PATCH
        invalidateCachedPresignedUrl(this.bucketName, fileKey);
        return { fileKey };
      }
    } catch (error) {
      if (error instanceof BadRequestException) {
        throw error;
      }
      throw new BadRequestException('File not found in storage or upload failed. Please try again.');
    }
  }

  async generatePresignedDownloadUrl(studentId: string, documentId: string, activeBranchId: string) {
    const document = await this.prisma.document.findFirst({
      where: { 
        id: documentId, 
        studentId,
        student: { branchId: activeBranchId }
      },
    });

    if (!document) {
      throw new NotFoundException('Document not found');
    }

    if (document.fileKey.startsWith('r2/')) {
      const command = new GetObjectCommand({
        Bucket: this.bucketName,
        Key: document.fileKey,
      });
      const downloadUrl = await getSignedUrl(this.s3Client, command, { expiresIn: 300 });
      return { downloadUrl };
    } else {
      // Legacy Supabase documents
      const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || 'https://dctnbaxvjwolehmqmkdx.supabase.co';
      const url = `${supabaseUrl}/storage/v1/object/public/documents/${document.fileKey}`;
      return { downloadUrl: url };
    }
  }

  async getEnrollmentsByBatch(branchId: string, batchId: string, status?: string) {
    const where: any = {
      batchId,
      deletedAt: null,
      student: { branchId, deletedAt: null },
      ...(status ? { status } : {}),
    };

    const enrollments = await this.prisma.enrollment.findMany({
      where,
      include: {
        student: {
          select: {
            id: true,
            firstName: true,
            lastName: true,
            enrollmentNumber: true,
            status: true,
            photoUrl: true,
          }
        }
      },
      orderBy: {
        student: { firstName: 'asc' }
      }
    });
    
    // Sign photo URLs concurrently
    await Promise.all(
      enrollments.map(async (e) => {
        if (e.student) {
          e.student.photoUrl = await this.signPhotoUrl(e.student.photoUrl);
        }
      })
    );

    return enrollments;
  }

  /**
   * Automatically calculates and generates integer-paise hostel and mess fee installments
   * based on branch.hostelFee and branch.messFee (GAP-003, FEE-01, FEE-02).
   * Enforces transaction-scoped PostgreSQL advisory locks and idempotency checks to prevent duplicate charges.
   */
  private async ensureBoardingInstallments(
    tx: Prisma.TransactionClient,
    studentId: string,
    branchId: string,
    paymentType: PaymentType,
    sessionId?: string,
  ): Promise<void> {
    // 1. Transaction-scoped PostgreSQL advisory lock serializes generation for this student
    await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${branchId}), hashtext(${`boarding_fees:${studentId}`}))::text`;

    // 2. Fetch branch hostelFee and messFee
    const branch = await tx.branch.findUnique({
      where: { id: branchId },
      select: { hostelFee: true, messFee: true },
    });
    if (!branch) return;

    // Convert from rupees (Decimal) to integer paise (1 Rupee = 100 Paise)
    const hostelFeePaise = Math.round(Number(branch.hostelFee || 0) * 100);
    const messFeePaise = Math.round(Number(branch.messFee || 0) * 100);

    const components = [
      { name: 'Hostel Fee', amountPaise: hostelFeePaise },
      { name: 'Mess Fee', amountPaise: messFeePaise },
    ];

    const now = new Date();

    for (const comp of components) {
      if (comp.amountPaise <= 0) continue;

      // 1b. Transaction-scoped advisory lock serializes structure resolution/creation per branch & fee component
      await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${branchId}), hashtext(${`fee_structure:${comp.name}`}))::text`;

      // Find or create the branch-scoped system FeeStructure
      let structure = await tx.feeStructure.findFirst({
        where: { branchId, name: comp.name, isArchived: false },
      });

      if (!structure) {
        structure = await tx.feeStructure.create({
          data: {
            branchId,
            name: comp.name,
            totalAmount: comp.amountPaise,
            isArchived: false,
            ...(sessionId ? { sessionId } : {}),
          },
        });
      }

      // Check whether this student ALREADY has installments for this structure
      const existingInstallment = await tx.feeInstallment.findFirst({
        where: {
          studentId,
          feeStructureId: structure.id,
        },
      });

      if (existingInstallment) {
        // Idempotency: Student already has an installment for this component.
        continue;
      }

      // Create installments matching student's paymentType
      if (paymentType === 'INSTALLMENT') {
        const halfFee = Math.floor(comp.amountPaise / 2);
        const secondHalf = comp.amountPaise - halfFee;
        const dueDate1 = addMonthsClamped(now, 1);
        const dueDate2 = addMonthsClamped(now, 4);

        await tx.feeInstallment.createMany({
          data: [
            {
              studentId,
              feeStructureId: structure.id,
              sessionId: sessionId ?? null,
              amountDue: halfFee,
              dueDate: dueDate1,
            },
            {
              studentId,
              feeStructureId: structure.id,
              sessionId: sessionId ?? null,
              amountDue: secondHalf,
              dueDate: dueDate2,
            },
          ],
        });
      } else {
        // LUMP_SUM
        const dueDate = new Date(now.getTime());
        dueDate.setDate(dueDate.getDate() + 15);

        await tx.feeInstallment.create({
          data: {
            studentId,
            feeStructureId: structure.id,
            sessionId: sessionId ?? null,
            amountDue: comp.amountPaise,
            dueDate,
          },
        });
      }
    }
  }
}
