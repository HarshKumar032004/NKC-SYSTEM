import { Injectable, Logger, NotFoundException, Optional } from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import {
  AuditAction,
  CashTransactionCategory,
  CashTransactionDirection,
} from '@prisma/client';
import type {
  CashLedgerQueryDto,
  CashLedgerSummaryKpis,
  CashTransactionEntryType,
  CreateCashTransactionDto,
  UpdateCashTransactionDto,
} from '@nkc/shared-types';
import { PrismaService } from '../../prisma/prisma.service';
import type { JwtPayload } from '../../auth/interfaces/jwt-payload.interface';
import { buildAuditFieldChanges } from '../audit/audit.sanitizer';

export interface CashLedgerAuditContext {
  ip?: string | null;
  userAgent?: string | null;
}

export interface AutoSyncCashTxInput {
  branchId: string;
  direction: 'INFLOW' | 'OUTFLOW';
  entryType?: CashTransactionEntryType;
  category:
    | 'FEE_COLLECTION'
    | 'HOSTEL_MESS'
    | 'FINE'
    | 'INVENTORY_PURCHASE'
    | 'EXPENSE'
    | 'CASH_DEPOSIT'
    | 'OTHER';
  customCategory?: string | null;
  amount: number; // Integer paise (> 0)
  description: string;
  partyName?: string | null;
  referenceType?: string | null;
  referenceId?: string | null;
  recordedById: string;
  transactionDate?: Date;
}

function resolveDefaultEntryType(
  direction: 'INFLOW' | 'OUTFLOW',
  category: string,
  explicit?: string | null,
): CashTransactionEntryType {
  if (explicit === 'RECEIVED' || explicit === 'DEPOSIT' || explicit === 'PAID') {
    return explicit;
  }
  if (direction === 'INFLOW') return 'RECEIVED';
  return category === 'CASH_DEPOSIT' ? 'DEPOSIT' : 'PAID';
}

@Injectable()
export class CashLedgerService {
  private readonly logger = new Logger(CashLedgerService.name);

  constructor(
    private readonly prisma: PrismaService,
    @Optional() private readonly eventEmitter?: EventEmitter2,
  ) {}

  private emitDashboardInvalidate(branchId: string): void {
    try {
      this.eventEmitter?.emit('dashboard.kpis.invalidate', { branchId });
    } catch {
      // Non-fatal
    }
  }

  private serialize(row: any) {
    return {
      id: row.id,
      branchId: row.branchId,
      transactionDate:
        row.transactionDate instanceof Date
          ? row.transactionDate.toISOString()
          : String(row.transactionDate ?? ''),
      direction: row.direction,
      entryType: row.entryType,
      category: row.category,
      customCategory: row.customCategory ?? null,
      amount: Number(row.amount ?? 0),
      description: row.description,
      partyName: row.partyName ?? null,
      referenceType: row.referenceType ?? null,
      referenceId: row.referenceId ?? null,
      createdById: row.createdById,
      createdByName: row.createdBy?.name || row.createdBy?.email || null,
      updatedById: row.updatedById ?? null,
      updatedByName: row.updatedBy?.name || row.updatedBy?.email || null,
      lastEditReason: row.lastEditReason ?? null,
      createdAt:
        row.createdAt instanceof Date ? row.createdAt.toISOString() : String(row.createdAt ?? ''),
      updatedAt:
        row.updatedAt instanceof Date ? row.updatedAt.toISOString() : String(row.updatedAt ?? ''),
    };
  }

  /**
   * Auto-sync hook called inside active module DB transactions (Fees, Maintenance,
   * Inventory Purchases, Payroll) whenever money moves in CASH mode.
   * Safe under both real Prisma tx and lightweight unit-test mocks.
   */
  async recordAutoSyncInTx(tx: any, input: AutoSyncCashTxInput): Promise<any | null> {
    if (!tx?.cashTransaction || typeof tx.cashTransaction.create !== 'function') {
      return null;
    }

    const amountPaise = Math.max(0, Math.round(Number(input.amount || 0)));
    if (amountPaise <= 0) return null;

    const entryType = resolveDefaultEntryType(
      input.direction,
      input.category,
      input.entryType ?? null,
    );

    if (
      input.referenceType &&
      input.referenceId &&
      typeof tx.cashTransaction.findFirst === 'function'
    ) {
      const existing = await tx.cashTransaction.findFirst({
        where: {
          branchId: input.branchId,
          referenceType: input.referenceType,
          referenceId: input.referenceId,
        },
        select: { id: true },
      });
      if (existing) {
        return existing;
      }
    }

    return tx.cashTransaction.create({
      data: {
        branchId: input.branchId,
        transactionDate: input.transactionDate ?? new Date(),
        direction: input.direction as CashTransactionDirection,
        entryType,
        category: input.category as CashTransactionCategory,
        customCategory: input.customCategory?.trim() || null,
        amount: amountPaise,
        description: input.description.trim(),
        partyName: input.partyName?.trim() || null,
        referenceType: input.referenceType ?? null,
        referenceId: input.referenceId ?? null,
        createdById: input.recordedById,
      },
    });
  }

  async findAll(branchId: string, query: CashLedgerQueryDto) {
    const page = Math.max(1, query.page ?? 1);
    const limit = Math.min(100, Math.max(1, query.limit ?? 25));
    const skip = (page - 1) * limit;

    const where: any = { branchId };
    if (query.direction) {
      where.direction = query.direction;
    }
    if (query.entryType) {
      where.entryType = query.entryType;
    }
    if (query.category) {
      where.category = query.category;
    }

    if (query.startDate || query.endDate) {
      const dateFilter: { gte?: Date; lte?: Date } = {};
      if (query.startDate) {
        const start = new Date(query.startDate);
        if (!Number.isNaN(start.getTime())) {
          dateFilter.gte = start;
        }
      }
      if (query.endDate) {
        const rawEnd = query.endDate.trim();
        const end = /^\d{4}-\d{2}-\d{2}$/.test(rawEnd)
          ? new Date(`${rawEnd}T23:59:59.999Z`)
          : new Date(rawEnd);
        if (!Number.isNaN(end.getTime())) {
          dateFilter.lte = end;
        }
      }
      if (dateFilter.gte || dateFilter.lte) {
        where.transactionDate = dateFilter;
      }
    }

    const search = query.search?.trim();
    if (search) {
      where.OR = [
        { description: { contains: search, mode: 'insensitive' } },
        { partyName: { contains: search, mode: 'insensitive' } },
        { customCategory: { contains: search, mode: 'insensitive' } },
        { referenceType: { contains: search, mode: 'insensitive' } },
        { referenceId: { contains: search, mode: 'insensitive' } },
      ];
    }

    const [items, total, aggregateRows] = await Promise.all([
      (this.prisma as any).cashTransaction.findMany({
        where,
        include: {
          createdBy: { select: { id: true, name: true, email: true } },
          updatedBy: { select: { id: true, name: true, email: true } },
        },
        orderBy: [{ transactionDate: 'desc' }, { createdAt: 'desc' }],
        skip,
        take: limit,
      }),
      (this.prisma as any).cashTransaction.count({ where }),
      (this.prisma as any).cashTransaction.findMany({
        where,
        select: { direction: true, entryType: true, category: true, amount: true },
      }),
    ]);

    const summary: CashLedgerSummaryKpis = {
      totalCashReceived: 0,
      totalCashDeposited: 0,
      totalCashPaid: 0,
      totalOutflow: 0,
      netCashInHand: 0,
      transactionCount: aggregateRows.length,
    };

    for (const row of aggregateRows) {
      const amt = Number(row.amount ?? 0);
      if (row.direction === 'INFLOW') {
        summary.totalCashReceived += amt;
      } else {
        if (row.entryType === 'DEPOSIT' || row.category === 'CASH_DEPOSIT') {
          summary.totalCashDeposited += amt;
        } else {
          summary.totalCashPaid += amt;
        }
      }
    }
    summary.totalOutflow = summary.totalCashDeposited + summary.totalCashPaid;
    summary.netCashInHand = summary.totalCashReceived - summary.totalOutflow;

    return {
      items: items.map((row: any) => this.serialize(row)),
      summary,
      meta: {
        total,
        page,
        limit,
        totalPages: Math.max(1, Math.ceil(total / limit)),
      },
    };
  }

  async create(
    branchId: string,
    dto: CreateCashTransactionDto,
    user: JwtPayload,
    auditContext?: CashLedgerAuditContext,
  ) {
    const actorId = user.id || user.sub;
    const actorName = (user as any).name || user.email || null;
    const entryType = resolveDefaultEntryType(dto.direction, dto.category, dto.entryType);
    const txDate = dto.transactionDate ?? new Date();

    const created = await this.prisma.$transaction(async (tx: any) => {
      const saved = await tx.cashTransaction.create({
        data: {
          branchId,
          transactionDate: txDate,
          direction: dto.direction as CashTransactionDirection,
          entryType,
          category: dto.category as CashTransactionCategory,
          customCategory: dto.customCategory?.trim() || null,
          amount: Math.round(dto.amount),
          description: dto.description.trim(),
          partyName: dto.partyName?.trim() || null,
          referenceType: dto.referenceType?.trim() || 'MANUAL',
          referenceId: dto.referenceId?.trim() || null,
          createdById: actorId,
        },
        include: {
          createdBy: { select: { id: true, name: true, email: true } },
          updatedBy: { select: { id: true, name: true, email: true } },
        },
      });

      await tx.auditLog.create({
        data: {
          userId: actorId,
          branchId,
          actorName,
          actorRole: user.role ?? null,
          module: 'CASH_LEDGER',
          action: AuditAction.CREATE,
          entity: 'CashTransaction',
          entityId: saved.id,
          summary: `Recorded manual cash ${entryType.toLowerCase()} ₹${(saved.amount / 100).toLocaleString('en-IN')} (${saved.category}): ${saved.description}`,
          newData: {
            transactionDate: saved.transactionDate.toISOString(),
            direction: saved.direction,
            entryType: saved.entryType,
            category: saved.category,
            customCategory: saved.customCategory,
            amount: saved.amount,
            description: saved.description,
            partyName: saved.partyName,
          },
          ipAddress: auditContext?.ip ?? null,
          userAgent: auditContext?.userAgent ?? null,
        },
      });

      return saved;
    });

    this.emitDashboardInvalidate(branchId);
    return this.serialize(created);
  }

  async update(
    id: string,
    branchId: string,
    dto: UpdateCashTransactionDto,
    user: JwtPayload,
    auditContext?: CashLedgerAuditContext,
  ) {
    const existing = await (this.prisma as any).cashTransaction.findFirst({
      where: { id, branchId },
    });
    if (!existing) {
      throw new NotFoundException('Cash transaction not found in this branch.');
    }

    const actorId = user.id || user.sub;
    const actorName = (user as any).name || user.email || null;
    const nextDirection = (dto.direction ?? existing.direction) as CashTransactionDirection;
    const nextCategory = (dto.category ?? existing.category) as CashTransactionCategory;
    const nextEntryType = dto.entryType
      ? dto.entryType
      : dto.direction !== undefined || dto.category !== undefined
        ? resolveDefaultEntryType(nextDirection, nextCategory)
        : (existing.entryType as CashTransactionEntryType);

    const updated = await this.prisma.$transaction(async (tx: any) => {
      const saved = await tx.cashTransaction.update({
        where: { id },
        data: {
          ...(dto.transactionDate !== undefined ? { transactionDate: dto.transactionDate } : {}),
          ...(dto.direction !== undefined ? { direction: nextDirection } : {}),
          ...(dto.entryType !== undefined ||
          dto.direction !== undefined ||
          dto.category !== undefined
            ? { entryType: nextEntryType }
            : {}),
          ...(dto.category !== undefined ? { category: nextCategory } : {}),
          ...(dto.customCategory !== undefined
            ? { customCategory: dto.customCategory?.trim() || null }
            : {}),
          ...(dto.amount !== undefined ? { amount: Math.round(dto.amount) } : {}),
          ...(dto.description !== undefined ? { description: dto.description.trim() } : {}),
          ...(dto.partyName !== undefined ? { partyName: dto.partyName?.trim() || null } : {}),
          updatedById: actorId,
          lastEditReason: dto.lastEditReason.trim(),
        },
        include: {
          createdBy: { select: { id: true, name: true, email: true } },
          updatedBy: { select: { id: true, name: true, email: true } },
        },
      });

      const beforeSnapshot = {
        transactionDate:
          existing.transactionDate instanceof Date
            ? existing.transactionDate.toISOString()
            : existing.transactionDate,
        direction: existing.direction,
        entryType: existing.entryType,
        category: existing.category,
        customCategory: existing.customCategory,
        amount: existing.amount,
        description: existing.description,
        partyName: existing.partyName,
      };
      const afterSnapshot = {
        transactionDate:
          saved.transactionDate instanceof Date
            ? saved.transactionDate.toISOString()
            : saved.transactionDate,
        direction: saved.direction,
        entryType: saved.entryType,
        category: saved.category,
        customCategory: saved.customCategory,
        amount: saved.amount,
        description: saved.description,
        partyName: saved.partyName,
      };

      const changes = buildAuditFieldChanges(beforeSnapshot, afterSnapshot, [
        { key: 'transactionDate', label: 'Date' },
        { key: 'direction', label: 'Direction' },
        { key: 'entryType', label: 'Type' },
        { key: 'category', label: 'Category' },
        { key: 'customCategory', label: 'Custom Category' },
        { key: 'amount', label: 'Amount (paise)' },
        { key: 'description', label: 'Description' },
        { key: 'partyName', label: 'Party Name' },
      ]);

      await tx.auditLog.create({
        data: {
          userId: actorId,
          branchId,
          actorName,
          actorRole: user.role ?? null,
          module: 'CASH_LEDGER',
          action: AuditAction.UPDATE,
          entity: 'CashTransaction',
          entityId: id,
          summary: `Edited cash entry ₹${(existing.amount / 100).toLocaleString('en-IN')} → ₹${(saved.amount / 100).toLocaleString('en-IN')} (Reason: ${dto.lastEditReason.trim()})`,
          oldData: beforeSnapshot,
          newData: {
            ...afterSnapshot,
            editReason: dto.lastEditReason.trim(),
          },
          metadata: {
            editReason: dto.lastEditReason.trim(),
            changes,
          },
          ipAddress: auditContext?.ip ?? null,
          userAgent: auditContext?.userAgent ?? null,
        },
      });

      return saved;
    });

    this.emitDashboardInvalidate(branchId);
    return this.serialize(updated);
  }
}
