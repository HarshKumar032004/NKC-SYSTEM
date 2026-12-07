import {
  IsArray,
  IsBoolean,
  IsDateString,
  IsEnum,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsPositive,
  IsString,
  IsUUID,
  MaxLength,
  Min,
} from 'class-validator';
import { Transform, Type } from 'class-transformer';
import { InventoryCategory, InventoryIssueType, RoomType } from '@prisma/client';
import { EmptyToUndefined, TrimString } from '../../../common/dto/trim.decorator';

export class CreateAcademicSessionDto {
  @TrimString()
  @IsString()
  @IsNotEmpty({ message: 'Session name cannot be empty or whitespace' })
  @MaxLength(50)
  name!: string;

  @IsDateString()
  startDate!: string;

  @IsDateString()
  endDate!: string;

  @IsOptional()
  @IsBoolean()
  isCurrent?: boolean;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;

  @IsOptional()
  @IsBoolean()
  syncBatchDates?: boolean;
}

export class UpdateAcademicSessionDto {
  @IsOptional()
  @TrimString()
  @IsString()
  @IsNotEmpty({ message: 'Session name cannot be empty or whitespace' })
  @MaxLength(50)
  name?: string;

  @IsOptional()
  @IsDateString()
  startDate?: string;

  @IsOptional()
  @IsDateString()
  endDate?: string;

  @IsOptional()
  @IsBoolean()
  isCurrent?: boolean;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;

  @IsOptional()
  @IsBoolean()
  syncBatchDates?: boolean;
}

export class UpdateCourseDto {
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  baseFee!: number;
}

export class CreateBatchDto {
  @TrimString()
  @IsString()
  @IsNotEmpty({ message: 'Batch name cannot be empty or whitespace' })
  name!: string;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  capacity!: number;

  @IsUUID()
  courseId!: string;

  @IsUUID('4', { message: 'Valid Academic Session (sessionId) is required' })
  sessionId!: string;

  @IsOptional()
  @IsDateString()
  startDate?: string;

  @IsOptional()
  @IsDateString()
  endDate?: string;
}

export class UpdateBatchDto {
  @IsOptional()
  @TrimString()
  @IsString()
  @IsNotEmpty({ message: 'Batch name cannot be empty or whitespace' })
  name?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  capacity?: number;

  @IsOptional()
  @IsUUID()
  courseId?: string;

  @IsOptional()
  @IsUUID()
  sessionId?: string;

  @IsOptional()
  @IsDateString()
  startDate?: string;

  @IsOptional()
  @IsDateString()
  endDate?: string;
}

export class CreateRoomDto {
  @TrimString()
  @IsString()
  @IsNotEmpty({ message: 'Room name cannot be empty or whitespace' })
  @MaxLength(100)
  name!: string;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  capacity!: number;

  @IsOptional()
  @IsEnum(RoomType, { message: 'Invalid room type' })
  roomType?: RoomType;

  @IsOptional()
  @TrimString()
  @IsString()
  @MaxLength(50)
  floor?: string;

  @IsOptional()
  @TrimString()
  @IsString()
  @MaxLength(100)
  building?: string;

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  facilities?: string[];

  @IsOptional()
  @TrimString()
  @IsString()
  @MaxLength(1000)
  description?: string;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

export class UpdateRoomDto {
  @IsOptional()
  @TrimString()
  @IsString()
  @IsNotEmpty({ message: 'Room name cannot be empty or whitespace' })
  @MaxLength(100)
  name?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  capacity?: number;

  @IsOptional()
  @IsEnum(RoomType, { message: 'Invalid room type' })
  roomType?: RoomType;

  @IsOptional()
  @TrimString()
  @IsString()
  @MaxLength(50)
  floor?: string;

  @IsOptional()
  @TrimString()
  @IsString()
  @MaxLength(100)
  building?: string;

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  facilities?: string[];

  @IsOptional()
  @TrimString()
  @IsString()
  @MaxLength(1000)
  description?: string;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

export class AddInventoryItemDto {
  @TrimString()
  @IsString()
  @IsNotEmpty({ message: 'Item name cannot be empty or whitespace' })
  name!: string;

  @IsEnum(InventoryCategory)
  category!: InventoryCategory;

  @TrimString()
  @IsString()
  @IsNotEmpty({ message: 'SKU cannot be empty or whitespace' })
  sku!: string;

  @Type(() => Number)
  @IsInt()
  @Min(0)
  price!: number;

  @Type(() => Number)
  @IsInt()
  @Min(0)
  minStockThreshold!: number;

  @Type(() => Number)
  @IsInt()
  @Min(0)
  initialStock!: number;

  @IsOptional()
  @Transform(({ value }) => value === true || value === 'true')
  @IsBoolean()
  isStudentIssuable?: boolean;

  @IsOptional()
  @Transform(({ value }) => value === true || value === 'true')
  @IsBoolean()
  isPaidForStudent?: boolean;

  @IsOptional()
  @TrimString()
  @IsString()
  @MaxLength(30)
  unit?: string;
}

export class UpdateInventoryItemDto {
  @IsOptional()
  @TrimString()
  @IsString()
  @IsNotEmpty({ message: 'Item name cannot be empty or whitespace' })
  name?: string;

  @IsOptional()
  @IsEnum(InventoryCategory)
  category?: InventoryCategory;

  @IsOptional()
  @TrimString()
  @IsString()
  @IsNotEmpty({ message: 'SKU cannot be empty or whitespace' })
  sku?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  price?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  minStockThreshold?: number;

  @IsOptional()
  @Transform(({ value }) => value === true || value === 'true')
  @IsBoolean()
  isStudentIssuable?: boolean;

  @IsOptional()
  @Transform(({ value }) => value === true || value === 'true')
  @IsBoolean()
  isPaidForStudent?: boolean;

  @IsOptional()
  @TrimString()
  @IsString()
  @MaxLength(30)
  unit?: string;
}

export class AddStockDto {
  @IsUUID()
  itemId!: string;

  @Type(() => Number)
  @IsInt()
  @IsPositive()
  quantity!: number;

  @IsOptional()
  @EmptyToUndefined()
  @IsString()
  remarks?: string;
}

export class RestockInventoryItemDto {
  @Type(() => Number)
  @IsInt()
  @IsPositive()
  quantity!: number;

  @IsOptional()
  @EmptyToUndefined()
  @IsString()
  @MaxLength(500)
  remarks?: string;
}

export class IssueInventoryDto {
  @IsEnum(InventoryIssueType)
  issueType!: InventoryIssueType;

  @Type(() => Number)
  @IsInt()
  @IsPositive()
  quantity!: number;

  @IsOptional()
  @EmptyToUndefined()
  @IsUUID('4', { message: 'Invalid studentId format' })
  studentId?: string;

  @IsOptional()
  @EmptyToUndefined()
  @IsUUID('4', { message: 'Invalid sessionId format' })
  sessionId?: string;

  @IsOptional()
  @IsIn(['INCREASE', 'DECREASE'])
  adjustmentDirection?: 'INCREASE' | 'DECREASE';

  @IsOptional()
  @Transform(({ value }) => (value === undefined ? undefined : value === true || value === 'true'))
  @IsBoolean()
  isPaidOverride?: boolean;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  unitPriceOverride?: number;

  @IsOptional()
  @EmptyToUndefined()
  @IsDateString({}, { message: 'dueDate must be a valid ISO date' })
  dueDate?: string;

  @IsOptional()
  @EmptyToUndefined()
  @IsString()
  @MaxLength(500)
  recipientNote?: string;
}

export class IssueMaterialDto {
  @IsUUID()
  studentId!: string;

  @IsUUID()
  itemId!: string;

  @Type(() => Number)
  @IsInt()
  @IsPositive()
  quantity!: number;

  @IsOptional()
  @EmptyToUndefined()
  @IsString()
  remarks?: string;
}

export class BulkIdCardDto {
  @IsOptional()
  @EmptyToUndefined()
  @IsUUID('4', { message: 'Invalid sessionId format' })
  sessionId?: string;

  @IsOptional()
  @EmptyToUndefined()
  @IsUUID('4', { message: 'Invalid courseId format' })
  courseId?: string;

  @IsOptional()
  @EmptyToUndefined()
  @IsUUID('4', { message: 'Invalid batchId format' })
  batchId?: string;

  @IsOptional()
  @IsArray()
  @IsUUID('4', { each: true })
  studentIds?: string[];
}
