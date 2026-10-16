import { Controller, Get, Param, UseGuards, ParseUUIDPipe } from '@nestjs/common';
import { ActiveBranch } from '../../common/decorators/active-branch.decorator';
import { PrivacyService } from './privacy.service';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { PoliciesGuard } from '../../casl/policies.guard';
import { CheckPolicies } from '../../casl/check-policies.decorator';
import { Action } from '../../casl/action.enum';
import { AppAbility } from '../../casl/casl-ability.factory';

@Controller('privacy')
@UseGuards(JwtAuthGuard, PoliciesGuard)
export class PrivacyController {
  constructor(private readonly privacyService: PrivacyService) {}

  @Get('export/:studentId')
  @CheckPolicies((ability: AppAbility) => ability.can(Action.Read, 'Student'))
  async exportPii(
    @Param('studentId', new ParseUUIDPipe()) studentId: string,
    @ActiveBranch() branchId: string,
  ) {
    return this.privacyService.exportStudentPii(studentId, branchId);
  }
}
