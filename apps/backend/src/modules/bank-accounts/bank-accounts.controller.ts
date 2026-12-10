import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  ForbiddenException,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  Req,
  UseGuards,
  ValidationPipe,
  UsePipes,
} from '@nestjs/common';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { PoliciesGuard } from '../../casl/policies.guard';
import { CheckPolicies } from '../../casl/check-policies.decorator';
import { Action } from '../../casl/action.enum';
import { ActiveBranch } from '../../common/decorators/active-branch.decorator';
import { BankAccountsService } from './bank-accounts.service';
import {
  BankAccountTransactionsQueryDto,
  CreateBankAccountDto,
  UpdateBankAccountDto,
  UpdateBankBalanceDto,
} from './dto/bank-accounts.dto';

@Controller('bank-accounts')
@UseGuards(JwtAuthGuard, PoliciesGuard)
export class BankAccountsController {
  constructor(private readonly bankAccountsService: BankAccountsService) {}

  @Get()
  @CheckPolicies((ability) => ability.can(Action.Read, 'BankAccount'))
  findAll(
    @ActiveBranch() branchId: string,
    @Query('includeInactive') includeInactive?: string,
  ) {
    return this.bankAccountsService.findAll(branchId, includeInactive === 'true');
  }

  @Post()
  @CheckPolicies((ability) => ability.can(Action.Create, 'BankAccount'))
  @UsePipes(new ValidationPipe({ transform: true, whitelist: true, forbidNonWhitelisted: true }))
  create(
    @Body() dto: CreateBankAccountDto,
    @Req() req: any,
    @ActiveBranch() branchId: string,
  ) {
    return this.bankAccountsService.create(dto, req.user, branchId);
  }

  @Patch(':id')
  @CheckPolicies((ability) => ability.can(Action.Update, 'BankAccount'))
  @UsePipes(new ValidationPipe({ transform: true, whitelist: true, forbidNonWhitelisted: true }))
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateBankAccountDto,
    @Req() req: any,
    @ActiveBranch() branchId: string,
  ) {
    return this.bankAccountsService.update(id, dto, req.user, branchId);
  }

  @Patch(':id/balance')
  @CheckPolicies((ability) => ability.can(Action.Update, 'BankAccount'))
  @UsePipes(new ValidationPipe({ transform: true, whitelist: true, forbidNonWhitelisted: true }))
  adjustBalance(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateBankBalanceDto,
    @Req() req: any,
    @ActiveBranch() branchId: string,
  ) {
    const auditContext = {
      ip: req.ip || req.headers?.['x-forwarded-for']?.split(',')[0]?.trim(),
      userAgent: req.headers?.['user-agent'],
    };
    return this.bankAccountsService.adjustBalanceManually(
      id,
      dto,
      req.user,
      branchId,
      auditContext,
    );
  }

  @Get(':id/transactions')
  @CheckPolicies((ability) => ability.can(Action.Read, 'BankAccount'))
  getTransactions(
    @Param('id', ParseUUIDPipe) id: string,
    @Query(new ValidationPipe({ transform: true, whitelist: true }))
    query: BankAccountTransactionsQueryDto,
    @Req() req: any,
    @ActiveBranch() branchId: string,
  ) {
    return this.bankAccountsService.getTransactions(
      id,
      query,
      branchId,
      req.user.role,
    );
  }
}
