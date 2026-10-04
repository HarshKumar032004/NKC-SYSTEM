import { Controller, Post, Get, Body, Query, Req, UseGuards } from '@nestjs/common';
import { AttendanceService, BulkAttendanceDto } from './attendance.service';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { PoliciesGuard } from '../../casl/policies.guard';
import { CheckPolicies } from '../../casl/check-policies.decorator';
import { Action } from '../../casl/action.enum';

@Controller('attendance')
@UseGuards(JwtAuthGuard, PoliciesGuard)
export class AttendanceController {
  constructor(private readonly attendanceService: AttendanceService) {}

  @Post('bulk')
  @CheckPolicies((ability) => ability.can(Action.Create, 'AttendanceRecord'))
  markBulkAttendance(@Body() payload: BulkAttendanceDto, @Req() req: any) {
    return this.attendanceService.markBulkAttendance(req.user.branchId, payload, req.user);
  }

  @Get('rollup')
  @CheckPolicies((ability) => ability.can(Action.Read, 'AttendanceRecord'))
  getBatchRollup(
    @Query('batchId') batchId: string,
    @Query('date') date: string,
    @Query('branchId') branchId: string,
    @Req() req: any
  ) {
    const activeBranchId = req.user.role === 'SUPER_ADMIN' && branchId ? branchId : req.user.branchId;
    return this.attendanceService.getBatchRollup(activeBranchId, batchId, date);
  }

  @Get('rollups-batch')
  @CheckPolicies((ability) => ability.can(Action.Read, 'AttendanceRecord'))
  getRollupsBatch(
    @Query('batchIds') batchIds: string,
    @Query('date') date: string,
    @Query('branchId') branchId: string,
    @Req() req: any
  ) {
    const ids = batchIds ? batchIds.split(',') : [];
    const activeBranchId = req.user.role === 'SUPER_ADMIN' && branchId ? branchId : req.user.branchId;
    return this.attendanceService.getRollupsBatch(activeBranchId, ids, date);
  }

  @Get('records')
  @CheckPolicies((ability) => ability.can(Action.Read, 'AttendanceRecord'))
  async getAttendanceRecords(
    @Query('batchId') batchId: string,
    @Query('date') date: string,
    @Query('branchId') branchId: string,
    @Req() req: any
  ) {
    const activeBranchId = req.user.role === 'SUPER_ADMIN' && branchId ? branchId : req.user.branchId;
    return this.attendanceService.getAttendanceRecords(activeBranchId, batchId, date);
  }

  @Get('schedule')
  async getTeacherSchedule(
    @Query('date') date: string,
    @Query('branchId') branchId: string,
    @Req() req: any
  ) {
    return this.attendanceService.getTeacherSchedule(req.user, date, branchId);
  }
}
