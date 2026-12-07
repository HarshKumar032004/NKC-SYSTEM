import { Body, Controller, ForbiddenException, Get, Patch, UseGuards } from '@nestjs/common';
import { Action } from '../../casl/action.enum';
import { CheckPolicies } from '../../casl/check-policies.decorator';
import { PoliciesGuard } from '../../casl/policies.guard';
import { ActiveBranch } from '../../common/decorators/active-branch.decorator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { UpdateInstituteSettingsDto } from './settings.dto';
import { SettingsService } from './settings.service';

@UseGuards(JwtAuthGuard)
@Controller('settings')
export class SettingsController {
  constructor(private readonly settingsService: SettingsService) {}

  @Get('institute')
  async getInstituteSettings(@ActiveBranch() branchId: string, @CurrentUser() user: any) {
    if (!user || user.role === 'STUDENT') {
      throw new ForbiddenException('You do not have permission to view institute settings.');
    }
    return this.settingsService.getInstituteSettings(branchId);
  }

  @Patch('institute')
  @UseGuards(PoliciesGuard)
  @CheckPolicies(
    (ability) =>
      ability.can(Action.Manage, 'InstituteSettings') ||
      ability.can(Action.Update, 'InstituteSettings') ||
      ability.can(Action.Manage, 'all'),
  )
  async updateInstituteSettings(
    @ActiveBranch() branchId: string,
    @Body() dto: UpdateInstituteSettingsDto,
    @CurrentUser() user: any,
  ) {
    return this.settingsService.updateInstituteSettings(branchId, dto, user);
  }
}
