import { Controller, Get, Post, Body, Query, UseGuards, Req, UsePipes, BadRequestException } from '@nestjs/common';
import { ActiveBranch } from '../../common/decorators/active-branch.decorator';
import { ReportsService } from './reports.service';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { PoliciesGuard } from '../../casl/policies.guard';
import { CheckPolicies } from '../../casl/check-policies.decorator';
import { AppAbility } from '../../casl/casl-ability.factory';
import { Action } from '../../casl/action.enum';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe';
import { TriggerExportDto, TriggerExportSchema } from './dto/export-report.dto';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

@Controller('reports')
@UseGuards(JwtAuthGuard, PoliciesGuard)
export class ReportsController {
  constructor(private readonly reportsService: ReportsService) {}

  @Get('kpis')
  @CheckPolicies((ability: AppAbility) => ability.can(Action.Read, 'Branch') || ability.can(Action.Read, 'Report'))
  async getDashboardKpis(@ActiveBranch() branchId: string) {
    if (!branchId) throw new BadRequestException('Branch ID is required');
    return this.reportsService.getDashboardKpis(branchId);
  }

  @Get('academic-performance')
  @CheckPolicies(
    (ability: AppAbility) =>
      ability.can(Action.Read, 'Branch') ||
      ability.can(Action.Read, 'Report') ||
      ability.can(Action.Read, 'Exam'),
  )
  async getAcademicPerformance(
    @ActiveBranch() branchId: string,
    @Query('sessionId') sessionId?: string,
    @Query('batchId') batchId?: string,
  ) {
    if (!branchId) throw new BadRequestException('Branch ID is required');
    const trimmedSessionId = sessionId?.trim();
    const trimmedBatchId = batchId?.trim();
    if (trimmedSessionId && !UUID_REGEX.test(trimmedSessionId)) {
      throw new BadRequestException('Invalid sessionId filter format; expected UUID');
    }
    if (trimmedBatchId && !UUID_REGEX.test(trimmedBatchId)) {
      throw new BadRequestException('Invalid batchId filter format; expected UUID');
    }
    return this.reportsService.getAcademicPerformance(
      branchId,
      trimmedSessionId || undefined,
      trimmedBatchId || undefined,
    );
  }

  @Get('batch-exam-performance')
  @CheckPolicies(
    (ability: AppAbility) =>
      ability.can(Action.Read, 'Branch') ||
      ability.can(Action.Read, 'Report') ||
      ability.can(Action.Read, 'Exam'),
  )
  async getBatchExamPerformance(
    @ActiveBranch() branchId: string,
    @Query('batchName') batchName?: string,
    @Query('batchId') batchId?: string,
    @Query('sessionId') sessionId?: string,
    @Query('examId') examId?: string,
    @Query('subject') subject?: string,
  ) {
    if (!branchId) throw new BadRequestException('Branch ID is required');
    const trimmedBatchId = batchId?.trim();
    const trimmedSessionId = sessionId?.trim();
    const trimmedExamId = examId?.trim();
    if (trimmedBatchId && !UUID_REGEX.test(trimmedBatchId)) {
      throw new BadRequestException('Invalid batchId filter format; expected UUID');
    }
    if (trimmedSessionId && !UUID_REGEX.test(trimmedSessionId)) {
      throw new BadRequestException('Invalid sessionId filter format; expected UUID');
    }
    if (trimmedExamId && !UUID_REGEX.test(trimmedExamId)) {
      throw new BadRequestException('Invalid examId filter format; expected UUID');
    }
    return this.reportsService.getBatchExamPerformance(branchId, {
      batchName: batchName?.trim() || undefined,
      batchId: trimmedBatchId || undefined,
      sessionId: trimmedSessionId || undefined,
      examId: trimmedExamId || undefined,
      subject: subject?.trim() || undefined,
    });
  }

  @Post('export')
  @CheckPolicies((ability: AppAbility) => ability.can(Action.Read, 'Branch') || ability.can(Action.Read, 'Report'))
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
