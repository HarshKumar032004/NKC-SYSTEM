import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import {
  CreateNotificationTemplateDto,
  UpdateNotificationTemplateDto,
} from './notifications.dto';

function isMetadataRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function isNotificationRead(metadata: unknown): boolean {
  if (!isMetadataRecord(metadata)) {
    return false;
  }
  return metadata.isRead === true || typeof metadata.readAt === 'string';
}

function withReadMetadata(metadata: unknown, readAt: string): Prisma.InputJsonValue {
  const base = isMetadataRecord(metadata) ? { ...metadata } : {};
  return {
    ...base,
    isRead: true,
    readAt,
  } as Prisma.InputJsonValue;
}

function formatNotification<T extends { metadata: unknown }>(notification: T) {
  const meta = isMetadataRecord(notification.metadata) ? notification.metadata : null;
  const isRead = isNotificationRead(meta);
  const readAt = typeof meta?.readAt === 'string' ? meta.readAt : null;

  return {
    ...notification,
    isRead,
    readAt,
  };
}

/**
 * Service handling user in-app notifications and branch-scoped notification templates.
 */
@Injectable()
export class NotificationsService {
  constructor(private readonly prisma: PrismaService) {}

  async getMyNotifications(userId: string, branchId: string) {
    const records = await this.prisma.notification.findMany({
      where: {
        recipientId: userId,
        branchId,
      },
      orderBy: { createdAt: 'desc' },
      take: 50,
    });

    let unreadCount: number;
    if (records.length < 50) {
      unreadCount = records.reduce(
        (count, item) => (isNotificationRead(item.metadata) ? count : count + 1),
        0,
      );
    } else {
      const allStatuses = await this.prisma.notification.findMany({
        where: {
          recipientId: userId,
          branchId,
        },
        select: { metadata: true },
      });
      unreadCount = allStatuses.reduce(
        (count, item) => (isNotificationRead(item.metadata) ? count : count + 1),
        0,
      );
    }

    return {
      notifications: records.map(formatNotification),
      unreadCount,
    };
  }

  async markAsRead(id: string, userId: string, branchId: string) {
    const notification = await this.prisma.notification.findFirst({
      where: {
        id,
        recipientId: userId,
        branchId,
      },
    });

    if (!notification) {
      throw new NotFoundException('Notification not found');
    }

    if (isNotificationRead(notification.metadata)) {
      return formatNotification(notification);
    }

    const updated = await this.prisma.notification.update({
      where: { id: notification.id },
      data: {
        metadata: withReadMetadata(notification.metadata, new Date().toISOString()),
      },
    });

    return formatNotification(updated);
  }

  async markAllAsRead(userId: string, branchId: string) {
    const candidates = await this.prisma.notification.findMany({
      where: {
        recipientId: userId,
        branchId,
      },
      select: {
        id: true,
        metadata: true,
      },
    });

    const unread = candidates.filter((item) => !isNotificationRead(item.metadata));
    if (unread.length === 0) {
      return { updatedCount: 0 };
    }

    const readAt = new Date().toISOString();
    await this.prisma.$transaction(
      unread.map((item) =>
        this.prisma.notification.update({
          where: { id: item.id },
          data: {
            metadata: withReadMetadata(item.metadata, readAt),
          },
        }),
      ),
    );

    return { updatedCount: unread.length };
  }

  async listTemplates(branchId: string) {
    return this.prisma.notificationTemplate.findMany({
      where: { branchId },
      orderBy: [{ isArchived: 'asc' }, { code: 'asc' }, { channel: 'asc' }],
    });
  }

  async createTemplate(branchId: string, dto: CreateNotificationTemplateDto) {
    const existing = await this.prisma.notificationTemplate.findFirst({
      where: {
        branchId,
        code: dto.code,
        channel: dto.channel,
      },
      select: { id: true },
    });

    if (existing) {
      throw new ConflictException(
        `A template with code "${dto.code}" for channel "${dto.channel}" already exists in this branch.`,
      );
    }

    return this.prisma.notificationTemplate.create({
      data: {
        branchId,
        code: dto.code,
        channel: dto.channel,
        subject: dto.subject ?? null,
        bodyTemplate: dto.bodyTemplate,
        isArchived: dto.isArchived ?? false,
      },
    });
  }

  async updateTemplate(
    id: string,
    branchId: string,
    dto: UpdateNotificationTemplateDto,
  ) {
    const existing = await this.prisma.notificationTemplate.findFirst({
      where: { id, branchId },
    });

    if (!existing) {
      throw new NotFoundException('Notification template not found');
    }

    const nextCode = dto.code ?? existing.code;
    const nextChannel = dto.channel ?? existing.channel;

    if (nextCode !== existing.code || nextChannel !== existing.channel) {
      const duplicate = await this.prisma.notificationTemplate.findFirst({
        where: {
          branchId,
          code: nextCode,
          channel: nextChannel,
          id: { not: existing.id },
        },
        select: { id: true },
      });

      if (duplicate) {
        throw new ConflictException(
          `A template with code "${nextCode}" for channel "${nextChannel}" already exists in this branch.`,
        );
      }
    }

    const updateData: Prisma.NotificationTemplateUncheckedUpdateInput = {};
    if (dto.code !== undefined) updateData.code = dto.code;
    if (dto.channel !== undefined) updateData.channel = dto.channel;
    if (dto.subject !== undefined) updateData.subject = dto.subject || null;
    if (dto.bodyTemplate !== undefined) updateData.bodyTemplate = dto.bodyTemplate;
    if (dto.isArchived !== undefined) updateData.isArchived = dto.isArchived;

    return this.prisma.notificationTemplate.update({
      where: { id: existing.id },
      data: updateData,
    });
  }

  async deleteTemplate(id: string, branchId: string) {
    const existing = await this.prisma.notificationTemplate.findFirst({
      where: { id, branchId },
      select: { id: true },
    });

    if (!existing) {
      throw new NotFoundException('Notification template not found');
    }

    await this.prisma.notificationTemplate.delete({
      where: { id: existing.id },
    });

    return { deleted: true, id: existing.id };
  }
}
