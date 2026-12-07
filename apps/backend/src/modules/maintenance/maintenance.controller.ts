import { Controller, Get, Post, Patch, Body, Param, Query, UseGuards } from '@nestjs/common';
import { ActiveBranch } from '../../common/decorators/active-branch.decorator';
import { MaintenanceService, CreateExpenseDto } from './maintenance.service';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { User, ExpenseStatus } from '@prisma/client';

@Controller('maintenance')
@UseGuards(JwtAuthGuard)
export class MaintenanceController {
  constructor(private readonly maintenanceService: MaintenanceService) {}

  @Get()
  async findAll(
    @ActiveBranch() activeBranchId: string,
    @Query('search') search: string,
    @Query('status') status: ExpenseStatus,
    @Query('roomId') roomId: string,
    @CurrentUser() user: User
  ) {
    return this.maintenanceService.findAll(activeBranchId, search, status, user, roomId || undefined);
  }

  @Post()
  async create(@Body() dto: CreateExpenseDto, @CurrentUser() user: User, @ActiveBranch() branchId: string) {
    dto.branchId = branchId;
    return this.maintenanceService.create(dto, user);
  }

  @Patch(':id/resolve')
  async resolve(
    @Param('id') id: string,
    @ActiveBranch() activeBranchId: string,
    @CurrentUser() user: User
  ) {
    return this.maintenanceService.resolveExpense(id, activeBranchId, user);
  }
}
