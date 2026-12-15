import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  Req,
  UseGuards,
  UsePipes,
} from '@nestjs/common';
import type { FastifyRequest } from 'fastify';
import { ActiveBranch } from '../../common/decorators/active-branch.decorator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { PoliciesGuard } from '../../casl/policies.guard';
import { CheckPolicies } from '../../casl/check-policies.decorator';
import { Action } from '../../casl/action.enum';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe';
import type { JwtPayload } from '../../auth/interfaces/jwt-payload.interface';
import { CashLedgerService } from './cash-ledger.service';
import {
  CashLedgerQuerySchema,
  CreateCashTransactionSchema,
  UpdateCashTransactionSchema,
} from './dto/cash-ledger.dto';
import type {
  CashLedgerQueryDto,
  CreateCashTransactionDto,
  UpdateCashTransactionDto,
} from './dto/cash-ledger.dto';

function extractAuditContext(req: FastifyRequest) {
  const forwarded = req.headers?.['x-forwarded-for'];
  const ip =
    req.ip ||
    (Array.isArray(forwarded) ? forwarded[0] : forwarded?.split(',')[0]?.trim()) ||
    null;
  const userAgent =
    typeof req.headers?.['user-agent'] === 'string' ? req.headers['user-agent'] : null;
  return { ip, userAgent };
}

@Controller('cash-ledger')
@UseGuards(JwtAuthGuard, PoliciesGuard)
export class CashLedgerController {
  constructor(private readonly cashLedgerService: CashLedgerService) {}

  @Get()
  @CheckPolicies((ability) => ability.can(Action.Read, 'CashTransaction'))
  @UsePipes(new ZodValidationPipe(CashLedgerQuerySchema))
  findAll(@ActiveBranch() branchId: string, @Query() query: CashLedgerQueryDto) {
    return this.cashLedgerService.findAll(branchId, query);
  }

  @Post()
  @CheckPolicies(
    (ability) =>
      ability.can(Action.Create, 'CashTransaction') ||
      ability.can(Action.Manage, 'CashTransaction'),
  )
  @UsePipes(new ZodValidationPipe(CreateCashTransactionSchema))
  create(
    @ActiveBranch() branchId: string,
    @Body() body: CreateCashTransactionDto,
    @CurrentUser() user: JwtPayload,
    @Req() req: FastifyRequest,
  ) {
    return this.cashLedgerService.create(branchId, body, user, extractAuditContext(req));
  }

  @Patch(':id')
  @CheckPolicies(
    (ability) =>
      ability.can(Action.Update, 'CashTransaction') ||
      ability.can(Action.Manage, 'CashTransaction'),
  )
  update(
    @ActiveBranch() branchId: string,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body(new ZodValidationPipe(UpdateCashTransactionSchema)) body: UpdateCashTransactionDto,
    @CurrentUser() user: JwtPayload,
    @Req() req: FastifyRequest,
  ) {
    return this.cashLedgerService.update(id, branchId, body, user, extractAuditContext(req));
  }
}
