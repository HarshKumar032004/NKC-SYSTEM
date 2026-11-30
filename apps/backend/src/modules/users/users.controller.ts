import { Controller, Get, Post, Patch, Body, Param, UseGuards } from '@nestjs/common';
import { ActiveBranch } from '../../common/decorators/active-branch.decorator';
import { AllowGlobalBranchAccess } from '../../common/decorators/allow-global-branch-access.decorator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { JwtPayload } from '../../auth/interfaces/jwt-payload.interface';
import { UsersService, CreateUserDto } from './users.service';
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
  async findAll(@ActiveBranch() branchId: string) {
    return this.usersService.findAll(branchId);
  }

  @Get('roles')
  @AllowGlobalBranchAccess()
  @CheckPolicies((ability) => ability.can(Action.Read, 'Role'))
  async getRoles() {
    return this.usersService.getRoles();
  }

  @Post()
  @CheckPolicies((ability) => ability.can(Action.Manage, 'User'))
  async create(
    @ActiveBranch() branchId: string,
    @Body() dto: CreateUserDto,
    @CurrentUser() currentUser: JwtPayload,
  ) {
    // Force the branchId to be the one the admin is currently managing
    dto.branchId = branchId;
    return this.usersService.create(dto, currentUser);
  }

  @Patch(':id/status')
  @CheckPolicies((ability) => ability.can(Action.Manage, 'User'))
  async toggleStatus(
    @ActiveBranch() branchId: string,
    @Param('id') id: string,
    @CurrentUser() currentUser: JwtPayload,
  ) {
    return this.usersService.toggleStatus(id, branchId, currentUser);
  }
}
