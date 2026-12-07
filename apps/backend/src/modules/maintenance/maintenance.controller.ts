import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post, Query, UseGuards } from '@nestjs/common';
import {
  ExpenseCategory,
  ExpensePaymentStatus,
  ExpenseStatus,
  MaintenanceWorkStatus,
  User,
} from '@prisma/client';
import { ActiveBranch } from '../../common/decorators/active-branch.decorator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import {
  CreateExpenseDto,
  MaintenanceService,
  RecordMaintenancePaymentDto,
  UpdateExpenseDto,
} from './maintenance.service';

@Controller('maintenance')
@UseGuards(JwtAuthGuard)
export class MaintenanceController {
  constructor(private readonly maintenanceService: MaintenanceService) {}

  @Get()
  async findAll(
    @ActiveBranch() activeBranchId: string,
    @CurrentUser() user: User,
    @Query('search') search?: string,
    @Query('status') status?: ExpenseStatus,
    @Query('paymentStatus') paymentStatus?: ExpensePaymentStatus,
    @Query('workStatus') workStatus?: MaintenanceWorkStatus,
    @Query('category') category?: ExpenseCategory,
    @Query('roomId') roomId?: string,
  ) {
    return this.maintenanceService.findAll(activeBranchId, search, status, user, roomId || undefined, {
      paymentStatus,
      workStatus,
      category,
    });
  }

  @Get('summary')
  async getSummary(@ActiveBranch() activeBranchId: string, @CurrentUser() user: User) {
    return this.maintenanceService.getSummary(activeBranchId, user);
  }

  @Post()
  async create(
    @Body() dto: CreateExpenseDto,
    @CurrentUser() user: User,
    @ActiveBranch() branchId: string,
  ) {
    dto.branchId = branchId;
    return this.maintenanceService.create(dto, user);
  }

  @Patch(':id')
  async update(
    @Param('id', ParseUUIDPipe) id: string,
    @ActiveBranch() activeBranchId: string,
    @Body() dto: UpdateExpenseDto,
    @CurrentUser() user: User,
  ) {
    return this.maintenanceService.update(id, activeBranchId, dto, user);
  }

  @Post(':id/mark-paid')
  async markPaid(
    @Param('id', ParseUUIDPipe) id: string,
    @ActiveBranch() activeBranchId: string,
    @Body() dto: RecordMaintenancePaymentDto,
    @CurrentUser() user: User,
  ) {
    return this.maintenanceService.recordPayment(id, activeBranchId, dto, user);
  }

  @Patch(':id/payment')
  async updatePayment(
    @Param('id', ParseUUIDPipe) id: string,
    @ActiveBranch() activeBranchId: string,
    @Body() dto: RecordMaintenancePaymentDto,
    @CurrentUser() user: User,
  ) {
    return this.maintenanceService.recordPayment(id, activeBranchId, dto, user);
  }

  @Patch(':id/resolve')
  async resolve(
    @Param('id', ParseUUIDPipe) id: string,
    @ActiveBranch() activeBranchId: string,
    @CurrentUser() user: User,
  ) {
    return this.maintenanceService.resolveExpense(id, activeBranchId, user);
  }
}
