import { IsEnum, IsOptional, IsString, IsUUID, Matches } from 'class-validator';
import { DayOfWeek } from '@prisma/client';
import { TrimString } from '../../../common/dto/trim.decorator';

const TIME_24H_REGEX = /^([01]\d|2[0-3]):[0-5]\d$/;

export class CreateTimetableSessionDto {
  @IsUUID()
  batchId!: string;

  @IsOptional()
  @IsUUID('4', { message: 'Invalid Academic Session (sessionId) format' })
  sessionId?: string;

  @IsUUID()
  teacherId!: string;

  @IsUUID()
  roomId!: string;

  @IsEnum(DayOfWeek)
  dayOfWeek!: DayOfWeek;

  @TrimString()
  @IsString()
  @Matches(TIME_24H_REGEX, { message: 'startTime must be in HH:mm format' })
  startTime!: string;

  @TrimString()
  @IsString()
  @Matches(TIME_24H_REGEX, { message: 'endTime must be in HH:mm format' })
  endTime!: string;
}

export class UpdateTimetableSessionDto {
  @IsOptional()
  @IsUUID()
  batchId?: string;

  @IsOptional()
  @IsUUID('4', { message: 'Invalid Academic Session (sessionId) format' })
  sessionId?: string;

  @IsOptional()
  @IsUUID()
  teacherId?: string;

  @IsOptional()
  @IsUUID()
  roomId?: string;

  @IsOptional()
  @IsEnum(DayOfWeek)
  dayOfWeek?: DayOfWeek;

  @IsOptional()
  @TrimString()
  @IsString()
  @Matches(TIME_24H_REGEX, { message: 'startTime must be in HH:mm format' })
  startTime?: string;

  @IsOptional()
  @TrimString()
  @IsString()
  @Matches(TIME_24H_REGEX, { message: 'endTime must be in HH:mm format' })
  endTime?: string;
}
