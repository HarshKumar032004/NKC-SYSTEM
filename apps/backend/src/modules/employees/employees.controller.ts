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
  UseGuards,
} from '@nestjs/common';
import { EmployeeCategory, EmployeeStatus } from '@prisma/client';
import { ActiveBranch } from '../../common/decorators/active-branch.decorator';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { PoliciesGuard } from '../../casl/policies.guard';
import { CheckPolicies } from '../../casl/check-policies.decorator';
import { Action } from '../../casl/action.enum';
import { EmployeesService } from './employees.service';
import {
  ConfirmEmployeeUploadDto,
  CreateEmployeeDto,
  EmployeeUploadIntentDto,
  UpdateEmployeeDto,
  UpdateEmployeeStatusDto,
} from './dto/employees.dto';

@Controller('employees')
@UseGuards(JwtAuthGuard, PoliciesGuard)
export class EmployeesController {
  constructor(private readonly employeesService: EmployeesService) {}

  @Get()
  @CheckPolicies(
    (ability) =>
      ability.can(Action.Read, 'Employee') ||
      ability.can(Action.Read, 'TeacherProfile') ||
      ability.can(Action.Read, 'PayrollRecord'),
  )
  findAll(
    @ActiveBranch() branchId: string,
    @Query('group') group?: string,
    @Query('category') category?: string,
    @Query('status') status?: string,
    @Query('search') search?: string,
  ) {
    let parsedGroup: 'TEACHING' | 'NON_TEACHING' | 'ALL' = 'ALL';
    if (group) {
      const upper = group.trim().toUpperCase();
      if (upper === 'TEACHING' || upper === 'NON_TEACHING' || upper === 'ALL') {
        parsedGroup = upper;
      } else {
        throw new BadRequestException(`Invalid staff group filter: ${group}`);
      }
    }

    let parsedCategory: EmployeeCategory | undefined;
    if (category && category.trim() && category.trim().toUpperCase() !== 'ALL') {
      const upperCat = category.trim().toUpperCase();
      if (!(upperCat in EmployeeCategory)) {
        throw new BadRequestException(`Invalid employee category filter: ${category}`);
      }
      parsedCategory = upperCat as EmployeeCategory;
    }

    let parsedStatus: EmployeeStatus | undefined;
    if (status && status.trim() && status.trim().toUpperCase() !== 'ALL') {
      const upperStatus = status.trim().toUpperCase();
      if (!(upperStatus in EmployeeStatus)) {
        throw new BadRequestException(`Invalid employee status filter: ${status}`);
      }
      parsedStatus = upperStatus as EmployeeStatus;
    }

    return this.employeesService.findAll(branchId, {
      group: parsedGroup,
      category: parsedCategory,
      status: parsedStatus,
      search: search?.trim() || undefined,
    });
  }

  @Post()
  @CheckPolicies(
    (ability) =>
      ability.can(Action.Create, 'Employee') || ability.can(Action.Manage, 'Employee'),
  )
  create(@ActiveBranch() branchId: string, @Body() dto: CreateEmployeeDto) {
    return this.employeesService.create(branchId, dto);
  }

  @Get(':id')
  @CheckPolicies(
    (ability) =>
      ability.can(Action.Read, 'Employee') ||
      ability.can(Action.Read, 'TeacherProfile') ||
      ability.can(Action.Read, 'PayrollRecord'),
  )
  findOne(
    @Param('id', new ParseUUIDPipe()) id: string,
    @ActiveBranch() branchId: string,
  ) {
    return this.employeesService.findOne(id, branchId);
  }

  @Patch(':id')
  @CheckPolicies(
    (ability) =>
      ability.can(Action.Update, 'Employee') || ability.can(Action.Manage, 'Employee'),
  )
  update(
    @Param('id', new ParseUUIDPipe()) id: string,
    @ActiveBranch() branchId: string,
    @Body() dto: UpdateEmployeeDto,
  ) {
    return this.employeesService.update(id, branchId, dto);
  }

  @Patch(':id/status')
  @CheckPolicies(
    (ability) =>
      ability.can(Action.Update, 'Employee') || ability.can(Action.Manage, 'Employee'),
  )
  updateStatus(
    @Param('id', new ParseUUIDPipe()) id: string,
    @ActiveBranch() branchId: string,
    @Body() dto: UpdateEmployeeStatusDto,
  ) {
    return this.employeesService.updateStatus(id, branchId, dto.status);
  }

  @Post(':id/upload-intent')
  @CheckPolicies(
    (ability) =>
      ability.can(Action.Update, 'Employee') || ability.can(Action.Manage, 'Employee'),
  )
  uploadIntent(
    @Param('id', new ParseUUIDPipe()) id: string,
    @ActiveBranch() branchId: string,
    @Body() dto: EmployeeUploadIntentDto,
  ) {
    return this.employeesService.generateUploadIntent(id, branchId, dto);
  }

  @Post(':id/documents/confirm')
  @CheckPolicies(
    (ability) =>
      ability.can(Action.Update, 'Employee') || ability.can(Action.Manage, 'Employee'),
  )
  confirmUpload(
    @Param('id', new ParseUUIDPipe()) id: string,
    @ActiveBranch() branchId: string,
    @Body() dto: ConfirmEmployeeUploadDto,
  ) {
    return this.employeesService.confirmUpload(id, branchId, dto);
  }

  @Get(':id/documents/:docId/download')
  @CheckPolicies(
    (ability) =>
      ability.can(Action.Read, 'Employee') || ability.can(Action.Read, 'TeacherProfile'),
  )
  getDocumentDownloadUrl(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Param('docId', new ParseUUIDPipe()) docId: string,
    @ActiveBranch() branchId: string,
  ) {
    return this.employeesService.getDocumentDownloadUrl(id, docId, branchId);
  }

  @Delete(':id/documents/:docId')
  @CheckPolicies(
    (ability) =>
      ability.can(Action.Update, 'Employee') || ability.can(Action.Manage, 'Employee'),
  )
  deleteDocument(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Param('docId', new ParseUUIDPipe()) docId: string,
    @ActiveBranch() branchId: string,
  ) {
    return this.employeesService.deleteDocument(id, docId, branchId);
  }
}
