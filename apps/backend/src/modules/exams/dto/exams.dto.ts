import { Type } from 'class-transformer';
import {
  ArrayMinSize,
  IsArray,
  IsDateString,
  IsInt,
  IsNotEmpty,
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
  @IsInt()
  @Min(0)
  marksObtained!: number;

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
}
