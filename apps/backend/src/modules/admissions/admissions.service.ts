import { PrismaService } from '../../prisma/prisma.service';
import { ConvertLeadDto, CreateLeadDto, UpdateLeadDto } from './dto/admissions.dto';
import { LeadStatus, User, AuditAction } from '@prisma/client';
import { LeadStateMachine } from './lead-state-machine';

import {
  Inject,
  Injectable,
  NotFoundException,
  BadRequestException,
  ForbiddenException,
} from '@nestjs/common';
import { Redis } from 'ioredis';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { generateNextStudentIdentifiersInTx } from '../students/student-identifiers.util';

@Injectable()
export class AdmissionsService {
  constructor(
    private readonly prisma: PrismaService,
    @Inject('REDIS_CLIENT') private readonly redis: Redis,
    private readonly eventEmitter: EventEmitter2,
  ) {}

  private async validateLeadReferences(
    branchId: string,
    refs: { sessionId?: string; batchId?: string; courseId?: string },
  ) {
    const [course, session, batch] = await Promise.all([
      refs.courseId
        ? this.prisma.course.findFirst({
            where: { id: refs.courseId, branchId },
            select: { id: true },
          })
        : Promise.resolve({ id: 'skip' }),
      refs.sessionId
        ? this.prisma.academicSession.findFirst({
            where: { id: refs.sessionId, branchId },
            select: { id: true },
          })
        : Promise.resolve({ id: 'skip' }),
      refs.batchId
        ? this.prisma.batch.findFirst({
            where: { id: refs.batchId, branchId },
            select: { id: true, sessionId: true },
          })
        : Promise.resolve(null),
    ]);

    if (refs.courseId && !course) {
      throw new NotFoundException('Selected course does not exist in this branch');
    }
    if (refs.sessionId && !session) {
      throw new NotFoundException('Selected academic session does not exist in this branch');
    }
    if (refs.batchId && !batch) {
      throw new NotFoundException('Selected batch does not exist in this branch');
    }
    return { batch };
  }

  async createLead(branchId: string, data: CreateLeadDto) {
    // Run least-loaded counselor lookup and cross-branch FK checks in parallel
    const [counselors] = await Promise.all([
      this.prisma.user.findMany({
        where: { branchId, role: { name: 'COUNSELOR' }, isActive: true },
        select: { id: true },
        orderBy: { assignedLeads: { _count: 'asc' } },
        take: 1,
      }),
      this.validateLeadReferences(branchId, {
        sessionId: data.sessionId,
        batchId: data.batchId,
        courseId: data.courseId,
      }),
    ]);

    const assignedCounselorId = counselors.length > 0 ? counselors[0].id : null;

    const createdLead = await this.prisma.lead.create({
      data: {
        name: data.name,
        fatherName: data.fatherName ?? null,
        phone: data.phone,
        email: data.email ?? null,
        address: data.address ?? null,
        comments: data.comments ?? null,
        source: data.source ?? null,
        courseId: data.courseId ?? null,
        batchId: data.batchId ?? null,
        sessionId: data.sessionId,
        branchId,
        assignedCounselorId,
        status: LeadStatus.NEW,
      },
      include: {
        batch: { select: { id: true, name: true } },
        session: { select: { id: true, name: true, isCurrent: true } },
      },
    });

    try {
      this.eventEmitter.emit('dashboard.kpis.invalidate', { branchId });
    } catch {
      // Non-fatal cache invalidation error
    }

    return createdLead;
  }

  async getLeads(
    branchId: string,
    filters?: {
      search?: string;
      status?: LeadStatus;
      sessionId?: string;
      batchId?: string;
      courseId?: string;
    },
  ) {
    const where: any = { branchId };

    if (filters?.status) {
      where.status = filters.status;
    }

    if (filters?.sessionId) {
      where.sessionId = filters.sessionId;
    }

    if (filters?.batchId) {
      where.batchId = filters.batchId;
    }

    if (filters?.courseId) {
      where.courseId = filters.courseId;
    }

    if (filters?.search) {
      where.OR = [
        { name: { contains: filters.search, mode: 'insensitive' } },
        { fatherName: { contains: filters.search, mode: 'insensitive' } },
        { phone: { contains: filters.search, mode: 'insensitive' } },
        { email: { contains: filters.search, mode: 'insensitive' } },
        { address: { contains: filters.search, mode: 'insensitive' } },
        { comments: { contains: filters.search, mode: 'insensitive' } },
      ];
    }

    return this.prisma.lead.findMany({
      where,
      select: {
        id: true,
        branchId: true,
        name: true,
        fatherName: true,
        phone: true,
        email: true,
        address: true,
        comments: true,
        source: true,
        status: true,
        courseId: true,
        batchId: true,
        sessionId: true,
        assignedCounselorId: true,
        createdAt: true,
        updatedAt: true,
        batch: { select: { id: true, name: true } },
        session: { select: { id: true, name: true, isCurrent: true } },
        assignedCounselor: { select: { id: true, email: true } },
        followUps: {
          select: {
            id: true,
            notes: true,
            contactMethod: true,
            outcome: true,
            nextFollowUpDate: true,
            createdAt: true,
          },
          orderBy: { createdAt: 'desc' },
        },
      },
      orderBy: { updatedAt: 'desc' },
      take: 100,
    });
  }

  async updateLead(id: string, branchId: string, dto: UpdateLeadDto) {
    const [existing] = await Promise.all([
      this.prisma.lead.findFirst({
        where: { id, branchId },
        select: { id: true },
      }),
      this.validateLeadReferences(branchId, {
        sessionId: dto.sessionId,
        batchId: dto.batchId,
        courseId: dto.courseId,
      }),
    ]);

    if (!existing) {
      throw new NotFoundException('Lead not found');
    }

    return this.prisma.lead.update({
      where: { id },
      data: {
        ...(dto.name !== undefined ? { name: dto.name } : {}),
        ...(dto.fatherName !== undefined ? { fatherName: dto.fatherName } : {}),
        ...(dto.phone !== undefined ? { phone: dto.phone } : {}),
        ...(dto.email !== undefined ? { email: dto.email } : {}),
        ...(dto.address !== undefined ? { address: dto.address } : {}),
        ...(dto.comments !== undefined ? { comments: dto.comments } : {}),
        ...(dto.source !== undefined ? { source: dto.source } : {}),
        ...(dto.courseId !== undefined ? { courseId: dto.courseId } : {}),
        ...(dto.batchId !== undefined ? { batchId: dto.batchId } : {}),
        ...(dto.sessionId !== undefined ? { sessionId: dto.sessionId } : {}),
      },
      include: {
        batch: { select: { id: true, name: true } },
        session: { select: { id: true, name: true, isCurrent: true } },
      },
    });
  }

  async updateLeadStatus(id: string, newStatus: LeadStatus, user: User, activeBranchId?: string) {
    const effectiveBranchId = activeBranchId || user.branchId;
    if (!effectiveBranchId) throw new BadRequestException('Branch ID is required');

    if (newStatus === LeadStatus.CONVERTED) {
      throw new BadRequestException('Leads must be converted to students via the Enrollment process. You cannot manually change status to CONVERTED.');
    }

    const lead = await this.prisma.lead.findFirst({
      where: { id, branchId: effectiveBranchId },
      select: {
        id: true,
        branchId: true,
        name: true,
        phone: true,
        email: true,
        source: true,
        status: true,
        assignedCounselorId: true,
        createdAt: true,
        updatedAt: true,
      },
    });

    if (!lead) throw new NotFoundException('Lead not found');

    LeadStateMachine.validateTransition(lead.status, newStatus);

    if (lead.status === newStatus) {
      return lead;
    }

    const updatedLead = await this.prisma.lead.update({
      where: { id },
      data: { status: newStatus },
    });

    // Non-blocking cache invalidation and audit emission
    try {
      this.eventEmitter.emit('dashboard.kpis.invalidate', { branchId: effectiveBranchId });
    } catch {
      // Non-fatal cache invalidation error
    }

    return updatedLead;
  }

  async logFollowUp(leadId: string, data: { notes: string; contactMethod: string; outcome?: string; nextFollowUpDate?: Date }, user: User, activeBranchId?: string) {
    const effectiveBranchId = activeBranchId || user.branchId;
    if (!effectiveBranchId) throw new BadRequestException('Branch ID is required');

    const lead = await this.prisma.lead.findFirst({
      where: { id: leadId, branchId: effectiveBranchId },
      select: { id: true },
    });

    if (!lead) throw new NotFoundException('Lead not found');

    return this.prisma.leadFollowUp.create({
      data: {
        ...data,
        leadId,
        performedById: user.id
      }
    });
  }

  blockLeadDeletion(): never {
    throw new ForbiddenException('Leads are permanently retained and cannot be deleted.');
  }

  async convertLeadToStudent(leadId: string, dto: ConvertLeadDto, user: User, auditContext?: { ip?: string; userAgent?: string }, activeBranchId?: string) {
    const effectiveBranchId = activeBranchId || user.branchId;
    if (!effectiveBranchId) throw new BadRequestException('Branch ID is required');

    const lead = await this.prisma.lead.findFirst({
      where: { id: leadId, branchId: effectiveBranchId }
    });

    if (!lead) throw new NotFoundException('Lead not found');
    
    LeadStateMachine.validateTransition(lead.status, LeadStatus.CONVERTED);

    const effectiveCourseId = dto.courseId ?? lead.courseId ?? undefined;
    const effectiveBatchId = dto.batchId ?? (lead as any).batchId ?? undefined;
    const { batch: resolvedBatch } = await this.validateLeadReferences(effectiveBranchId, {
      sessionId: dto.sessionId ?? lead.sessionId ?? undefined,
      batchId: effectiveBatchId,
      courseId: effectiveCourseId,
    });
    const effectiveBatch = effectiveBatchId
      ? await this.prisma.batch.findFirst({
          where: { id: effectiveBatchId, branchId: effectiveBranchId },
          select: { id: true, name: true, sessionId: true },
        })
      : null;
    const effectiveSessionId =
      dto.sessionId ?? lead.sessionId ?? effectiveBatch?.sessionId ?? resolvedBatch?.sessionId ?? undefined;
    const effectiveSession = effectiveSessionId
      ? await this.prisma.academicSession.findFirst({
          where: { id: effectiveSessionId, branchId: effectiveBranchId },
          select: { id: true, name: true, startDate: true, endDate: true },
        })
      : null;

    const resolvedParentName =
      dto.parentName?.trim() || (lead as any).fatherName?.trim() || '';
    if (!resolvedParentName) {
      throw new BadRequestException('Parent/Guardian name is required (provide parentName or lead fatherName).');
    }
    const resolvedParentRelationship = dto.parentRelationship?.trim() || 'Father';
    const resolvedAddress = dto.address?.trim() || (lead as any).address?.trim() || null;

    let retries = 3;
    while (retries > 0) {
      try {
        const conversionResult = await this.prisma.$transaction(async (tx) => {
          // 1. Update Lead Status
          const updatedLead = await tx.lead.update({
            where: { id: leadId },
            data: { status: LeadStatus.CONVERTED }
          });

          // 2. Generate Student + atomic Registration / Roll identifiers
          const nameParts = lead.name.trim().split(/\s+/);
          const firstName = nameParts[0];
          const lastName = nameParts.length > 1 ? nameParts.slice(1).join(' ') : '';

          const identifiers = await generateNextStudentIdentifiersInTx(tx, {
            admissionDate: new Date(),
            batchName: effectiveBatch?.name ?? null,
            session: effectiveSession,
          });

          const student = await tx.student.create({
            data: {
              enrollmentNumber: identifiers.enrollmentNumber,
              rollNumber: identifiers.rollNumber,
              firstName,
              lastName,
              dob: new Date(dto.dob),
              gender: dto.gender,
              phone: lead.phone || null,
              email: lead.email || null,
              address: resolvedAddress,
              branchId: effectiveBranchId,
              courseId: effectiveCourseId ?? null,
              sessionId: effectiveSessionId ?? null,
              admittedById: user.id,
              guardians: {
                create: {
                  name: resolvedParentName,
                  relationship: resolvedParentRelationship,
                  phone: dto.parentPhone,
                  email: dto.parentEmail || lead.email || undefined,
                  isPrimary: true
                }
              },
              ...(effectiveBatchId
                ? {
                    enrollments: {
                      create: {
                        batchId: effectiveBatchId,
                        sessionId: effectiveSessionId ?? null,
                        status: 'ACTIVE',
                      },
                    },
                  }
                : {}),
            }
          });

          // 3. Log Audit
          await tx.auditLog.create({
            data: {
              userId: user.id,
              branchId: effectiveBranchId,
              studentId: student.id,
              actorName: (user as any).name || user.email || null,
              actorRole: (user as any).role || null,
              module: 'ADMISSIONS',
              action: AuditAction.CREATE,
              entity: 'Student',
              entityId: student.id,
              summary: `Converted lead "${lead.name}" to student (${student.enrollmentNumber} / Roll ${student.rollNumber})`,
              newData: JSON.stringify({
                id: student.id,
                enrollmentNumber: student.enrollmentNumber,
                rollNumber: student.rollNumber,
              }),
              ipAddress: auditContext?.ip || null,
              userAgent: auditContext?.userAgent || null,
            }
          });

          return { lead: updatedLead, student };
        });

        try {
          this.eventEmitter.emit('dashboard.kpis.invalidate', { branchId: effectiveBranchId });
        } catch {
          // Non-fatal cache invalidation error
        }

        return conversionResult;
      } catch (error: any) {
        if (error.code === 'P2002' && error.meta?.target?.includes('enrollment_number')) {
          retries--;
          if (retries === 0) {
            throw new BadRequestException('System is experiencing high load. Could not generate unique enrollment number. Please try again.');
          }
          // Continue to next iteration to retry
        } else {
          throw error;
        }
      }
    }
  }
}
