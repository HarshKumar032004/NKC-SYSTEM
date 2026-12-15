import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import {
  AuditAction,
  BankAccountCategory,
  BankTransactionDirection,
  BankTransactionSourceType,
} from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { UtrValidationService } from '../../common/finance/utr-validation.service';
import type { JwtPayload } from '../../auth/interfaces/jwt-payload.interface';
import type {
  BankAccountTransactionsQueryDto,
  CreateBankAccountDto,
  UpdateBankAccountDto,
  UpdateBankBalanceDto,
} from './dto/bank-accounts.dto';

export interface BankAccountAuditContext {
  ip?: string;
  userAgent?: string;
}

export interface RecordBankMovementInput {
  branchId: string;
  bankAccountId: string;
  direction: 'CREDIT' | 'DEBIT';
  amount: number; // Integer paise (> 0)
  sourceType: BankTransactionSourceType;
  sourceId?: string | null;
  referenceNo?: string | null;
  remarks?: string | null;
  recordedById: string;
}

const DEFAULT_REFERENCE_ACCOUNTS_SEED = [
  {
    accountNumber: '327102000000025',
    accountLabel: 'Hostel & Mess Account (025)',
    bankName: 'Navodaya Reference Bank',
    defaultFeeCategory: BankAccountCategory.HOSTEL_MESS,
  },
  {
    accountNumber: '327102000000023',
    accountLabel: 'Tuition Fee Account (023)',
    bankName: 'Navodaya Reference Bank',
    defaultFeeCategory: BankAccountCategory.TUITION,
  },
  {
    accountNumber: '327102000000017',
    accountLabel: 'Amenities Account (017)',
    bankName: 'Navodaya Reference Bank',
    defaultFeeCategory: (BankAccountCategory as any).AMENITIES ?? BankAccountCategory.OTHER,
  },
] as const;

@Injectable()
export class BankAccountsService {
  constructor(
    private readonly prisma: PrismaService,
    @Optional() private readonly eventEmitter?: EventEmitter2,
    @Optional() private readonly utrValidation?: UtrValidationService,
  ) {}

  private serializeAccount(row: any) {
    return {
      id: row.id,
      branchId: row.branchId ?? null,
      accountNumber: row.accountNumber,
      accountLabel: row.accountLabel,
      bankName: row.bankName ?? null,
      defaultFeeCategory: row.defaultFeeCategory,
      currentBalance: Number(row.currentBalance ?? 0),
      isActive: Boolean(row.isActive),
      updatedById: row.updatedById ?? null,
      createdAt:
        row.createdAt instanceof Date ? row.createdAt.toISOString() : String(row.createdAt ?? ''),
      updatedAt:
        row.updatedAt instanceof Date ? row.updatedAt.toISOString() : String(row.updatedAt ?? ''),
      recentTransactionCount: row._count?.transactions ?? undefined,
    };
  }

  private serializeTransaction(row: any) {
    return {
      id: row.id,
      branchId: row.branchId,
      bankAccountId: row.bankAccountId,
      direction: row.direction,
      amount: Number(row.amount ?? 0),
      balanceBefore: Number(row.balanceBefore ?? 0),
      balanceAfter: Number(row.balanceAfter ?? 0),
      sourceType: row.sourceType,
      sourceId: row.sourceId ?? null,
      referenceNo: row.referenceNo ?? null,
      remarks: row.remarks ?? null,
      recordedById: row.recordedById,
      recordedByName: row.recordedBy?.name || row.recordedBy?.email || null,
      createdAt:
        row.createdAt instanceof Date ? row.createdAt.toISOString() : String(row.createdAt ?? ''),
    };
  }

  private emitDashboardInvalidate(branchId: string) {
    try {
      this.eventEmitter?.emit('dashboard.kpis.invalidate', { branchId });
    } catch {
      // Non-fatal
    }
  }

  async ensureDefaultAccountsExist(client: any = this.prisma) {
    const existing = await client.bankAccount.findMany({
      where: {
        accountNumber: {
          in: DEFAULT_REFERENCE_ACCOUNTS_SEED.map((a) => a.accountNumber),
        },
      },
      select: { accountNumber: true },
    });
    const presentSet = new Set(existing.map((a: any) => a.accountNumber));
    const missing = DEFAULT_REFERENCE_ACCOUNTS_SEED.filter(
      (seed) => !presentSet.has(seed.accountNumber),
    );
    if (missing.length > 0 && typeof client.bankAccount.createMany === 'function') {
      await client.bankAccount.createMany({
        data: missing.map((seed) => ({
          branchId: null,
          accountNumber: seed.accountNumber,
          accountLabel: seed.accountLabel,
          bankName: seed.bankName,
          defaultFeeCategory: seed.defaultFeeCategory,
          currentBalance: BigInt(0),
          isActive: true,
        })),
        skipDuplicates: true,
      });
    }
  }

  async findAll(branchId: string, includeInactive = false) {
    await this.ensureDefaultAccountsExist();
    const accounts = await this.prisma.bankAccount.findMany({
      where: {
        ...(includeInactive ? {} : { isActive: true }),
        OR: [{ branchId: null }, { branchId }],
      },
      include: {
        _count: { select: { transactions: true } },
      },
      orderBy: [{ defaultFeeCategory: 'asc' }, { accountNumber: 'asc' }],
    });

    const categoryRank: Record<string, number> = {
      HOSTEL_MESS: 0,
      TUITION: 1,
      AMENITIES: 2,
      OTHER: 3,
      GENERAL: 4,
    };

    return accounts
      .sort((a, b) => {
        const diff =
          (categoryRank[a.defaultFeeCategory] ?? 9) -
          (categoryRank[b.defaultFeeCategory] ?? 9);
        if (diff !== 0) return diff;
        return a.accountNumber.localeCompare(b.accountNumber);
      })
      .map((row) => this.serializeAccount(row));
  }

  async create(dto: CreateBankAccountDto, user: JwtPayload, branchId: string) {
    const actorId = user.id || user.sub;
    if (!actorId) {
      throw new ForbiddenException('Authenticated user identity is required');
    }
    const existing = await this.prisma.bankAccount.findUnique({
      where: { accountNumber: dto.accountNumber },
      select: { id: true },
    });
    if (existing) {
      throw new ConflictException(
        `Bank account number '${dto.accountNumber}' is already registered.`,
      );
    }

    const initialPaise = Math.max(0, Math.round(dto.initialBalance ?? 0));
    const scopeBranchId = dto.isGlobal === false ? branchId : null;

    const created = await this.prisma.$transaction(async (tx) => {
      const account = await tx.bankAccount.create({
        data: {
          branchId: scopeBranchId,
          accountNumber: dto.accountNumber,
          accountLabel: dto.accountLabel,
          bankName: dto.bankName ?? null,
          defaultFeeCategory: dto.defaultFeeCategory ?? BankAccountCategory.GENERAL,
          currentBalance: BigInt(initialPaise),
          isActive: true,
          updatedById: actorId,
        },
      });

      if (initialPaise > 0) {
        await tx.bankAccountTransaction.create({
          data: {
            branchId,
            bankAccountId: account.id,
            direction: BankTransactionDirection.MANUAL_ADJUSTMENT,
            amount: BigInt(initialPaise),
            balanceBefore: BigInt(0),
            balanceAfter: BigInt(initialPaise),
            sourceType: BankTransactionSourceType.MANUAL_BALANCE_UPDATE,
            sourceId: account.id,
            remarks: 'Opening bank balance',
            recordedById: actorId,
          },
        });
      }

      await tx.auditLog.create({
        data: {
          userId: actorId,
          branchId,
          actorName: (user as any).name || user.email || null,
          actorRole: user.role,
          module: 'BANK_ACCOUNTS',
          action: AuditAction.CREATE,
          entity: 'BankAccount',
          entityId: account.id,
          summary: `Added bank account ${account.accountLabel} (${account.accountNumber})`,
          newData: {
            accountNumber: account.accountNumber,
            accountLabel: account.accountLabel,
            defaultFeeCategory: account.defaultFeeCategory,
            currentBalance: initialPaise,
          },
        },
      });

      return account;
    });

    return this.serializeAccount(created);
  }

  async update(id: string, dto: UpdateBankAccountDto, user: JwtPayload, branchId: string) {
    const existing = await this.prisma.bankAccount.findFirst({
      where: {
        id,
        OR: [{ branchId: null }, { branchId }],
      },
    });
    if (!existing) {
      throw new NotFoundException('Bank account not found');
    }

    const updated = await this.prisma.$transaction(async (tx) => {
      const account = await tx.bankAccount.update({
        where: { id },
        data: {
          ...(dto.accountLabel !== undefined ? { accountLabel: dto.accountLabel } : {}),
          ...(dto.bankName !== undefined ? { bankName: dto.bankName } : {}),
          ...(dto.defaultFeeCategory !== undefined
            ? { defaultFeeCategory: dto.defaultFeeCategory }
            : {}),
          ...(dto.isActive !== undefined ? { isActive: dto.isActive } : {}),
          updatedById: user.id,
        },
      });

      await tx.auditLog.create({
        data: {
          userId: user.id,
          branchId,
          actorName: (user as any).name || user.email || null,
          actorRole: user.role,
          module: 'BANK_ACCOUNTS',
          action: AuditAction.UPDATE,
          entity: 'BankAccount',
          entityId: account.id,
          summary: `Updated bank account ${account.accountLabel} (${account.accountNumber})`,
          oldData: {
            accountLabel: existing.accountLabel,
            bankName: existing.bankName,
            defaultFeeCategory: existing.defaultFeeCategory,
            isActive: existing.isActive,
          },
          newData: {
            accountLabel: account.accountLabel,
            bankName: account.bankName,
            defaultFeeCategory: account.defaultFeeCategory,
            isActive: account.isActive,
          },
        },
      });

      return account;
    });

    return this.serializeAccount(updated);
  }

  async adjustBalanceManually(
    id: string,
    dto: UpdateBankBalanceDto,
    user: JwtPayload,
    branchId: string,
    auditContext?: BankAccountAuditContext,
  ) {
    const actorId = user.id || user.sub;
    if (!actorId) {
      throw new ForbiddenException('Authenticated user identity is required');
    }
    if (!Number.isInteger(dto.newBalance) || dto.newBalance < 0) {
      throw new BadRequestException('Balance must be a non-negative integer amount in paise');
    }

    const result = await this.prisma.$transaction(async (tx) => {
      if (dto.referenceNo?.trim() && this.utrValidation) {
        await this.utrValidation.assertNoDuplicateUtrs({
          client: tx,
          utrValues: [dto.referenceNo],
        });
      }

      const account = await this.lockAccountInTx(tx, id, branchId);
      const balanceBefore = BigInt(account.currentBalance);
      const balanceAfter = BigInt(dto.newBalance);
      const diff = balanceAfter - balanceBefore;
      const absAmount = diff >= BigInt(0) ? diff : -diff;

      const updatedAccount = await tx.bankAccount.update({
        where: { id },
        data: {
          currentBalance: balanceAfter,
          updatedById: actorId,
        },
      });

      const txEntry = await tx.bankAccountTransaction.create({
        data: {
          branchId,
          bankAccountId: id,
          direction: BankTransactionDirection.MANUAL_ADJUSTMENT,
          amount: absAmount,
          balanceBefore,
          balanceAfter,
          sourceType: BankTransactionSourceType.MANUAL_BALANCE_UPDATE,
          sourceId: id,
          referenceNo: dto.referenceNo ?? null,
          remarks: dto.remarks,
          recordedById: actorId,
        },
      });

      await tx.auditLog.create({
        data: {
          userId: actorId,
          branchId,
          actorName: (user as any).name || user.email || null,
          actorRole: user.role,
          module: 'BANK_ACCOUNTS',
          action: AuditAction.UPDATE,
          entity: 'BankAccount',
          entityId: id,
          summary: `Manual balance update on ${account.accountNumber}: ₹${(
            Number(balanceBefore) / 100
          ).toLocaleString('en-IN')} → ₹${(Number(balanceAfter) / 100).toLocaleString('en-IN')}`,
          oldData: { currentBalance: Number(balanceBefore) },
          newData: {
            currentBalance: Number(balanceAfter),
            delta: Number(diff),
            referenceNo: dto.referenceNo ?? null,
            remarks: dto.remarks,
          },
          ipAddress: auditContext?.ip || null,
          userAgent: auditContext?.userAgent || null,
        },
      });

      return { account: updatedAccount, transaction: txEntry };
    });

    this.emitDashboardInvalidate(branchId);
    return {
      account: this.serializeAccount(result.account),
      transaction: this.serializeTransaction(result.transaction),
    };
  }

  async getTransactions(
    id: string,
    query: BankAccountTransactionsQueryDto,
    branchId: string,
    userRole: string,
  ) {
    const account = await this.prisma.bankAccount.findFirst({
      where: {
        id,
        ...(userRole === 'SUPER_ADMIN'
          ? {}
          : { OR: [{ branchId: null }, { branchId }] }),
      },
    });
    if (!account) {
      throw new NotFoundException('Bank account not found');
    }

    const page = Math.max(1, query.page ?? 1);
    const limit = Math.min(100, Math.max(1, query.limit ?? 25));
    const skip = (page - 1) * limit;

    const where: any = {
      bankAccountId: id,
      branchId,
      ...(query.direction ? { direction: query.direction } : {}),
      ...(query.sourceType ? { sourceType: query.sourceType } : {}),
    };

    const [items, total] = await Promise.all([
      this.prisma.bankAccountTransaction.findMany({
        where,
        include: {
          recordedBy: { select: { id: true, name: true, email: true } },
        },
        orderBy: { createdAt: 'desc' },
        skip,
        take: limit,
      }),
      this.prisma.bankAccountTransaction.count({ where }),
    ]);

    return {
      account: this.serializeAccount(account),
      items: items.map((row) => this.serializeTransaction(row)),
      meta: {
        total,
        page,
        limit,
        totalPages: Math.max(1, Math.ceil(total / limit)),
      },
    };
  }

  private async lockAccountInTx(tx: any, bankAccountId: string, branchId: string) {
    if (typeof tx.$queryRaw === 'function') {
      const locked = await tx.$queryRaw<
        Array<{
          id: string;
          branch_id: string | null;
          account_number: string;
          account_label: string;
          default_fee_category: BankAccountCategory;
          current_balance: bigint | number;
          is_active: boolean;
        }>
      >`
        SELECT "id", "branch_id", "account_number", "account_label",
               "default_fee_category", "current_balance", "is_active"
        FROM "bank_accounts"
        WHERE "id" = ${bankAccountId}::uuid
        FOR UPDATE
      `;
      if (Array.isArray(locked) && locked.length > 0) {
        const row = locked[0];
        if (row.branch_id && row.branch_id !== branchId) {
          throw new ForbiddenException('Bank account does not belong to the active branch');
        }
        return {
          id: row.id,
          branchId: row.branch_id,
          accountNumber: row.account_number,
          accountLabel: row.account_label,
          defaultFeeCategory: row.default_fee_category,
          currentBalance: BigInt(row.current_balance),
          isActive: row.is_active,
        };
      }
      if (Array.isArray(locked) && locked.length === 0) {
        throw new NotFoundException(`Bank account '${bankAccountId}' not found`);
      }
    }

    const fallback = await tx.bankAccount.findFirst({
      where: {
        id: bankAccountId,
        OR: [{ branchId: null }, { branchId }],
      },
    });
    if (!fallback) {
      throw new NotFoundException(`Bank account '${bankAccountId}' not found`);
    }
    return {
      ...fallback,
      currentBalance: BigInt(fallback.currentBalance ?? 0),
    };
  }

  /**
   * Atomically credits or debits a reference bank account inside an active Prisma transaction
   * and appends an immutable BankAccountTransaction ledger row.
   */
  async recordMovementInTx(tx: any, params: RecordBankMovementInput) {
    const amount = Math.round(params.amount);
    if (!Number.isInteger(amount) || amount <= 0) {
      throw new BadRequestException('Bank movement amount must be a positive integer in paise');
    }

    const account = await this.lockAccountInTx(tx, params.bankAccountId, params.branchId);
    if (!account.isActive) {
      throw new BadRequestException(
        `Bank account ${account.accountLabel} (${account.accountNumber}) is inactive`,
      );
    }

    const balanceBefore = BigInt(account.currentBalance);
    const delta = params.direction === 'CREDIT' ? BigInt(amount) : -BigInt(amount);
    const balanceAfter = balanceBefore + delta;

    const updatedAccount = await tx.bankAccount.update({
      where: { id: account.id },
      data: {
        currentBalance: balanceAfter,
        updatedById: params.recordedById,
      },
    });

    const txRecord = await tx.bankAccountTransaction.create({
      data: {
        branchId: params.branchId,
        bankAccountId: account.id,
        direction:
          params.direction === 'CREDIT'
            ? BankTransactionDirection.CREDIT
            : BankTransactionDirection.DEBIT,
        amount: BigInt(amount),
        balanceBefore,
        balanceAfter,
        sourceType: params.sourceType,
        sourceId: params.sourceId ?? null,
        referenceNo: params.referenceNo ?? null,
        remarks: params.remarks ?? null,
        recordedById: params.recordedById,
      },
    });

    return {
      account: this.serializeAccount(updatedAccount),
      transaction: this.serializeTransaction(txRecord),
    };
  }
}
