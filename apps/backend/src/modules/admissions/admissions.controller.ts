import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { ActiveBranch } from '../../common/decorators/active-branch.decorator';
import { AdmissionsService } from './admissions.service';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { PoliciesGuard } from '../../casl/policies.guard';
import { CheckPolicies } from '../../casl/check-policies.decorator';
import { Action } from '../../casl/action.enum';
import { LeadStatus } from '@prisma/client';
import {
  ConvertLeadDto,
  CreateLeadDto,
  LogFollowUpDto,
  UpdateLeadDto,
  UpdateLeadStatusDto,
} from './dto/admissions.dto';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

@Controller('admissions/leads')
@UseGuards(JwtAuthGuard, PoliciesGuard)
export class AdmissionsController {
  constructor(private readonly admissionsService: AdmissionsService) {}

  @Post()
  @CheckPolicies((ability) => ability.can(Action.Create, 'Lead'))
  createLead(@Body() body: CreateLeadDto, @ActiveBranch() branchId: string) {
    return this.admissionsService.createLead(branchId, body);
  }

  @Get()
  @CheckPolicies((ability) => ability.can(Action.Read, 'Lead'))
  getLeads(
    @Query('search') search: string | undefined,
    @Query('status') status: LeadStatus | undefined,
    @Query('sessionId') sessionId: string | undefined,
    @Query('batchId') batchId: string | undefined,
    @Query('courseId') courseId: string | undefined,
    @ActiveBranch() branchId: string,
  ) {
    const trimmedSessionId = sessionId?.trim();
    const trimmedBatchId = batchId?.trim();
    const trimmedCourseId = courseId?.trim();
    if (trimmedSessionId && !UUID_REGEX.test(trimmedSessionId)) {
      throw new BadRequestException('Invalid sessionId filter format; expected UUID');
    }
    if (trimmedBatchId && !UUID_REGEX.test(trimmedBatchId)) {
      throw new BadRequestException('Invalid batchId filter format; expected UUID');
    }
    if (trimmedCourseId && !UUID_REGEX.test(trimmedCourseId)) {
      throw new BadRequestException('Invalid courseId filter format; expected UUID');
    }

    return this.admissionsService.getLeads(branchId, {
      search: search?.trim() || undefined,
      status,
      sessionId: trimmedSessionId || undefined,
      batchId: trimmedBatchId || undefined,
      courseId: trimmedCourseId || undefined,
    });
  }

  @Patch(':id')
  @CheckPolicies((ability) => ability.can(Action.Update, 'Lead'))
  updateLead(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() body: UpdateLeadDto,
    @ActiveBranch() branchId: string,
  ) {
    return this.admissionsService.updateLead(id, branchId, body);
  }

  @Patch(':id/status')
  @CheckPolicies((ability) => ability.can(Action.Update, 'Lead'))
  updateStatus(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() body: UpdateLeadStatusDto,
    @Req() req: any,
    @ActiveBranch() branchId: string,
  ) {
    return this.admissionsService.updateLeadStatus(id, body.status, req.user, branchId);
  }

  @Post(':id/follow-up')
  @CheckPolicies((ability) => ability.can(Action.Update, 'Lead'))
  logFollowUp(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() body: LogFollowUpDto,
    @Req() req: any,
    @ActiveBranch() branchId: string,
  ) {
    return this.admissionsService.logFollowUp(id, body, req.user, branchId);
  }

  @Post(':id/convert')
  @CheckPolicies((ability) => ability.can(Action.Update, 'Lead'))
  convertLead(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() body: ConvertLeadDto,
    @Req() req: any,
    @ActiveBranch() branchId: string,
  ) {
    const auditContext = { ip: req.ip, userAgent: req.headers['user-agent'] };
    return this.admissionsService.convertLeadToStudent(id, body, req.user, auditContext, branchId);
  }

  @Delete()
  blockLeadCollectionDelete() {
    return this.admissionsService.blockLeadDeletion();
  }

  @Delete(':id')
  blockLeadDelete() {
    return this.admissionsService.blockLeadDeletion();
  }
}
