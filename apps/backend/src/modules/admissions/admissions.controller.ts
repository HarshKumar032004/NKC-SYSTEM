import { Controller, Get, Post, Body, Patch, Param, UseGuards, Req, UsePipes, ValidationPipe, Query } from '@nestjs/common';
import { ActiveBranch } from '../../common/decorators/active-branch.decorator';
import { AdmissionsService } from './admissions.service';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { PoliciesGuard } from '../../casl/policies.guard';
import { CheckPolicies } from '../../casl/check-policies.decorator';
import { Action } from '../../casl/action.enum';
import { LeadStatus } from '@prisma/client';
import { CreateLeadDto, UpdateLeadStatusDto, LogFollowUpDto, ConvertLeadDto } from './dto/admissions.dto';

@Controller('admissions/leads')
@UseGuards(JwtAuthGuard, PoliciesGuard)
@UsePipes(new ValidationPipe({ transform: true, whitelist: true }))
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
    @Query('search') search: string,
    @Query('status') status: LeadStatus,
    @ActiveBranch() branchId: string
  ) {
    return this.admissionsService.getLeads(branchId, { search, status });
  }

  @Patch(':id/status')
  @CheckPolicies((ability) => ability.can(Action.Update, 'Lead'))
  updateStatus(
    @Param('id') id: string,
    @Body() body: UpdateLeadStatusDto,
    @Req() req: any,
    @ActiveBranch() branchId: string
  ) {
    return this.admissionsService.updateLeadStatus(id, body.status, req.user, branchId);
  }

  @Post(':id/follow-up')
  @CheckPolicies((ability) => ability.can(Action.Update, 'Lead'))
  logFollowUp(
    @Param('id') id: string,
    @Body() body: LogFollowUpDto,
    @Req() req: any,
    @ActiveBranch() branchId: string
  ) {
    return this.admissionsService.logFollowUp(id, body, req.user, branchId);
  }

  @Post(':id/convert')
  @CheckPolicies((ability) => ability.can(Action.Update, 'Lead'))
  convertLead(
    @Param('id') id: string,
    @Body() body: ConvertLeadDto,
    @Req() req: any,
    @ActiveBranch() branchId: string
  ) {
    const auditContext = { ip: req.ip, userAgent: req.headers['user-agent'] };
    return this.admissionsService.convertLeadToStudent(id, body, req.user, auditContext, branchId);
  }
}
