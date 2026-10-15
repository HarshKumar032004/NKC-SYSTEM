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

    // 1. Gather branch candidates from all supported locations
    const headerBranchId = request.headers?.['x-branch-id'];
    const queryBranchId = request.query?.branchId;
    const bodyBranchId = request.body?.branchId;
    const paramBranchId = request.params?.branchId;

    const rawCandidates = [headerBranchId, queryBranchId, bodyBranchId, paramBranchId];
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

    const requestedBranchId = distinctCandidates.length === 1 ? distinctCandidates[0] : undefined;

    // 3. Validate UUID syntax
    if (requestedBranchId && !UUID_REGEX.test(requestedBranchId)) {
      throw new BadRequestException('Invalid branch ID format: must be a valid UUID');
    }

    // 4. Role-based tenant evaluation & RLS context binding
    if (user.role === 'SUPER_ADMIN') {
      if (requestedBranchId) {
        // Asynchronously verify branch existence in database
        if (this.prisma) {
          const branch = await this.prisma.branch.findUnique({
            where: { id: requestedBranchId },
            select: { id: true },
          });
          if (!branch) {
            throw new BadRequestException('Active branch does not exist');
          }
        }

        request.activeBranchId = requestedBranchId;
        return tenantAls.run(
          {
            branchId: requestedBranchId,
            bypassRls: false,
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
}
