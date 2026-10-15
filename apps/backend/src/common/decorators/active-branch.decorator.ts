import { createParamDecorator, ExecutionContext, ForbiddenException, BadRequestException } from '@nestjs/common';

export const ActiveBranch = createParamDecorator(
  (data: { requiredForSuperAdmin?: boolean } | undefined, ctx: ExecutionContext) => {
    const request = ctx.switchToHttp().getRequest();
    const user = request.user;
    
    if (!user) {
      throw new ForbiddenException('User not authenticated');
    }

    const isSuperAdmin = user.role === 'SUPER_ADMIN';
    const reqBranchId = request.query?.branchId || request.body?.branchId || request.params?.branchId;
    
    if (isSuperAdmin) {
      // Prompt requirement: "SuperAdmin must use an explicit active branch context when operating on branch-scoped data. Prevent accidental mixed-branch responses when branchId is omitted."
      if (!reqBranchId && data?.requiredForSuperAdmin !== false) {
        throw new BadRequestException('SUPER_ADMIN must explicitly provide a branchId in query, body, or params context');
      }
      // If it's explicitly not required, they can get undefined (global query)
      return reqBranchId;
    }
    
    // Normal users are restricted to their assigned branch.
    // If they attempt to explicitly request a different branch, reject it.
    if (reqBranchId && reqBranchId !== user.branchId) {
      throw new ForbiddenException('You cannot access data outside your assigned branch');
    }
    
    return user.branchId;
  },
);
