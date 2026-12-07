import { Injectable, ForbiddenException, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { ExpenseCategory, ExpenseStatus, PaymentMethod, User } from '@prisma/client';
import { IsEnum, IsInt, IsNotEmpty, IsOptional, IsString, IsUUID, Min } from 'class-validator';
import { Type } from 'class-transformer';
import { EmptyToUndefined, TrimString } from '../../common/dto/trim.decorator';

export class CreateExpenseDto {
  @TrimString()
  @IsString()
  @IsNotEmpty({ message: 'Expense title cannot be empty or whitespace' })
  title!: string;

  @IsEnum(ExpenseCategory)
  category!: ExpenseCategory;

  @Type(() => Number)
  @IsInt()
  @Min(0)
  amount!: number;

  @IsEnum(PaymentMethod)
  paymentMode!: PaymentMethod;

  @IsOptional()
  @EmptyToUndefined()
  @IsString()
  explanation?: string;

  @IsOptional()
  @EmptyToUndefined()
  @IsUUID('4', { message: 'Invalid roomId format' })
  roomId?: string;

  @IsOptional()
  @IsUUID()
  branchId?: string;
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

@Injectable()
export class MaintenanceService {
  constructor(private readonly prisma: PrismaService) {}

  private assertAdminRole(user: any, message: string): void {
    if (
      !user ||
      (user.role !== 'SUPER_ADMIN' && user.role !== 'BRANCH_ADMIN' && user.role !== 'ACCOUNTANT')
    ) {
      throw new ForbiddenException(message);
    }
  }

  async findAll(branchId: string, search?: string, status?: ExpenseStatus, user?: User, roomId?: string) {
    this.assertAdminRole(user, 'You do not have permission to view expenses.');

    const where: any = { branchId };

    if (search) {
      where.OR = [
        { title: { contains: search, mode: 'insensitive' } },
        { explanation: { contains: search, mode: 'insensitive' } },
      ];
    }

    if (status) {
      where.status = status;
    }

    if (roomId) {
      where.roomId = roomId;
    }

    return this.prisma.maintenanceExpense.findMany({
      where,
      include: {
        room: { select: EXPENSE_ROOM_SELECT },
      },
      orderBy: { createdAt: 'desc' },
      take: 100,
    });
  }

  async create(dto: CreateExpenseDto, user: User) {
    this.assertAdminRole(user, 'You do not have permission to log expenses.');

    const activeBranchId = (user as any).role === 'SUPER_ADMIN' ? (dto.branchId ?? user.branchId) : user.branchId;

    if (dto.roomId) {
      const room = await this.prisma.room.findFirst({
        where: { id: dto.roomId, branchId: activeBranchId, isArchived: false },
        select: { id: true },
      });
      if (!room) {
        throw new NotFoundException('Selected room does not exist in this branch.');
      }
    }

    return this.prisma.maintenanceExpense.create({
      data: {
        title: dto.title,
        category: dto.category,
        amount: dto.amount,
        paymentMode: dto.paymentMode,
        explanation: dto.explanation,
        roomId: dto.roomId || null,
        branchId: activeBranchId,
      },
      include: {
        room: { select: EXPENSE_ROOM_SELECT },
      },
    });
  }

  async resolveExpense(id: string, branchId: string, user: User) {
    this.assertAdminRole(user, 'You do not have permission to resolve expenses.');

    const expense = await this.prisma.maintenanceExpense.findFirst({
      where: { id, branchId },
    });

    if (!expense) {
      throw new NotFoundException('Expense not found');
    }

    return this.prisma.maintenanceExpense.update({
      where: { id },
      data: {
        status: 'RESOLVED',
        resolvedAt: new Date(),
      },
      include: {
        room: { select: EXPENSE_ROOM_SELECT },
      },
    });
  }
}
