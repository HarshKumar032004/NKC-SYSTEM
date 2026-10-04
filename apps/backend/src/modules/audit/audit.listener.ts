import { Injectable, Logger } from '@nestjs/common';
import { OnEvent } from '@nestjs/event-emitter';
import { PrismaService } from '../../prisma/prisma.service';
import { AuditLogEvent } from '../../common/interceptors/audit.interceptor';
import { AuditAction } from '@prisma/client';

@Injectable()
export class AuditListener {
  private readonly logger = new Logger(AuditListener.name);

  constructor(private readonly prisma: PrismaService) {}

  @OnEvent('audit.log', { async: true })
  async handleAuditLogEvent(event: AuditLogEvent) {
    try {
      // Create a background audit log record
      await this.prisma.auditLog.create({
        data: {
          userId: event.userId,
          action: event.action as AuditAction,
          entity: event.entity,
          entityId: event.entityId,
          ipAddress: event.ipAddress,
          userAgent: event.userAgent,
          newData: event.newData ? JSON.parse(JSON.stringify(event.newData)) : undefined,
        },
      });
    } catch (error) {
      // Log the error but do NOT throw to prevent crashing the request lifecycle
      this.logger.error(
        `Failed to persist audit log for entity ${event.entity} [${event.entityId}]: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
    }
  }
}
