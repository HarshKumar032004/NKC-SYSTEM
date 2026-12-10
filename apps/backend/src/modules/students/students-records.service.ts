import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import {
  AuditAction,
  FeeChargeType,
  InstallmentStatus,
  Prisma,
  User,
} from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { buildAuditFieldChanges } from '../audit/audit.sanitizer';
import {
  CreateFineComplaintDto,
  HostelCheckInDto,
  HostelLeaveDto,
  UpdateFineComplaintDto,
  UpdateHostelStayDto,
} from './dto/student-records.dto';
import {
  buildNoDuesCertificatePdfBuffer,
  computeNoDuesEligibility,
  NoDuesEligibilityResult,
} from './no-dues-pdf.util';

@Injectable()
export class StudentsRecordsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly eventEmitter: EventEmitter2,
  ) {}

  private toUtcDateMidnight(value: Date | string): Date {
    const d = new Date(value);
    if (Number.isNaN(d.getTime())) {
      throw new BadRequestException('Invalid date provided.');
    }
    return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
  }

  private async ensureStudentExists(studentId: string, branchId: string) {
    const student = await this.prisma.student.findFirst({
      where: { id: studentId, branchId, deletedAt: null },
      select: {
        id: true,
        branchId: true,
        firstName: true,
        lastName: true,
        enrollmentNumber: true,
        isHosteler: true,
        paymentType: true,
        sessionId: true,
        admissionDate: true,
        status: true,
      },
    });
    if (!student) {
      throw new NotFoundException(`Student with ID ${studentId} not found in this branch`);
    }
    return student;
  }

  private async resolveSessionId(
    tx: Prisma.TransactionClient,
    branchId: string,
    requestedSessionId?: string | null,
    fallbackStudentSessionId?: string | null,
  ): Promise<string | null> {
    if (requestedSessionId) {
      const session = await tx.academicSession.findFirst({
        where: { id: requestedSessionId, branchId },
        select: { id: true },
      });
      if (!session) {
        throw new NotFoundException('Selected academic session does not exist in this branch');
      }
      return session.id;
    }
    if (fallbackStudentSessionId) {
      return fallbackStudentSessionId;
    }
    const current = await tx.academicSession.findFirst({
      where: { branchId, isCurrent: true, isActive: true },
      select: { id: true },
    });
    return current?.id ?? null;
  }

  private async getOrCreateFineFeeStructure(
    tx: Prisma.TransactionClient,
    branchId: string,
    sessionId?: string | null,
  ) {
    const structureName = 'Fines & Penalties';
    await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${branchId}), hashtext(${`fee_structure:${structureName}`}))::text`;

    const existing = await tx.feeStructure.findFirst({
      where: { branchId, name: structureName, isArchived: false },
    });
    if (existing) {
      return existing;
    }

    return tx.feeStructure.create({
      data: {
        branchId,
        name: structureName,
        totalAmount: 100,
        tuitionAmount: 0,
        hostelAmount: 0,
        messAmount: 0,
        otherAmount: 100,
        defaultInstallments: 1,
        installmentIntervalDays: 1,
        isArchived: false,
        ...(sessionId ? { sessionId } : {}),
      },
    });
  }

  private invalidateDashboard(branchId: string) {
    try {
      this.eventEmitter.emit('dashboard.kpis.invalidate', { branchId });
    } catch {
      // Non-fatal
    }
  }

  // ─── Hostel Stay History ──────────────────────────────────────────────────

  async getHostelHistory(studentId: string, branchId: string) {
    const student = await this.ensureStudentExists(studentId, branchId);
    const stays = await this.prisma.studentHostelStay.findMany({
      where: { studentId, branchId },
      include: {
        session: { select: { id: true, name: true, isCurrent: true } },
        recordedBy: { select: { id: true, name: true, email: true } },
        updatedBy: { select: { id: true, name: true, email: true } },
      },
      orderBy: [{ checkInDate: 'desc' }, { createdAt: 'desc' }],
    });

    const activeStay = stays.find((s) => s.status === 'ACTIVE_HOSTELER' && !s.leaveDate) ?? null;

    return {
      studentId: student.id,
      isHosteler: student.isHosteler,
      activeStay,
      stays,
    };
  }

  async recordHostelCheckIn(
    studentId: string,
    branchId: string,
    dto: HostelCheckInDto,
    user: User,
    auditContext?: { ip?: string; userAgent?: string },
  ) {
    const student = await this.ensureStudentExists(studentId, branchId);
    const checkInDate = this.toUtcDateMidnight(dto.checkInDate);

    return this.prisma.$transaction(async (tx) => {
      const existingActive = await tx.studentHostelStay.findFirst({
        where: {
          studentId,
          branchId,
          status: 'ACTIVE_HOSTELER',
          leaveDate: null,
        },
        select: { id: true, checkInDate: true },
      });

      if (existingActive) {
        throw new ConflictException(
          'Student already has an active hostel stay. Mark them as left / Day Scholar before recording a new check-in.',
        );
      }

      const resolvedSessionId = await this.resolveSessionId(
        tx,
        branchId,
        dto.sessionId,
        student.sessionId,
      );

      const stay = await tx.studentHostelStay.create({
        data: {
          branchId,
          studentId,
          sessionId: resolvedSessionId,
          checkInDate,
          hostelName: dto.hostelName?.trim() || null,
          roomNo: dto.roomNo?.trim() || null,
          status: 'ACTIVE_HOSTELER',
          remarks: dto.remarks?.trim() || null,
          recordedById: user.id,
        },
        include: {
          session: { select: { id: true, name: true } },
          recordedBy: { select: { id: true, name: true, email: true } },
        },
      });

      const wasHosteler = Boolean(student.isHosteler);
      if (!wasHosteler) {
        await tx.student.update({
          where: { id: studentId },
          data: { isHosteler: true },
        });
      }

      await tx.auditLog.create({
        data: {
          userId: user.id,
          branchId,
          studentId,
          actorName: (user as any).name || user.email || null,
          actorRole: (user as any).role || null,
          module: 'STUDENTS',
          action: AuditAction.UPDATE,
          entity: 'StudentHostelStay',
          entityId: stay.id,
          summary: `Checked ${student.firstName} ${student.lastName} into hostel on ${checkInDate.toISOString().slice(0, 10)}${stay.hostelName || stay.roomNo ? ` (${[stay.hostelName, stay.roomNo].filter(Boolean).join(' · ')})` : ''}`,
          oldData: { isHosteler: wasHosteler, activeStay: null },
          newData: {
            isHosteler: true,
            stayId: stay.id,
            checkInDate: checkInDate.toISOString().slice(0, 10),
            hostelName: stay.hostelName,
            roomNo: stay.roomNo,
            status: stay.status,
            remarks: stay.remarks,
          },
          metadata: {
            operation: 'HOSTEL_CHECK_IN',
            changes: [
              {
                field: 'isHosteler',
                label: 'Residence Status',
                before: wasHosteler ? 'Hosteler' : 'Day Scholar',
                after: 'Hosteler',
              },
              {
                field: 'checkInDate',
                label: 'Hostel Check-In Date',
                before: null,
                after: checkInDate.toISOString().slice(0, 10),
              },
            ],
          },
          ipAddress: auditContext?.ip || null,
          userAgent: auditContext?.userAgent || null,
        },
      });

      return stay;
    });
  }

  async markHostelLeave(
    studentId: string,
    stayId: string,
    branchId: string,
    dto: HostelLeaveDto,
    user: User,
    auditContext?: { ip?: string; userAgent?: string },
  ) {
    const student = await this.ensureStudentExists(studentId, branchId);
    const leaveDate = this.toUtcDateMidnight(dto.leaveDate);
    const targetStatus = dto.status ?? 'LEFT_TO_DAY_SCHOLAR';

    return this.prisma.$transaction(async (tx) => {
      const existingStay = await tx.studentHostelStay.findFirst({
        where: { id: stayId, studentId, branchId },
      });
      if (!existingStay) {
        throw new NotFoundException('Hostel stay record not found.');
      }
      if (existingStay.status !== 'ACTIVE_HOSTELER' && existingStay.leaveDate) {
        throw new BadRequestException('This hostel stay has already been closed.');
      }

      const checkInMidnight = this.toUtcDateMidnight(existingStay.checkInDate);
      if (leaveDate.getTime() < checkInMidnight.getTime()) {
        throw new BadRequestException('Leave date cannot be earlier than the hostel check-in date.');
      }

      const updatedStay = await tx.studentHostelStay.update({
        where: { id: stayId },
        data: {
          leaveDate,
          status: targetStatus,
          updatedById: user.id,
          ...(dto.remarks !== undefined ? { remarks: dto.remarks?.trim() || null } : {}),
        },
        include: {
          session: { select: { id: true, name: true } },
          recordedBy: { select: { id: true, name: true, email: true } },
          updatedBy: { select: { id: true, name: true, email: true } },
        },
      });

      const otherActive = await tx.studentHostelStay.count({
        where: {
          studentId,
          branchId,
          status: 'ACTIVE_HOSTELER',
          leaveDate: null,
          id: { not: stayId },
        },
      });

      const nextIsHosteler = otherActive > 0;
      if (student.isHosteler !== nextIsHosteler) {
        await tx.student.update({
          where: { id: studentId },
          data: { isHosteler: nextIsHosteler },
        });
      }

      await tx.auditLog.create({
        data: {
          userId: user.id,
          branchId,
          studentId,
          actorName: (user as any).name || user.email || null,
          actorRole: (user as any).role || null,
          module: 'STUDENTS',
          action: AuditAction.UPDATE,
          entity: 'StudentHostelStay',
          entityId: stayId,
          summary: `Marked ${student.firstName} ${student.lastName} as ${targetStatus === 'LEFT_TO_DAY_SCHOLAR' ? 'Day Scholar' : 'Hostel Completed'} (left hostel on ${leaveDate.toISOString().slice(0, 10)})`,
          oldData: {
            isHosteler: student.isHosteler,
            status: existingStay.status,
            leaveDate: existingStay.leaveDate,
          },
          newData: {
            isHosteler: nextIsHosteler,
            status: updatedStay.status,
            leaveDate: leaveDate.toISOString().slice(0, 10),
            remarks: updatedStay.remarks,
          },
          metadata: {
            operation: 'HOSTEL_LEAVE',
            changes: [
              {
                field: 'isHosteler',
                label: 'Residence Status',
                before: student.isHosteler ? 'Hosteler' : 'Day Scholar',
                after: nextIsHosteler ? 'Hosteler' : 'Day Scholar',
              },
              {
                field: 'leaveDate',
                label: 'Hostel Leave Date',
                before: existingStay.leaveDate,
                after: leaveDate.toISOString().slice(0, 10),
              },
            ],
          },
          ipAddress: auditContext?.ip || null,
          userAgent: auditContext?.userAgent || null,
        },
      });

      return updatedStay;
    });
  }

  async updateHostelStay(
    studentId: string,
    stayId: string,
    branchId: string,
    dto: UpdateHostelStayDto,
    user: User,
    auditContext?: { ip?: string; userAgent?: string },
  ) {
    const student = await this.ensureStudentExists(studentId, branchId);

    return this.prisma.$transaction(async (tx) => {
      const existing = await tx.studentHostelStay.findFirst({
        where: { id: stayId, studentId, branchId },
      });
      if (!existing) {
        throw new NotFoundException('Hostel stay record not found.');
      }

      const nextCheckIn = dto.checkInDate
        ? this.toUtcDateMidnight(dto.checkInDate)
        : this.toUtcDateMidnight(existing.checkInDate);
      const nextLeave =
        dto.leaveDate === null || dto.leaveDate === ''
          ? null
          : dto.leaveDate !== undefined
            ? this.toUtcDateMidnight(dto.leaveDate)
            : existing.leaveDate
              ? this.toUtcDateMidnight(existing.leaveDate)
              : null;

      if (nextLeave && nextLeave.getTime() < nextCheckIn.getTime()) {
        throw new BadRequestException('Leave date cannot be earlier than check-in date.');
      }

      const nextStatus =
        dto.status ?? (nextLeave && existing.status === 'ACTIVE_HOSTELER' ? 'LEFT_TO_DAY_SCHOLAR' : existing.status);

      if (nextStatus === 'ACTIVE_HOSTELER' && nextLeave === null) {
        const conflictingActive = await tx.studentHostelStay.findFirst({
          where: {
            studentId,
            branchId,
            status: 'ACTIVE_HOSTELER',
            leaveDate: null,
            id: { not: stayId },
          },
        });
        if (conflictingActive) {
          throw new ConflictException('Another active hostel stay already exists for this student.');
        }
      }

      const updated = await tx.studentHostelStay.update({
        where: { id: stayId },
        data: {
          checkInDate: nextCheckIn,
          leaveDate: nextLeave,
          status: nextStatus,
          ...(dto.hostelName !== undefined ? { hostelName: dto.hostelName?.trim() || null } : {}),
          ...(dto.roomNo !== undefined ? { roomNo: dto.roomNo?.trim() || null } : {}),
          ...(dto.remarks !== undefined ? { remarks: dto.remarks?.trim() || null } : {}),
          updatedById: user.id,
        },
        include: {
          session: { select: { id: true, name: true } },
          recordedBy: { select: { id: true, name: true, email: true } },
          updatedBy: { select: { id: true, name: true, email: true } },
        },
      });

      const activeStaysCount = await tx.studentHostelStay.count({
        where: { studentId, branchId, status: 'ACTIVE_HOSTELER', leaveDate: null },
      });
      const nextIsHosteler = activeStaysCount > 0;
      if (student.isHosteler !== nextIsHosteler) {
        await tx.student.update({
          where: { id: studentId },
          data: { isHosteler: nextIsHosteler },
        });
      }

      const changes = buildAuditFieldChanges(existing as any, updated as any, [
        { key: 'checkInDate', label: 'Check-In Date' },
        { key: 'leaveDate', label: 'Leave Date' },
        { key: 'hostelName', label: 'Hostel Name' },
        { key: 'roomNo', label: 'Room No.' },
        { key: 'status', label: 'Stay Status' },
        { key: 'remarks', label: 'Remarks' },
      ]);

      await tx.auditLog.create({
        data: {
          userId: user.id,
          branchId,
          studentId,
          actorName: (user as any).name || user.email || null,
          actorRole: (user as any).role || null,
          module: 'STUDENTS',
          action: AuditAction.UPDATE,
          entity: 'StudentHostelStay',
          entityId: stayId,
          summary: `Updated hostel stay details for ${student.firstName} ${student.lastName}`,
          oldData: {
            checkInDate: existing.checkInDate,
            leaveDate: existing.leaveDate,
            hostelName: existing.hostelName,
            roomNo: existing.roomNo,
            status: existing.status,
            remarks: existing.remarks,
          },
          newData: {
            checkInDate: updated.checkInDate,
            leaveDate: updated.leaveDate,
            hostelName: updated.hostelName,
            roomNo: updated.roomNo,
            status: updated.status,
            remarks: updated.remarks,
            changes: changes as unknown as Prisma.InputJsonValue,
          },
          metadata: {
            operation: 'HOSTEL_STAY_UPDATE',
            changes: changes as unknown as Prisma.InputJsonValue,
          },
          ipAddress: auditContext?.ip || null,
          userAgent: auditContext?.userAgent || null,
        },
      });

      return updated;
    });
  }

  // ─── Fines & Disciplinary Complaints ──────────────────────────────────────

  async getFinesComplaints(studentId: string, branchId: string) {
    await this.ensureStudentExists(studentId, branchId);
    const rawRecords = await this.prisma.studentFineComplaint.findMany({
      where: { studentId, branchId },
      include: {
        session: { select: { id: true, name: true } },
        recordedBy: { select: { id: true, name: true, email: true } },
        resolvedBy: { select: { id: true, name: true, email: true } },
        feeInstallment: {
          select: {
            id: true,
            amountDue: true,
            amountPaid: true,
            dueDate: true,
            status: true,
          },
        },
      },
      orderBy: [{ incidentDate: 'desc' }, { createdAt: 'desc' }],
    });

    const records = rawRecords.map((record) => {
      const effectiveStatus =
        record.type === 'FINE' &&
        record.status === 'OPEN' &&
        record.feeInstallment &&
        (record.feeInstallment.status === InstallmentStatus.PAID ||
          record.feeInstallment.amountPaid >= record.feeInstallment.amountDue)
          ? 'PAID'
          : record.status;

      return {
        ...record,
        status: effectiveStatus,
      };
    });

    const summary = records.reduce(
      (acc, r) => {
        if (r.type === 'FINE') {
          acc.totalFinesCount += 1;
          acc.totalFineAmount += r.fineAmount;
          const paid = r.feeInstallment?.amountPaid ?? (r.status === 'PAID' ? r.fineAmount : 0);
          acc.paidFineAmount += paid;
          if (r.status === 'WAIVED') {
            acc.waivedFineAmount += r.fineAmount;
          } else {
            acc.pendingFineAmount += Math.max(0, r.fineAmount - paid);
          }
        } else {
          acc.complaintsCount += 1;
          if (r.status === 'OPEN') acc.openComplaintsCount += 1;
        }
        return acc;
      },
      {
        totalFinesCount: 0,
        totalFineAmount: 0,
        pendingFineAmount: 0,
        paidFineAmount: 0,
        waivedFineAmount: 0,
        complaintsCount: 0,
        openComplaintsCount: 0,
      },
    );

    return { records, summary };
  }

  async createFineComplaint(
    studentId: string,
    branchId: string,
    dto: CreateFineComplaintDto,
    user: User,
    auditContext?: { ip?: string; userAgent?: string },
  ) {
    const student = await this.ensureStudentExists(studentId, branchId);
    const incidentDate = this.toUtcDateMidnight(dto.incidentDate || new Date());
    const fineAmount = dto.type === 'FINE' ? Math.round(Number(dto.fineAmount ?? 0)) : 0;

    if (dto.type === 'FINE' && fineAmount <= 0) {
      throw new BadRequestException('A positive fine amount is required when issuing a fine.');
    }

    const result = await this.prisma.$transaction(async (tx) => {
      const resolvedSessionId = await this.resolveSessionId(
        tx,
        branchId,
        dto.sessionId,
        student.sessionId,
      );

      let feeInstallmentId: string | null = null;
      if (dto.type === 'FINE') {
        const fineStructure = await this.getOrCreateFineFeeStructure(
          tx,
          branchId,
          resolvedSessionId,
        );
        const dueDate = dto.dueDate ? this.toUtcDateMidnight(dto.dueDate) : incidentDate;
        const installment = await tx.feeInstallment.create({
          data: {
            studentId,
            feeStructureId: fineStructure.id,
            sessionId: resolvedSessionId,
            dueDate,
            amountDue: fineAmount,
            amountPaid: 0,
            status: InstallmentStatus.PENDING,
            chargeType: 'FINE' as FeeChargeType,
            installmentNumber: 1,
            totalInstallments: 1,
            label: `Fine: ${dto.title.trim()}`.slice(0, 200),
            baseAmount: fineAmount,
            tuitionComponent: 0,
            hostelComponent: 0,
            messComponent: 0,
            discountPercent: 0,
            discountAmount: 0,
          },
        });
        feeInstallmentId = installment.id;
      }

      const record = await tx.studentFineComplaint.create({
        data: {
          branchId,
          studentId,
          sessionId: resolvedSessionId,
          type: dto.type,
          title: dto.title.trim(),
          description: dto.description.trim(),
          incidentDate,
          fineAmount,
          feeInstallmentId,
          status: 'OPEN',
          recordedById: user.id,
        },
        include: {
          session: { select: { id: true, name: true } },
          recordedBy: { select: { id: true, name: true, email: true } },
          feeInstallment: {
            select: { id: true, amountDue: true, amountPaid: true, dueDate: true, status: true },
          },
        },
      });

      await tx.auditLog.create({
        data: {
          userId: user.id,
          branchId,
          studentId,
          actorName: (user as any).name || user.email || null,
          actorRole: (user as any).role || null,
          module: 'STUDENTS',
          action: AuditAction.CREATE,
          entity: 'StudentFineComplaint',
          entityId: record.id,
          summary:
            dto.type === 'FINE'
              ? `Levied ₹${(fineAmount / 100).toLocaleString('en-IN')} fine "${record.title}" on ${student.firstName} ${student.lastName}`
              : `Logged disciplinary complaint "${record.title}" for ${student.firstName} ${student.lastName}`,
          newData: {
            recordId: record.id,
            type: record.type,
            title: record.title,
            description: record.description,
            incidentDate: incidentDate.toISOString().slice(0, 10),
            fineAmount,
            feeInstallmentId,
            status: record.status,
          },
          ipAddress: auditContext?.ip || null,
          userAgent: auditContext?.userAgent || null,
        },
      });

      return record;
    });

    if (dto.type === 'FINE') {
      this.invalidateDashboard(branchId);
    }

    return result;
  }

  async updateFineComplaint(
    studentId: string,
    recordId: string,
    branchId: string,
    dto: UpdateFineComplaintDto,
    user: User,
    auditContext?: { ip?: string; userAgent?: string },
  ) {
    const student = await this.ensureStudentExists(studentId, branchId);

    const updated = await this.prisma.$transaction(async (tx) => {
      const existing = await tx.studentFineComplaint.findFirst({
        where: { id: recordId, studentId, branchId },
        include: {
          feeInstallment: { select: { id: true, amountDue: true, amountPaid: true, status: true } },
        },
      });
      if (!existing) {
        throw new NotFoundException('Fine/complaint record not found.');
      }

      if (dto.status === 'WAIVED') {
        if (existing.type !== 'FINE') {
          throw new BadRequestException('Only fines can be marked as Waived. Use Resolved for complaints.');
        }
        if ((existing.feeInstallment?.amountPaid ?? 0) > 0) {
          throw new ConflictException(
            'Cannot waive a fine after payment has already been collected.',
          );
        }
        if (existing.feeInstallmentId) {
          await tx.feeInstallment.update({
            where: { id: existing.feeInstallmentId },
            data: { status: 'WAIVED' as InstallmentStatus },
          });
        }
      }

      if (dto.status === 'OPEN' && existing.status === 'WAIVED' && existing.feeInstallmentId) {
        await tx.feeInstallment.update({
          where: { id: existing.feeInstallmentId },
          data: { status: InstallmentStatus.PENDING },
        });
      }

      const nextStatus = dto.status ?? existing.status;
      const isClosing = nextStatus === 'RESOLVED' || nextStatus === 'WAIVED';

      const record = await tx.studentFineComplaint.update({
        where: { id: recordId },
        data: {
          ...(dto.title !== undefined ? { title: dto.title.trim() } : {}),
          ...(dto.description !== undefined ? { description: dto.description.trim() } : {}),
          ...(dto.resolutionRemarks !== undefined
            ? { resolutionRemarks: dto.resolutionRemarks.trim() }
            : {}),
          status: nextStatus,
          ...(isClosing
            ? { resolvedById: user.id, resolvedAt: new Date() }
            : nextStatus === 'OPEN'
              ? { resolvedById: null, resolvedAt: null }
              : {}),
        },
        include: {
          session: { select: { id: true, name: true } },
          recordedBy: { select: { id: true, name: true, email: true } },
          resolvedBy: { select: { id: true, name: true, email: true } },
          feeInstallment: {
            select: { id: true, amountDue: true, amountPaid: true, dueDate: true, status: true },
          },
        },
      });

      const changes = buildAuditFieldChanges(existing as any, record as any, [
        { key: 'title', label: 'Title' },
        { key: 'status', label: 'Status' },
        { key: 'resolutionRemarks', label: 'Resolution Remarks' },
      ]);

      await tx.auditLog.create({
        data: {
          userId: user.id,
          branchId,
          studentId,
          actorName: (user as any).name || user.email || null,
          actorRole: (user as any).role || null,
          module: 'STUDENTS',
          action: AuditAction.UPDATE,
          entity: 'StudentFineComplaint',
          entityId: recordId,
          summary: `Updated ${existing.type.toLowerCase()} "${record.title}" status to ${record.status} for ${student.firstName} ${student.lastName}`,
          oldData: {
            title: existing.title,
            status: existing.status,
            resolutionRemarks: existing.resolutionRemarks,
          },
          newData: {
            title: record.title,
            status: record.status,
            resolutionRemarks: record.resolutionRemarks,
            changes: changes as unknown as Prisma.InputJsonValue,
          },
          metadata: {
            operation: 'FINE_COMPLAINT_UPDATE',
            changes: changes as unknown as Prisma.InputJsonValue,
          },
          ipAddress: auditContext?.ip || null,
          userAgent: auditContext?.userAgent || null,
        },
      });

      return record;
    });

    if (dto.status === 'WAIVED' || dto.status === 'OPEN') {
      this.invalidateDashboard(branchId);
    }

    return updated;
  }

  // ─── No-Dues Eligibility & PDF Certificate ────────────────────────────────

  private async loadStudentForNoDues(studentId: string, branchId: string) {
    const [student, branch, instituteSettings, installments] = await Promise.all([
      this.prisma.student.findFirst({
        where: { id: studentId, branchId, deletedAt: null },
        include: {
          session: { select: { id: true, name: true } },
          guardians: {
            orderBy: [{ isPrimary: 'desc' }, { createdAt: 'asc' }],
            take: 2,
          },
          enrollments: {
            include: {
              batch: {
                include: { session: { select: { id: true, name: true } } },
              },
            },
            orderBy: { enrolledAt: 'desc' },
          },
          hostelStays: {
            orderBy: [{ checkInDate: 'desc' }, { createdAt: 'desc' }],
            take: 3,
          },
        },
      }),
      this.prisma.branch.findUnique({ where: { id: branchId } }),
      (this.prisma as any).instituteSettings
        ?.findUnique?.({ where: { branchId } })
        .catch(() => null),
      this.prisma.feeInstallment.findMany({
        where: { studentId, student: { branchId, deletedAt: null } },
        include: {
          session: { select: { id: true, name: true } },
          feeStructure: {
            select: {
              id: true,
              name: true,
              sessionId: true,
              session: { select: { id: true, name: true } },
            },
          },
        },
        orderBy: { dueDate: 'asc' },
      }),
    ]);

    if (!student) {
      throw new NotFoundException(`Student with ID ${studentId} not found in this branch`);
    }

    const eligibility = computeNoDuesEligibility({ student, installments });
    return { student, branch, instituteSettings, eligibility };
  }

  async getNoDuesEligibility(studentId: string, branchId: string): Promise<NoDuesEligibilityResult> {
    const { eligibility } = await this.loadStudentForNoDues(studentId, branchId);
    return eligibility;
  }

  async generateNoDuesCertificatePdf(
    studentId: string,
    branchId: string,
    user: User,
    auditContext?: { ip?: string; userAgent?: string },
  ): Promise<{ buffer: Buffer; filename: string; certificateRef: string }> {
    const { student, branch, instituteSettings, eligibility } =
      await this.loadStudentForNoDues(studentId, branchId);

    if (!eligibility.eligible) {
      throw new BadRequestException({
        statusCode: 400,
        error: 'Bad Request',
        message: `Cannot generate No-Dues Certificate: student has ₹${(eligibility.totalPendingDues / 100).toLocaleString('en-IN')} pending dues across ${eligibility.unpaidItems.length} item(s).`,
        eligibility,
      });
    }

    const issuedAt = new Date();
    const branchPrefix = (branch?.code || branchId.slice(0, 4)).toUpperCase();
    const certificateRef = `NDC/${branchPrefix}/${issuedAt.getUTCFullYear()}/${student.enrollmentNumber}`;

    const buffer = await buildNoDuesCertificatePdfBuffer({
      student,
      branch,
      instituteSettings,
      eligibility,
      certificateRef,
      issuedAt,
    });

    await this.prisma.auditLog.create({
      data: {
        userId: user.id,
        branchId,
        studentId,
        actorName: (user as any).name || user.email || null,
        actorRole: (user as any).role || null,
        module: 'STUDENTS',
        action: 'NO_DUES_CERTIFICATE_GENERATED' as AuditAction,
        entity: 'Student',
        entityId: studentId,
        summary: `Generated No-Dues Clearance Certificate (${certificateRef}) for ${eligibility.studentName}`,
        newData: {
          certificateRef,
          issuedAt: issuedAt.toISOString(),
          totalBilled: eligibility.totalBilled,
          totalPaid: eligibility.totalPaid,
          totalPendingDues: 0,
        },
        ipAddress: auditContext?.ip || null,
        userAgent: auditContext?.userAgent || null,
      },
    });

    const safeEnrollment = student.enrollmentNumber.replace(/[^a-zA-Z0-9_-]/g, '_');
    return {
      buffer,
      filename: `no_dues_${safeEnrollment}.pdf`,
      certificateRef,
    };
  }

  // ─── Student-Scoped Permanent Audit Trail ─────────────────────────────────

  async getStudentAuditLogs(
    studentId: string,
    branchId: string,
    filter?: { action?: string; page?: number; limit?: number },
  ) {
    await this.ensureStudentExists(studentId, branchId);

    const page = Math.max(1, Number(filter?.page || 1));
    const limit = Math.min(100, Math.max(1, Number(filter?.limit || 25)));
    const skip = (page - 1) * limit;

    let actionFilter: AuditAction | undefined;
    if (filter?.action && filter.action !== 'ALL') {
      const upper = filter.action.trim().toUpperCase();
      if (upper in AuditAction) {
        actionFilter = upper as AuditAction;
      }
    }

    const where: Prisma.AuditLogWhereInput = {
      branchId,
      OR: [{ studentId }, { entity: 'Student', entityId: studentId }],
      ...(actionFilter ? { action: actionFilter } : {}),
    };

    const [logs, total] = await Promise.all([
      this.prisma.auditLog.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip,
        take: limit,
        include: {
          user: {
            select: {
              id: true,
              name: true,
              email: true,
              role: { select: { name: true } },
            },
          },
          branch: { select: { id: true, name: true, code: true } },
        },
      }),
      this.prisma.auditLog.count({ where }),
    ]);

    return {
      data: logs.map((row) => ({
        ...row,
        actorName: row.actorName ?? row.user?.name ?? row.user?.email ?? 'System',
        actorRole: row.actorRole ?? row.user?.role?.name ?? null,
      })),
      meta: {
        page,
        limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / limit)),
      },
    };
  }
}
