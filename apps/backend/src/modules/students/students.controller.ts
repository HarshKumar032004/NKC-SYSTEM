import { Controller, Get, Post, Body, Patch, Param, Query, UseGuards, Req, Res, ParseUUIDPipe } from '@nestjs/common';
import type { FastifyReply } from 'fastify';
import { ActiveBranch } from '../../common/decorators/active-branch.decorator';
import { AllowGlobalBranchAccess } from '../../common/decorators/allow-global-branch-access.decorator';
import { StudentsService } from './students.service';
import { StudentsRecordsService } from './students-records.service';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { PoliciesGuard } from '../../casl/policies.guard';
import { CheckPolicies } from '../../casl/check-policies.decorator';
import { Action } from '../../casl/action.enum';
import {
  TransferBatchDto,
  TransferBatchSchema,
  UpdateStudentStatusDto,
  UpdateStudentStatusSchema,
} from '@nkc/shared-types';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe';
import { UsePipes } from '@nestjs/common';
import {
  BackendCreateStudentDto,
  BackendCreateStudentSchema,
  BackendStudentFilterQueryDto,
  BackendStudentFilterQuerySchema,
  BackendUpdateStudentDto,
  BackendUpdateStudentSchema,
  ConfirmDocumentUploadDto,
  PhotoUploadIntentDto,
  UploadIntentDto,
} from './dto/students.dto';

import {
  CreateFineComplaintDto,
  HostelCheckInDto,
  HostelLeaveDto,
  UpdateFineComplaintDto,
  UpdateHostelStayDto,
} from './dto/student-records.dto';

@Controller('students')
@UseGuards(JwtAuthGuard, PoliciesGuard)
export class StudentsController {
  constructor(
    private readonly studentsService: StudentsService,
    private readonly studentRecordsService: StudentsRecordsService,
  ) {}

  @Post()
  @CheckPolicies((ability) => ability.can(Action.Create, 'Student'))
  @UsePipes(new ZodValidationPipe(BackendCreateStudentSchema))
  create(@Body() createStudentDto: BackendCreateStudentDto, @Req() req: any, @ActiveBranch() branchId: string) {
    const auditContext = { ip: req.ip, userAgent: req.headers['user-agent'] };
    return this.studentsService.createStudent(createStudentDto, branchId, req.user, auditContext);
  }

  @Get()
  @AllowGlobalBranchAccess()
  @CheckPolicies((ability) => ability.can(Action.Read, 'Student'))
  @UsePipes(new ZodValidationPipe(BackendStudentFilterQuerySchema))
  findAll(@Query() query: BackendStudentFilterQueryDto, @ActiveBranch({ requiredForSuperAdmin: false }) branchId: string) {
    return this.studentsService.findAll(query, branchId);
  }

  @Get('next-identifiers')
  @CheckPolicies((ability) => ability.can(Action.Read, 'Student') || ability.can(Action.Create, 'Student'))
  getNextIdentifiers(
    @ActiveBranch() branchId: string,
    @Query('batchId') batchId?: string,
    @Query('sessionId') sessionId?: string,
    @Query('admissionDate') admissionDate?: string,
  ) {
    return this.studentsService.getNextIdentifiers(branchId, {
      batchId: batchId?.trim() || undefined,
      sessionId: sessionId?.trim() || undefined,
      admissionDate: admissionDate?.trim() || undefined,
    });
  }

  @Get(':id')
  @CheckPolicies((ability) => ability.can(Action.Read, 'Student'))
  findOne(@Param('id', new ParseUUIDPipe()) id: string, @ActiveBranch() branchId: string) {
    return this.studentsService.findOne(id, branchId);
  }

  @Get(':id/performance')
  @CheckPolicies((ability) => ability.can(Action.Read, 'Student'))
  getPerformance(@Param('id', new ParseUUIDPipe()) id: string, @ActiveBranch() branchId: string) {
    return this.studentsService.getPerformance(id, branchId);
  }

  @Get(':id/exam-performance')
  @CheckPolicies(
    (ability) =>
      ability.can(Action.Read, 'Student') || ability.can(Action.Read, 'ExamResult'),
  )
  getExamPerformance(
    @Param('id', new ParseUUIDPipe()) id: string,
    @ActiveBranch() branchId: string,
  ) {
    return this.studentsService.getStudentExamPerformance(id, branchId);
  }

  @Get(':id/inventory')
  @CheckPolicies((ability) => ability.can(Action.Read, 'Student'))
  getInventory(@Param('id', new ParseUUIDPipe()) id: string, @ActiveBranch() branchId: string) {
    return this.studentsService.getStudentInventory(id, branchId);
  }

  @Get(':id/admission-kit-eligibility')
  @CheckPolicies(
    (ability) =>
      ability.can(Action.Read, 'Student') || ability.can(Action.Read, 'InventoryItem'),
  )
  getAdmissionKitEligibility(
    @Param('id', new ParseUUIDPipe()) id: string,
    @ActiveBranch() branchId: string,
  ) {
    return this.studentsService.getStudentKitEligibility(id, branchId);
  }

  @Patch(':id')
  @CheckPolicies((ability) => ability.can(Action.Update, 'Student'))
  @UsePipes(new ZodValidationPipe(BackendUpdateStudentSchema))
  update(@Param('id', new ParseUUIDPipe()) id: string, @Body() updateStudentDto: BackendUpdateStudentDto, @Req() req: any, @ActiveBranch() branchId: string) {
    const auditContext = { ip: req.ip, userAgent: req.headers['user-agent'] };
    return this.studentsService.update(id, updateStudentDto, branchId, req.user, auditContext);
  }

  @Post(':id/transfer-batch')
  @CheckPolicies((ability) => ability.can(Action.Update, 'Student'))
  @UsePipes(new ZodValidationPipe(TransferBatchSchema))
  transferBatch(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() transferBatchDto: TransferBatchDto,
    @Req() req: any,
    @ActiveBranch() branchId: string
  ) {
    const auditContext = { ip: req.ip, userAgent: req.headers['user-agent'] };
    return this.studentsService.transferBatch(id, transferBatchDto, branchId, req.user, auditContext);
  }

  @Patch(':id/status')
  @CheckPolicies((ability) => ability.can(Action.Update, 'Student'))
  @UsePipes(new ZodValidationPipe(UpdateStudentStatusSchema))
  updateStatus(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() updateStudentStatusDto: UpdateStudentStatusDto,
    @Req() req: any,
    @ActiveBranch() branchId: string
  ) {
    const auditContext = { ip: req.ip, userAgent: req.headers['user-agent'] };
    return this.studentsService.updateStatus(id, updateStudentStatusDto, branchId, req.user, auditContext);
  }

  @Post(':id/documents/upload-intent')
  @CheckPolicies((ability) => ability.can(Action.Update, 'Student'))
  uploadIntent(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() fileMeta: UploadIntentDto,
    @Req() req: any,
    @ActiveBranch() branchId: string
  ) {
    return this.studentsService.generateUploadIntent(id, fileMeta, branchId);
  }

  @Post(':id/documents/confirm')
  @CheckPolicies((ability) => ability.can(Action.Update, 'Student'))
  confirmDocument(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() body: ConfirmDocumentUploadDto,
    @Req() req: any,
    @ActiveBranch() branchId: string
  ) {
    return this.studentsService.confirmDocumentUpload(id, body.fileKey, body.documentType, branchId);
  }

  @Post(':id/photo/upload-intent')
  @CheckPolicies((ability) => ability.can(Action.Update, 'Student'))
  photoUploadIntent(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() fileMeta: PhotoUploadIntentDto,
    @Req() req: any,
    @ActiveBranch() branchId: string
  ) {
    return this.studentsService.generateUploadIntent(id, { fileName: 'profile-photo.jpg', ...fileMeta }, branchId, true);
  }

  @Get(':id/documents/:documentId/download-url')
  @CheckPolicies((ability) => ability.can(Action.Read, 'Student'))
  generateDownloadUrl(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Param('documentId') documentId: string,
    @Req() req: any,
    @ActiveBranch() branchId: string
  ) {
    return this.studentsService.generatePresignedDownloadUrl(id, documentId, branchId);
  }

  // --- Hostel History Tracking (#3) --- //

  @Get(':id/hostel-history')
  @CheckPolicies((ability) => ability.can(Action.Read, 'Student'))
  getHostelHistory(
    @Param('id', new ParseUUIDPipe()) id: string,
    @ActiveBranch() branchId: string,
  ) {
    return this.studentRecordsService.getHostelHistory(id, branchId);
  }

  @Post(':id/hostel-history/check-in')
  @CheckPolicies((ability) => ability.can(Action.Update, 'Student'))
  recordHostelCheckIn(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() body: HostelCheckInDto,
    @Req() req: any,
    @ActiveBranch() branchId: string,
  ) {
    const auditContext = { ip: req.ip, userAgent: req.headers['user-agent'] };
    return this.studentRecordsService.recordHostelCheckIn(id, branchId, body, req.user, auditContext);
  }

  @Patch(':id/hostel-history/:stayId/leave')
  @CheckPolicies((ability) => ability.can(Action.Update, 'Student'))
  markHostelLeave(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Param('stayId', new ParseUUIDPipe()) stayId: string,
    @Body() body: HostelLeaveDto,
    @Req() req: any,
    @ActiveBranch() branchId: string,
  ) {
    const auditContext = { ip: req.ip, userAgent: req.headers['user-agent'] };
    return this.studentRecordsService.markHostelLeave(id, stayId, branchId, body, req.user, auditContext);
  }

  @Patch(':id/hostel-history/:stayId')
  @CheckPolicies((ability) => ability.can(Action.Update, 'Student'))
  updateHostelStay(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Param('stayId', new ParseUUIDPipe()) stayId: string,
    @Body() body: UpdateHostelStayDto,
    @Req() req: any,
    @ActiveBranch() branchId: string,
  ) {
    const auditContext = { ip: req.ip, userAgent: req.headers['user-agent'] };
    return this.studentRecordsService.updateHostelStay(id, stayId, branchId, body, req.user, auditContext);
  }

  // --- Fines & Complaints (#10) --- //

  @Get(':id/fines-complaints')
  @CheckPolicies(
    (ability) =>
      ability.can(Action.Read, 'Student') || ability.can(Action.Read, 'FeeInstallment'),
  )
  getFinesComplaints(
    @Param('id', new ParseUUIDPipe()) id: string,
    @ActiveBranch() branchId: string,
  ) {
    return this.studentRecordsService.getFinesComplaints(id, branchId);
  }

  @Post(':id/fines-complaints')
  @CheckPolicies(
    (ability) =>
      ability.can(Action.Update, 'Student') || ability.can(Action.Update, 'FeeInstallment'),
  )
  createFineComplaint(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() body: CreateFineComplaintDto,
    @Req() req: any,
    @ActiveBranch() branchId: string,
  ) {
    const auditContext = { ip: req.ip, userAgent: req.headers['user-agent'] };
    return this.studentRecordsService.createFineComplaint(id, branchId, body, req.user, auditContext);
  }

  @Patch(':id/fines-complaints/:recordId')
  @CheckPolicies(
    (ability) =>
      ability.can(Action.Update, 'Student') || ability.can(Action.Update, 'FeeInstallment'),
  )
  updateFineComplaint(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Param('recordId', new ParseUUIDPipe()) recordId: string,
    @Body() body: UpdateFineComplaintDto,
    @Req() req: any,
    @ActiveBranch() branchId: string,
  ) {
    const auditContext = { ip: req.ip, userAgent: req.headers['user-agent'] };
    return this.studentRecordsService.updateFineComplaint(
      id,
      recordId,
      branchId,
      body,
      req.user,
      auditContext,
    );
  }

  // --- No-Dues Eligibility & Certificate PDF (#4) --- //

  @Get(':id/no-dues-eligibility')
  @CheckPolicies(
    (ability) =>
      ability.can(Action.Read, 'Student') || ability.can(Action.Read, 'FeeInstallment'),
  )
  getNoDuesEligibility(
    @Param('id', new ParseUUIDPipe()) id: string,
    @ActiveBranch() branchId: string,
  ) {
    return this.studentRecordsService.getNoDuesEligibility(id, branchId);
  }

  @Get(':id/no-dues-certificate')
  @CheckPolicies(
    (ability) =>
      ability.can(Action.Read, 'Student') || ability.can(Action.Read, 'FeeInstallment'),
  )
  async downloadNoDuesCertificate(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Req() req: any,
    @Res() res: FastifyReply,
    @ActiveBranch() branchId: string,
  ) {
    const auditContext = { ip: req.ip, userAgent: req.headers['user-agent'] };
    const { buffer, filename } = await this.studentRecordsService.generateNoDuesCertificatePdf(
      id,
      branchId,
      req.user,
      auditContext,
    );
    res.header('Content-Type', 'application/pdf');
    res.header('Content-Disposition', `attachment; filename="${filename}"`);
    res.header('Content-Length', buffer.length.toString());
    res.send(buffer);
  }

  // --- Permanent Student Audit Log (#16) --- //

  @Get(':id/audit-logs')
  @CheckPolicies(
    (ability) => ability.can(Action.Read, 'Student') || ability.can(Action.Read, 'AuditLog'),
  )
  getStudentAuditLogs(
    @Param('id', new ParseUUIDPipe()) id: string,
    @ActiveBranch() branchId: string,
    @Query('action') action?: string,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
  ) {
    return this.studentRecordsService.getStudentAuditLogs(id, branchId, {
      action: action?.trim() || undefined,
      page: page ? Number.parseInt(page, 10) || 1 : 1,
      limit: limit ? Number.parseInt(limit, 10) || 25 : 25,
    });
  }

  // --- Enrollments (for attendance & allocation) --- //

  @Get('enrollments/batch/:batchId')
  @CheckPolicies((ability) => ability.can(Action.Read, 'Student'))
  async getEnrollmentsByBatch(
    @Param('batchId') batchId: string,
    @Query('status') status: string,
    @Req() req: any,
    @ActiveBranch() branchId: string
  ) {
    return this.studentsService.getEnrollmentsByBatch(branchId, batchId, status);
  }
}
