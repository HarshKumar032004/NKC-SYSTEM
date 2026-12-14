import { Controller, Get, Post, Put, Patch, Body, Param, Query, Req, UseGuards, ParseUUIDPipe } from '@nestjs/common';
import { EmployeeCategory } from '@prisma/client';
import { ActiveBranch } from '../../common/decorators/active-branch.decorator';
import { HrService } from './hr.service';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { PoliciesGuard } from '../../casl/policies.guard';
import { CheckPolicies } from '../../casl/check-policies.decorator';
import { Action } from '../../casl/action.enum';
import { CreateTeacherDto, GeneratePayrollDto, UpdatePayrollDto, UpdateTeacherDto } from './dto/hr.dto';

@UseGuards(JwtAuthGuard, PoliciesGuard)
@Controller('hr')
export class HrController {
  constructor(private readonly hrService: HrService) {}

  @Get('overview')
  @CheckPolicies(
    (ability) =>
      ability.can(Action.Read, 'Employee') ||
      ability.can(Action.Read, 'TeacherProfile') ||
      ability.can(Action.Read, 'PayrollRecord') ||
      ability.can(Action.Read, 'User'),
  )
  async getOverview(
    @ActiveBranch() branchId: string,
    @Query('group') group?: 'TEACHING' | 'NON_TEACHING' | 'ALL',
    @Query('category') category?: EmployeeCategory,
  ) {
    return this.hrService.getOverview(branchId, { group, category });
  }

  @Get('payroll')
  @CheckPolicies(
    (ability) =>
      ability.can(Action.Read, 'PayrollRecord') ||
      ability.can(Action.Read, 'TeacherProfile') ||
      ability.can(Action.Read, 'Employee') ||
      ability.can(Action.Read, 'User'),
  )
  async getPayrollRecords(
    @ActiveBranch() branchId: string,
    @Query('month') month?: string,
    @Query('year') year?: string,
    @Query('group') group?: 'TEACHING' | 'NON_TEACHING' | 'ALL',
  ) {
    const parsedMonth = month ? Number.parseInt(month, 10) : undefined;
    const parsedYear = year ? Number.parseInt(year, 10) : undefined;
    return this.hrService.getPayrollRecords(branchId, {
      month: parsedMonth && !Number.isNaN(parsedMonth) ? parsedMonth : undefined,
      year: parsedYear && !Number.isNaN(parsedYear) ? parsedYear : undefined,
      group,
    });
  }

  @Get('teachers')
  @CheckPolicies(
    (ability) =>
      ability.can(Action.Read, 'TeacherProfile') ||
      ability.can(Action.Read, 'PayrollRecord') ||
      ability.can(Action.Read, 'User'),
  )
  async getTeachers(@ActiveBranch() branchId: string) {
    return this.hrService.getTeachers(branchId);
  }

  @Post('teachers')
  @CheckPolicies(
    (ability) =>
      ability.can(Action.Manage, 'TeacherProfile') ||
      ability.can(Action.Create, 'TeacherProfile') ||
      ability.can(Action.Manage, 'User'),
  )
  async createTeacher(
    @ActiveBranch() branchId: string,
    @Body() data: CreateTeacherDto,
    @Req() req: any,
  ) {
    return this.hrService.createTeacher(branchId, data, {
      userId: req?.user?.id || req?.user?.sub || null,
      name: req?.user?.name || req?.user?.email || null,
      role: req?.user?.role || null,
    });
  }

  @Get('teachers/:id')
  @CheckPolicies(
    (ability) =>
      ability.can(Action.Read, 'TeacherProfile') ||
      ability.can(Action.Read, 'PayrollRecord') ||
      ability.can(Action.Read, 'User'),
  )
  async getTeacherById(@ActiveBranch() branchId: string, @Param('id', ParseUUIDPipe) id: string) {
    return this.hrService.getTeacherById(branchId, id);
  }

  @Patch('teachers/:id')
  @CheckPolicies(
    (ability) =>
      ability.can(Action.Manage, 'TeacherProfile') ||
      ability.can(Action.Update, 'TeacherProfile') ||
      ability.can(Action.Manage, 'User'),
  )
  async updateTeacher(
    @ActiveBranch() branchId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() data: UpdateTeacherDto,
  ) {
    return this.hrService.updateTeacher(branchId, id, data);
  }

  @Get('teachers/:id/workload')
  @CheckPolicies(
    (ability) =>
      ability.can(Action.Read, 'TeacherProfile') ||
      ability.can(Action.Read, 'PayrollRecord') ||
      ability.can(Action.Read, 'User'),
  )
  async getTeacherWorkload(
    @ActiveBranch() branchId: string,
    @Param('id') id: string,
    @Query('month') month: string,
    @Query('year') year: string,
  ) {
    const totalMinutes = await this.hrService.getTeacherWorkload(
      id,
      branchId,
      parseInt(month),
      parseInt(year),
    );
    return { teacherId: id, totalMinutes, totalHours: (totalMinutes / 60).toFixed(2) };
  }

  @Post('payroll/generate')
  @CheckPolicies(
    (ability) =>
      ability.can(Action.Manage, 'PayrollRecord') ||
      ability.can(Action.Create, 'PayrollRecord') ||
      ability.can(Action.Manage, 'User'),
  )
  async generatePayroll(
    @ActiveBranch() branchId: string,
    @Body() data: GeneratePayrollDto,
  ) {
    return this.hrService.generatePayroll(branchId, data.month, data.year);
  }

  @Put('payroll/:id')
  @CheckPolicies(
    (ability) =>
      ability.can(Action.Manage, 'PayrollRecord') ||
      ability.can(Action.Update, 'PayrollRecord') ||
      ability.can(Action.Manage, 'User'),
  )
  async updatePayrollRecord(
    @ActiveBranch() branchId: string,
    @Param('id') id: string,
    @Body() data: UpdatePayrollDto,
    @Req() req: any,
  ) {
    return this.hrService.updatePayrollRecord(branchId, id, data, req.user?.id);
  }
}
