import { SetMetadata } from '@nestjs/common';

export const ALLOW_GLOBAL_BRANCH_ACCESS_KEY = 'allow_global_branch_access';

/**
 * Decorator to explicitly authorize global (cross-branch or branchless) access
 * for SUPER_ADMIN on designated read-only directories or global administration routes.
 */
export const AllowGlobalBranchAccess = () => SetMetadata(ALLOW_GLOBAL_BRANCH_ACCESS_KEY, true);
