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
} from '@nestjs/common';
import type { FastifyRequest } from 'fastify';
import { ActiveBranch } from '../../common/decorators/active-branch.decorator';
import { AllowGlobalBranchAccess } from '../../common/decorators/allow-global-branch-access.decorator';
import { AllowTargetBranchOverride } from '../../common/decorators/allow-target-branch-override.decorator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { JwtPayload } from '../../auth/interfaces/jwt-payload.interface';
import { UsersService, CreateUserDto, UpdateUserDto } from './users.service';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { PoliciesGuard } from '../../casl/policies.guard';
import { CheckPolicies } from '../../casl/check-policies.decorator';
import { Action } from '../../casl/action.enum';

@Controller('users')
@UseGuards(JwtAuthGuard, PoliciesGuard)
export class UsersController {
  constructor(private readonly usersService: UsersService) {}

  @Get()
  @CheckPolicies((ability) => ability.can(Action.Read, 'User'))
  async findAll(
    @ActiveBranch() branchId: string,
    @CurrentUser() currentUser: JwtPayload,
    @Query('allBranches') allBranches?: string,
  ) {
    return this.usersService.findAll(branchId, currentUser, allBranches === 'true');
  }

  @Get('roles')
  @AllowGlobalBranchAccess()
  @CheckPolicies((ability) => ability.can(Action.Read, 'Role'))
  async getRoles() {
    return this.usersService.getRoles();
  }

  @Post()
  @AllowTargetBranchOverride()
  @CheckPolicies(
    (ability) => ability.can(Action.Manage, 'User') || ability.can(Action.Create, 'User'),
  )
  async create(
    @ActiveBranch() branchId: string,
    @Body() dto: CreateUserDto,
    @CurrentUser() currentUser: JwtPayload,
    @Req() req: FastifyRequest,
  ) {
    if (currentUser.role !== 'SUPER_ADMIN') {
      dto.branchId = currentUser.branchId;
    } else if (!dto.branchId) {
      dto.branchId = branchId;
    }
    const forwarded = req.headers?.['x-forwarded-for'];
    const ipAddress =
      req.ip ||
      (Array.isArray(forwarded) ? forwarded[0] : forwarded?.split(',')[0]?.trim()) ||
      null;
    const userAgent =
      typeof req.headers?.['user-agent'] === 'string' ? req.headers['user-agent'] : null;

    return this.usersService.create(dto, currentUser, { ipAddress, userAgent });
  }

  @Patch(':id')
  @AllowTargetBranchOverride()
  @CheckPolicies(
    (ability) => ability.can(Action.Manage, 'User') || ability.can(Action.Update, 'User'),
  )
  async update(
    @ActiveBranch() branchId: string,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: UpdateUserDto,
    @CurrentUser() currentUser: JwtPayload,
  ) {
    return this.usersService.update(id, dto, branchId, currentUser);
  }

  @Patch(':id/status')
  @CheckPolicies(
    (ability) => ability.can(Action.Manage, 'User') || ability.can(Action.Update, 'User'),
  )
  async toggleStatus(
    @ActiveBranch() branchId: string,
    @Param('id', new ParseUUIDPipe()) id: string,
    @CurrentUser() currentUser: JwtPayload,
  ) {
    return this.usersService.toggleStatus(id, branchId, currentUser);
  }
}
