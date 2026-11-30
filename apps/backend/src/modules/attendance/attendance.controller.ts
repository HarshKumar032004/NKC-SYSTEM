import { Controller, Post, Get, Body, Query, Req, UseGuards } from '@nestjs/common';
import { ActiveBranch } from '../../common/decorators/active-branch.decorator';
import { AttendanceService, BulkAttendanceDto } from './attendance.service';
import { ReconcileAlertsDto } from './dto/reconcile-alerts.dto';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { PoliciesGuard } from '../../casl/policies.guard';
import { CheckPolicies } from '../../casl/check-policies.decorator';
import { Action } from '../../casl/action.enum';

@Controller('attendance')
@UseGuards(JwtAuthGuard, PoliciesGuard)
export class AttendanceController {
  constructor(private readonly attendanceService: AttendanceService) {}

  @Post('reconcile-alerts')
  @CheckPolicies((ability) => ability.can(Action.Update, 'AttendanceRecord'))
  reconcileAlerts(@Body() dto: ReconcileAlertsDto, @ActiveBranch() branchId: string) {
    return this.attendanceService.reconcileAbsentAlerts(branchId, dto.date);
  }

  @Post('bulk')
  @CheckPolicies((ability) => ability.can(Action.Create, 'AttendanceRecord'))
  markBulkAttendance(@Body() payload: BulkAttendanceDto, @Req() req: any, @ActiveBranch() branchId: string) {
    return this.attendanceService.markBulkAttendance(branchId, payload, req.user);
  }

  @Get('rollup')
  @CheckPolicies((ability) => ability.can(Action.Read, 'AttendanceRecord'))
  getBatchRollup(
    @Query('batchId') batchId: string,
    @Query('date') date: string,
    @ActiveBranch() activeBranchId: string
  ) {
    return this.attendanceService.getBatchRollup(activeBranchId, batchId, date);
  }

  @Get('rollups-batch')
  @CheckPolicies((ability) => ability.can(Action.Read, 'AttendanceRecord'))
  getRollupsBatch(
    @Query('batchIds') batchIds: string,
    @Query('date') date: string,
    @ActiveBranch() activeBranchId: string
  ) {
    const ids = batchIds ? batchIds.split(',') : [];
    return this.attendanceService.getRollupsBatch(activeBranchId, ids, date);
  }

  @Get('records')
  @CheckPolicies((ability) => ability.can(Action.Read, 'AttendanceRecord'))
  async getAttendanceRecords(
    @Query('batchId') batchId: string,
    @Query('date') date: string,
    @ActiveBranch() activeBranchId: string
  ) {
    return this.attendanceService.getAttendanceRecords(activeBranchId, batchId, date);
  }

  @Get('schedule')
  @CheckPolicies((ability) => ability.can(Action.Read, 'AttendanceRecord'))
  async getTeacherSchedule(
    @Query('date') date: string,
    @ActiveBranch() activeBranchId: string,
    @Req() req: any
  ) {
    return this.attendanceService.getTeacherSchedule(req.user, date, activeBranchId);
  }
}
