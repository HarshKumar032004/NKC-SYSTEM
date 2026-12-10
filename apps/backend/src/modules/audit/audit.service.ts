import { ForbiddenException, Injectable, Logger } from '@nestjs/common';
import { AuditAction, Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { tenantAls } from '../../common/tenant/tenant.context';
import { sanitizeAuditPayload } from './audit.sanitizer';

export interface RecordAuditParams {
  userId?: string | null;
  branchId?: string | null;
  studentId?: string | null;
  branchName?: string | null;
  actorName?: string | null;
  actorRole?: string | null;
  module: string;
  action: AuditAction;
  entity: string;
  entityId: string;
  summary: string;
  oldData?: unknown;
  newData?: unknown;
  metadata?: unknown;
  ipAddress?: string | null;
  userAgent?: string | null;
}

export interface QueryAuditLogsFilter {
  targetBranchId?: string;
  module?: string;
  action?: AuditAction;
  actorId?: string;
  studentId?: string;
  entity?: string;
  fromDate?: string;
  toDate?: string;
  search?: string;
  page?: number;
  limit?: number;
}

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function normalizeUuid(value?: string | null): string | null {
  const trimmed = value?.trim();
  return trimmed && UUID_REGEX.test(trimmed) ? trimmed : null;
}

function escapeCsvCell(value: unknown): string {
  const str = String(value ?? '');
  const trimmed = str.trimStart();
  const safe =
    trimmed.startsWith('=') ||
    trimmed.startsWith('+') ||
    trimmed.startsWith('-') ||
    trimmed.startsWith('@') ||
    trimmed.startsWith('\t') ||
    trimmed.startsWith('\r')
      ? `'${str}`
      : str;
  return `"${safe.replace(/"/g, '""')}"`;
}

@Injectable()
export class AuditService {
  private readonly logger = new Logger(AuditService.name);

  constructor(private readonly prisma: PrismaService) {}

  async record(params: RecordAuditParams): Promise<void> {
    try {
      const store = tenantAls.getStore();
      const effectiveBranchId = params.branchId ?? store?.branchId ?? null;

      const write = async () => {
        const needsBranch =
          !params.branchName && Boolean(effectiveBranchId) && Boolean((this.prisma as any).branch?.findUnique);
        const needsActor =
          !params.actorName && Boolean(params.userId) && Boolean((this.prisma as any).user?.findUnique);

        const [branch, user] = await Promise.all([
          needsBranch && effectiveBranchId
            ? this.prisma.branch
                .findUnique({
                  where: { id: effectiveBranchId },
                  select: { name: true },
                })
                .catch(() => null)
            : Promise.resolve(null),
          needsActor && params.userId
            ? this.prisma.user
                .findUnique({
                  where: { id: params.userId },
                  select: { name: true, email: true },
                })
                .catch(() => null)
            : Promise.resolve(null),
        ]);

        const resolvedBranchName = params.branchName ?? branch?.name ?? null;
        const resolvedActorName = params.actorName ?? user?.name ?? user?.email ?? null;
        const resolvedStudentId =
          normalizeUuid(params.studentId) ??
          (params.entity === 'Student' ? normalizeUuid(params.entityId) : null);

        await this.prisma.auditLog.create({
          data: {
            userId: params.userId ?? null,
            branchId: effectiveBranchId,
            ...(resolvedStudentId ? { studentId: resolvedStudentId } : {}),
            branchName: resolvedBranchName,
            actorName: resolvedActorName,
            actorRole: params.actorRole ?? null,
            module: params.module,
            action: params.action,
            entity: params.entity,
            entityId: String(params.entityId || 'SYSTEM').slice(0, 100),
            summary: params.summary.slice(0, 500),
            oldData:
              params.oldData !== undefined
                ? (sanitizeAuditPayload(params.oldData) as Prisma.InputJsonValue)
                : undefined,
            newData:
              params.newData !== undefined
                ? (sanitizeAuditPayload(params.newData) as Prisma.InputJsonValue)
                : undefined,
            metadata:
              params.metadata !== undefined
                ? (sanitizeAuditPayload(params.metadata) as Prisma.InputJsonValue)
                : undefined,
            ipAddress: params.ipAddress ?? null,
            userAgent: params.userAgent ?? null,
          },
        });
      };

      const canReuseStore =
        store &&
        (effectiveBranchId
          ? store.bypassRls === true || store.branchId === effectiveBranchId
          : store.bypassRls === true);

      if (canReuseStore) {
        await write();
      } else {
        await tenantAls.run(
          {
            branchId: effectiveBranchId ?? undefined,
            bypassRls: !effectiveBranchId || Boolean(store?.bypassRls),
            requestId: store?.requestId ?? `audit-${Date.now()}`,
          },
          write,
        );
      }
    } catch (error) {
      this.logger.warn(
        `Failed to record audit event [${params.module}:${params.entity}]: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
    }
  }

  private assertAuditAccess(user: { role?: string; branchId?: string }, targetBranchId?: string) {
    if (!user || (user.role !== 'SUPER_ADMIN' && user.role !== 'BRANCH_ADMIN')) {
      throw new ForbiddenException('Only Super Admin or Branch Admin can inspect activity audit logs.');
    }
    if (
      user.role === 'BRANCH_ADMIN' &&
      targetBranchId &&
      targetBranchId !== 'ALL' &&
      targetBranchId !== user.branchId
    ) {
      throw new ForbiddenException('Branch Admins can only view audit logs for their assigned branch.');
    }
  }

  private buildWhereClause(
    user: { role?: string; branchId?: string },
    filter: QueryAuditLogsFilter,
  ): Prisma.AuditLogWhereInput {
    const where: Prisma.AuditLogWhereInput = {};

    if (user.role === 'SUPER_ADMIN') {
      if (filter.targetBranchId && filter.targetBranchId !== 'ALL') {
        where.branchId = filter.targetBranchId;
      }
    } else {
      where.branchId = user.branchId;
    }

    if (filter.module && filter.module !== 'ALL') {
      where.module = filter.module;
    }

    if (filter.action) {
      where.action = filter.action;
    }

    if (filter.actorId) {
      where.userId = filter.actorId;
    }

    if (filter.studentId) {
      where.studentId = filter.studentId;
    }

    if (filter.entity) {
      where.entity = filter.entity;
    }

    if (filter.fromDate || filter.toDate) {
      const createdAt: Prisma.DateTimeFilter = {};
      if (filter.fromDate) {
        const start = new Date(filter.fromDate);
        if (!Number.isNaN(start.getTime())) {
          createdAt.gte = start;
        }
      }
      if (filter.toDate) {
        const end = new Date(filter.toDate);
        if (!Number.isNaN(end.getTime())) {
          end.setUTCHours(23, 59, 59, 999);
          createdAt.lte = end;
        }
      }
      if (Object.keys(createdAt).length > 0) {
        where.createdAt = createdAt;
      }
    }

    const q = filter.search?.trim();
    if (q) {
      where.OR = [
        { summary: { contains: q, mode: 'insensitive' } },
        { actorName: { contains: q, mode: 'insensitive' } },
        { branchName: { contains: q, mode: 'insensitive' } },
        { entity: { contains: q, mode: 'insensitive' } },
        { entityId: { contains: q, mode: 'insensitive' } },
        { student: { firstName: { contains: q, mode: 'insensitive' } } },
        { student: { lastName: { contains: q, mode: 'insensitive' } } },
        { student: { enrollmentNumber: { contains: q, mode: 'insensitive' } } },
      ];
    }

    return where;
  }

  async findAll(
    user: { role?: string; branchId?: string },
    filter: QueryAuditLogsFilter,
  ) {
    this.assertAuditAccess(user, filter.targetBranchId);

    const page = Math.max(1, Number(filter.page || 1));
    const limit = Math.min(100, Math.max(1, Number(filter.limit || 25)));
    const skip = (page - 1) * limit;
    const where = this.buildWhereClause(user, filter);

    const runQuery = async () => {
      const todayStart = new Date();
      todayStart.setUTCHours(0, 0, 0, 0);

      const baseScopeWhere: Prisma.AuditLogWhereInput =
        user.role === 'SUPER_ADMIN'
          ? filter.targetBranchId && filter.targetBranchId !== 'ALL'
            ? { branchId: filter.targetBranchId }
            : {}
          : { branchId: user.branchId };

      const [logs, total, todayEvents, securityEvents, actorsGroup] = await Promise.all([
        this.prisma.auditLog.findMany({
          where,
          orderBy: { createdAt: 'desc' },
          skip,
          take: limit,
          include: {
            user: {
              select: { id: true, name: true, email: true },
            },
            branch: {
              select: { id: true, name: true, code: true },
            },
            student: {
              select: { id: true, firstName: true, lastName: true, enrollmentNumber: true },
            },
          },
        }),
        this.prisma.auditLog.count({ where }),
        this.prisma.auditLog.count({
          where: { ...baseScopeWhere, createdAt: { gte: todayStart } },
        }),
        this.prisma.auditLog.count({
          where: {
            ...baseScopeWhere,
            action: { in: [AuditAction.SECURITY, AuditAction.DELETE] },
          },
        }),
        this.prisma.auditLog.groupBy({
          by: ['userId'],
          where: { ...baseScopeWhere, userId: { not: null } },
        }),
      ]);

      return {
        data: logs,
        meta: {
          page,
          limit,
          total,
          totalPages: Math.max(1, Math.ceil(total / limit)),
        },
        summary: {
          totalEvents: total,
          todayEvents,
          securityEvents,
          activeActors: actorsGroup.length,
        },
      };
    };

    if (user.role === 'SUPER_ADMIN') {
      return tenantAls.run(
        {
          branchId:
            filter.targetBranchId && filter.targetBranchId !== 'ALL'
              ? filter.targetBranchId
              : undefined,
          bypassRls: true,
          requestId: tenantAls.getStore()?.requestId,
        },
        runQuery,
      );
    }

    return runQuery();
  }

  async exportCsv(
    user: { role?: string; branchId?: string },
    filter: QueryAuditLogsFilter,
  ): Promise<string> {
    this.assertAuditAccess(user, filter.targetBranchId);
    const where = this.buildWhereClause(user, filter);

    const fetchRows = async () =>
      this.prisma.auditLog.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        take: 1000,
        include: {
          user: { select: { name: true, email: true } },
          branch: { select: { name: true, code: true } },
        },
      });

    const rows =
      user.role === 'SUPER_ADMIN'
        ? await tenantAls.run(
            {
              branchId:
                filter.targetBranchId && filter.targetBranchId !== 'ALL'
                  ? filter.targetBranchId
                  : undefined,
              bypassRls: true,
              requestId: tenantAls.getStore()?.requestId,
            },
            fetchRows,
          )
        : await fetchRows();

    const header = [
      'Timestamp (UTC)',
      'Branch',
      'Actor',
      'Role',
      'Module',
      'Action',
      'Entity',
      'Entity ID',
      'Summary',
      'IP Address',
    ]
      .map(escapeCsvCell)
      .join(',');

    const lines = rows.map((row) =>
      [
        row.createdAt.toISOString(),
        row.branch?.name ?? row.branchName ?? 'Global / System',
        row.actorName ?? row.user?.name ?? row.user?.email ?? 'System',
        row.actorRole ?? '—',
        row.module ?? 'SYSTEM',
        row.action,
        row.entity,
        row.entityId,
        row.summary ?? `${row.action} ${row.entity}`,
        row.ipAddress ?? '',
      ]
        .map(escapeCsvCell)
        .join(','),
    );

    return [header, ...lines].join('\n');
  }

  blockDeletion(): never {
    throw new ForbiddenException(
      'Audit logs are immutable and permanently retained and cannot be deleted.',
    );
  }
}
