import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
  Query,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import type { FastifyReply } from 'fastify';
import { ActiveBranch } from '../../common/decorators/active-branch.decorator';
import { AllowGlobalBranchAccess } from '../../common/decorators/allow-global-branch-access.decorator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { JwtPayload } from '../../auth/interfaces/jwt-payload.interface';
import { InventoryService } from './inventory.service';
import { IdCardService } from './id-card.service';
import { AcademicSessionsService } from './academic-sessions.service';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { PoliciesGuard } from '../../casl/policies.guard';
import { CheckPolicies } from '../../casl/check-policies.decorator';
import { Action } from '../../casl/action.enum';
import { PrismaService } from '../../prisma/prisma.service';
import { InventoryCategory, InventoryIssueType, RoomType } from '@prisma/client';
import {
  AddInventoryItemDto,
  AddStockDto,
  BulkIdCardDto,
  CreateAcademicSessionDto,
  CreateAdmissionKitItemDto,
  CreateBatchDto,
  CreateRoomDto,
  IssueAdmissionKitDto,
  IssueInventoryDto,
  IssueMaterialDto,
  RestockInventoryItemDto,
  UpdateAcademicSessionDto,
  UpdateAdmissionKitItemDto,
  UpdateBatchDto,
  UpdateCourseDto,
  UpdateInventoryItemDto,
  UpdateRoomDto,
} from './dto/operations.dto';

@Controller('operations')
export class OperationsController {
  constructor(
    private readonly inventoryService: InventoryService,
    private readonly idCardService: IdCardService,
    private readonly academicSessionsService: AcademicSessionsService,
    private readonly prisma: PrismaService,
  ) {}

  // --- Academic Sessions Endpoints --- //

  @Get('sessions')
  @UseGuards(JwtAuthGuard, PoliciesGuard)
  @CheckPolicies(
    (ability) =>
      ability.can(Action.Read, 'AcademicSession') ||
      ability.can(Action.Read, 'Batch') ||
      ability.can(Action.Read, 'Student') ||
      ability.can(Action.Read, 'FeeInvoice'),
  )
  async getSessions(
    @ActiveBranch() branchId: string,
    @Query('activeOnly') activeOnly?: string,
  ) {
    return this.academicSessionsService.findAll(branchId, activeOnly === 'true');
  }

  @Post('sessions')
  @UseGuards(JwtAuthGuard, PoliciesGuard)
  @CheckPolicies(
    (ability) =>
      ability.can(Action.Manage, 'AcademicSession') ||
      ability.can(Action.Manage, 'Branch') ||
      ability.can(Action.Create, 'Batch'),
  )
  async createSession(
    @ActiveBranch() branchId: string,
    @Body() data: CreateAcademicSessionDto,
  ) {
    return this.academicSessionsService.create(branchId, data);
  }

  @Patch('sessions/:id')
  @UseGuards(JwtAuthGuard, PoliciesGuard)
  @CheckPolicies(
    (ability) =>
      ability.can(Action.Manage, 'AcademicSession') ||
      ability.can(Action.Manage, 'Branch') ||
      ability.can(Action.Update, 'Batch'),
  )
  async updateSession(
    @ActiveBranch() branchId: string,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() data: UpdateAcademicSessionDto,
  ) {
    return this.academicSessionsService.update(branchId, id, data);
  }

  @Delete('sessions/:id')
  @UseGuards(JwtAuthGuard, PoliciesGuard)
  @CheckPolicies(
    (ability) =>
      ability.can(Action.Manage, 'AcademicSession') ||
      ability.can(Action.Manage, 'Branch') ||
      ability.can(Action.Delete, 'Batch'),
  )
  async deleteSession(
    @ActiveBranch() branchId: string,
    @Param('id', new ParseUUIDPipe()) id: string,
  ) {
    return this.academicSessionsService.remove(branchId, id);
  }

  // --- Generic Lookups --- //

  @Get('branches')
  @UseGuards(JwtAuthGuard)
  @AllowGlobalBranchAccess()
  async getBranches(@CurrentUser() user: JwtPayload) {
    if (!user || user.role === 'STUDENT') {
      throw new ForbiddenException('You do not have permission to view branches');
    }
    return this.prisma.branch.findMany({
      where: user.role === 'SUPER_ADMIN' ? { isActive: true } : { id: user.branchId, isActive: true },
      select: { id: true, name: true, code: true },
      orderBy: { name: 'asc' },
      take: 100,
    });
  }

  @Get('courses')
  @UseGuards(JwtAuthGuard, PoliciesGuard)
  @AllowGlobalBranchAccess()
  @CheckPolicies((ability) => ability.can(Action.Read, 'Course'))
  async getCourses(@ActiveBranch({ requiredForSuperAdmin: false }) branchId?: string) {
    return this.prisma.course.findMany({
      where: branchId ? { branchId, isActive: true } : { isActive: true },
      orderBy: { name: 'asc' },
      take: 100
    });
  }

  @Post('courses/:id')
  @UseGuards(JwtAuthGuard, PoliciesGuard)
  @CheckPolicies(
    (ability) =>
      ability.can(Action.Manage, 'Branch') ||
      ability.can(Action.Update, 'Course') ||
      ability.can(Action.Manage, 'Course'),
  )
  async updateCourse(
    @ActiveBranch() branchId: string,
    @Param('id') id: string,
    @Body() data: UpdateCourseDto
  ) {
    const existing = await this.prisma.course.findFirst({ where: { id, branchId } });
    if (!existing) {
      throw new NotFoundException('Course not found');
    }
    return this.prisma.course.update({
      where: { id },
      data: { baseFee: data.baseFee }
    });
  }
  
  // --- Batches Endpoints --- //
  
  @Get('batches')
  @UseGuards(JwtAuthGuard, PoliciesGuard)
  @CheckPolicies((ability) => ability.can(Action.Read, 'Batch'))
  async getBatches(
    @ActiveBranch() branchId: string,
    @Query('sessionId') sessionId?: string,
  ) {
    const trimmedSessionId = sessionId?.trim();
    if (
      trimmedSessionId &&
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
        trimmedSessionId,
      )
    ) {
      throw new BadRequestException('Invalid sessionId format; expected UUID');
    }

    const allBatches = await this.prisma.batch.findMany({
      where: {
        branchId,
        ...(trimmedSessionId ? { sessionId: trimmedSessionId } : {}),
      },
      select: {
        id: true,
        name: true,
        capacity: true,
        branchId: true,
        sessionId: true,
        startDate: true,
        endDate: true,
        isActive: true,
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
        _count: {
          select: { enrollments: { where: { status: 'ACTIVE', deletedAt: null } } },
        },
      },
      take: 100,
    });

    // Sort according to standard order
    const order = ["7th", "8th", "9th", "10th", "11th", "12th", "NEET", "JEE"];
    return allBatches.sort((a, b) => {
      const aIdx = order.indexOf(a.name);
      const bIdx = order.indexOf(b.name);
      if (aIdx !== -1 && bIdx !== -1) return aIdx - bIdx;
      if (aIdx !== -1) return -1;
      if (bIdx !== -1) return 1;
      return a.name.localeCompare(b.name);
    });
  }

  @Post('batches/init')
  @UseGuards(JwtAuthGuard, PoliciesGuard)
  @CheckPolicies(
    (ability) =>
      ability.can(Action.Manage, 'Branch') || ability.can(Action.Create, 'Batch'),
  )
  async initBatches(@ActiveBranch() branchId: string) {
    const standardBatches = ["7th", "8th", "9th", "10th", "11th", "12th", "NEET", "JEE"];
    const existing = await this.prisma.batch.findMany({ where: { branchId, name: { in: standardBatches } } });
    const existingNames = existing.map(b => b.name);
    const missing = standardBatches.filter(b => !existingNames.includes(b));
    
    if (missing.length > 0) {
      let session = await this.prisma.academicSession.findFirst({
        where: { branchId },
        orderBy: [{ isCurrent: 'desc' }, { startDate: 'desc' }],
      });
      if (!session) {
        session = await this.prisma.academicSession.create({
          data: {
            branchId,
            name: '2026-27',
            startDate: new Date('2026-04-01T00:00:00.000Z'),
            endDate: new Date('2027-03-31T00:00:00.000Z'),
            isCurrent: true,
            isActive: true,
          },
        });
      }
      await this.prisma.batch.createMany({
        data: missing.map(name => ({
          name,
          branchId,
          sessionId: session.id,
          startDate: session.startDate,
          endDate: session.endDate,
        }))
      });
    }
    return { success: true, added: missing.length };
  }

  private toUtcDateOnlyMs(date: Date): number {
    return Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate());
  }

  private assertBatchDatesWithinSession(
    startDate: Date,
    endDate: Date,
    session: { name: string; startDate: Date; endDate: Date },
  ) {
    if (Number.isNaN(startDate.getTime()) || Number.isNaN(endDate.getTime())) {
      throw new BadRequestException('Invalid batch start or end date');
    }
    if (this.toUtcDateOnlyMs(startDate) >= this.toUtcDateOnlyMs(endDate)) {
      throw new BadRequestException('Batch end date must be strictly after start date');
    }
    const batchStartMs = this.toUtcDateOnlyMs(startDate);
    const batchEndMs = this.toUtcDateOnlyMs(endDate);
    const sessionStartMs = this.toUtcDateOnlyMs(session.startDate);
    const sessionEndMs = this.toUtcDateOnlyMs(session.endDate);
    const fmt = (d: Date) => d.toISOString().split('T')[0];

    if (batchStartMs < sessionStartMs || batchEndMs > sessionEndMs) {
      throw new BadRequestException(
        `Batch dates must fall within Academic Session "${session.name}" (${fmt(session.startDate)} to ${fmt(session.endDate)}).`,
      );
    }
  }

  @Get('batches/:id')
  @UseGuards(JwtAuthGuard, PoliciesGuard)
  @CheckPolicies(
    (ability) =>
      ability.can(Action.Read, 'Batch') ||
      ability.can(Action.Read, 'Branch') ||
      ability.can(Action.Read, 'Student'),
  )
  async getBatch(@ActiveBranch() branchId: string, @Param('id', new ParseUUIDPipe()) id: string) {
    const batch = await this.prisma.batch.findFirst({
      where: { id, branchId },
      include: {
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
        _count: {
          select: { enrollments: { where: { status: 'ACTIVE', deletedAt: null } } },
        },
      },
    });
    if (!batch) {
      throw new NotFoundException('Batch not found in this branch');
    }
    return batch;
  }

  @Post('batches')
  @UseGuards(JwtAuthGuard, PoliciesGuard)
  @CheckPolicies(
    (ability) =>
      ability.can(Action.Manage, 'Branch') || ability.can(Action.Create, 'Batch'),
  )
  async createBatch(@ActiveBranch() branchId: string, @Body() data: CreateBatchDto) {
    const [course, session] = await Promise.all([
      data.courseId
        ? this.prisma.course.findFirst({
            where: { id: data.courseId, branchId },
            select: { id: true },
          })
        : Promise.resolve(null),
      this.prisma.academicSession.findFirst({
        where: { id: data.sessionId, branchId },
        select: { id: true, name: true, startDate: true, endDate: true },
      }),
    ]);

    if (data.courseId && !course) {
      throw new NotFoundException('Course not found in this branch');
    }
    if (!session) {
      throw new NotFoundException('Academic session not found in this branch');
    }

    const startDate = data.startDate ? new Date(data.startDate) : new Date(session.startDate);
    const endDate = data.endDate ? new Date(data.endDate) : new Date(session.endDate);
    this.assertBatchDatesWithinSession(startDate, endDate, session);

    return this.prisma.batch.create({
      data: {
        name: data.name,
        capacity: data.capacity,
        ...(data.courseId ? { courseId: data.courseId } : {}),
        sessionId: data.sessionId,
        branchId,
        startDate,
        endDate,
      },
      include: {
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
    });
  }

  @Put('batches/:id')
  @UseGuards(JwtAuthGuard, PoliciesGuard)
  @CheckPolicies(
    (ability) =>
      ability.can(Action.Manage, 'Branch') || ability.can(Action.Update, 'Batch'),
  )
  async updateBatch(@ActiveBranch() branchId: string, @Param('id', new ParseUUIDPipe()) id: string, @Body() data: UpdateBatchDto) {
    const existing = await this.prisma.batch.findFirst({ where: { id, branchId } });
    if (!existing) {
      throw new NotFoundException('Batch not found');
    }

    const targetSessionId = data.sessionId ?? existing.sessionId;
    const [course, session] = await Promise.all([
      data.courseId
        ? this.prisma.course.findFirst({
            where: { id: data.courseId, branchId },
            select: { id: true },
          })
        : Promise.resolve({ id: existing.courseId }),
      targetSessionId
        ? this.prisma.academicSession.findFirst({
            where: { id: targetSessionId, branchId },
            select: { id: true, name: true, startDate: true, endDate: true },
          })
        : Promise.resolve(null),
    ]);

    if (data.courseId && !course) {
      throw new NotFoundException('Course not found in this branch');
    }
    if (targetSessionId && !session) {
      throw new NotFoundException('Academic session not found in this branch');
    }

    const switchedSessionWithoutDates =
      Boolean(data.sessionId && data.sessionId !== existing.sessionId) &&
      data.startDate === undefined &&
      data.endDate === undefined &&
      Boolean(session);

    const startDate = data.startDate
      ? new Date(data.startDate)
      : switchedSessionWithoutDates && session
        ? new Date(session.startDate)
        : existing.startDate;
    const endDate = data.endDate
      ? new Date(data.endDate)
      : switchedSessionWithoutDates && session
        ? new Date(session.endDate)
        : existing.endDate;

    if (session) {
      this.assertBatchDatesWithinSession(startDate, endDate, session);
    } else if (
      Number.isNaN(startDate.getTime()) ||
      Number.isNaN(endDate.getTime()) ||
      this.toUtcDateOnlyMs(startDate) >= this.toUtcDateOnlyMs(endDate)
    ) {
      throw new BadRequestException('Batch endDate must be after startDate');
    }

    return this.prisma.batch.update({
      where: { id },
      data: {
        ...(data.name !== undefined ? { name: data.name } : {}),
        ...(data.capacity !== undefined ? { capacity: data.capacity } : {}),
        ...(data.courseId !== undefined ? { courseId: data.courseId } : {}),
        ...(data.sessionId !== undefined ? { sessionId: data.sessionId } : {}),
        ...(data.startDate !== undefined || switchedSessionWithoutDates ? { startDate } : {}),
        ...(data.endDate !== undefined || switchedSessionWithoutDates ? { endDate } : {}),
      },
      include: {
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
    });
  }

  @Delete('batches/:id')
  @UseGuards(JwtAuthGuard, PoliciesGuard)
  @CheckPolicies(
    (ability) =>
      ability.can(Action.Manage, 'Branch') || ability.can(Action.Delete, 'Batch'),
  )
  async deleteBatch(@ActiveBranch() branchId: string, @Param('id') id: string) {
    const existing = await this.prisma.batch.findFirst({ where: { id, branchId } });
    if (!existing) {
      throw new NotFoundException('Batch not found');
    }
    return this.prisma.batch.delete({ where: { id } });
  }

  // --- Rooms Endpoints --- //

  private normalizeFacilities(facilities?: string[]): string[] {
    if (!Array.isArray(facilities)) return [];
    const seen = new Set<string>();
    for (const raw of facilities) {
      const cleaned = typeof raw === 'string' ? raw.trim() : '';
      if (cleaned) seen.add(cleaned);
    }
    return Array.from(seen);
  }

  @Get('rooms')
  @UseGuards(JwtAuthGuard, PoliciesGuard)
  @CheckPolicies(
    (ability) =>
      ability.can(Action.Read, 'Room') ||
      ability.can(Action.Read, 'TimetableSession') ||
      ability.can(Action.Read, 'Exam') ||
      ability.can(Action.Read, 'Expense') ||
      ability.can(Action.Read, 'Branch'),
  )
  async getRooms(
    @ActiveBranch() branchId: string,
    @CurrentUser() user: JwtPayload,
    @Query('roomType') roomType?: string,
    @Query('activeOnly') activeOnly?: string,
  ) {
    if (!user || user.role === 'STUDENT') {
      throw new ForbiddenException('You do not have permission to view rooms');
    }

    let parsedRoomType: RoomType | undefined;
    if (roomType && roomType.trim() !== '') {
      const upper = roomType.trim().toUpperCase() as RoomType;
      if (!Object.values(RoomType).includes(upper)) {
        throw new BadRequestException(`Invalid roomType filter "${roomType}".`);
      }
      parsedRoomType = upper;
    }

    return this.prisma.room.findMany({
      where: {
        branchId,
        isArchived: false,
        ...(parsedRoomType ? { roomType: parsedRoomType } : {}),
        ...(activeOnly === 'true' ? { isActive: true } : {}),
      },
      include: {
        _count: {
          select: {
            timetableSessions: true,
            exams: true,
            maintenanceExpenses: true,
          },
        },
      },
      orderBy: [{ roomType: 'asc' }, { name: 'asc' }],
      take: 150,
    });
  }

  @Post('rooms')
  @UseGuards(JwtAuthGuard, PoliciesGuard)
  @CheckPolicies(
    (ability) =>
      ability.can(Action.Manage, 'Branch') || ability.can(Action.Create, 'Room'),
  )
  async createRoom(@ActiveBranch() branchId: string, @Body() data: CreateRoomDto) {
    return this.prisma.room.create({
      data: {
        name: data.name,
        capacity: data.capacity,
        roomType: data.roomType ?? RoomType.CLASSROOM,
        floor: data.floor?.trim() || null,
        building: data.building?.trim() || null,
        facilities: this.normalizeFacilities(data.facilities),
        description: data.description?.trim() || null,
        isActive: data.isActive ?? true,
        branchId,
      },
    });
  }

  @Put('rooms/:id')
  @UseGuards(JwtAuthGuard, PoliciesGuard)
  @CheckPolicies(
    (ability) =>
      ability.can(Action.Manage, 'Branch') || ability.can(Action.Update, 'Room'),
  )
  async updateRoom(@ActiveBranch() branchId: string, @Param('id', new ParseUUIDPipe()) id: string, @Body() data: UpdateRoomDto) {
    const existing = await this.prisma.room.findFirst({ where: { id, branchId, isArchived: false } });
    if (!existing) {
      throw new NotFoundException('Room not found');
    }
    return this.prisma.room.update({
      where: { id },
      data: {
        ...(data.name !== undefined ? { name: data.name } : {}),
        ...(data.capacity !== undefined ? { capacity: data.capacity } : {}),
        ...(data.roomType !== undefined ? { roomType: data.roomType } : {}),
        ...(data.floor !== undefined ? { floor: data.floor.trim() || null } : {}),
        ...(data.building !== undefined ? { building: data.building.trim() || null } : {}),
        ...(data.facilities !== undefined
          ? { facilities: this.normalizeFacilities(data.facilities) }
          : {}),
        ...(data.description !== undefined ? { description: data.description.trim() || null } : {}),
        ...(data.isActive !== undefined ? { isActive: data.isActive } : {}),
      },
    });
  }

  @Delete('rooms/:id')
  @UseGuards(JwtAuthGuard, PoliciesGuard)
  @CheckPolicies(
    (ability) =>
      ability.can(Action.Manage, 'Branch') || ability.can(Action.Delete, 'Room'),
  )
  async deleteRoom(@ActiveBranch() branchId: string, @Param('id') id: string) {
    const existing = await this.prisma.room.findFirst({ where: { id, branchId } });
    if (!existing) {
      throw new NotFoundException('Room not found');
    }
    return this.prisma.room.update({
      where: { id },
      data: { isArchived: true }
    });
  }

  // --- Inventory Endpoints ---

  @Get('inventory')
  @UseGuards(JwtAuthGuard, PoliciesGuard)
  @CheckPolicies(
    (ability) =>
      ability.can(Action.Read, 'InventoryItem') || ability.can(Action.Read, 'Branch'),
  )
  async getInventory(
    @ActiveBranch() branchId: string,
    @Query('category') category?: string,
    @Query('issuableOnly') issuableOnly?: string,
    @Query('lowStockOnly') lowStockOnly?: string,
    @Query('search') search?: string,
  ) {
    let parsedCategory: InventoryCategory | undefined;
    if (category && category.trim()) {
      const normalized = category.trim().toUpperCase();
      if (!(normalized in InventoryCategory)) {
        throw new BadRequestException(`Invalid inventory category filter: ${category}`);
      }
      parsedCategory = normalized as InventoryCategory;
    }

    return this.inventoryService.getInventory(branchId, {
      category: parsedCategory,
      issuableOnly: issuableOnly === 'true',
      lowStockOnly: lowStockOnly === 'true',
      search: search?.trim() || undefined,
    });
  }

  @Get('inventory/issuances')
  @UseGuards(JwtAuthGuard, PoliciesGuard)
  @CheckPolicies(
    (ability) =>
      ability.can(Action.Read, 'InventoryItem') || ability.can(Action.Read, 'Branch'),
  )
  async getInventoryIssuances(
    @ActiveBranch() branchId: string,
    @Query('issueType') issueType?: string,
    @Query('studentId') studentId?: string,
    @Query('itemId') itemId?: string,
  ) {
    let parsedIssueType: InventoryIssueType | undefined;
    if (issueType && issueType.trim()) {
      const normalized = issueType.trim().toUpperCase();
      if (!(normalized in InventoryIssueType)) {
        throw new BadRequestException(`Invalid issueType filter: ${issueType}`);
      }
      parsedIssueType = normalized as InventoryIssueType;
    }

    return this.inventoryService.getIssuances(branchId, {
      issueType: parsedIssueType,
      studentId: studentId?.trim() || undefined,
      itemId: itemId?.trim() || undefined,
    });
  }

  @Get('inventory/kpis')
  @UseGuards(JwtAuthGuard, PoliciesGuard)
  @CheckPolicies(
    (ability) =>
      ability.can(Action.Read, 'InventoryItem') || ability.can(Action.Read, 'Branch'),
  )
  async getInventoryKpis(@ActiveBranch() branchId: string) {
    return this.inventoryService.getInventoryKpis(branchId);
  }

  @Get('inventory/purchases')
  @UseGuards(JwtAuthGuard, PoliciesGuard)
  @CheckPolicies(
    (ability) =>
      ability.can(Action.Read, 'InventoryItem') || ability.can(Action.Read, 'Branch'),
  )
  async getInventoryPurchases(
    @ActiveBranch() branchId: string,
    @Query('itemId') itemId?: string,
  ) {
    return this.inventoryService.getPurchaseHistory(branchId, itemId?.trim() || undefined);
  }

  @Get('inventory/admission-kits')
  @UseGuards(JwtAuthGuard, PoliciesGuard)
  @CheckPolicies(
    (ability) =>
      ability.can(Action.Read, 'InventoryItem') ||
      ability.can(Action.Read, 'Student') ||
      ability.can(Action.Read, 'Branch'),
  )
  async getAdmissionKitTree(@ActiveBranch() branchId: string) {
    return this.inventoryService.getAdmissionKitTree(branchId);
  }

  @Post('inventory/admission-kits/bootstrap')
  @UseGuards(JwtAuthGuard, PoliciesGuard)
  @CheckPolicies(
    (ability) =>
      ability.can(Action.Create, 'InventoryItem') ||
      ability.can(Action.Manage, 'InventoryItem') ||
      ability.can(Action.Manage, 'Branch'),
  )
  async bootstrapDefaultAdmissionKit(@ActiveBranch() branchId: string, @Req() req: any) {
    return this.inventoryService.bootstrapDefaultAdmissionKit(branchId, req.user?.id ?? null);
  }

  @Post('inventory/admission-kits')
  @UseGuards(JwtAuthGuard, PoliciesGuard)
  @CheckPolicies(
    (ability) =>
      ability.can(Action.Create, 'InventoryItem') ||
      ability.can(Action.Manage, 'InventoryItem') ||
      ability.can(Action.Manage, 'Branch'),
  )
  async createAdmissionKitItem(
    @ActiveBranch() branchId: string,
    @Body() data: CreateAdmissionKitItemDto,
    @Req() req: any,
  ) {
    return this.inventoryService.createAdmissionKitItem(branchId, data, req.user?.id ?? null);
  }

  @Patch('inventory/admission-kits/:id')
  @UseGuards(JwtAuthGuard, PoliciesGuard)
  @CheckPolicies(
    (ability) =>
      ability.can(Action.Update, 'InventoryItem') ||
      ability.can(Action.Manage, 'InventoryItem') ||
      ability.can(Action.Manage, 'Branch'),
  )
  async updateAdmissionKitItem(
    @ActiveBranch() branchId: string,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() data: UpdateAdmissionKitItemDto,
  ) {
    return this.inventoryService.updateAdmissionKitItem(branchId, id, data);
  }

  @Post('inventory/issue-kit')
  @UseGuards(JwtAuthGuard, PoliciesGuard)
  @CheckPolicies(
    (ability) =>
      ability.can(Action.Create, 'MaterialIssue') ||
      ability.can(Action.Update, 'InventoryItem') ||
      ability.can(Action.Manage, 'InventoryItem') ||
      ability.can(Action.Manage, 'Branch'),
  )
  async issueAdmissionKit(
    @ActiveBranch() branchId: string,
    @Req() req: any,
    @Body() data: IssueAdmissionKitDto,
  ) {
    return this.inventoryService.issueAdmissionKit(branchId, req.user.id, data, {
      actorName: req.user?.name || req.user?.email || null,
      actorRole: req.user?.role || null,
      ip: req.ip,
      userAgent: req.headers?.['user-agent'],
    });
  }

  @Post('inventory')
  @UseGuards(JwtAuthGuard, PoliciesGuard)
  @CheckPolicies(
    (ability) =>
      ability.can(Action.Create, 'InventoryItem') ||
      ability.can(Action.Manage, 'InventoryItem') ||
      ability.can(Action.Manage, 'Branch'),
  )
  async addInventoryItem(
    @ActiveBranch() branchId: string,
    @Body() data: AddInventoryItemDto,
    @Req() req: any,
  ) {
    return this.inventoryService.addInventoryItem(branchId, data, req.user?.id ?? null);
  }

  @Patch('inventory/:id')
  @UseGuards(JwtAuthGuard, PoliciesGuard)
  @CheckPolicies(
    (ability) =>
      ability.can(Action.Update, 'InventoryItem') ||
      ability.can(Action.Manage, 'InventoryItem') ||
      ability.can(Action.Manage, 'Branch'),
  )
  async updateInventoryItem(
    @ActiveBranch() branchId: string,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() data: UpdateInventoryItemDto,
  ) {
    return this.inventoryService.updateInventoryItem(id, branchId, data);
  }

  @Post('inventory/:id/issue')
  @UseGuards(JwtAuthGuard, PoliciesGuard)
  @CheckPolicies(
    (ability) =>
      ability.can(Action.Create, 'MaterialIssue') ||
      ability.can(Action.Update, 'InventoryItem') ||
      ability.can(Action.Manage, 'InventoryItem') ||
      ability.can(Action.Manage, 'Branch'),
  )
  async issueInventoryById(
    @ActiveBranch() branchId: string,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Req() req: any,
    @Body() data: IssueInventoryDto,
  ) {
    return this.inventoryService.issueInventory(branchId, req.user.id, id, data, {
      actorName: req.user?.name || req.user?.email || null,
      actorRole: req.user?.role || null,
      ip: req.ip,
      userAgent: req.headers?.['user-agent'],
    });
  }

  @Post('inventory/:id/restock')
  @UseGuards(JwtAuthGuard, PoliciesGuard)
  @CheckPolicies(
    (ability) =>
      ability.can(Action.Create, 'StockTransaction') ||
      ability.can(Action.Update, 'InventoryItem') ||
      ability.can(Action.Manage, 'InventoryItem') ||
      ability.can(Action.Manage, 'Branch'),
  )
  async restockInventoryById(
    @ActiveBranch() branchId: string,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Req() req: any,
    @Body() data: RestockInventoryItemDto,
  ) {
    return this.inventoryService.restockItem(branchId, req.user.id, id, data, undefined, {
      name: req.user?.name || req.user?.email || null,
      role: req.user?.role || null,
    });
  }

  @Post('inventory/stock')
  @UseGuards(JwtAuthGuard, PoliciesGuard)
  @CheckPolicies(
    (ability) =>
      ability.can(Action.Create, 'StockTransaction') ||
      ability.can(Action.Update, 'InventoryItem') ||
      ability.can(Action.Manage, 'InventoryItem') ||
      ability.can(Action.Manage, 'Branch'),
  )
  async addStock(
    @ActiveBranch() branchId: string,
    @Body() data: AddStockDto
  ) {
    return this.inventoryService.addStock(branchId, data.itemId, data.quantity, data.remarks);
  }

  @Post('inventory/issue')
  @UseGuards(JwtAuthGuard, PoliciesGuard)
  @CheckPolicies(
    (ability) =>
      ability.can(Action.Create, 'MaterialIssue') ||
      ability.can(Action.Update, 'InventoryItem') ||
      ability.can(Action.Manage, 'InventoryItem') ||
      ability.can(Action.Manage, 'Branch'),
  )
  async issueMaterial(
    @ActiveBranch() branchId: string,
    @Req() req: any,
    @Body() data: IssueMaterialDto
  ) {
    return this.inventoryService.issueMaterial(branchId, req.user.id, data);
  }

  // --- ID Card Endpoints ---

  @Get('id-cards/eligible')
  @UseGuards(JwtAuthGuard, PoliciesGuard)
  @CheckPolicies(
    (ability) =>
      ability.can(Action.Read, 'Student') || ability.can(Action.Read, 'User'),
  )
  async getEligibleIdCardStudents(
    @ActiveBranch() branchId: string,
    @Query('sessionId', new ParseUUIDPipe({ optional: true })) sessionId?: string,
    @Query('courseId', new ParseUUIDPipe({ optional: true })) courseId?: string,
    @Query('batchId', new ParseUUIDPipe({ optional: true })) batchId?: string,
  ) {
    return this.idCardService.getEligibleStudents(branchId, {
      sessionId,
      courseId,
      batchId,
    });
  }

  @Get('id-cards/student/:studentId')
  @UseGuards(JwtAuthGuard, PoliciesGuard)
  @CheckPolicies(
    (ability) =>
      ability.can(Action.Read, 'Student') || ability.can(Action.Read, 'User'),
  )
  async generateSingleIdCard(
    @ActiveBranch() branchId: string,
    @Res() res: FastifyReply,
    @Param('studentId') studentId: string
  ) {
    const pdfBuffer = await this.idCardService.generateIdCard(branchId, studentId);
    
    res.header('Content-Type', 'application/pdf');
    res.header('Content-Disposition', `attachment; filename="id_card_${studentId}.pdf"`);
    res.header('Content-Length', pdfBuffer.length.toString());

    res.send(pdfBuffer);
  }

  @Get('id-cards/batch/:batchId')
  @UseGuards(JwtAuthGuard, PoliciesGuard)
  @CheckPolicies(
    (ability) =>
      ability.can(Action.Read, 'Student') || ability.can(Action.Read, 'User'),
  )
  async generateBulkIdCards(
    @ActiveBranch() branchId: string,
    @Res() res: FastifyReply,
    @Param('batchId') batchId: string
  ) {
    const pdfBuffer = await this.idCardService.bulkGenerateIdCards(branchId, batchId);
    
    res.header('Content-Type', 'application/pdf');
    res.header('Content-Disposition', `attachment; filename="batch_${batchId}_id_cards.pdf"`);
    res.header('Content-Length', pdfBuffer.length.toString());

    res.send(pdfBuffer);
  }

  @Post('id-cards/bulk')
  @UseGuards(JwtAuthGuard, PoliciesGuard)
  @CheckPolicies(
    (ability) =>
      ability.can(Action.Read, 'Student') || ability.can(Action.Read, 'User'),
  )
  async generateFilteredBulkIdCards(
    @ActiveBranch() branchId: string,
    @Res() res: FastifyReply,
    @Body() body: BulkIdCardDto,
  ) {
    const pdfBuffer = await this.idCardService.bulkGenerateIdCards(branchId, {
      sessionId: body.sessionId,
      courseId: body.courseId,
      batchId: body.batchId,
      studentIds: body.studentIds,
    });

    res.header('Content-Type', 'application/pdf');
    res.header('Content-Disposition', 'attachment; filename="bulk_student_id_cards.pdf"');
    res.header('Content-Length', pdfBuffer.length.toString());

    res.send(pdfBuffer);
  }
}
