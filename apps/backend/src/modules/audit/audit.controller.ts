import {
  BadRequestException,
  Controller,
  Delete,
  Get,
  Query,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import type { FastifyReply } from 'fastify';
import { AuditAction } from '@prisma/client';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { PoliciesGuard } from '../../casl/policies.guard';
import { CheckPolicies } from '../../casl/check-policies.decorator';
import { Action } from '../../casl/action.enum';
import { AllowGlobalBranchAccess } from '../../common/decorators/allow-global-branch-access.decorator';
import { AuditService } from './audit.service';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

@Controller('audit-logs')
@AllowGlobalBranchAccess()
@UseGuards(JwtAuthGuard, PoliciesGuard)
export class AuditController {
  constructor(private readonly auditService: AuditService) {}

  private parseFilterParams(
    targetBranchId?: string,
    module?: string,
    action?: string,
    actorId?: string,
    studentId?: string,
    entity?: string,
    fromDate?: string,
    toDate?: string,
    search?: string,
    page?: string,
    limit?: string,
  ) {
    const cleanBranchId = targetBranchId?.trim();
    if (cleanBranchId && cleanBranchId !== 'ALL' && !UUID_REGEX.test(cleanBranchId)) {
      throw new BadRequestException('Invalid targetBranchId filter; expected UUID or ALL');
    }
    const cleanActorId = actorId?.trim();
    if (cleanActorId && !UUID_REGEX.test(cleanActorId)) {
      throw new BadRequestException('Invalid actorId filter; expected UUID');
    }
    const cleanStudentId = studentId?.trim();
    if (cleanStudentId && !UUID_REGEX.test(cleanStudentId)) {
      throw new BadRequestException('Invalid studentId filter; expected UUID');
    }

    let parsedAction: AuditAction | undefined;
    if (action && action.trim() && action.trim().toUpperCase() !== 'ALL') {
      const upper = action.trim().toUpperCase();
      if (!(upper in AuditAction)) {
        throw new BadRequestException(`Invalid audit action filter: ${action}`);
      }
      parsedAction = upper as AuditAction;
    }

    return {
      targetBranchId: cleanBranchId || undefined,
      module: module?.trim() || undefined,
      action: parsedAction,
      actorId: cleanActorId || undefined,
      studentId: cleanStudentId || undefined,
      entity: entity?.trim() && entity.trim() !== 'ALL' ? entity.trim() : undefined,
      fromDate: fromDate?.trim() || undefined,
      toDate: toDate?.trim() || undefined,
      search: search?.trim() || undefined,
      page: page ? Number.parseInt(page, 10) || 1 : 1,
      limit: limit ? Number.parseInt(limit, 10) || 25 : 25,
    };
  }

  @Get()
  @CheckPolicies((ability) => ability.can(Action.Read, 'AuditLog'))
  async findAll(
    @Req() req: any,
    @Query('targetBranchId') targetBranchId?: string,
    @Query('module') module?: string,
    @Query('action') action?: string,
    @Query('actorId') actorId?: string,
    @Query('studentId') studentId?: string,
    @Query('entity') entity?: string,
    @Query('fromDate') fromDate?: string,
    @Query('toDate') toDate?: string,
    @Query('search') search?: string,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
  ) {
    const filters = this.parseFilterParams(
      targetBranchId,
      module,
      action,
      actorId,
      studentId,
      entity,
      fromDate,
      toDate,
      search,
      page,
      limit,
    );
    return this.auditService.findAll(req.user, filters);
  }

  @Get('export')
  @CheckPolicies(
    (ability) =>
      ability.can(Action.Read, 'AuditLog') || ability.can(Action.Manage, 'AuditLog'),
  )
  async exportCsv(
    @Req() req: any,
    @Res() res: FastifyReply,
    @Query('targetBranchId') targetBranchId?: string,
    @Query('module') module?: string,
    @Query('action') action?: string,
    @Query('actorId') actorId?: string,
    @Query('studentId') studentId?: string,
    @Query('entity') entity?: string,
    @Query('fromDate') fromDate?: string,
    @Query('toDate') toDate?: string,
    @Query('search') search?: string,
  ) {
    const filters = this.parseFilterParams(
      targetBranchId,
      module,
      action,
      actorId,
      studentId,
      entity,
      fromDate,
      toDate,
      search,
    );
    const csv = await this.auditService.exportCsv(req.user, filters);
    res.header('Content-Type', 'text/csv; charset=utf-8');
    res.header('Content-Disposition', 'attachment; filename="nkc-audit-logs.csv"');
    res.send(csv);
  }

  @Delete()
  blockCollectionDelete() {
    return this.auditService.blockDeletion();
  }

  @Delete(':id')
  blockItemDelete() {
    return this.auditService.blockDeletion();
  }
}
