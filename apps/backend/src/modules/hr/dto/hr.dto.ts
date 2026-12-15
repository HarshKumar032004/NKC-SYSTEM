import { Type } from 'class-transformer';
import {
  IsBoolean,
  IsEmail,
  IsEnum,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsStrongPassword,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateIf,
} from 'class-validator';
import { PaymentMethod, PayrollStatus } from '@prisma/client';
import { PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH } from '@nkc/shared-types';
import { EmptyToUndefined, TrimString } from '../../../common/dto/trim.decorator';

const PHONE_REGEX = /^[0-9+\-()\s]{7,20}$/;

export class CreateTeacherDto {
  @TrimString()
  @IsString()
  @IsNotEmpty({ message: 'Teacher name cannot be empty or whitespace' })
  @MaxLength(150)
  name!: string;

  @IsOptional()
  @EmptyToUndefined()
  @IsString()
  @Matches(PHONE_REGEX, { message: 'Phone must be 7-20 valid phone characters' })
  @MaxLength(20)
  phone?: string;

  @IsOptional()
  @EmptyToUndefined()
  @IsString()
  @MaxLength(500)
  address?: string;

  @IsOptional()
  @EmptyToUndefined()
  @IsString()
  @MaxLength(150)
  specialization?: string;

  @IsOptional()
  @EmptyToUndefined()
  @IsString()
  @MaxLength(255)
  qualification?: string;

  @IsOptional()
  @EmptyToUndefined()
  @IsString()
  joiningDate?: string;

  @IsOptional()
  @EmptyToUndefined()
  @IsString()
  joinDate?: string;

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
  @IsBoolean()
  createAccount?: boolean;

  @ValidateIf((o) => o.createAccount === true)
  @EmptyToUndefined()
  @IsEmail()
  @MaxLength(255)
  email?: string;

  @ValidateIf((o) => o.createAccount === true)
  @IsString()
  @IsNotEmpty()
  @MaxLength(PASSWORD_MAX_LENGTH, {
    message: `Password must not exceed ${PASSWORD_MAX_LENGTH} characters.`,
  })
  @Matches(/^\S+$/, {
    message: 'Password must not contain spaces or whitespace.',
  })
  @IsStrongPassword(
    {
      minLength: PASSWORD_MIN_LENGTH,
      minLowercase: 1,
      minUppercase: 1,
      minNumbers: 1,
      minSymbols: 1,
    },
    {
      message:
        'Password must be at least 12 characters long, and contain lowercase, uppercase, numbers, and symbols.',
    },
  )
  password?: string;

  @IsOptional()
  @IsBoolean()
  sendCredentialsEmail?: boolean;
}

export class UpdateTeacherDto {
  @IsOptional()
  @TrimString()
  @IsString()
  @IsNotEmpty({ message: 'Teacher name cannot be empty or whitespace' })
  @MaxLength(150)
  name?: string;

  @IsOptional()
  @EmptyToUndefined()
  @IsString()
  @Matches(PHONE_REGEX, { message: 'Phone must be 7-20 valid phone characters' })
  @MaxLength(20)
  phone?: string;

  @IsOptional()
  @EmptyToUndefined()
  @IsString()
  @MaxLength(500)
  address?: string;

  @IsOptional()
  @EmptyToUndefined()
  @IsString()
  @MaxLength(150)
  specialization?: string;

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
}

export class GeneratePayrollDto {
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(12)
  month!: number;

  @Type(() => Number)
  @IsInt()
  @Min(2000)
  @Max(2100)
  year!: number;
}

export class UpdatePayrollDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  bonus?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  deductions?: number;

  @IsOptional()
  @IsEnum(PayrollStatus)
  status?: PayrollStatus;

  @IsOptional()
  @EmptyToUndefined()
  @IsUUID('4', { message: 'Invalid bankAccountId format' })
  bankAccountId?: string;

  @IsOptional()
  @IsEnum(PaymentMethod)
  paymentMode?: PaymentMethod;

  @IsOptional()
  @EmptyToUndefined()
  @TrimString()
  @IsString()
  @MaxLength(150)
  paymentReference?: string;

  @IsOptional()
  @EmptyToUndefined()
  @TrimString()
  @IsString()
  @MaxLength(150)
  utrNumber?: string;
}
