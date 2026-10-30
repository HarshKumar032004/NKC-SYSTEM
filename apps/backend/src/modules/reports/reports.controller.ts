import { Controller, Get, Post, Body, UseGuards, Req, UsePipes, BadRequestException } from '@nestjs/common';
import { ActiveBranch } from '../../common/decorators/active-branch.decorator';
import { ReportsService } from './reports.service';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { PoliciesGuard } from '../../casl/policies.guard';
import { CheckPolicies } from '../../casl/check-policies.decorator';
import { AppAbility } from '../../casl/casl-ability.factory';
import { Action } from '../../casl/action.enum';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe';
import { TriggerExportDto, TriggerExportSchema } from './dto/export-report.dto';

@Controller('reports')
@UseGuards(JwtAuthGuard, PoliciesGuard)
export class ReportsController {
  constructor(private readonly reportsService: ReportsService) {}

  @Get('kpis')
  @CheckPolicies((ability: AppAbility) => ability.can(Action.Read, 'Branch')) // Only Admins usually have widespread Read on Branch or specific Report domain
  async getDashboardKpis(@ActiveBranch() branchId: string) {
    if (!branchId) throw new BadRequestException('Branch ID is required');
    return this.reportsService.getDashboardKpis(branchId);
  }

  @Post('export')
  @CheckPolicies((ability: AppAbility) => ability.can(Action.Read, 'Branch'))
  @UsePipes(new ZodValidationPipe(TriggerExportSchema))
  async triggerExport(
    @Req() req: any,
    @Body() exportDto: TriggerExportDto,
    @ActiveBranch() branchId: string,
  ) {
    const userId = req.user.sub;

    // trigger background export job with authoritative active branch and user id
    await this.reportsService.triggerDataExport({
      type: exportDto.type,
      branchId,
      userId,
    });

    return { message: 'Export job triggered. You will receive a notification when the download is ready.' };
  }
}
