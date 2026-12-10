import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
  Query,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import type { FastifyReply } from 'fastify';
import { ExamStatus } from '@prisma/client';
import { ActiveBranch } from '../../common/decorators/active-branch.decorator';
import { ExamsService } from './exams.service';
import {
  BulkMarksDto,
  CreateExamDto,
  SaveExamResultsDto,
  UploadCsvMarksDto,
} from './dto/exams.dto';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { PoliciesGuard } from '../../casl/policies.guard';
import { CheckPolicies } from '../../casl/check-policies.decorator';
import { Action } from '../../casl/action.enum';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

@Controller('exams')
@UseGuards(JwtAuthGuard, PoliciesGuard)
export class ExamsController {
  constructor(private readonly examsService: ExamsService) {}

  @Post()
  @CheckPolicies((ability) => ability.can(Action.Create, 'Exam'))
  createExam(@Body() payload: CreateExamDto, @ActiveBranch() branchId: string) {
    return this.examsService.createExam(branchId, payload);
  }

  @Get()
  @CheckPolicies((ability) => ability.can(Action.Read, 'Exam'))
  listExams(
    @ActiveBranch() branchId: string,
    @Query('sessionId') sessionId?: string,
    @Query('status') status?: string,
  ) {
    const trimmedSessionId = sessionId?.trim();
    if (trimmedSessionId && !UUID_REGEX.test(trimmedSessionId)) {
      throw new BadRequestException('Invalid sessionId filter format; expected UUID');
    }

    let parsedStatus: ExamStatus | undefined;
    if (status && status.trim() && status.trim().toUpperCase() !== 'ALL') {
      const normalized = status.trim().toUpperCase();
      const mapped = normalized === 'COMPLETED' ? 'DONE' : normalized;
      if (!(mapped in ExamStatus)) {
        throw new BadRequestException(`Invalid exam status filter: ${status}`);
      }
      parsedStatus = mapped as ExamStatus;
    }

    return this.examsService.listExams(branchId, trimmedSessionId || undefined, parsedStatus);
  }

  @Get(':examId')
  @CheckPolicies((ability) => ability.can(Action.Read, 'Exam'))
  getExam(@Param('examId', new ParseUUIDPipe()) examId: string, @ActiveBranch() branchId: string) {
    return this.examsService.getExam(branchId, examId);
  }

  @Get(':examId/marks-roster')
  @CheckPolicies((ability) => ability.can(Action.Read, 'ExamResult') || ability.can(Action.Read, 'Exam'))
  getMarksRoster(
    @Param('examId', new ParseUUIDPipe()) examId: string,
    @ActiveBranch() branchId: string,
  ) {
    return this.examsService.getMarksRoster(branchId, examId);
  }

  @Get(':examId/marks-template.csv')
  @CheckPolicies((ability) => ability.can(Action.Read, 'ExamResult') || ability.can(Action.Read, 'Exam'))
  async downloadMarksTemplateCsv(
    @Param('examId', new ParseUUIDPipe()) examId: string,
    @ActiveBranch() branchId: string,
    @Res() res: FastifyReply,
    @Query('subjectId') subjectId?: string,
  ) {
    const trimmedSubId = subjectId?.trim();
    if (trimmedSubId && !UUID_REGEX.test(trimmedSubId)) {
      throw new BadRequestException('Invalid subjectId format; expected UUID');
    }
    const { filename, csvContent } = await this.examsService.getMarksTemplateCsv(
      branchId,
      examId,
      trimmedSubId || undefined,
    );
    res.header('Content-Type', 'text/csv; charset=utf-8');
    res.header('Content-Disposition', `attachment; filename="${filename}"`);
    return res.send(csvContent);
  }

  @Post(':examId/marks/upload-csv')
  @CheckPolicies((ability) => ability.can(Action.Update, 'ExamResult'))
  uploadMarksCsv(
    @Param('examId', new ParseUUIDPipe()) examId: string,
    @Body() payload: UploadCsvMarksDto,
    @ActiveBranch() branchId: string,
    @Req() req: any,
    @Query('dryRun') dryRunQuery?: string,
  ) {
    const effectivePayload: UploadCsvMarksDto =
      dryRunQuery !== undefined
        ? { ...payload, dryRun: dryRunQuery.trim().toLowerCase() !== 'false' }
        : payload;

    return this.examsService.uploadMarksCsv(branchId, examId, effectivePayload, {
      id: req.user?.id,
      name: req.user?.name,
      email: req.user?.email,
      role: req.user?.role,
      ip: req.ip,
      userAgent: req.headers?.['user-agent'],
    });
  }

  @Post(':examId/marks')
  @CheckPolicies((ability) => ability.can(Action.Update, 'ExamResult'))
  saveMarks(
    @Param('examId', new ParseUUIDPipe()) examId: string,
    @Body() payload: BulkMarksDto,
    @ActiveBranch() branchId: string,
  ) {
    return this.examsService.saveMarks(branchId, examId, payload);
  }

  @Put(':examId/marks')
  @CheckPolicies((ability) => ability.can(Action.Update, 'ExamResult'))
  putExamMarks(
    @Param('examId', new ParseUUIDPipe()) examId: string,
    @Body() payload: SaveExamResultsDto,
    @ActiveBranch() branchId: string,
  ) {
    return this.examsService.saveExamResults(branchId, examId, payload);
  }

  @Post(':examId/results')
  @CheckPolicies((ability) => ability.can(Action.Update, 'ExamResult'))
  saveExamResults(
    @Param('examId', new ParseUUIDPipe()) examId: string,
    @Body() payload: SaveExamResultsDto,
    @ActiveBranch() branchId: string,
  ) {
    return this.examsService.saveExamResults(branchId, examId, payload);
  }

  @Get(':examId/rankings')
  @CheckPolicies((ability) => ability.can(Action.Read, 'ExamResult'))
  calculateRankings(@Param('examId') examId: string, @ActiveBranch() branchId: string) {
    return this.examsService.calculateRankings(branchId, examId);
  }

  @Get(':examId/report-card/:studentId')
  @CheckPolicies((ability) => ability.can(Action.Read, 'ExamResult'))
  generateReportCard(
    @Param('examId') examId: string,
    @Param('studentId') studentId: string,
    @ActiveBranch() branchId: string
  ) {
    return this.examsService.generateReportCardPdf(branchId, examId, studentId);
  }
}
