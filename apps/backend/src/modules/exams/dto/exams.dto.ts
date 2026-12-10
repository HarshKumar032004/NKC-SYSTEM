import { Type } from 'class-transformer';
import {
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsDateString,
  IsInt,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import { EmptyToUndefined, TrimString } from '../../../common/dto/trim.decorator';

export class CreateExamSubjectDto {
  @TrimString()
  @IsString()
  @IsNotEmpty({ message: 'Subject name cannot be empty or whitespace' })
  @MaxLength(100)
  name!: string;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  maxMarks!: number;

  @Type(() => Number)
  @IsInt()
  @Min(0)
  passingMarks!: number;
}

export class CreateExamDto {
  @TrimString()
  @IsString()
  @IsNotEmpty({ message: 'Exam name cannot be empty or whitespace' })
  @MaxLength(150)
  name!: string;

  @IsUUID()
  batchId!: string;

  @IsOptional()
  @EmptyToUndefined()
  @IsUUID('4', { message: 'Invalid Academic Session (sessionId) format' })
  sessionId?: string;

  @IsDateString()
  examDate!: string;

  @IsOptional()
  @EmptyToUndefined()
  @IsUUID()
  invigilatorId?: string;

  @IsOptional()
  @EmptyToUndefined()
  @IsUUID('4', { message: 'Invalid room (roomId) format' })
  roomId?: string;

  @IsArray()
  @ArrayMinSize(1)
  @ValidateNested({ each: true })
  @Type(() => CreateExamSubjectDto)
  subjects!: CreateExamSubjectDto[];
}

export class MarkEntryDto {
  @IsUUID()
  studentId!: string;

  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  marksObtained!: number;

  @IsOptional()
  @IsBoolean()
  isAbsent?: boolean;

  @IsOptional()
  @EmptyToUndefined()
  @IsString()
  @MaxLength(500)
  remarks?: string;
}

export class BulkMarksDto {
  @IsUUID()
  subjectId!: string;

  @IsArray()
  @ArrayMinSize(1)
  @ValidateNested({ each: true })
  @Type(() => MarkEntryDto)
  marks!: MarkEntryDto[];

  @IsOptional()
  @IsBoolean()
  publish?: boolean;
}

export class ExamResultEntryDto {
  @IsUUID()
  studentId!: string;

  @IsUUID()
  subjectId!: string;

  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  marksObtained!: number;

  @IsOptional()
  @IsBoolean()
  isAbsent?: boolean;

  @IsOptional()
  @EmptyToUndefined()
  @IsString()
  @MaxLength(500)
  remarks?: string;
}

export class SaveExamResultsDto {
  @IsArray()
  @ArrayMinSize(1)
  @ValidateNested({ each: true })
  @Type(() => ExamResultEntryDto)
  entries!: ExamResultEntryDto[];

  @IsOptional()
  @IsBoolean()
  publish?: boolean;
}

export class UploadCsvMarksDto {
  @IsString()
  @IsNotEmpty({ message: 'CSV file content cannot be empty' })
  @MaxLength(2 * 1024 * 1024, { message: 'CSV upload exceeds 2 MB size limit' })
  csvContent!: string;

  @IsOptional()
  @IsBoolean()
  dryRun?: boolean;

  @IsOptional()
  @IsBoolean()
  skipInvalid?: boolean;

  @IsOptional()
  @EmptyToUndefined()
  @IsUUID('4', { message: 'Invalid subjectId format' })
  subjectId?: string;

  @IsOptional()
  @EmptyToUndefined()
  @IsString()
  @MaxLength(255)
  fileName?: string;

  @IsOptional()
  @IsBoolean()
  publish?: boolean;
}
