import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import {
  CreateAcademicSessionDto,
  UpdateAcademicSessionDto,
} from './dto/operations.dto';

@Injectable()
export class AcademicSessionsService {
  constructor(private readonly prisma: PrismaService) {}

  private validateDateRange(startDate: Date, endDate: Date): void {
    if (Number.isNaN(startDate.getTime()) || Number.isNaN(endDate.getTime())) {
      throw new BadRequestException('Invalid startDate or endDate provided for academic session');
    }
    if (startDate >= endDate) {
      throw new BadRequestException('Academic session endDate must be strictly after startDate');
    }
  }

  async findAll(branchId: string, activeOnly = false) {
    return this.prisma.academicSession.findMany({
      where: {
        branchId,
        ...(activeOnly ? { isActive: true } : {}),
      },
      orderBy: [{ isCurrent: 'desc' }, { startDate: 'desc' }, { name: 'desc' }],
    });
  }

  async create(branchId: string, dto: CreateAcademicSessionDto) {
    const startDate = new Date(dto.startDate);
    const endDate = new Date(dto.endDate);
    this.validateDateRange(startDate, endDate);

    const isCurrent = Boolean(dto.isCurrent);
    const isActive = dto.isActive ?? true;
    if (isCurrent && !isActive) {
      throw new BadRequestException('Current academic session must remain active');
    }

    const existing = await this.prisma.academicSession.findFirst({
      where: { branchId, name: dto.name },
      select: { id: true },
    });
    if (existing) {
      throw new ConflictException(
        `Academic session "${dto.name}" already exists for this branch`,
      );
    }

    return this.prisma.$transaction(async (tx) => {
      if (isCurrent) {
        await tx.academicSession.updateMany({
          where: { branchId, isCurrent: true },
          data: { isCurrent: false },
        });
      }

      return tx.academicSession.create({
        data: {
          branchId,
          name: dto.name,
          startDate,
          endDate,
          isCurrent,
          isActive,
        },
      });
    });
  }

  async update(branchId: string, id: string, dto: UpdateAcademicSessionDto) {
    const existing = await this.prisma.academicSession.findFirst({
      where: { id, branchId },
    });
    if (!existing) {
      throw new NotFoundException('Academic session not found in this branch');
    }

    const startDate = dto.startDate ? new Date(dto.startDate) : existing.startDate;
    const endDate = dto.endDate ? new Date(dto.endDate) : existing.endDate;
    this.validateDateRange(startDate, endDate);

    if (dto.name !== undefined && dto.name !== existing.name) {
      const duplicate = await this.prisma.academicSession.findFirst({
        where: { branchId, name: dto.name, NOT: { id } },
        select: { id: true },
      });
      if (duplicate) {
        throw new ConflictException(
          `Academic session "${dto.name}" already exists for this branch`,
        );
      }
    }

    const effectiveIsCurrent = dto.isCurrent ?? existing.isCurrent;
    const effectiveIsActive = dto.isActive ?? existing.isActive;
    if (effectiveIsCurrent && !effectiveIsActive) {
      throw new BadRequestException(
        'Cannot deactivate the current academic session. Mark another session as current first.',
      );
    }

    const shouldSyncBatchDates = dto.syncBatchDates ?? true;
    const datesSubmitted = dto.startDate !== undefined || dto.endDate !== undefined;

    return this.prisma.$transaction(async (tx) => {
      if (dto.isCurrent === true) {
        await tx.academicSession.updateMany({
          where: { branchId, isCurrent: true, NOT: { id } },
          data: { isCurrent: false },
        });
      }

      const updatedSession = await tx.academicSession.update({
        where: { id },
        data: {
          ...(dto.name !== undefined ? { name: dto.name } : {}),
          ...(dto.startDate !== undefined ? { startDate } : {}),
          ...(dto.endDate !== undefined ? { endDate } : {}),
          ...(dto.isCurrent !== undefined ? { isCurrent: dto.isCurrent } : {}),
          ...(dto.isActive !== undefined ? { isActive: dto.isActive } : {}),
        },
      });

      let updatedBatchesCount = 0;
      const batchDelegate = (tx as any).batch;
      if (shouldSyncBatchDates && datesSubmitted && batchDelegate?.updateMany) {
        const syncedResult = await batchDelegate.updateMany({
          where: {
            branchId,
            sessionId: id,
            ...(dto.syncBatchDates === true
              ? {}
              : {
                  OR: [
                    { startDate: existing.startDate, endDate: existing.endDate },
                    { startDate: { lt: startDate } },
                    { endDate: { gt: endDate } },
                  ],
                }),
          },
          data: {
            startDate,
            endDate,
          },
        });
        updatedBatchesCount = syncedResult?.count ?? 0;
      }

      return {
        ...updatedSession,
        updatedBatchesCount,
      };
    });
  }

  async remove(branchId: string, id: string) {
    const existing = await this.prisma.academicSession.findFirst({
      where: { id, branchId },
      select: { id: true, name: true },
    });
    if (!existing) {
      throw new NotFoundException('Academic session not found in this branch');
    }

    const [
      studentCount,
      batchCount,
      enrollmentCount,
      examCount,
      leadCount,
      feeStructureCount,
      feeInvoiceCount,
    ] = await Promise.all([
      this.prisma.student.count({ where: { branchId, sessionId: id } }),
      this.prisma.batch.count({ where: { branchId, sessionId: id } }),
      this.prisma.enrollment.count({
        where: { sessionId: id, student: { branchId } },
      }),
      this.prisma.exam.count({ where: { branchId, sessionId: id } }),
      this.prisma.lead.count({ where: { branchId, sessionId: id } }),
      this.prisma.feeStructure.count({ where: { branchId, sessionId: id } }),
      this.prisma.feeInvoice.count({
        where: { sessionId: id, student: { branchId } },
      }),
    ]);

    const referencedBy: string[] = [];
    if (studentCount > 0) referencedBy.push(`${studentCount} student(s)`);
    if (batchCount > 0) referencedBy.push(`${batchCount} batch(es)`);
    if (enrollmentCount > 0) referencedBy.push(`${enrollmentCount} enrollment(s)`);
    if (examCount > 0) referencedBy.push(`${examCount} exam(s)`);
    if (leadCount > 0) referencedBy.push(`${leadCount} lead(s)`);
    if (feeStructureCount > 0) referencedBy.push(`${feeStructureCount} fee structure(s)`);
    if (feeInvoiceCount > 0) referencedBy.push(`${feeInvoiceCount} fee invoice(s)`);

    if (referencedBy.length > 0) {
      throw new ConflictException(
        `Cannot delete academic session "${existing.name}" because it is referenced by ${referencedBy.join(', ')}`,
      );
    }

    await this.prisma.academicSession.delete({ where: { id } });
    return { success: true, id };
  }
}
