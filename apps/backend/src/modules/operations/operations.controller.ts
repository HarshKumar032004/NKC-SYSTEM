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
import {
  AddInventoryItemDto,
  AddStockDto,
  CreateAcademicSessionDto,
  CreateBatchDto,
  CreateRoomDto,
  IssueMaterialDto,
  UpdateAcademicSessionDto,
  UpdateBatchDto,
  UpdateCourseDto,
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
        courseId: true,
        sessionId: true,
        startDate: true,
        endDate: true,
        session: {
          select: { id: true, name: true, isCurrent: true, isActive: true },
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
      let [course, session] = await Promise.all([
        this.prisma.course.findFirst({ where: { branchId } }),
        this.prisma.academicSession.findFirst({
          where: { branchId },
          orderBy: [{ isCurrent: 'desc' }, { startDate: 'desc' }],
        }),
      ]);
      if (!course) {
        course = await this.prisma.course.create({ 
          data: { name: 'General', code: 'GEN-' + branchId.substring(0,4), branchId, semester: 1 } 
        });
      }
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
          courseId: course.id,
          sessionId: session.id,
          startDate: new Date(),
          endDate: new Date(new Date().setFullYear(new Date().getFullYear() + 1))
        }))
      });
    }
    return { success: true, added: missing.length };
  }

  @Post('batches')
  @UseGuards(JwtAuthGuard, PoliciesGuard)
  @CheckPolicies(
    (ability) =>
      ability.can(Action.Manage, 'Branch') || ability.can(Action.Create, 'Batch'),
  )
  async createBatch(@ActiveBranch() branchId: string, @Body() data: CreateBatchDto) {
    const startDate = new Date(data.startDate);
    const endDate = new Date(data.endDate);
    if (Number.isNaN(startDate.getTime()) || Number.isNaN(endDate.getTime()) || startDate >= endDate) {
      throw new BadRequestException('Batch endDate must be after startDate');
    }

    const [course, session] = await Promise.all([
      this.prisma.course.findFirst({
        where: { id: data.courseId, branchId },
        select: { id: true },
      }),
      this.prisma.academicSession.findFirst({
        where: { id: data.sessionId, branchId },
        select: { id: true },
      }),
    ]);

    if (!course) {
      throw new NotFoundException('Course not found in this branch');
    }
    if (!session) {
      throw new NotFoundException('Academic session not found in this branch');
    }

    return this.prisma.batch.create({
      data: {
        name: data.name,
        capacity: data.capacity,
        courseId: data.courseId,
        sessionId: data.sessionId,
        branchId,
        startDate,
        endDate,
      },
      include: {
        session: {
          select: { id: true, name: true, isCurrent: true, isActive: true },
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

    const startDate = data.startDate ? new Date(data.startDate) : existing.startDate;
    const endDate = data.endDate ? new Date(data.endDate) : existing.endDate;
    if (Number.isNaN(startDate.getTime()) || Number.isNaN(endDate.getTime()) || startDate >= endDate) {
      throw new BadRequestException('Batch endDate must be after startDate');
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

    if (data.sessionId) {
      const session = await this.prisma.academicSession.findFirst({
        where: { id: data.sessionId, branchId },
        select: { id: true },
      });
      if (!session) {
        throw new NotFoundException('Academic session not found in this branch');
      }
    }

    return this.prisma.batch.update({
      where: { id },
      data: {
        ...(data.name !== undefined ? { name: data.name } : {}),
        ...(data.capacity !== undefined ? { capacity: data.capacity } : {}),
        ...(data.courseId !== undefined ? { courseId: data.courseId } : {}),
        ...(data.sessionId !== undefined ? { sessionId: data.sessionId } : {}),
        ...(data.startDate !== undefined ? { startDate } : {}),
        ...(data.endDate !== undefined ? { endDate } : {}),
      },
      include: {
        session: {
          select: { id: true, name: true, isCurrent: true, isActive: true },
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

  @Get('rooms')
  @UseGuards(JwtAuthGuard, PoliciesGuard)
  @CheckPolicies(
    (ability) =>
      ability.can(Action.Read, 'Room') ||
      ability.can(Action.Read, 'TimetableSession') ||
      ability.can(Action.Read, 'Branch'),
  )
  async getRooms(@ActiveBranch() branchId: string, @CurrentUser() user: JwtPayload) {
    if (!user || user.role === 'STUDENT') {
      throw new ForbiddenException('You do not have permission to view rooms');
    }
    return this.prisma.room.findMany({
      where: { branchId, isArchived: false },
      orderBy: { name: 'asc' },
      take: 100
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
        branchId
      }
    });
  }

  @Put('rooms/:id')
  @UseGuards(JwtAuthGuard, PoliciesGuard)
  @CheckPolicies(
    (ability) =>
      ability.can(Action.Manage, 'Branch') || ability.can(Action.Update, 'Room'),
  )
  async updateRoom(@ActiveBranch() branchId: string, @Param('id') id: string, @Body() data: UpdateRoomDto) {
    const existing = await this.prisma.room.findFirst({ where: { id, branchId } });
    if (!existing) {
      throw new NotFoundException('Room not found');
    }
    return this.prisma.room.update({
      where: { id },
      data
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
  async getInventory(@ActiveBranch() branchId: string) {
    return this.inventoryService.getInventory(branchId);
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
    @Body() data: AddInventoryItemDto
  ) {
    return this.inventoryService.addInventoryItem(branchId, data);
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
}
