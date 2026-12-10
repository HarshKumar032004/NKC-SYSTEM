import { Transform } from 'class-transformer';
import {
  IsBoolean,
  IsEnum,
  IsInt,
  IsOptional,
  IsString,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';
import { BankAccountCategory, BankTransactionDirection, BankTransactionSourceType } from '@prisma/client';
import { TrimString } from '../../../common/dto/trim.decorator';

const EmptyToNull = () =>
  Transform(({ value }) => {
    if (value === null || value === undefined) return undefined;
    if (typeof value === 'string') {
      const trimmed = value.trim();
      return trimmed.length === 0 ? null : trimmed;
    }
    return value;
  });

export class CreateBankAccountDto {
  @TrimString()
  @IsString()
  @MinLength(4)
  @MaxLength(60)
  accountNumber!: string;

  @TrimString()
  @IsString()
  @MinLength(2)
  @MaxLength(150)
  accountLabel!: string;

  @IsOptional()
  @EmptyToNull()
  @IsString()
  @MaxLength(150)
  bankName?: string | null;

  @IsOptional()
  @IsEnum(BankAccountCategory)
  defaultFeeCategory?: BankAccountCategory;

  @IsOptional()
  @IsInt()
  @Min(0)
  initialBalance?: number;

  @IsOptional()
  @IsBoolean()
  isGlobal?: boolean;
}

export class UpdateBankAccountDto {
  @IsOptional()
  @TrimString()
  @IsString()
  @MinLength(2)
  @MaxLength(150)
  accountLabel?: string;

  @IsOptional()
  @EmptyToNull()
  @IsString()
  @MaxLength(150)
  bankName?: string | null;

  @IsOptional()
  @IsEnum(BankAccountCategory)
  defaultFeeCategory?: BankAccountCategory;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

export class UpdateBankBalanceDto {
  @IsInt()
  @Min(0)
  newBalance!: number; // Integer paise

  @IsOptional()
  @EmptyToNull()
  @IsString()
  @MaxLength(150)
  referenceNo?: string | null;

  @TrimString()
  @IsString()
  @MinLength(2, { message: 'Please provide a brief remark explaining this balance update' })
  @MaxLength(500)
  remarks!: string;
}

export class BankAccountTransactionsQueryDto {
  @IsOptional()
  @IsEnum(BankTransactionDirection)
  direction?: BankTransactionDirection;

  @IsOptional()
  @IsEnum(BankTransactionSourceType)
  sourceType?: BankTransactionSourceType;

  @IsOptional()
  @IsInt()
  @Min(1)
  page?: number;

  @IsOptional()
  @IsInt()
  @Min(1)
  limit?: number;
}
