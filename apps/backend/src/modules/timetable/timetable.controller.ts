import { BadRequestException, Controller, Get, Post, Put, Delete, Body, Param, Query, UseGuards } from '@nestjs/common';
import { ActiveBranch } from '../../common/decorators/active-branch.decorator';
import { TimetableService } from './timetable.service';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { PoliciesGuard } from '../../casl/policies.guard';
import { CheckPolicies } from '../../casl/check-policies.decorator';
import { Action } from '../../casl/action.enum';
import { CreateTimetableSessionDto, UpdateTimetableSessionDto } from './dto/timetable.dto';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

@Controller('timetable')
@UseGuards(JwtAuthGuard, PoliciesGuard)
export class TimetableController {
  constructor(private readonly timetableService: TimetableService) {}

  @Get()
  @CheckPolicies((ability) => ability.can(Action.Read, 'TimetableSession'))
  getSessions(@ActiveBranch() branchId: string, @Query('sessionId') sessionId?: string) {
    const trimmed = sessionId?.trim();
    if (trimmed && !UUID_REGEX.test(trimmed)) {
      throw new BadRequestException('Invalid sessionId filter format; expected UUID');
    }
    return this.timetableService.getSessions(branchId, trimmed || undefined);
  }

  @Post()
  @CheckPolicies((ability) => ability.can(Action.Create, 'TimetableSession'))
  createSession(@Body() body: CreateTimetableSessionDto, @ActiveBranch() branchId: string) {
    return this.timetableService.createSession(
      branchId,
      body.batchId,
      body.teacherId,
      body.roomId,
      body.dayOfWeek,
      body.startTime,
      body.endTime,
      body.sessionId,
    );
  }

  @Put(':id')
  @CheckPolicies((ability) => ability.can(Action.Update, 'TimetableSession'))
  updateSession(@Param('id') id: string, @Body() body: UpdateTimetableSessionDto, @ActiveBranch() branchId: string) {
    return this.timetableService.updateSession(id, branchId, body);
  }

  @Delete(':id')
  @CheckPolicies((ability) => ability.can(Action.Delete, 'TimetableSession'))
  deleteSession(@Param('id') id: string, @ActiveBranch() branchId: string) {
    return this.timetableService.deleteSession(id, branchId);
  }
}
