import { Injectable, NotFoundException } from '@nestjs/common';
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

  async getSessions(branchId: string) {
    return this.prisma.timetableSession.findMany({
      where: { branchId },
      include: {
        batch: { include: { course: true } },
        teacher: true,
        room: true
      },
      orderBy: [
        { dayOfWeek: 'asc' },
        { startTime: 'asc' }
      ]
    });
  }

  private async verifySessionReferences(
    branchId: string,
    refs: { batchId?: string; teacherId?: string; roomId?: string }
  ): Promise<void> {
    if (refs.batchId) {
      const batch = await this.prisma.batch.findFirst({
        where: { id: refs.batchId, branchId },
        select: { id: true },
      });
      if (!batch) {
        throw new NotFoundException('Batch not found in this branch');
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
        where: { id: refs.roomId, branchId },
        select: { id: true },
      });
      if (!room) {
        throw new NotFoundException('Room not found in this branch');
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
    endTime: string
  ) {
    // 0. Verify referenced batch, teacher, and room belong to the active branch
    await this.verifySessionReferences(branchId, { batchId, teacherId, roomId });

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
      }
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

    // Verify any updated foreign keys belong to the active branch
    await this.verifySessionReferences(branchId, {
      batchId: data.batchId,
      teacherId: data.teacherId,
      roomId: data.roomId,
    });

    const teacherId = data.teacherId || existing.teacherId;
    const roomId = data.roomId || existing.roomId;
    const batchId = data.batchId || existing.batchId;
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
      data: updateData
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
