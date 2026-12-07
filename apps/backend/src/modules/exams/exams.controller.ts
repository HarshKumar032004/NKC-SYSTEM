import { BadRequestException, Body, Controller, Get, Param, ParseUUIDPipe, Post, Put, Query, UseGuards } from '@nestjs/common';
import { ActiveBranch } from '../../common/decorators/active-branch.decorator';
import { ExamsService } from './exams.service';
import { CreateExamDto, BulkMarksDto, SaveExamResultsDto } from './dto/exams.dto';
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
  ) {
    const trimmedSessionId = sessionId?.trim();
    if (trimmedSessionId && !UUID_REGEX.test(trimmedSessionId)) {
      throw new BadRequestException('Invalid sessionId filter format; expected UUID');
    }
    return this.examsService.listExams(branchId, trimmedSessionId || undefined);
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
