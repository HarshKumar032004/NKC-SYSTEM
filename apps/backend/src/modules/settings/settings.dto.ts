import { Transform, Type } from 'class-transformer';
import {
  IsArray,
  IsEmail,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateIf,
} from 'class-validator';
import { WORKING_DAYS_OPTIONS } from '@nkc/shared-types';
import { TrimString } from '../../common/dto/trim.decorator';

const EmptyToNull = () =>
  Transform(({ value }) => {
    if (value === null || value === undefined) return undefined;
    if (typeof value === 'string') {
      const trimmed = value.trim();
      return trimmed.length === 0 ? null : trimmed;
    }
    return value;
  });

export class UpdateInstituteSettingsDto {
  @IsOptional()
  @TrimString()
  @IsString()
  @MaxLength(150)
  displayName?: string;

  @IsOptional()
  @EmptyToNull()
  @ValidateIf((_, v) => v !== null && v !== undefined)
  @IsString()
  @MaxLength(200)
  tagline?: string | null;

  @IsOptional()
  @EmptyToNull()
  @ValidateIf((_, v) => v !== null && v !== undefined)
  @IsEmail()
  @MaxLength(255)
  supportEmail?: string | null;

  @IsOptional()
  @EmptyToNull()
  @ValidateIf((_, v) => v !== null && v !== undefined)
  @IsString()
  @MaxLength(20)
  supportPhone?: string | null;

  @IsOptional()
  @EmptyToNull()
  @ValidateIf((_, v) => v !== null && v !== undefined)
  @IsString()
  @MaxLength(255)
  website?: string | null;

  @IsOptional()
  @EmptyToNull()
  @ValidateIf((_, v) => v !== null && v !== undefined)
  @IsString()
  @MaxLength(1000)
  address?: string | null;

  @IsOptional()
  @EmptyToNull()
  @ValidateIf((_, v) => v !== null && v !== undefined)
  @IsString()
  @MaxLength(100)
  city?: string | null;

  @IsOptional()
  @EmptyToNull()
  @ValidateIf((_, v) => v !== null && v !== undefined)
  @IsString()
  @MaxLength(100)
  state?: string | null;

  @IsOptional()
  @EmptyToNull()
  @ValidateIf((_, v) => v !== null && v !== undefined)
  @IsString()
  @MaxLength(20)
  pincode?: string | null;

  @IsOptional()
  @IsArray()
  @IsIn([...WORKING_DAYS_OPTIONS], { each: true })
  workingDays?: string[];

  @IsOptional()
  @IsString()
  @Matches(/^([01]\d|2[0-3]):[0-5]\d$/, { message: 'Opening time must be HH:MM (24-hour)' })
  openingTime?: string;

  @IsOptional()
  @IsString()
  @Matches(/^([01]\d|2[0-3]):[0-5]\d$/, { message: 'Closing time must be HH:MM (24-hour)' })
  closingTime?: string;

  @IsOptional()
  @IsString()
  @Matches(/^([01]\d|2[0-3]):[0-5]\d$/, {
    message: 'Attendance cutoff time must be HH:MM (24-hour)',
  })
  attendanceCutoffTime?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(90)
  defaultGracePeriodDays?: number;

  @IsOptional()
  @TrimString()
  @IsString()
  @MaxLength(20)
  receiptPrefix?: string;

  @IsOptional()
  @TrimString()
  @IsString()
  @MaxLength(20)
  enrollmentPrefix?: string;

  @IsOptional()
  @TrimString()
  @IsString()
  @MaxLength(10)
  currencyCode?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(500)
  lowStockDefaultThreshold?: number;
}
