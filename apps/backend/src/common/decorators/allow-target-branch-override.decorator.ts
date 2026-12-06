import { SetMetadata } from '@nestjs/common';

export const ALLOW_TARGET_BRANCH_OVERRIDE_KEY = 'allow_target_branch_override';

/**
 * Decorator authorizing SUPER_ADMIN to supply an explicit `body.branchId`
 * different from the active workspace `x-branch-id` / `query.branchId`
 * (e.g., cross-branch staff account creation or transfer).
 */
export const AllowTargetBranchOverride = () =>
  SetMetadata(ALLOW_TARGET_BRANCH_OVERRIDE_KEY, true);
