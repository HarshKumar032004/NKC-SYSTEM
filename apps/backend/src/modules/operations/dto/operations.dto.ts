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
import { Type, Transform } from 'class-transformer';
import {
  AdmissionKitCategory,
  InventoryCategory,
  InventoryIssueType,
  PaymentMethod,
  RoomType,
} from '@prisma/client';
import { EmptyToUndefined, TrimString } from '../../../common/dto/trim.decorator';

const normalizeOptionalString = (value: unknown): unknown => {
  if (value === null || value === undefined) return undefined;
  if (typeof value !== 'string') return value;
  const trimmed = value.trim();
  return trimmed === '' ? undefined : trimmed;
};

const normalizeOptionalInt = (value: unknown): unknown => {
  if (value === null || value === undefined || value === '') return undefined;
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (trimmed === '') return undefined;
    return Number(trimmed);
  }
  return value;
};

const normalizeOptionalBoolean = (value: unknown): unknown => {
  if (value === null || value === undefined || value === '') return undefined;
  if (typeof value === 'boolean') return value;
  if (typeof value === 'string') {
    const normalized = value.trim().toLowerCase();
    if (normalized === '') return undefined;
    if (normalized === 'true' || normalized === '1') return true;
    if (normalized === 'false' || normalized === '0') return false;
  }
  return value;
};

const normalizeOptionalDateInput = (value: unknown): unknown => {
  const cleaned = normalizeOptionalString(value);
  if (cleaned === undefined || typeof cleaned !== 'string') return cleaned;
  const ymdMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(cleaned);
  if (ymdMatch) {
    const year = Number(ymdMatch[1]);
    const month = Number(ymdMatch[2]);
    const day = Number(ymdMatch[3]);
    const parsed = new Date(Date.UTC(year, month - 1, day));
    if (
      parsed.getUTCFullYear() === year &&
      parsed.getUTCMonth() === month - 1 &&
      parsed.getUTCDate() === day
    ) {
      return parsed.toISOString();
    }
    return 'invalid-calendar-date';
  }
  return cleaned;
};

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

  @IsOptional()
  @EmptyToUndefined()
  @IsUUID()
  courseId?: string;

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
  @EmptyToUndefined()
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

  @IsOptional()
  @Transform(({ value, obj, key }) => normalizeOptionalString(rawInput(value, obj, key)))
  @IsString()
  @MaxLength(100)
  customCategory?: string;

  @IsOptional()
  @Transform(({ value, obj, key }) => normalizeOptionalString(rawInput(value, obj, key)))
  @IsString()
  @MaxLength(150)
  customLabel?: string;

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

  @IsOptional()
  @Transform(({ value, obj, key }) => normalizeOptionalInt(rawInput(value, obj, key)))
  @IsInt({ message: 'unitPurchaseCost must be an integer amount in paise' })
  @Min(0)
  unitPurchaseCost?: number;

  @IsOptional()
  @Transform(({ value, obj, key }) => normalizeOptionalInt(rawInput(value, obj, key)))
  @IsInt({ message: 'totalPurchaseAmount must be an integer amount in paise' })
  @Min(0)
  totalPurchaseAmount?: number;

  @IsOptional()
  @Transform(({ value, obj, key }) => normalizeOptionalString(rawInput(value, obj, key)))
  @IsString()
  @MaxLength(120)
  invoiceNumber?: string;

  @IsOptional()
  @Transform(({ value, obj, key }) => normalizeOptionalString(rawInput(value, obj, key)))
  @IsString()
  @MaxLength(150)
  buyerName?: string;

  @IsOptional()
  @Transform(({ value, obj, key }) => normalizeOptionalString(rawInput(value, obj, key)))
  @IsString()
  @MaxLength(180)
  supplierName?: string;

  @IsOptional()
  @Transform(({ value, obj, key }) => normalizeOptionalString(rawInput(value, obj, key)))
  @IsString()
  @MaxLength(100)
  supplierContact?: string;

  @IsOptional()
  @Transform(({ value, obj, key }) => normalizeOptionalDateInput(rawInput(value, obj, key)))
  @IsDateString({}, { message: 'purchaseDate must be a valid ISO date' })
  purchaseDate?: string;

  @IsOptional()
  @Transform(({ value, obj, key }) => normalizeOptionalString(rawInput(value, obj, key)))
  @IsString()
  @MaxLength(500)
  purchaseRemarks?: string;

  @IsOptional()
  @IsEnum(PaymentMethod)
  paymentMode?: PaymentMethod;

  @IsOptional()
  @Transform(({ value, obj, key }) => normalizeOptionalString(rawInput(value, obj, key)))
  @IsString()
  @MaxLength(150)
  paymentReference?: string;

  @IsOptional()
  @Transform(({ value, obj, key }) => normalizeOptionalString(rawInput(value, obj, key)))
  @IsString()
  @MaxLength(150)
  utrNumber?: string;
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
  @Transform(({ value, obj, key }) => normalizeOptionalString(rawInput(value, obj, key)))
  @IsString()
  @MaxLength(100)
  customCategory?: string;

  @IsOptional()
  @Transform(({ value, obj, key }) => normalizeOptionalString(rawInput(value, obj, key)))
  @IsString()
  @MaxLength(150)
  customLabel?: string;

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

  @IsOptional()
  @Transform(({ value, obj, key }) => normalizeOptionalInt(rawInput(value, obj, key)))
  @IsInt({ message: 'unitPurchaseCost must be an integer amount in paise' })
  @Min(0)
  unitPurchaseCost?: number;

  @IsOptional()
  @Transform(({ value, obj, key }) => normalizeOptionalString(rawInput(value, obj, key)))
  @IsString()
  @MaxLength(120)
  invoiceNumber?: string;

  @IsOptional()
  @Transform(({ value, obj, key }) => normalizeOptionalString(rawInput(value, obj, key)))
  @IsString()
  @MaxLength(150)
  buyerName?: string;

  @IsOptional()
  @Transform(({ value, obj, key }) => normalizeOptionalString(rawInput(value, obj, key)))
  @IsString()
  @MaxLength(180)
  supplierName?: string;

  @IsOptional()
  @Transform(({ value, obj, key }) => normalizeOptionalString(rawInput(value, obj, key)))
  @IsString()
  @MaxLength(100)
  supplierContact?: string;

  @IsOptional()
  @Transform(({ value, obj, key }) => normalizeOptionalDateInput(rawInput(value, obj, key)))
  @IsDateString({}, { message: 'purchaseDate must be a valid ISO date' })
  purchaseDate?: string;

  @IsOptional()
  @IsEnum(PaymentMethod)
  paymentMode?: PaymentMethod;

  @IsOptional()
  @Transform(({ value, obj, key }) => normalizeOptionalString(rawInput(value, obj, key)))
  @IsString()
  @MaxLength(150)
  paymentReference?: string;

  @IsOptional()
  @Transform(({ value, obj, key }) => normalizeOptionalString(rawInput(value, obj, key)))
  @IsString()
  @MaxLength(150)
  utrNumber?: string;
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

  @IsOptional()
  @Transform(({ value, obj, key }) => normalizeOptionalInt(rawInput(value, obj, key)))
  @IsInt({ message: 'unitCost must be an integer amount in paise' })
  @Min(0)
  unitCost?: number;

  @IsOptional()
  @Transform(({ value, obj, key }) => normalizeOptionalInt(rawInput(value, obj, key)))
  @IsInt({ message: 'totalAmount must be an integer amount in paise' })
  @Min(0)
  totalAmount?: number;

  @IsOptional()
  @Transform(({ value, obj, key }) => normalizeOptionalString(rawInput(value, obj, key)))
  @IsString()
  @MaxLength(120)
  invoiceNumber?: string;

  @IsOptional()
  @Transform(({ value, obj, key }) => normalizeOptionalString(rawInput(value, obj, key)))
  @IsString()
  @MaxLength(150)
  buyerName?: string;

  @IsOptional()
  @Transform(({ value, obj, key }) => normalizeOptionalString(rawInput(value, obj, key)))
  @IsString()
  @MaxLength(180)
  supplierName?: string;

  @IsOptional()
  @Transform(({ value, obj, key }) => normalizeOptionalString(rawInput(value, obj, key)))
  @IsString()
  @MaxLength(100)
  supplierContact?: string;

  @IsOptional()
  @Transform(({ value, obj, key }) => normalizeOptionalDateInput(rawInput(value, obj, key)))
  @IsDateString({}, { message: 'purchaseDate must be a valid ISO date' })
  purchaseDate?: string;

  @IsOptional()
  @IsEnum(PaymentMethod)
  paymentMode?: PaymentMethod;

  @IsOptional()
  @Transform(({ value, obj, key }) => normalizeOptionalString(rawInput(value, obj, key)))
  @IsString()
  @MaxLength(150)
  paymentReference?: string;

  @IsOptional()
  @Transform(({ value, obj, key }) => normalizeOptionalString(rawInput(value, obj, key)))
  @IsString()
  @MaxLength(150)
  utrNumber?: string;
}

const rawInput = (value: unknown, obj: unknown, key: string): unknown =>
  obj && typeof obj === 'object' && key in obj
    ? (obj as Record<string, unknown>)[key]
    : value;

export class IssueInventoryDto {
  @IsEnum(InventoryIssueType)
  issueType!: InventoryIssueType;

  @Transform(({ value, obj, key }) => {
    const raw = rawInput(value, obj, key);
    if (typeof raw === 'string' && raw.trim() !== '') {
      return Number(raw.trim());
    }
    return raw;
  })
  @IsInt({ message: 'Quantity must be a whole number.' })
  @IsPositive({ message: 'Quantity must be greater than zero.' })
  quantity!: number;

  @IsOptional()
  @Transform(({ value, obj, key }) => normalizeOptionalString(rawInput(value, obj, key)))
  @IsUUID(undefined, { message: 'Invalid studentId format' })
  studentId?: string;

  @IsOptional()
  @Transform(({ value, obj, key }) => normalizeOptionalString(rawInput(value, obj, key)))
  @IsUUID(undefined, { message: 'Invalid sessionId format' })
  sessionId?: string;

  @IsOptional()
  @Transform(({ value, obj, key }) => normalizeOptionalString(rawInput(value, obj, key)))
  @IsIn(['INCREASE', 'DECREASE'])
  adjustmentDirection?: 'INCREASE' | 'DECREASE';

  @IsOptional()
  @Transform(({ value, obj, key }) => normalizeOptionalBoolean(rawInput(value, obj, key)))
  @IsBoolean()
  isPaidOverride?: boolean;

  @IsOptional()
  @Transform(({ value, obj, key }) => normalizeOptionalInt(rawInput(value, obj, key)))
  @IsInt({ message: 'unitPriceOverride must be an integer amount in paise' })
  @Min(0)
  unitPriceOverride?: number;

  @IsOptional()
  @Transform(({ value, obj, key }) => normalizeOptionalDateInput(rawInput(value, obj, key)))
  @IsDateString({}, { message: 'dueDate must be a valid ISO date' })
  dueDate?: string;

  @IsOptional()
  @Transform(({ value, obj, key }) => normalizeOptionalString(rawInput(value, obj, key)))
  @IsString()
  @MaxLength(500)
  recipientNote?: string;

  @IsOptional()
  @Transform(({ value, obj, key }) => normalizeOptionalString(rawInput(value, obj, key)))
  @IsString()
  @MaxLength(500)
  purpose?: string;

  @IsOptional()
  @Transform(({ value, obj, key }) => normalizeOptionalString(rawInput(value, obj, key)))
  @IsString()
  @MaxLength(500)
  notes?: string;

  @IsOptional()
  @Transform(({ value, obj, key }) => normalizeOptionalString(rawInput(value, obj, key)))
  @IsUUID(undefined, { message: 'Invalid kitItemId format' })
  kitItemId?: string;

  @IsOptional()
  @Transform(({ value, obj, key }) => normalizeOptionalBoolean(rawInput(value, obj, key)))
  @IsBoolean()
  isAdmissionKitIssue?: boolean;

  @IsOptional()
  @Transform(({ value, obj, key }) => normalizeOptionalString(rawInput(value, obj, key)))
  @IsString()
  @MaxLength(30)
  variantSize?: string;

  @IsOptional()
  @Transform(({ value, obj, key }) => normalizeOptionalString(rawInput(value, obj, key)))
  @IsString()
  @MaxLength(50)
  variantColor?: string;

  @IsOptional()
  @Transform(({ value, obj, key }) => normalizeOptionalInt(rawInput(value, obj, key)))
  @IsInt({ message: 'customUnitPrice must be an integer amount in paise' })
  @Min(0)
  customUnitPrice?: number;

  @IsOptional()
  @Transform(({ value, obj, key }) => normalizeOptionalString(rawInput(value, obj, key)))
  @IsString()
  @MaxLength(500)
  discountRemark?: string;

  @IsOptional()
  @Transform(({ value, obj, key }) => normalizeOptionalString(rawInput(value, obj, key)))
  @IsUUID(undefined, { message: 'Invalid admissionTakenById format' })
  admissionTakenById?: string;

  @IsOptional()
  @Transform(({ value, obj, key }) => normalizeOptionalString(rawInput(value, obj, key)))
  @IsString()
  @MaxLength(150)
  admissionTakenByName?: string;
}

export class CreateAdmissionKitItemDto {
  @TrimString()
  @IsString()
  @IsNotEmpty({ message: 'Kit item name cannot be empty or whitespace' })
  @MaxLength(255)
  name!: string;

  @IsEnum(AdmissionKitCategory)
  category!: AdmissionKitCategory;

  @IsOptional()
  @Transform(({ value, obj, key }) => normalizeOptionalString(rawInput(value, obj, key)))
  @IsUUID(undefined, { message: 'Invalid parentId format' })
  parentId?: string;

  @IsOptional()
  @Transform(({ value, obj, key }) => normalizeOptionalString(rawInput(value, obj, key)))
  @IsUUID(undefined, { message: 'Invalid inventoryItemId format' })
  inventoryItemId?: string;

  @IsOptional()
  @Transform(({ value, obj, key }) => normalizeOptionalString(rawInput(value, obj, key)))
  @IsString()
  @MaxLength(100)
  subjectName?: string;

  @IsOptional()
  @Transform(({ value, obj, key }) => normalizeOptionalString(rawInput(value, obj, key)))
  @IsString()
  @MaxLength(30)
  size?: string;

  @IsOptional()
  @Transform(({ value, obj, key }) => normalizeOptionalString(rawInput(value, obj, key)))
  @IsString()
  @MaxLength(50)
  color?: string;

  @IsOptional()
  @Transform(({ value, obj, key }) => normalizeOptionalString(rawInput(value, obj, key)))
  @IsString()
  @MaxLength(500)
  description?: string;

  @IsOptional()
  @Transform(({ value, obj, key }) => normalizeOptionalInt(rawInput(value, obj, key)))
  @IsInt()
  @Min(0)
  unitPrice?: number;

  @IsOptional()
  @Transform(({ value, obj, key }) => normalizeOptionalInt(rawInput(value, obj, key)))
  @IsInt()
  @Min(0)
  initialStock?: number;

  @IsOptional()
  @Transform(({ value, obj, key }) => normalizeOptionalString(rawInput(value, obj, key)))
  @IsString()
  @MaxLength(50)
  sku?: string;

  @IsOptional()
  @Transform(({ value, obj, key }) => normalizeOptionalBoolean(rawInput(value, obj, key)))
  @IsBoolean()
  isIncludedFreeOnAdmission?: boolean;

  @IsOptional()
  @Transform(({ value, obj, key }) => normalizeOptionalInt(rawInput(value, obj, key)))
  @IsInt()
  @Min(1)
  maxFreeQuantity?: number;

  @IsOptional()
  @Transform(({ value, obj, key }) => normalizeOptionalInt(rawInput(value, obj, key)))
  @IsInt()
  @Min(0)
  sortOrder?: number;

  @IsOptional()
  @Transform(({ value, obj, key }) => normalizeOptionalBoolean(rawInput(value, obj, key)))
  @IsBoolean()
  isGroupOnly?: boolean;
}

export class UpdateAdmissionKitItemDto {
  @IsOptional()
  @TrimString()
  @IsString()
  @IsNotEmpty()
  @MaxLength(255)
  name?: string;

  @IsOptional()
  @IsEnum(AdmissionKitCategory)
  category?: AdmissionKitCategory;

  @IsOptional()
  @Transform(({ value, obj, key }) => normalizeOptionalString(rawInput(value, obj, key)))
  @IsUUID(undefined, { message: 'Invalid parentId format' })
  parentId?: string;

  @IsOptional()
  @Transform(({ value, obj, key }) => normalizeOptionalString(rawInput(value, obj, key)))
  @IsUUID(undefined, { message: 'Invalid inventoryItemId format' })
  inventoryItemId?: string;

  @IsOptional()
  @Transform(({ value, obj, key }) => normalizeOptionalString(rawInput(value, obj, key)))
  @IsString()
  @MaxLength(100)
  subjectName?: string;

  @IsOptional()
  @Transform(({ value, obj, key }) => normalizeOptionalString(rawInput(value, obj, key)))
  @IsString()
  @MaxLength(30)
  size?: string;

  @IsOptional()
  @Transform(({ value, obj, key }) => normalizeOptionalString(rawInput(value, obj, key)))
  @IsString()
  @MaxLength(50)
  color?: string;

  @IsOptional()
  @Transform(({ value, obj, key }) => normalizeOptionalString(rawInput(value, obj, key)))
  @IsString()
  @MaxLength(500)
  description?: string;

  @IsOptional()
  @Transform(({ value, obj, key }) => normalizeOptionalInt(rawInput(value, obj, key)))
  @IsInt()
  @Min(0)
  unitPrice?: number;

  @IsOptional()
  @Transform(({ value, obj, key }) => normalizeOptionalBoolean(rawInput(value, obj, key)))
  @IsBoolean()
  isIncludedFreeOnAdmission?: boolean;

  @IsOptional()
  @Transform(({ value, obj, key }) => normalizeOptionalInt(rawInput(value, obj, key)))
  @IsInt()
  @Min(1)
  maxFreeQuantity?: number;

  @IsOptional()
  @Transform(({ value, obj, key }) => normalizeOptionalInt(rawInput(value, obj, key)))
  @IsInt()
  @Min(0)
  sortOrder?: number;

  @IsOptional()
  @Transform(({ value, obj, key }) => normalizeOptionalBoolean(rawInput(value, obj, key)))
  @IsBoolean()
  isActive?: boolean;
}

export class AdmissionKitSelectionDto {
  @IsOptional()
  @Transform(({ value, obj, key }) => normalizeOptionalString(rawInput(value, obj, key)))
  @IsUUID()
  kitItemId?: string;

  @IsOptional()
  @Transform(({ value, obj, key }) => normalizeOptionalString(rawInput(value, obj, key)))
  @IsUUID()
  inventoryItemId?: string;

  @Type(() => Number)
  @IsInt()
  @IsPositive()
  quantity = 1;

  @IsOptional()
  @Transform(({ value, obj, key }) => normalizeOptionalString(rawInput(value, obj, key)))
  @IsString()
  @MaxLength(30)
  variantSize?: string;

  @IsOptional()
  @Transform(({ value, obj, key }) => normalizeOptionalString(rawInput(value, obj, key)))
  @IsString()
  @MaxLength(50)
  variantColor?: string;

  @IsOptional()
  @Transform(({ value, obj, key }) => normalizeOptionalString(rawInput(value, obj, key)))
  @IsString()
  @MaxLength(500)
  notes?: string;
}

export class IssueAdmissionKitDto {
  @IsUUID(undefined, { message: 'Valid studentId is required' })
  studentId!: string;

  @IsOptional()
  @Transform(({ value, obj, key }) => normalizeOptionalString(rawInput(value, obj, key)))
  @IsUUID()
  sessionId?: string;

  @IsArray()
  @Type(() => AdmissionKitSelectionDto)
  selections!: AdmissionKitSelectionDto[];

  @IsOptional()
  @Transform(({ value, obj, key }) => normalizeOptionalInt(rawInput(value, obj, key)))
  @IsInt()
  @Min(0)
  customUnitPrice?: number;

  @IsOptional()
  @Transform(({ value, obj, key }) => normalizeOptionalString(rawInput(value, obj, key)))
  @IsString()
  @MaxLength(500)
  discountRemark?: string;

  @IsOptional()
  @Transform(({ value, obj, key }) => normalizeOptionalString(rawInput(value, obj, key)))
  @IsUUID()
  admissionTakenById?: string;

  @IsOptional()
  @Transform(({ value, obj, key }) => normalizeOptionalString(rawInput(value, obj, key)))
  @IsString()
  @MaxLength(150)
  admissionTakenByName?: string;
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
