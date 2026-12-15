import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import {
  BankTransactionSourceType,
  ExpenseCategory,
  ExpensePaymentStatus,
  ExpenseStatus,
  MaintenancePriority,
  MaintenanceWorkStatus,
  PaymentMethod,
  Prisma,
  User,
} from '@prisma/client';
import { Type } from 'class-transformer';
import {
  IsDateString,
  IsEnum,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  Min,
} from 'class-validator';
import { PrismaService } from '../../prisma/prisma.service';
import { EmptyToUndefined, TrimString } from '../../common/dto/trim.decorator';
import { BankAccountsService } from '../bank-accounts/bank-accounts.service';
import { UtrValidationService } from '../../common/finance/utr-validation.service';
import { CashLedgerService } from '../cash-ledger/cash-ledger.service';

export class CreateExpenseDto {
  @TrimString()
  @IsString()
  @IsNotEmpty({ message: 'Expense title cannot be empty or whitespace' })
  @MaxLength(200)
  title!: string;

  @IsEnum(ExpenseCategory)
  category!: ExpenseCategory;

  @IsOptional()
  @EmptyToUndefined()
  @TrimString()
  @IsString()
  @MaxLength(100)
  customCategory?: string;

  @IsOptional()
  @EmptyToUndefined()
  @TrimString()
  @IsString()
  @MaxLength(150)
  customLabel?: string;

  @IsOptional()
  @IsEnum(MaintenancePriority)
  priority?: MaintenancePriority;

  @IsOptional()
  @IsEnum(MaintenanceWorkStatus)
  workStatus?: MaintenanceWorkStatus;

  @IsOptional()
  @IsEnum(ExpensePaymentStatus)
  paymentStatus?: ExpensePaymentStatus;

  @Type(() => Number)
  @IsInt()
  @Min(0)
  amount!: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  paidAmount?: number;

  @IsOptional()
  @IsEnum(PaymentMethod)
  paymentMode?: PaymentMethod;

  @IsOptional()
  @EmptyToUndefined()
  @TrimString()
  @IsString()
  @MaxLength(120)
  paymentReference?: string;

  @IsOptional()
  @EmptyToUndefined()
  @IsUUID('4', { message: 'Invalid bankAccountId format' })
  bankAccountId?: string;

  @IsOptional()
  @EmptyToUndefined()
  @IsDateString()
  expenseDate?: string;

  @IsOptional()
  @EmptyToUndefined()
  @IsDateString()
  paidDate?: string;

  @IsOptional()
  @EmptyToUndefined()
  @TrimString()
  @IsString()
  @MaxLength(150)
  vendorName?: string;

  @IsOptional()
  @EmptyToUndefined()
  @TrimString()
  @IsString()
  @MaxLength(20)
  vendorPhone?: string;

  @IsOptional()
  @EmptyToUndefined()
  @TrimString()
  @IsString()
  @MaxLength(80)
  invoiceNumber?: string;

  @IsOptional()
  @EmptyToUndefined()
  @IsString()
  explanation?: string;

  @IsOptional()
  @EmptyToUndefined()
  @IsString()
  notes?: string;

  @IsOptional()
  @EmptyToUndefined()
  @IsUUID('4', { message: 'Invalid roomId format' })
  roomId?: string;

  @IsOptional()
  @IsUUID()
  branchId?: string;
}

export class UpdateExpenseDto {
  @IsOptional()
  @TrimString()
  @IsString()
  @IsNotEmpty({ message: 'Expense title cannot be empty or whitespace' })
  @MaxLength(200)
  title?: string;

  @IsOptional()
  @IsEnum(ExpenseCategory)
  category?: ExpenseCategory;

  @IsOptional()
  @EmptyToUndefined()
  @TrimString()
  @IsString()
  @MaxLength(100)
  customCategory?: string;

  @IsOptional()
  @EmptyToUndefined()
  @TrimString()
  @IsString()
  @MaxLength(150)
  customLabel?: string;

  @IsOptional()
  @IsEnum(MaintenancePriority)
  priority?: MaintenancePriority;

  @IsOptional()
  @IsEnum(MaintenanceWorkStatus)
  workStatus?: MaintenanceWorkStatus;

  @IsOptional()
  @IsEnum(ExpensePaymentStatus)
  paymentStatus?: ExpensePaymentStatus;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  amount?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  paidAmount?: number;

  @IsOptional()
  @IsEnum(PaymentMethod)
  paymentMode?: PaymentMethod;

  @IsOptional()
  @EmptyToUndefined()
  @TrimString()
  @IsString()
  @MaxLength(120)
  paymentReference?: string;

  @IsOptional()
  @EmptyToUndefined()
  @IsUUID('4', { message: 'Invalid bankAccountId format' })
  bankAccountId?: string;

  @IsOptional()
  @EmptyToUndefined()
  @IsDateString()
  expenseDate?: string;

  @IsOptional()
  @EmptyToUndefined()
  @IsDateString()
  paidDate?: string;

  @IsOptional()
  @EmptyToUndefined()
  @TrimString()
  @IsString()
  @MaxLength(150)
  vendorName?: string;

  @IsOptional()
  @EmptyToUndefined()
  @TrimString()
  @IsString()
  @MaxLength(20)
  vendorPhone?: string;

  @IsOptional()
  @EmptyToUndefined()
  @TrimString()
  @IsString()
  @MaxLength(80)
  invoiceNumber?: string;

  @IsOptional()
  @EmptyToUndefined()
  @IsString()
  explanation?: string;

  @IsOptional()
  @EmptyToUndefined()
  @IsString()
  notes?: string;

  @IsOptional()
  @EmptyToUndefined()
  @IsUUID('4', { message: 'Invalid roomId format' })
  roomId?: string;
}

export class RecordMaintenancePaymentDto {
  @IsEnum(ExpensePaymentStatus)
  paymentStatus!: ExpensePaymentStatus;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  paidAmount?: number;

  @IsOptional()
  @IsEnum(PaymentMethod)
  paymentMode?: PaymentMethod;

  @IsOptional()
  @EmptyToUndefined()
  @TrimString()
  @IsString()
  @MaxLength(120)
  paymentReference?: string;

  @IsOptional()
  @EmptyToUndefined()
  @IsUUID('4', { message: 'Invalid bankAccountId format' })
  bankAccountId?: string;

  @IsOptional()
  @EmptyToUndefined()
  @IsDateString()
  paidDate?: string;

  @IsOptional()
  @EmptyToUndefined()
  @IsString()
  notes?: string;
}

const EXPENSE_ROOM_SELECT = {
  id: true,
  name: true,
  roomType: true,
  floor: true,
  building: true,
  capacity: true,
  isActive: true,
} as const;

const EXPENSE_BANK_SELECT = {
  id: true,
  accountNumber: true,
  accountLabel: true,
  defaultFeeCategory: true,
} as const;

@Injectable()
export class MaintenanceService {
  constructor(
    private readonly prisma: PrismaService,
    @Optional() private readonly eventEmitter?: EventEmitter2,
    @Optional() private readonly bankAccountsService?: BankAccountsService,
    @Optional() private readonly utrValidation?: UtrValidationService,
    @Optional() private readonly cashLedgerService?: CashLedgerService,
  ) {}

  private async runInTx<T>(fn: (tx: any) => Promise<T>): Promise<T> {
    if (typeof (this.prisma as any).$transaction === 'function') {
      return (this.prisma as any).$transaction((tx: any) => fn(tx));
    }
    return fn(this.prisma);
  }

  private assertAdminRole(user: any, message: string): void {
    if (
      !user ||
      (user.role !== 'SUPER_ADMIN' && user.role !== 'BRANCH_ADMIN' && user.role !== 'ACCOUNTANT')
    ) {
      throw new ForbiddenException(message);
    }
  }

  private resolvePaymentState(params: {
    totalAmount: number;
    workStatus: MaintenanceWorkStatus;
    paymentStatus: ExpensePaymentStatus;
    paidAmount?: number;
    paymentMode?: PaymentMethod | null;
    paidDate?: string | Date | null;
    existingResolvedAt?: Date | null;
  }) {
    const { totalAmount, workStatus, paymentStatus } = params;
    let resolvedPaidAmount = 0;
    let resolvedPaidDate: Date | null = null;
    const resolvedPaymentMode = params.paymentMode ?? null;

    if (paymentStatus === ExpensePaymentStatus.PAID) {
      if (!resolvedPaymentMode) {
        throw new BadRequestException('Payment mode is required when status is Paid.');
      }
      resolvedPaidAmount = totalAmount;
      resolvedPaidDate = params.paidDate ? new Date(params.paidDate) : new Date();
    } else if (paymentStatus === ExpensePaymentStatus.PARTIAL) {
      const requestedPaid = params.paidAmount ?? 0;
      if (requestedPaid <= 0 || requestedPaid >= totalAmount) {
        throw new BadRequestException(
          'Partial payment amount must be greater than zero and less than total bill amount.',
        );
      }
      if (!resolvedPaymentMode) {
        throw new BadRequestException('Payment mode is required for partial payments.');
      }
      resolvedPaidAmount = requestedPaid;
      resolvedPaidDate = params.paidDate ? new Date(params.paidDate) : new Date();
    } else {
      resolvedPaidAmount = 0;
      resolvedPaidDate = null;
    }

    const legacyStatus =
      workStatus === MaintenanceWorkStatus.COMPLETED &&
      paymentStatus === ExpensePaymentStatus.PAID
        ? ExpenseStatus.RESOLVED
        : ExpenseStatus.PENDING;

    const resolvedAt =
      legacyStatus === ExpenseStatus.RESOLVED ? (params.existingResolvedAt ?? new Date()) : null;

    return {
      paidAmount: resolvedPaidAmount,
      paymentMode: resolvedPaymentMode,
      paidDate: resolvedPaidDate,
      status: legacyStatus,
      resolvedAt,
    };
  }

  async findAll(
    branchId: string,
    search?: string,
    status?: ExpenseStatus,
    user?: User,
    roomId?: string,
    filters?: {
      paymentStatus?: ExpensePaymentStatus;
      workStatus?: MaintenanceWorkStatus;
      category?: ExpenseCategory;
    },
  ) {
    this.assertAdminRole(user, 'You do not have permission to view expenses.');

    const where: Prisma.MaintenanceExpenseWhereInput = { branchId };

    if (search) {
      where.OR = [
        { title: { contains: search, mode: 'insensitive' } },
        { explanation: { contains: search, mode: 'insensitive' } },
        { vendorName: { contains: search, mode: 'insensitive' } },
        { invoiceNumber: { contains: search, mode: 'insensitive' } },
      ];
    }

    if (status) where.status = status;
    if (roomId) where.roomId = roomId;
    if (filters?.paymentStatus) where.paymentStatus = filters.paymentStatus;
    if (filters?.workStatus) where.workStatus = filters.workStatus;
    if (filters?.category) where.category = filters.category;

    return this.prisma.maintenanceExpense.findMany({
      where,
      include: {
        room: { select: EXPENSE_ROOM_SELECT },
        bankAccount: { select: EXPENSE_BANK_SELECT },
      },
      orderBy: [{ expenseDate: 'desc' }, { createdAt: 'desc' }],
      take: 200,
    });
  }

  async getSummary(branchId: string, user?: User) {
    this.assertAdminRole(user, 'You do not have permission to view expense summary.');

    const expenses = await this.prisma.maintenanceExpense.findMany({
      where: {
        branchId,
        workStatus: { not: MaintenanceWorkStatus.CANCELLED },
      },
      select: {
        id: true,
        amount: true,
        paidAmount: true,
        paymentStatus: true,
        workStatus: true,
        expenseDate: true,
        paidDate: true,
        createdAt: true,
        category: true,
      },
    });

    const startOfMonth = new Date();
    startOfMonth.setDate(1);
    startOfMonth.setHours(0, 0, 0, 0);

    let totalThisMonth = 0;
    let paidThisMonth = 0;
    let pendingPayables = 0;
    let openRepairsCount = 0;
    let pendingBillsCount = 0;

    for (const e of expenses) {
      const effPaid =
        e.paymentStatus === ExpensePaymentStatus.PAID
          ? e.paidAmount > 0
            ? e.paidAmount
            : e.amount
          : e.paymentStatus === ExpensePaymentStatus.PARTIAL
            ? e.paidAmount
            : 0;
      const pending = Math.max(0, e.amount - effPaid);
      const expDate = new Date(e.expenseDate || e.createdAt);
      const paidDate = e.paidDate ? new Date(e.paidDate) : expDate;

      if (expDate >= startOfMonth) {
        totalThisMonth += e.amount;
      }
      if (effPaid > 0 && paidDate >= startOfMonth) {
        paidThisMonth += effPaid;
      }
      if (e.paymentStatus !== ExpensePaymentStatus.PAID && pending > 0) {
        pendingPayables += pending;
        pendingBillsCount += 1;
      }
      if (
        e.workStatus === MaintenanceWorkStatus.REPORTED ||
        e.workStatus === MaintenanceWorkStatus.IN_PROGRESS
      ) {
        openRepairsCount += 1;
      }
    }

    return {
      totalThisMonth,
      paidThisMonth,
      pendingPayables,
      pendingBillsCount,
      openRepairsCount,
      totalCount: expenses.length,
    };
  }

  async create(dto: CreateExpenseDto, user: User) {
    this.assertAdminRole(user, 'You do not have permission to log expenses.');

    const activeBranchId =
      (user as any).role === 'SUPER_ADMIN' ? (dto.branchId ?? user.branchId) : user.branchId;

    if (dto.roomId) {
      const room = await this.prisma.room.findFirst({
        where: { id: dto.roomId, branchId: activeBranchId, isArchived: false },
        select: { id: true },
      });
      if (!room) {
        throw new NotFoundException('Selected room does not exist in this branch.');
      }
    }

    const workStatus = dto.workStatus ?? MaintenanceWorkStatus.COMPLETED;
    const paymentStatus = dto.paymentStatus ?? ExpensePaymentStatus.PAID;
    const paymentState = this.resolvePaymentState({
      totalAmount: dto.amount,
      workStatus,
      paymentStatus,
      paidAmount: dto.paidAmount,
      paymentMode: dto.paymentMode,
      paidDate: dto.paidDate,
    });

    const created = await this.runInTx(async (tx) => {
      if (
        paymentState.paymentMode !== PaymentMethod.CASH &&
        dto.paymentReference?.trim() &&
        this.utrValidation
      ) {
        await this.utrValidation.assertNoDuplicateUtrs({
          client: tx,
          utrValues: [dto.paymentReference],
        });
      }

      const expense = await tx.maintenanceExpense.create({
        data: {
          title: dto.title,
          category: dto.category,
          ...(dto.customCategory !== undefined
            ? { customCategory: dto.customCategory?.trim() || null }
            : {}),
          ...(dto.customLabel !== undefined
            ? { customLabel: dto.customLabel?.trim() || null }
            : {}),
          priority: dto.priority ?? MaintenancePriority.MEDIUM,
          workStatus,
          paymentStatus,
          amount: dto.amount,
          paidAmount: paymentState.paidAmount,
          paymentMode: paymentState.paymentMode,
          paymentReference: dto.paymentReference || null,
          bankAccountId: dto.bankAccountId || null,
          bankDeductedAmount:
            dto.bankAccountId && this.bankAccountsService && paymentState.paidAmount > 0
              ? paymentState.paidAmount
              : 0,
          expenseDate: dto.expenseDate ? new Date(dto.expenseDate) : new Date(),
          paidDate: paymentState.paidDate,
          vendorName: dto.vendorName || null,
          vendorPhone: dto.vendorPhone || null,
          invoiceNumber: dto.invoiceNumber || null,
          status: paymentState.status,
          explanation: dto.explanation || null,
          notes: dto.notes || null,
          resolvedAt: paymentState.resolvedAt,
          roomId: dto.roomId || null,
          branchId: activeBranchId,
        },
        include: {
          room: { select: EXPENSE_ROOM_SELECT },
          bankAccount: { select: EXPENSE_BANK_SELECT },
        },
      });

      if (dto.bankAccountId && this.bankAccountsService && paymentState.paidAmount > 0) {
        await this.bankAccountsService.recordMovementInTx(tx, {
          branchId: activeBranchId,
          bankAccountId: dto.bankAccountId,
          direction: 'DEBIT',
          amount: paymentState.paidAmount,
          sourceType: BankTransactionSourceType.MAINTENANCE_EXPENSE,
          sourceId: expense.id,
          referenceNo: dto.paymentReference || dto.invoiceNumber || null,
          remarks: `Expense: ${dto.title}${dto.vendorName ? ` (${dto.vendorName})` : ''}`,
          recordedById: user.id,
        });
      }

      if (
        paymentState.paymentMode === PaymentMethod.CASH &&
        paymentState.paidAmount > 0 &&
        this.cashLedgerService
      ) {
        await this.cashLedgerService.recordAutoSyncInTx(tx, {
          branchId: activeBranchId,
          direction: 'OUTFLOW',
          entryType: 'PAID',
          category: 'EXPENSE',
          customCategory: dto.customCategory ?? null,
          amount: paymentState.paidAmount,
          description: `Expense: ${dto.title}${dto.vendorName ? ` (${dto.vendorName})` : ''}`,
          partyName: dto.vendorName || null,
          referenceType: 'MAINTENANCE_EXPENSE',
          referenceId: expense.id,
          recordedById: user.id,
          transactionDate: paymentState.paidDate ?? new Date(),
        });
      }

      return expense;
    });

    this.eventEmitter?.emit('dashboard.kpis.invalidate', { branchId: activeBranchId });
    return created;
  }

  async update(id: string, branchId: string, dto: UpdateExpenseDto, user: User) {
    this.assertAdminRole(user, 'You do not have permission to update expenses.');

    const existing = await this.prisma.maintenanceExpense.findFirst({
      where: { id, branchId },
    });
    if (!existing) {
      throw new NotFoundException('Expense not found');
    }

    if (dto.roomId) {
      const room = await this.prisma.room.findFirst({
        where: { id: dto.roomId, branchId, isArchived: false },
        select: { id: true },
      });
      if (!room) {
        throw new NotFoundException('Selected room does not exist in this branch.');
      }
    }

    const nextAmount = dto.amount ?? existing.amount;
    const nextWorkStatus = dto.workStatus ?? existing.workStatus;
    const nextPaymentStatus = dto.paymentStatus ?? existing.paymentStatus;
    const nextPaymentMode = dto.paymentMode !== undefined ? dto.paymentMode : existing.paymentMode;

    const paymentState = this.resolvePaymentState({
      totalAmount: nextAmount,
      workStatus: nextWorkStatus,
      paymentStatus: nextPaymentStatus,
      paidAmount: dto.paidAmount ?? existing.paidAmount,
      paymentMode: nextPaymentMode,
      paidDate: dto.paidDate ?? existing.paidDate,
      existingResolvedAt: existing.resolvedAt,
    });

    const effectiveBankAccountId =
      dto.bankAccountId !== undefined ? dto.bankAccountId : existing.bankAccountId;
    const previouslyDeducted = Number((existing as any).bankDeductedAmount ?? 0);
    const deltaToDeduct =
      effectiveBankAccountId && this.bankAccountsService
        ? Math.max(0, paymentState.paidAmount - previouslyDeducted)
        : 0;

    const updated = await this.runInTx(async (tx) => {
      if (
        nextPaymentMode !== PaymentMethod.CASH &&
        dto.paymentReference?.trim() &&
        this.utrValidation
      ) {
        await this.utrValidation.assertNoDuplicateUtrs({
          client: tx,
          utrValues: [dto.paymentReference],
          exclude: { maintenanceExpenseId: existing.id },
        });
      }

      const expense = await tx.maintenanceExpense.update({
        where: { id: existing.id },
        data: {
          ...(dto.title !== undefined ? { title: dto.title } : {}),
          ...(dto.category !== undefined ? { category: dto.category } : {}),
          ...(dto.customCategory !== undefined
            ? { customCategory: dto.customCategory?.trim() || null }
            : {}),
          ...(dto.customLabel !== undefined
            ? { customLabel: dto.customLabel?.trim() || null }
            : {}),
          ...(dto.priority !== undefined ? { priority: dto.priority } : {}),
          workStatus: nextWorkStatus,
          paymentStatus: nextPaymentStatus,
          amount: nextAmount,
          paidAmount: paymentState.paidAmount,
          paymentMode: paymentState.paymentMode,
          ...(dto.paymentReference !== undefined
            ? { paymentReference: dto.paymentReference || null }
            : {}),
          ...(dto.bankAccountId !== undefined
            ? { bankAccountId: dto.bankAccountId || null }
            : {}),
          bankDeductedAmount: previouslyDeducted + deltaToDeduct,
          ...(dto.expenseDate !== undefined
            ? { expenseDate: dto.expenseDate ? new Date(dto.expenseDate) : existing.expenseDate }
            : {}),
          paidDate: paymentState.paidDate,
          ...(dto.vendorName !== undefined ? { vendorName: dto.vendorName || null } : {}),
          ...(dto.vendorPhone !== undefined ? { vendorPhone: dto.vendorPhone || null } : {}),
          ...(dto.invoiceNumber !== undefined ? { invoiceNumber: dto.invoiceNumber || null } : {}),
          ...(dto.explanation !== undefined ? { explanation: dto.explanation || null } : {}),
          ...(dto.notes !== undefined ? { notes: dto.notes || null } : {}),
          ...(dto.roomId !== undefined ? { roomId: dto.roomId || null } : {}),
          status: paymentState.status,
          resolvedAt: paymentState.resolvedAt,
        },
        include: {
          room: { select: EXPENSE_ROOM_SELECT },
          bankAccount: { select: EXPENSE_BANK_SELECT },
        },
      });

      if (effectiveBankAccountId && this.bankAccountsService && deltaToDeduct > 0) {
        await this.bankAccountsService.recordMovementInTx(tx, {
          branchId,
          bankAccountId: effectiveBankAccountId,
          direction: 'DEBIT',
          amount: deltaToDeduct,
          sourceType: BankTransactionSourceType.MAINTENANCE_EXPENSE,
          sourceId: expense.id,
          referenceNo: dto.paymentReference || existing.paymentReference || existing.invoiceNumber || null,
          remarks: `Expense payment: ${expense.title}`,
          recordedById: user.id,
        });
      }

      const prevCashPaid = existing.paymentMode === PaymentMethod.CASH ? existing.paidAmount : 0;
      const cashDelta =
        paymentState.paymentMode === PaymentMethod.CASH
          ? Math.max(0, paymentState.paidAmount - prevCashPaid)
          : 0;
      if (cashDelta > 0 && this.cashLedgerService) {
        await this.cashLedgerService.recordAutoSyncInTx(tx, {
          branchId,
          direction: 'OUTFLOW',
          entryType: 'PAID',
          category: 'EXPENSE',
          customCategory: dto.customCategory ?? (existing as any).customCategory ?? null,
          amount: cashDelta,
          description: `Expense update: ${expense.title}`,
          partyName: expense.vendorName || null,
          referenceType: 'MAINTENANCE_EXPENSE',
          referenceId: `${expense.id}:u:${paymentState.paidAmount}`,
          recordedById: user.id,
          transactionDate: paymentState.paidDate ?? new Date(),
        });
      }

      return expense;
    });

    this.eventEmitter?.emit('dashboard.kpis.invalidate', { branchId });
    return updated;
  }

  async recordPayment(
    id: string,
    branchId: string,
    dto: RecordMaintenancePaymentDto,
    user: User,
  ) {
    this.assertAdminRole(user, 'You do not have permission to record expense payments.');

    const existing = await this.prisma.maintenanceExpense.findFirst({
      where: { id, branchId },
    });
    if (!existing) {
      throw new NotFoundException('Expense not found');
    }

    const paymentState = this.resolvePaymentState({
      totalAmount: existing.amount,
      workStatus: existing.workStatus,
      paymentStatus: dto.paymentStatus,
      paidAmount: dto.paidAmount ?? existing.paidAmount,
      paymentMode: dto.paymentMode ?? existing.paymentMode,
      paidDate: dto.paidDate,
      existingResolvedAt: existing.resolvedAt,
    });

    const effectiveBankAccountId =
      dto.bankAccountId !== undefined ? dto.bankAccountId : existing.bankAccountId;
    const previouslyDeducted = Number((existing as any).bankDeductedAmount ?? 0);
    const deltaToDeduct =
      effectiveBankAccountId && this.bankAccountsService
        ? Math.max(0, paymentState.paidAmount - previouslyDeducted)
        : 0;

    const updated = await this.runInTx(async (tx) => {
      const effectiveMode = dto.paymentMode ?? existing.paymentMode;
      if (
        effectiveMode !== PaymentMethod.CASH &&
        dto.paymentReference?.trim() &&
        this.utrValidation
      ) {
        await this.utrValidation.assertNoDuplicateUtrs({
          client: tx,
          utrValues: [dto.paymentReference],
          exclude: { maintenanceExpenseId: existing.id },
        });
      }

      const expense = await tx.maintenanceExpense.update({
        where: { id: existing.id },
        data: {
          paymentStatus: dto.paymentStatus,
          paidAmount: paymentState.paidAmount,
          paymentMode: paymentState.paymentMode,
          paidDate: paymentState.paidDate,
          ...(dto.bankAccountId !== undefined
            ? { bankAccountId: dto.bankAccountId || null }
            : {}),
          bankDeductedAmount: previouslyDeducted + deltaToDeduct,
          ...(dto.paymentReference !== undefined
            ? { paymentReference: dto.paymentReference || null }
            : {}),
          ...(dto.notes !== undefined ? { notes: dto.notes || null } : {}),
          status: paymentState.status,
          resolvedAt: paymentState.resolvedAt,
        },
        include: {
          room: { select: EXPENSE_ROOM_SELECT },
          bankAccount: { select: EXPENSE_BANK_SELECT },
        },
      });

      if (effectiveBankAccountId && this.bankAccountsService && deltaToDeduct > 0) {
        await this.bankAccountsService.recordMovementInTx(tx, {
          branchId,
          bankAccountId: effectiveBankAccountId,
          direction: 'DEBIT',
          amount: deltaToDeduct,
          sourceType: BankTransactionSourceType.MAINTENANCE_EXPENSE,
          sourceId: expense.id,
          referenceNo: dto.paymentReference || existing.paymentReference || existing.invoiceNumber || null,
          remarks: `Expense settlement: ${existing.title}${existing.vendorName ? ` (${existing.vendorName})` : ''}`,
          recordedById: user.id,
        });
      }

      const prevCashPaid = existing.paymentMode === PaymentMethod.CASH ? existing.paidAmount : 0;
      const cashDelta =
        paymentState.paymentMode === PaymentMethod.CASH
          ? Math.max(0, paymentState.paidAmount - prevCashPaid)
          : 0;
      if (cashDelta > 0 && this.cashLedgerService) {
        await this.cashLedgerService.recordAutoSyncInTx(tx, {
          branchId,
          direction: 'OUTFLOW',
          entryType: 'PAID',
          category: 'EXPENSE',
          customCategory: (existing as any).customCategory ?? null,
          amount: cashDelta,
          description: `Expense settlement: ${existing.title}${existing.vendorName ? ` (${existing.vendorName})` : ''}`,
          partyName: existing.vendorName || null,
          referenceType: 'MAINTENANCE_EXPENSE',
          referenceId: `${expense.id}:p:${paymentState.paidAmount}`,
          recordedById: user.id,
          transactionDate: paymentState.paidDate ?? new Date(),
        });
      }

      return expense;
    });

    this.eventEmitter?.emit('dashboard.kpis.invalidate', { branchId });
    return updated;
  }

  async resolveExpense(id: string, branchId: string, user: User) {
    this.assertAdminRole(user, 'You do not have permission to resolve expenses.');

    const expense = await this.prisma.maintenanceExpense.findFirst({
      where: { id, branchId },
    });

    if (!expense) {
      throw new NotFoundException('Expense not found');
    }

    const previouslyDeducted = Number((expense as any).bankDeductedAmount ?? 0);
    const deltaToDeduct =
      expense.bankAccountId && this.bankAccountsService
        ? Math.max(0, expense.amount - previouslyDeducted)
        : 0;

    const updated = await this.runInTx(async (tx) => {
      const saved = await tx.maintenanceExpense.update({
        where: { id: expense.id },
        data: {
          workStatus: MaintenanceWorkStatus.COMPLETED,
          paymentStatus: ExpensePaymentStatus.PAID,
          paidAmount: expense.amount,
          bankDeductedAmount: previouslyDeducted + deltaToDeduct,
          paidDate: expense.paidDate ?? new Date(),
          paymentMode: expense.paymentMode ?? PaymentMethod.CASH,
          status: ExpenseStatus.RESOLVED,
          resolvedAt: new Date(),
        },
        include: {
          room: { select: EXPENSE_ROOM_SELECT },
          bankAccount: { select: EXPENSE_BANK_SELECT },
        },
      });

      if (expense.bankAccountId && this.bankAccountsService && deltaToDeduct > 0) {
        await this.bankAccountsService.recordMovementInTx(tx, {
          branchId,
          bankAccountId: expense.bankAccountId,
          direction: 'DEBIT',
          amount: deltaToDeduct,
          sourceType: BankTransactionSourceType.MAINTENANCE_EXPENSE,
          sourceId: expense.id,
          referenceNo: expense.paymentReference || expense.invoiceNumber || null,
          remarks: `Resolved expense: ${expense.title}`,
          recordedById: user.id,
        });
      }

      const resolvedMode = expense.paymentMode ?? PaymentMethod.CASH;
      const remainingToPay = Math.max(0, expense.amount - expense.paidAmount);
      if (resolvedMode === PaymentMethod.CASH && remainingToPay > 0 && this.cashLedgerService) {
        await this.cashLedgerService.recordAutoSyncInTx(tx, {
          branchId,
          direction: 'OUTFLOW',
          entryType: 'PAID',
          category: 'EXPENSE',
          customCategory: (expense as any).customCategory ?? null,
          amount: remainingToPay,
          description: `Resolved expense: ${expense.title}`,
          partyName: expense.vendorName || null,
          referenceType: 'MAINTENANCE_EXPENSE',
          referenceId: `${expense.id}:resolve:${expense.amount}`,
          recordedById: user.id,
          transactionDate: new Date(),
        });
      }

      return saved;
    });

    this.eventEmitter?.emit('dashboard.kpis.invalidate', { branchId });
    return updated;
  }
}
