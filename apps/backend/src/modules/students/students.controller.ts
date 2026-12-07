import { Controller, Get, Post, Body, Patch, Param, Delete, Query, UseGuards, Req, BadRequestException, ParseUUIDPipe } from '@nestjs/common';
import { ActiveBranch } from '../../common/decorators/active-branch.decorator';
import { AllowGlobalBranchAccess } from '../../common/decorators/allow-global-branch-access.decorator';
import { StudentsService } from './students.service';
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

@Controller('students')
@UseGuards(JwtAuthGuard, PoliciesGuard)
export class StudentsController {
  constructor(private readonly studentsService: StudentsService) {}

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

  @Get(':id/inventory')
  @CheckPolicies((ability) => ability.can(Action.Read, 'Student'))
  getInventory(@Param('id', new ParseUUIDPipe()) id: string, @ActiveBranch() branchId: string) {
    return this.studentsService.getStudentInventory(id, branchId);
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
