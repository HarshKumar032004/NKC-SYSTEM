import {
  CallHandler,
  ExecutionContext,
  Injectable,
  NestInterceptor,
} from '@nestjs/common';
import { AuditAction } from '@prisma/client';
import { Observable } from 'rxjs';
import { tap } from 'rxjs/operators';
import { FastifyRequest } from 'fastify';
import { tenantAls } from '../../common/tenant/tenant.context';
import { AuditService } from './audit.service';
import { classifyHttpAuditEvent, maskEmailForAudit } from './audit.sanitizer';

@Injectable()
export class ActivityAuditInterceptor implements NestInterceptor {
  constructor(private readonly auditService: AuditService) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<any> {
    if (context.getType() !== 'http') {
      return next.handle();
    }

    const req = context.switchToHttp().getRequest<FastifyRequest & { user?: any; activeBranchId?: string }>();
    const method = (req.method || 'GET').toUpperCase();
    if (!['POST', 'PUT', 'PATCH', 'DELETE'].includes(method)) {
      return next.handle();
    }

    const url = req.url || '/';
    const body = (req.body && typeof req.body === 'object' ? req.body : undefined) as
      | Record<string, unknown>
      | undefined;
    const params = (req.params && typeof req.params === 'object' ? req.params : undefined) as
      | Record<string, unknown>
      | undefined;
    const ipAddress = req.ip;
    const userAgent =
      typeof req.headers['user-agent'] === 'string' ? req.headers['user-agent'] : undefined;

    return next.handle().pipe(
      tap({
        next: (response) => {
          const respObj =
            response && typeof response === 'object' && !Buffer.isBuffer(response)
              ? (response as Record<string, unknown>)
              : undefined;
          const classification = classifyHttpAuditEvent(method, url, body, respObj);
          if (classification.skip) return;

          const user = req.user ?? (respObj?.user as Record<string, unknown> | undefined);
          const resolvedBranchId =
            req.activeBranchId ??
            tenantAls.getStore()?.branchId ??
            (typeof user?.branchId === 'string' ? user.branchId : null) ??
            (typeof respObj?.branchId === 'string' ? respObj.branchId : null);

          const entityId =
            respObj?.id ||
            (respObj?.teacherProfile as any)?.id ||
            (respObj?.issuance as any)?.id ||
            params?.id ||
            params?.studentId ||
            params?.examId ||
            user?.id ||
            user?.sub ||
            'ACTION';

          const studentPathMatch = /^\/(?:api\/v\d+\/)?students\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})(?:\/|$)/i.exec(
            url.split('?')[0] || '',
          );
          const resolvedStudentId =
            (typeof respObj?.studentId === 'string' && respObj.studentId) ||
            (typeof body?.studentId === 'string' && body.studentId) ||
            (typeof params?.studentId === 'string' && params.studentId) ||
            studentPathMatch?.[1] ||
            null;

          void this.auditService.record({
            userId: (user?.id ?? user?.sub ?? null) as string | null,
            branchId: resolvedBranchId,
            studentId: resolvedStudentId,
            branchName: typeof user?.branchName === 'string' ? user.branchName : null,
            actorName:
              typeof user?.name === 'string' && user.name.trim()
                ? user.name
                : typeof user?.email === 'string'
                  ? user.email
                  : null,
            actorRole: typeof user?.role === 'string' ? user.role : null,
            module: classification.module,
            action: classification.action,
            entity: classification.entity,
            entityId: String(entityId),
            summary: classification.summary,
            newData: respObj ?? body ?? undefined,
            metadata: { method, path: url.split('?')[0] },
            ipAddress,
            userAgent,
          });
        },
        error: (err) => {
          const cleanUrl = url.split('?')[0] || '';
          if (cleanUrl.includes('/auth/login') || cleanUrl.includes('/auth/mfa/verify')) {
            const emailHint =
              typeof body?.email === 'string' ? maskEmailForAudit(body.email) : 'unknown user';
            void this.auditService.record({
              userId: null,
              branchId: null,
              module: 'AUTH',
              action: AuditAction.SECURITY,
              entity: 'AuthSession',
              entityId: 'FAILED_AUTH',
              summary: `Failed login/MFA attempt for ${emailHint}`,
              metadata: {
                method,
                path: cleanUrl,
                reason: err instanceof Error ? err.message : 'Unauthorized',
              },
              ipAddress,
              userAgent,
            });
          }
        },
      }),
    );
  }
}
