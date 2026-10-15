import { createParamDecorator, ExecutionContext, ForbiddenException, BadRequestException } from '@nestjs/common';

export function getActiveBranchFromContext(
  data: { requiredForSuperAdmin?: boolean } | undefined,
  ctx: ExecutionContext,
): string | undefined {
  const request = ctx.switchToHttp().getRequest();
  const user = request.user;
  
  if (!user) {
    throw new ForbiddenException('User not authenticated');
  }

  const isSuperAdmin = user.role === 'SUPER_ADMIN';

  // Prioritize authoritative request.activeBranchId set by TenantInterceptor
  let resolvedBranchId = request.activeBranchId;

  if (!resolvedBranchId) {
    const candidates = [
      request.headers?.['x-branch-id'],
      request.query?.branchId,
      request.body?.branchId,
      request.params?.branchId,
    ]
      .filter((v): v is string => typeof v === 'string' && v.trim().length > 0)
      .map((v) => v.trim());

    const distinct = Array.from(new Set(candidates));
    if (distinct.length > 1) {
      throw new BadRequestException(
        'Conflicting branch identifiers supplied in request (header, query, body, or params)',
      );
    }
    if (distinct.length === 1) {
      resolvedBranchId = distinct[0];
    }
  }
  
  if (isSuperAdmin) {
    if (!resolvedBranchId && data?.requiredForSuperAdmin !== false) {
      throw new BadRequestException(
        'SUPER_ADMIN must explicitly provide an active branch for this operation via x-branch-id header or request context',
      );
    }
    return resolvedBranchId;
  }
  
  // Normal users are restricted to their assigned branch.
  // If they attempt to explicitly request a different branch, reject it.
  if (resolvedBranchId && resolvedBranchId !== user.branchId) {
    throw new ForbiddenException('You cannot access data outside your assigned branch');
  }
  
  return user.branchId;
}

export const ActiveBranch = createParamDecorator(getActiveBranchFromContext);
