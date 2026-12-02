import {
  IsBoolean,
  IsDateString,
  IsEnum,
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
import { Type } from 'class-transformer';
import { InventoryCategory } from '@prisma/client';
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

  @IsDateString()
  startDate!: string;

  @IsDateString()
  endDate!: string;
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
  name!: string;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  capacity!: number;
}

export class UpdateRoomDto {
  @IsOptional()
  @TrimString()
  @IsString()
  @IsNotEmpty({ message: 'Room name cannot be empty or whitespace' })
  name?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  capacity?: number;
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
