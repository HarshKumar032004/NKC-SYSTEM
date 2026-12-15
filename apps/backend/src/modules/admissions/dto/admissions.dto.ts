import {
  IsDate,
  IsEmail,
  IsEnum,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  MaxLength,
} from 'class-validator';
import { Type } from 'class-transformer';
import { LeadStatus, Gender } from '@prisma/client';
import { EmptyToUndefined, TrimString } from '../../../common/dto/trim.decorator';

const PHONE_REGEX = /^[0-9+\-()\s]{7,20}$/;

export class CreateLeadDto {
  @TrimString()
  @IsString()
  @IsNotEmpty({ message: 'Lead name cannot be empty or whitespace' })
  @MaxLength(100)
  name!: string;

  @IsOptional()
  @EmptyToUndefined()
  @TrimString()
  @IsString()
  @MaxLength(150)
  fatherName?: string;

  @TrimString()
  @IsString()
  @IsNotEmpty({ message: 'Phone number is required' })
  @Matches(PHONE_REGEX, { message: 'Phone number must be 7-20 digits or valid phone characters' })
  @MaxLength(20)
  phone!: string;

  @IsOptional()
  @EmptyToUndefined()
  @IsEmail({}, { message: 'Please provide a valid email address' })
  @MaxLength(100)
  email?: string;

  @IsOptional()
  @EmptyToUndefined()
  @IsString()
  @MaxLength(50)
  source?: string;

  @IsOptional()
  @EmptyToUndefined()
  @IsUUID('4', { message: 'Invalid Course (courseId) format' })
  courseId?: string;

  @IsOptional()
  @EmptyToUndefined()
  @IsUUID('4', { message: 'Invalid Batch (batchId) format' })
  batchId?: string;

  @IsOptional()
  @EmptyToUndefined()
  @TrimString()
  @IsString()
  @MaxLength(1000)
  address?: string;

  @IsOptional()
  @EmptyToUndefined()
  @TrimString()
  @IsString()
  @MaxLength(2000)
  comments?: string;

  @IsUUID('4', { message: 'Valid Academic Session (sessionId) is required' })
  sessionId!: string;
}

export class UpdateLeadDto {
  @IsOptional()
  @TrimString()
  @IsString()
  @IsNotEmpty({ message: 'Lead name cannot be empty or whitespace' })
  @MaxLength(100)
  name?: string;

  @IsOptional()
  @EmptyToUndefined()
  @TrimString()
  @IsString()
  @MaxLength(150)
  fatherName?: string;

  @IsOptional()
  @EmptyToUndefined()
  @TrimString()
  @IsString()
  @MaxLength(1000)
  address?: string;

  @IsOptional()
  @EmptyToUndefined()
  @TrimString()
  @IsString()
  @MaxLength(2000)
  comments?: string;

  @IsOptional()
  @TrimString()
  @IsString()
  @IsNotEmpty({ message: 'Phone number cannot be empty or whitespace' })
  @Matches(PHONE_REGEX, { message: 'Phone number must be 7-20 digits or valid phone characters' })
  @MaxLength(20)
  phone?: string;

  @IsOptional()
  @EmptyToUndefined()
  @IsEmail({}, { message: 'Please provide a valid email address' })
  @MaxLength(100)
  email?: string;

  @IsOptional()
  @EmptyToUndefined()
  @IsString()
  @MaxLength(50)
  source?: string;

  @IsOptional()
  @EmptyToUndefined()
  @IsUUID('4', { message: 'Invalid Course (courseId) format' })
  courseId?: string;

  @IsOptional()
  @EmptyToUndefined()
  @IsUUID('4', { message: 'Invalid Batch (batchId) format' })
  batchId?: string;

  @IsOptional()
  @EmptyToUndefined()
  @IsUUID('4', { message: 'Invalid Academic Session (sessionId) format' })
  sessionId?: string;
}

export class UpdateLeadStatusDto {
  @IsEnum(LeadStatus)
  status!: LeadStatus;
}

export class LogFollowUpDto {
  @TrimString()
  @IsString()
  @IsNotEmpty({ message: 'Contact method cannot be empty or whitespace' })
  contactMethod!: string;

  @TrimString()
  @IsString()
  @IsNotEmpty({ message: 'Follow-up notes cannot be empty or whitespace' })
  @MaxLength(500)
  notes!: string;

  @IsOptional()
  @EmptyToUndefined()
  @IsString()
  outcome?: string;

  @IsOptional()
  @Type(() => Date)
  @IsDate()
  nextFollowUpDate?: Date;
}

export class ConvertLeadDto {
  @TrimString()
  @IsString()
  @IsNotEmpty({ message: 'Date of birth is required' })
  dob!: string;

  @IsEnum(Gender)
  gender!: Gender;

  @IsOptional()
  @EmptyToUndefined()
  @TrimString()
  @IsString()
  @MaxLength(100)
  parentName?: string;

  @IsOptional()
  @EmptyToUndefined()
  @TrimString()
  @IsString()
  @MaxLength(50)
  parentRelationship?: string;

  @IsOptional()
  @EmptyToUndefined()
  @TrimString()
  @IsString()
  @MaxLength(1000)
  address?: string;

  @IsOptional()
  @EmptyToUndefined()
  @IsEmail({}, { message: 'Please provide a valid parent email address' })
  @MaxLength(100)
  parentEmail?: string;

  @TrimString()
  @IsString()
  @IsNotEmpty({ message: 'Parent phone number is required' })
  @Matches(PHONE_REGEX, { message: 'Parent phone must be 7-20 digits or valid phone characters' })
  @MaxLength(20)
  parentPhone!: string;

  @IsOptional()
  @EmptyToUndefined()
  @IsUUID('4', { message: 'Invalid Course (courseId) format' })
  courseId?: string;

  @IsOptional()
  @EmptyToUndefined()
  @IsUUID('4', { message: 'Invalid Batch (batchId) format' })
  batchId?: string;

  @IsOptional()
  @EmptyToUndefined()
  @IsUUID('4', { message: 'Invalid Academic Session (sessionId) format' })
  sessionId?: string;
}
