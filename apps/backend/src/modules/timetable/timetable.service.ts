import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { TimetableConflictService } from './timetable-conflict.service';
import { DayOfWeek, Prisma } from '@prisma/client';
import { UpdateTimetableSessionDto } from './dto/timetable.dto';

@Injectable()
export class TimetableService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly conflictService: TimetableConflictService
  ) {}

  async getSessions(branchId: string, sessionId?: string) {
    return this.prisma.timetableSession.findMany({
      where: {
        branchId,
        ...(sessionId ? { batch: { sessionId } } : {}),
      },
      include: {
        batch: {
          include: {
            course: true,
            session: {
              select: {
                id: true,
                name: true,
                startDate: true,
                endDate: true,
                isCurrent: true,
                isActive: true,
              },
            },
          },
        },
        teacher: true,
        room: true,
      },
      orderBy: [
        { dayOfWeek: 'asc' },
        { startTime: 'asc' }
      ]
    });
  }

  private async verifySessionReferences(
    branchId: string,
    refs: { batchId?: string; sessionId?: string; teacherId?: string; roomId?: string }
  ): Promise<void> {
    if (refs.batchId) {
      const batch = await this.prisma.batch.findFirst({
        where: { id: refs.batchId, branchId },
        select: { id: true, name: true, sessionId: true },
      });
      if (!batch) {
        throw new NotFoundException('Batch not found in this branch');
      }
      if (refs.sessionId && batch.sessionId !== refs.sessionId) {
        throw new BadRequestException(
          `Batch "${batch.name}" does not belong to the selected Academic Session.`,
        );
      }
    }

    if (refs.teacherId) {
      const teacher = await this.prisma.teacherProfile.findFirst({
        where: { id: refs.teacherId, branchId },
        select: { id: true },
      });
      if (!teacher) {
        throw new NotFoundException('Teacher not found in this branch');
      }
    }

    if (refs.roomId) {
      const room = await this.prisma.room.findFirst({
        where: { id: refs.roomId, branchId, isArchived: false },
        select: { id: true, name: true, isActive: true },
      });
      if (!room) {
        throw new NotFoundException('Room not found in this branch');
      }
      if (!room.isActive) {
        throw new BadRequestException(
          `Room "${room.name}" is currently marked inactive and cannot be scheduled.`,
        );
      }
    }
  }

  async createSession(
    branchId: string,
    batchId: string,
    teacherId: string,
    roomId: string,
    dayOfWeek: DayOfWeek,
    startTime: string,
    endTime: string,
    sessionId?: string,
  ) {
    // 0. Verify referenced batch, session, teacher, and active room belong to the active branch
    await this.verifySessionReferences(branchId, { batchId, sessionId, teacherId, roomId });

    // 1. Validate against conflicts
    await this.conflictService.validateSession(
      branchId, teacherId, roomId, batchId, dayOfWeek, startTime, endTime
    );

    // 2. Create session
    return this.prisma.timetableSession.create({
      data: {
        branchId,
        batchId,
        teacherId,
        roomId,
        dayOfWeek,
        startTime,
        endTime
      },
      include: {
        batch: {
          include: {
            course: true,
            session: {
              select: { id: true, name: true, startDate: true, endDate: true, isCurrent: true },
            },
          },
        },
        teacher: true,
        room: true,
      },
    });
  }

  async updateSession(
    id: string,
    branchId: string,
    data: UpdateTimetableSessionDto
  ) {
    const existing = await this.prisma.timetableSession.findFirst({
      where: { id, branchId }
    });

    if (!existing) throw new NotFoundException('Session not found');

    const batchId = data.batchId || existing.batchId;

    // Verify any updated foreign keys belong to the active branch
    await this.verifySessionReferences(branchId, {
      batchId,
      sessionId: data.sessionId,
      teacherId: data.teacherId,
      roomId: data.roomId,
    });

    const teacherId = data.teacherId || existing.teacherId;
    const roomId = data.roomId || existing.roomId;
    const dayOfWeek = data.dayOfWeek || existing.dayOfWeek;
    const startTime = data.startTime || existing.startTime;
    const endTime = data.endTime || existing.endTime;

    // 1. Validate against conflicts (exclude self)
    await this.conflictService.validateSession(
      branchId, teacherId, roomId, batchId, dayOfWeek, startTime, endTime, id
    );

    // 2. Explicitly pick allowed fields and update session
    const updateData: Prisma.TimetableSessionUncheckedUpdateInput = {};
    if (data.batchId !== undefined) updateData.batchId = data.batchId;
    if (data.teacherId !== undefined) updateData.teacherId = data.teacherId;
    if (data.roomId !== undefined) updateData.roomId = data.roomId;
    if (data.dayOfWeek !== undefined) updateData.dayOfWeek = data.dayOfWeek;
    if (data.startTime !== undefined) updateData.startTime = data.startTime;
    if (data.endTime !== undefined) updateData.endTime = data.endTime;

    return this.prisma.timetableSession.update({
      where: { id },
      data: updateData,
      include: {
        batch: {
          include: {
            course: true,
            session: {
              select: { id: true, name: true, startDate: true, endDate: true, isCurrent: true },
            },
          },
        },
        teacher: true,
        room: true,
      },
    });
  }

  async deleteSession(id: string, branchId: string) {
    const existing = await this.prisma.timetableSession.findFirst({
      where: { id, branchId }
    });

    if (!existing) throw new NotFoundException('Session not found');

    return this.prisma.timetableSession.delete({
      where: { id }
    });
  }
}
