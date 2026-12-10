import { Type } from 'class-transformer';
import {
  IsEnum,
  IsInt,
  IsISO8601,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  Min,
  ValidateIf,
} from 'class-validator';
import { EmptyToUndefined, TrimString } from '../../../common/dto/trim.decorator';

export class HostelCheckInDto {
  @IsISO8601({}, { message: 'Valid check-in date (YYYY-MM-DD) is required' })
  checkInDate!: string;

  @IsOptional()
  @EmptyToUndefined()
  @TrimString()
  @IsString()
  @MaxLength(120)
  hostelName?: string;

  @IsOptional()
  @EmptyToUndefined()
  @TrimString()
  @IsString()
  @MaxLength(60)
  roomNo?: string;

  @IsOptional()
  @EmptyToUndefined()
  @IsUUID('4', { message: 'Invalid sessionId format' })
  sessionId?: string;

  @IsOptional()
  @EmptyToUndefined()
  @TrimString()
  @IsString()
  @MaxLength(500)
  remarks?: string;
}

export class HostelLeaveDto {
  @IsISO8601({}, { message: 'Valid leave date (YYYY-MM-DD) is required' })
  leaveDate!: string;

  @IsOptional()
  @IsEnum(['LEFT_TO_DAY_SCHOLAR', 'COMPLETED'], {
    message: 'Status must be LEFT_TO_DAY_SCHOLAR or COMPLETED',
  })
  status?: 'LEFT_TO_DAY_SCHOLAR' | 'COMPLETED';

  @IsOptional()
  @EmptyToUndefined()
  @TrimString()
  @IsString()
  @MaxLength(500)
  remarks?: string;
}

export class UpdateHostelStayDto {
  @IsOptional()
  @EmptyToUndefined()
  @IsISO8601({}, { message: 'checkInDate must be a valid date string' })
  checkInDate?: string;

  @IsOptional()
  @ValidateIf((_obj, val) => val !== null && val !== '')
  @IsISO8601({}, { message: 'leaveDate must be a valid date string' })
  leaveDate?: string | null;

  @IsOptional()
  @TrimString()
  @IsString()
  @MaxLength(120)
  hostelName?: string | null;

  @IsOptional()
  @TrimString()
  @IsString()
  @MaxLength(60)
  roomNo?: string | null;

  @IsOptional()
  @IsEnum(['ACTIVE_HOSTELER', 'LEFT_TO_DAY_SCHOLAR', 'COMPLETED'])
  status?: 'ACTIVE_HOSTELER' | 'LEFT_TO_DAY_SCHOLAR' | 'COMPLETED';

  @IsOptional()
  @TrimString()
  @IsString()
  @MaxLength(500)
  remarks?: string | null;
}

export class CreateFineComplaintDto {
  @IsEnum(['FINE', 'COMPLAINT'], {
    message: 'Type must be FINE or COMPLAINT',
  })
  type!: 'FINE' | 'COMPLAINT';

  @TrimString()
  @IsString()
  @IsNotEmpty({ message: 'Title cannot be empty or whitespace' })
  @MaxLength(200)
  title!: string;

  @TrimString()
  @IsString()
  @IsNotEmpty({ message: 'Description cannot be empty or whitespace' })
  @MaxLength(2000)
  description!: string;

  @IsOptional()
  @EmptyToUndefined()
  @IsISO8601({}, { message: 'incidentDate must be a valid date string' })
  incidentDate?: string;

  @IsOptional()
  @EmptyToUndefined()
  @IsISO8601({}, { message: 'dueDate must be a valid date string' })
  dueDate?: string;

  @IsOptional()
  @EmptyToUndefined()
  @IsUUID('4', { message: 'Invalid sessionId format' })
  sessionId?: string;

  @ValidateIf((obj) => obj.type === 'FINE')
  @Type(() => Number)
  @IsInt({ message: 'Fine amount must be an integer (paise)' })
  @Min(100, { message: 'Fine amount must be at least ₹1.00 (100 paise)' })
  fineAmount?: number;
}

export class UpdateFineComplaintDto {
  @IsOptional()
  @IsEnum(['OPEN', 'WAIVED', 'RESOLVED'], {
    message: 'Status must be OPEN, WAIVED, or RESOLVED',
  })
  status?: 'OPEN' | 'WAIVED' | 'RESOLVED';

  @IsOptional()
  @EmptyToUndefined()
  @TrimString()
  @IsString()
  @MaxLength(200)
  title?: string;

  @IsOptional()
  @EmptyToUndefined()
  @TrimString()
  @IsString()
  @MaxLength(2000)
  description?: string;

  @IsOptional()
  @EmptyToUndefined()
  @TrimString()
  @IsString()
  @MaxLength(500)
  resolutionRemarks?: string;
}
