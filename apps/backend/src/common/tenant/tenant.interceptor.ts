import {
  CallHandler,
  ExecutionContext,
  Injectable,
  NestInterceptor,
  BadRequestException,
  ForbiddenException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Observable } from 'rxjs';
import { tenantAls } from './tenant.context';
import { PrismaService } from '../../prisma/prisma.service';
import { ALLOW_GLOBAL_BRANCH_ACCESS_KEY } from '../decorators/allow-global-branch-access.decorator';
import { ALLOW_TARGET_BRANCH_OVERRIDE_KEY } from '../decorators/allow-target-branch-override.decorator';
import { getCachedActiveBranch, setCachedActiveBranch } from '../cache/hot-lookup-cache';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

@Injectable()
export class TenantInterceptor implements NestInterceptor {
  constructor(
    private readonly prisma?: PrismaService,
    private readonly reflector?: Reflector,
  ) {}

  async intercept(context: ExecutionContext, next: CallHandler): Promise<Observable<any>> {
    const request = context.switchToHttp().getRequest();
    const user = request.user;
    const requestId = request.id;

    // Unauthenticated requests (e.g. public health probes or login)
    if (!user) {
      return tenantAls.run({ requestId }, () => next.handle());
    }

    // 1. Reject array-valued branch identifiers (e.g., ?branchId=a&branchId=b)
    const headerBranchId = request.headers?.['x-branch-id'];
    const queryBranchId = request.query?.branchId;
    const bodyBranchId = request.body?.branchId;
    const paramBranchId = request.params?.branchId;

    if (
      Array.isArray(headerBranchId) ||
      Array.isArray(queryBranchId) ||
      Array.isArray(bodyBranchId) ||
      Array.isArray(paramBranchId)
    ) {
      throw new BadRequestException('Multiple branchId values are not allowed');
    }

    const allowTargetBranchOverride =
      user.role === 'SUPER_ADMIN' &&
      this.reflector?.getAllAndOverride<boolean>(ALLOW_TARGET_BRANCH_OVERRIDE_KEY, [
        context.getHandler(),
        context.getClass(),
      ]) === true;

    const normalizedBodyBranchId =
      typeof bodyBranchId === 'string' && bodyBranchId.trim().length > 0
        ? bodyBranchId.trim()
        : undefined;

    if (normalizedBodyBranchId && !UUID_REGEX.test(normalizedBodyBranchId)) {
      throw new BadRequestException('Invalid branch ID format: must be a valid UUID');
    }

    const rawCandidates = allowTargetBranchOverride
      ? [headerBranchId, queryBranchId, paramBranchId]
      : [headerBranchId, queryBranchId, bodyBranchId, paramBranchId];

    const candidates = rawCandidates
      .filter((v): v is string => typeof v === 'string' && v.trim().length > 0)
      .map((v) => v.trim());

    // 2. Reject conflicting branch identifiers
    const distinctCandidates = Array.from(new Set(candidates));
    if (distinctCandidates.length > 1) {
      throw new BadRequestException(
        'Conflicting branch identifiers supplied in request (header, query, body, or params)',
      );
    }

    const requestedBranchId =
      distinctCandidates.length === 1
        ? distinctCandidates[0]
        : allowTargetBranchOverride
          ? normalizedBodyBranchId
          : undefined;

    // 3. Validate UUID syntax
    if (requestedBranchId && !UUID_REGEX.test(requestedBranchId)) {
      throw new BadRequestException('Invalid branch ID format: must be a valid UUID');
    }

    // 4. Role-based tenant evaluation & RLS context binding
    if (user.role === 'SUPER_ADMIN') {
      if (requestedBranchId) {
        const branch = await this.findActiveBranch(requestedBranchId, requestId);
        if (this.prisma && !branch) {
          throw new BadRequestException('Active branch does not exist');
        }

        request.activeBranchId = requestedBranchId;
        return tenantAls.run(
          {
            branchId: requestedBranchId,
            bypassRls: true,
            requestId,
          },
          () => next.handle(),
        );
      }

      // No active branch provided by SUPER_ADMIN: check if global mode is explicitly authorized
      const isGlobalAllowed = this.reflector
        ? this.reflector.getAllAndOverride<boolean>(ALLOW_GLOBAL_BRANCH_ACCESS_KEY, [
            context.getHandler(),
            context.getClass(),
          ]) === true
        : false;

      if (isGlobalAllowed) {
        request.activeBranchId = undefined;
        return tenantAls.run(
          {
            branchId: undefined,
            bypassRls: true,
            requestId,
          },
          () => next.handle(),
        );
      }

      // Rejection of omitted active branch on branch-scoped operations
      throw new BadRequestException(
        'SUPER_ADMIN must explicitly provide an active branch for this operation via x-branch-id header or request context',
      );
    }

    // Non-SUPER_ADMIN staff users
    if (requestedBranchId && requestedBranchId !== user.branchId) {
      throw new ForbiddenException('You cannot access data outside your assigned branch');
    }

    if (!user.branchId) {
      throw new ForbiddenException('Assigned branch is required');
    }

    const assignedBranch = await this.findActiveBranch(user.branchId, requestId);
    if (this.prisma && !assignedBranch) {
      throw new ForbiddenException('Assigned branch is inactive or does not exist');
    }

    request.activeBranchId = user.branchId;
    return tenantAls.run(
      {
        branchId: user.branchId,
        bypassRls: false,
        requestId,
      },
      () => next.handle(),
    );
  }

  /**
   * Verifies that the target branch exists and is active under its own tenant context.
   */
  private async findActiveBranch(branchId: string, requestId?: string): Promise<{ id: string } | null> {
    if (!this.prisma) {
      return null;
    }

    const cached = getCachedActiveBranch(this.prisma, branchId);
    if (cached) {
      return cached;
    }

    const branch = await tenantAls.run(
      { branchId, bypassRls: false, requestId },
      async () => {
        return (this.prisma!.branch as any).findFirst
          ? (this.prisma!.branch as any).findFirst({
              where: { id: branchId, isActive: true },
              select: { id: true },
            })
          : (this.prisma!.branch as any).findUnique({
              where: { id: branchId },
              select: { id: true },
            });
      },
    );

    if (branch?.id) {
      setCachedActiveBranch(this.prisma, branchId, { id: branch.id });
    }
    return branch;
  }
}
