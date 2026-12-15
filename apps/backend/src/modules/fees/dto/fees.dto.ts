import { Transform, Type } from 'class-transformer';
import {
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsEnum,
  IsInt,
  IsISO8601,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import { FeeSplitHead, PaymentMethod } from '@prisma/client';
import { EmptyToUndefined, TrimString } from '../../../common/dto/trim.decorator';

export class CreateFeeStructureDto {
  @TrimString()
  @IsString()
  @IsNotEmpty({ message: 'Fee structure name cannot be empty or whitespace' })
  @MaxLength(150)
  name!: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  totalAmount?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  tuitionAmount?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  hostelAmount?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  hostelAcFee?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  hostelNonAcFee?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  messAmount?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  laundryFee?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  otherAmount?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  admissionTuitionAmount?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  admissionHostelAmount?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  admissionMessAmount?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  admissionOtherAmount?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(12)
  defaultInstallments?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(365)
  installmentIntervalDays?: number;

  @IsOptional()
  @EmptyToUndefined()
  @IsUUID('4', { message: 'Invalid courseId format' })
  courseId?: string;

  @IsOptional()
  @EmptyToUndefined()
  @IsUUID('4', { message: 'Invalid batchId format' })
  batchId?: string;

  @IsUUID('4', { message: 'Valid Academic Session (sessionId) is required' })
  sessionId!: string;
}

export class UpdateFeeStructureDto {
  @IsOptional()
  @TrimString()
  @IsString()
  @IsNotEmpty({ message: 'Fee structure name cannot be empty or whitespace' })
  @MaxLength(150)
  name?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  tuitionAmount?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  hostelAmount?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  hostelAcFee?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  hostelNonAcFee?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  messAmount?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  laundryFee?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  otherAmount?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  admissionTuitionAmount?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  admissionHostelAmount?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  admissionMessAmount?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  admissionOtherAmount?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  totalAmount?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(12)
  defaultInstallments?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(365)
  installmentIntervalDays?: number;

  @IsOptional()
  @EmptyToUndefined()
  @IsUUID('4', { message: 'Invalid courseId format' })
  courseId?: string | null;

  @IsOptional()
  @EmptyToUndefined()
  @IsUUID('4', { message: 'Invalid batchId format' })
  batchId?: string | null;

  @IsOptional()
  @EmptyToUndefined()
  @IsUUID('4', { message: 'Valid Academic Session (sessionId) is required' })
  sessionId?: string;

  @IsOptional()
  @Transform(({ value }) => value === true || value === 'true')
  @IsBoolean()
  isArchived?: boolean;
}

export class AssignFeePlanDto {
  @IsUUID('4', { message: 'Valid studentId is required' })
  studentId!: string;

  @IsUUID('4', { message: 'Valid feeStructureId is required' })
  feeStructureId!: string;

  @IsOptional()
  @Transform(({ value }) => (value === undefined ? undefined : value === true || value === 'true'))
  @IsBoolean()
  isHosteler?: boolean;

  @IsOptional()
  @EmptyToUndefined()
  @IsEnum(['AC', 'NON_AC'])
  hostelRoomType?: 'AC' | 'NON_AC';

  @IsOptional()
  @Transform(({ value }) => (value === undefined ? undefined : value === true || value === 'true'))
  @IsBoolean()
  hasLaundry?: boolean;

  @IsOptional()
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(100)
  discountPercent?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(12)
  installmentsCount?: number;

  @IsOptional()
  @EmptyToUndefined()
  @IsISO8601({}, { message: 'firstDueDate must be a valid ISO date' })
  firstDueDate?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(365)
  intervalDays?: number;

  @IsOptional()
  @Transform(({ value }) => value === true || value === 'true')
  @IsBoolean()
  replaceUnpaid?: boolean;

  @IsOptional()
  @Transform(({ value }) =>
    value === undefined ? undefined : value === true || value === 'true',
  )
  @IsBoolean()
  includeAdmissionFee?: boolean;
}

export class ProcessPaymentDto {
  @Type(() => Number)
  @IsInt()
  @Min(1)
  amount!: number;

  @IsEnum(PaymentMethod)
  paymentMethod!: PaymentMethod;

  @IsOptional()
  @EmptyToUndefined()
  @IsString()
  @MaxLength(100)
  referenceNumber?: string;
}

export class FeeSplitRowDto {
  @IsEnum(FeeSplitHead)
  feeHead!: FeeSplitHead;

  @Type(() => Number)
  @IsInt()
  @Min(0)
  amount!: number;

  @IsOptional()
  @EmptyToUndefined()
  @IsUUID('4', { message: 'Invalid bankAccountId format' })
  bankAccountId?: string;

  @IsOptional()
  @EmptyToUndefined()
  @IsString()
  @MaxLength(120)
  utrNumber?: string;
}

export class UnifiedCollectFeeDto {
  @IsUUID('4', { message: 'Valid studentId is required' })
  studentId!: string;

  @IsOptional()
  @EmptyToUndefined()
  @IsString()
  @MaxLength(50)
  receiptNumber?: string;

  @IsISO8601({}, { message: 'receiptDate must be a valid ISO date' })
  receiptDate!: string;

  @IsOptional()
  @EmptyToUndefined()
  @IsISO8601({}, { message: 'transactionDate must be a valid ISO date' })
  transactionDate?: string;

  @IsOptional()
  @EmptyToUndefined()
  @IsUUID('4', { message: 'Invalid receiptBranchId format' })
  receiptBranchId?: string;

  @IsOptional()
  @EmptyToUndefined()
  @IsString()
  @MaxLength(150)
  receiptBranchName?: string;

  @IsOptional()
  @EmptyToUndefined()
  @IsString()
  @MaxLength(200)
  receivedFrom?: string;

  @IsOptional()
  @EmptyToUndefined()
  @IsString()
  @MaxLength(1000)
  address?: string;

  @IsEnum(PaymentMethod)
  paymentMode!: PaymentMethod;

  @IsOptional()
  @EmptyToUndefined()
  @IsString()
  @MaxLength(500)
  utrChequeNumbers?: string;

  @IsOptional()
  @EmptyToUndefined()
  @IsString()
  @MaxLength(1000)
  remarks?: string;

  @IsArray()
  @ArrayMinSize(1, { message: 'At least one fee split row is required' })
  @ValidateNested({ each: true })
  @Type(() => FeeSplitRowDto)
  splits!: FeeSplitRowDto[];
}

export class UpdateReceiptNumberDto {
  @TrimString()
  @IsString()
  @IsNotEmpty({ message: 'Receipt number cannot be empty' })
  @MaxLength(50)
  receiptNumber!: string;
}
