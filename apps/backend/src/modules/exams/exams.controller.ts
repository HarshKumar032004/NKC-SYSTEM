import { Controller, Post, Get, Body, Param, UseGuards } from '@nestjs/common';
import { ActiveBranch } from '../../common/decorators/active-branch.decorator';
import { ExamsService } from './exams.service';
import { CreateExamDto, BulkMarksDto } from './dto/exams.dto';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { PoliciesGuard } from '../../casl/policies.guard';
import { CheckPolicies } from '../../casl/check-policies.decorator';
import { Action } from '../../casl/action.enum';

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
  listExams(@ActiveBranch() branchId: string) {
    return this.examsService.listExams(branchId);
  }

  @Get(':examId')
  @CheckPolicies((ability) => ability.can(Action.Read, 'Exam'))
  getExam(@Param('examId') examId: string, @ActiveBranch() branchId: string) {
    return this.examsService.getExam(branchId, examId);
  }

  @Post(':examId/marks')
  @CheckPolicies((ability) => ability.can(Action.Update, 'ExamResult'))
  saveMarks(@Param('examId') examId: string, @Body() payload: BulkMarksDto, @ActiveBranch() branchId: string) {
    return this.examsService.saveMarks(branchId, examId, payload);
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
