import {
  CallHandler,
  ExecutionContext,
  Injectable,
  NestInterceptor,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { Observable } from 'rxjs';
import { tap } from 'rxjs/operators';
import { FastifyRequest } from 'fastify';
import { AUDIT_META_KEY, AuditMetadata } from '../decorators/audit.decorator';
import { User } from '@prisma/client';

export interface AuditLogEvent {
  userId?: string;
  action: string;
  entity: string;
  entityId: string;
  ipAddress?: string;
  userAgent?: string;
  newData?: any;
}

@Injectable()
export class AuditInterceptor implements NestInterceptor {
  constructor(
    private readonly reflector: Reflector,
    private readonly eventEmitter: EventEmitter2,
  ) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<any> {
    const auditMeta = this.reflector.get<AuditMetadata>(
      AUDIT_META_KEY,
      context.getHandler(),
    );

    if (!auditMeta) {
      return next.handle();
    }

    const req = context.switchToHttp().getRequest<FastifyRequest>();
    const user = (req as any).user as User | undefined;
    const ipAddress = req.ip;
    const userAgent = req.headers['user-agent'];

    return next.handle().pipe(
      tap((response) => {
        // Attempt to extract entityId from response (e.g. created object),
        // or fallback to route params (e.g. updated/deleted object)
        const entityId =
          response?.id ||
          (req.params as any)?.id ||
          'UNKNOWN';

        const event: AuditLogEvent = {
          userId: user?.id,
          action: auditMeta.action,
          entity: auditMeta.entity,
          entityId: String(entityId),
          ipAddress,
          userAgent,
          newData: response || null,
        };

        this.eventEmitter.emit('audit.log', event);
      }),
    );
  }
}
