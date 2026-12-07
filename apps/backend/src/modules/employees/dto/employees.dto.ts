import { Transform, Type } from 'class-transformer';
import {
  IsDateString,
  IsEmail,
  IsEnum,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import {
  BloodGroup,
  EmployeeCategory,
  EmployeeDocumentType,
  EmployeeStatus,
  EmploymentType,
  Gender,
  PaymentFrequency,
} from '@prisma/client';
import { EmptyToUndefined, TrimString } from '../../../common/dto/trim.decorator';

const PHONE_REGEX = /^[0-9+\-()\s]{7,20}$/;

export const ALLOWED_EMPLOYEE_UPLOAD_MIMES = [
  'image/jpeg',
  'image/png',
  'image/webp',
  'application/pdf',
] as const;

export const MAX_EMPLOYEE_UPLOAD_SIZE_BYTES = 10 * 1024 * 1024;

export class CreateEmployeeDto {
  @TrimString()
  @IsString()
  @IsNotEmpty({ message: 'First name is required' })
  @MaxLength(100)
  firstName!: string;

  @TrimString()
  @IsString()
  @IsNotEmpty({ message: 'Last name is required' })
  @MaxLength(100)
  lastName!: string;

  @IsEnum(EmployeeCategory, { message: 'Select a valid employee category' })
  category!: EmployeeCategory;

  @IsOptional()
  @EmptyToUndefined()
  @TrimString()
  @IsString()
  @MaxLength(120)
  designation?: string;

  @IsOptional()
  @EmptyToUndefined()
  @TrimString()
  @IsString()
  @MaxLength(100)
  department?: string;

  @IsOptional()
  @EmptyToUndefined()
  @TrimString()
  @IsString()
  @MaxLength(2048)
  photoUrl?: string;

  @IsOptional()
  @EmptyToUndefined()
  @IsDateString()
  dob?: string;

  @IsOptional()
  @EmptyToUndefined()
  @IsEnum(Gender)
  gender?: Gender;

  @IsOptional()
  @EmptyToUndefined()
  @IsEnum(BloodGroup)
  bloodGroup?: BloodGroup;

  @TrimString()
  @IsString()
  @IsNotEmpty({ message: 'Phone number is required' })
  @Matches(PHONE_REGEX, { message: 'Phone must be 7-20 valid characters' })
  phone!: string;

  @IsOptional()
  @EmptyToUndefined()
  @TrimString()
  @IsString()
  @Matches(PHONE_REGEX, { message: 'Alternate phone must be 7-20 valid characters' })
  alternatePhone?: string;

  @IsOptional()
  @EmptyToUndefined()
  @TrimString()
  @IsEmail({}, { message: 'Enter a valid email address' })
  @MaxLength(255)
  email?: string;

  @IsOptional()
  @EmptyToUndefined()
  @TrimString()
  @IsString()
  @MaxLength(500)
  address?: string;

  @IsOptional()
  @EmptyToUndefined()
  @TrimString()
  @IsString()
  @MaxLength(100)
  city?: string;

  @IsOptional()
  @EmptyToUndefined()
  @TrimString()
  @IsString()
  @MaxLength(100)
  state?: string;

  @IsOptional()
  @EmptyToUndefined()
  @TrimString()
  @IsString()
  @MaxLength(12)
  pincode?: string;

  @IsOptional()
  @EmptyToUndefined()
  @TrimString()
  @IsString()
  @MaxLength(150)
  emergencyContactName?: string;

  @IsOptional()
  @EmptyToUndefined()
  @TrimString()
  @IsString()
  @Matches(PHONE_REGEX, { message: 'Emergency phone must be 7-20 valid characters' })
  emergencyContactPhone?: string;

  @IsOptional()
  @EmptyToUndefined()
  @IsDateString()
  joiningDate?: string;

  @IsOptional()
  @IsEnum(EmploymentType)
  employmentType?: EmploymentType;

  @IsOptional()
  @EmptyToUndefined()
  @TrimString()
  @IsString()
  @MaxLength(80)
  shiftTiming?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  baseSalary?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  hourlyRate?: number;

  @IsOptional()
  @IsEnum(PaymentFrequency)
  paymentFrequency?: PaymentFrequency;

  @IsOptional()
  @EmptyToUndefined()
  @TrimString()
  @IsString()
  @MaxLength(120)
  bankName?: string;

  @IsOptional()
  @EmptyToUndefined()
  @TrimString()
  @IsString()
  @MaxLength(50)
  bankAccountNo?: string;

  @IsOptional()
  @EmptyToUndefined()
  @TrimString()
  @IsString()
  @MaxLength(20)
  ifscCode?: string;

  @IsOptional()
  @EmptyToUndefined()
  @TrimString()
  @IsString()
  @MaxLength(100)
  upiId?: string;

  @IsOptional()
  @EmptyToUndefined()
  @TrimString()
  @IsString()
  @MaxLength(20)
  panNumber?: string;

  @IsOptional()
  @EmptyToUndefined()
  @TrimString()
  @IsString()
  @MaxLength(40)
  govIdType?: string;

  @IsOptional()
  @EmptyToUndefined()
  @TrimString()
  @IsString()
  @MaxLength(10)
  govIdLast4?: string;

  @IsOptional()
  @IsEnum(EmployeeStatus)
  status?: EmployeeStatus;

  @IsOptional()
  @EmptyToUndefined()
  @TrimString()
  @IsString()
  @MaxLength(1000)
  notes?: string;
}

export class UpdateEmployeeDto {
  @IsOptional()
  @TrimString()
  @IsString()
  @IsNotEmpty({ message: 'First name cannot be empty' })
  @MaxLength(100)
  firstName?: string;

  @IsOptional()
  @TrimString()
  @IsString()
  @IsNotEmpty({ message: 'Last name cannot be empty' })
  @MaxLength(100)
  lastName?: string;

  @IsOptional()
  @IsEnum(EmployeeCategory)
  category?: EmployeeCategory;

  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() || null : value))
  @IsString()
  @MaxLength(120)
  designation?: string | null;

  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() || null : value))
  @IsString()
  @MaxLength(100)
  department?: string | null;

  @IsOptional()
  @EmptyToUndefined()
  @IsString()
  @MaxLength(2048)
  photoUrl?: string;

  @IsOptional()
  @Transform(({ value }) => (value === '' ? null : value))
  @IsDateString()
  dob?: string | null;

  @IsOptional()
  @EmptyToUndefined()
  @IsEnum(Gender)
  gender?: Gender;

  @IsOptional()
  @EmptyToUndefined()
  @IsEnum(BloodGroup)
  bloodGroup?: BloodGroup;

  @IsOptional()
  @TrimString()
  @IsString()
  @Matches(PHONE_REGEX, { message: 'Phone must be 7-20 valid characters' })
  phone?: string;

  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() || null : value))
  @IsString()
  @MaxLength(20)
  alternatePhone?: string | null;

  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() || null : value))
  @IsEmail({}, { message: 'Enter a valid email address' })
  @MaxLength(255)
  email?: string | null;

  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() || null : value))
  @IsString()
  @MaxLength(500)
  address?: string | null;

  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() || null : value))
  @IsString()
  @MaxLength(100)
  city?: string | null;

  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() || null : value))
  @IsString()
  @MaxLength(100)
  state?: string | null;

  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() || null : value))
  @IsString()
  @MaxLength(12)
  pincode?: string | null;

  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() || null : value))
  @IsString()
  @MaxLength(150)
  emergencyContactName?: string | null;

  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() || null : value))
  @IsString()
  @MaxLength(20)
  emergencyContactPhone?: string | null;

  @IsOptional()
  @IsDateString()
  joiningDate?: string;

  @IsOptional()
  @IsEnum(EmploymentType)
  employmentType?: EmploymentType;

  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() || null : value))
  @IsString()
  @MaxLength(80)
  shiftTiming?: string | null;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  baseSalary?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  hourlyRate?: number;

  @IsOptional()
  @IsEnum(PaymentFrequency)
  paymentFrequency?: PaymentFrequency;

  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() || null : value))
  @IsString()
  @MaxLength(120)
  bankName?: string | null;

  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() || null : value))
  @IsString()
  @MaxLength(50)
  bankAccountNo?: string | null;

  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() || null : value))
  @IsString()
  @MaxLength(20)
  ifscCode?: string | null;

  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() || null : value))
  @IsString()
  @MaxLength(100)
  upiId?: string | null;

  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() || null : value))
  @IsString()
  @MaxLength(20)
  panNumber?: string | null;

  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() || null : value))
  @IsString()
  @MaxLength(40)
  govIdType?: string | null;

  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() || null : value))
  @IsString()
  @MaxLength(10)
  govIdLast4?: string | null;

  @IsOptional()
  @IsEnum(EmployeeStatus)
  status?: EmployeeStatus;

  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() || null : value))
  @IsString()
  @MaxLength(1000)
  notes?: string | null;
}

export class UpdateEmployeeStatusDto {
  @IsEnum(EmployeeStatus)
  status!: EmployeeStatus;
}

export class EmployeeUploadIntentDto {
  @TrimString()
  @IsString()
  @IsNotEmpty()
  @MaxLength(255)
  fileName!: string;

  @TrimString()
  @IsString()
  @IsNotEmpty()
  mimeType!: string;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(MAX_EMPLOYEE_UPLOAD_SIZE_BYTES)
  sizeBytes!: number;

  @IsIn(['PHOTO', 'DOCUMENT'])
  purpose!: 'PHOTO' | 'DOCUMENT';

  @IsOptional()
  @IsEnum(EmployeeDocumentType)
  docType?: EmployeeDocumentType;

  @IsOptional()
  @EmptyToUndefined()
  @TrimString()
  @IsString()
  @MaxLength(150)
  title?: string;
}

export class ConfirmEmployeeUploadDto {
  @TrimString()
  @IsString()
  @IsNotEmpty()
  fileKey!: string;

  @IsIn(['PHOTO', 'DOCUMENT'])
  purpose!: 'PHOTO' | 'DOCUMENT';

  @IsOptional()
  @IsEnum(EmployeeDocumentType)
  docType?: EmployeeDocumentType;

  @IsOptional()
  @EmptyToUndefined()
  @TrimString()
  @IsString()
  @MaxLength(150)
  title?: string;

  @IsOptional()
  @EmptyToUndefined()
  @TrimString()
  @IsString()
  @MaxLength(255)
  fileName?: string;
}
