import { Type } from 'class-transformer';
import { IsIn, IsInt, IsNotEmpty, IsString, Max, MaxLength, Min } from 'class-validator';
import { z } from 'zod';
import { CreateStudentSchema, StudentFilterQuerySchema } from '@nkc/shared-types';
import { TrimString } from '../../../common/dto/trim.decorator';

const PHONE_REGEX = /^[0-9+\-()\s]{10,20}$/;

const optionalTrimmedStringOrEmpty = (maxLen?: number) =>
  z.preprocess(
    (v) => {
      if (typeof v !== 'string') return v;
      return v.trim();
    },
    maxLen
      ? z.string().max(maxLen).or(z.literal('')).optional()
      : z.string().or(z.literal('')).optional(),
  );

const GuardianInputSchema = z.object({
  id: z.string().uuid().optional(),
  name: z
    .string()
    .trim()
    .min(2, 'Guardian name must be at least 2 non-whitespace characters')
    .max(150),
  relationship: z
    .string()
    .trim()
    .min(2, 'Guardian relationship is required')
    .max(50),
  phone: z
    .string()
    .trim()
    .regex(PHONE_REGEX, 'Guardian phone must be 10-20 valid phone characters'),
  email: z.preprocess(
    (v) => (typeof v === 'string' ? v.trim() : v),
    z.string().email('Invalid guardian email').or(z.literal('')).optional(),
  ),
  occupation: optionalTrimmedStringOrEmpty(100),
  isPrimary: z.boolean().default(false),
});

export const BackendCreateStudentSchema = CreateStudentSchema.extend({
  firstName: z
    .string()
    .trim()
    .min(2, 'First name must be at least 2 non-whitespace characters')
    .max(100),
  lastName: z
    .string()
    .trim()
    .min(1, 'Last name cannot be empty or whitespace')
    .max(100),
  email: z.preprocess(
    (v) => (typeof v === 'string' ? v.trim() : v),
    z.string().email('Invalid student email').or(z.literal('')).optional(),
  ),
  phone: z.preprocess(
    (v) => (typeof v === 'string' ? v.trim() : v),
    z
      .string()
      .regex(PHONE_REGEX, 'Phone must be 10-20 valid phone characters')
      .or(z.literal(''))
      .optional(),
  ),
  address: z.preprocess((v) => (typeof v === 'string' ? v.trim() : v), z.string().optional()),
  aadharNumber: z.preprocess(
    (v) => (typeof v === 'string' ? v.trim() : v),
    z.string().min(12).max(20).or(z.literal('')).optional(),
  ),
  previousSchool: optionalTrimmedStringOrEmpty(255),
  guardians: z.array(GuardianInputSchema).min(1, 'At least one guardian is required'),
  courseId: z.string().uuid('Valid Course (courseId) is required'),
  sessionId: z.string().uuid('Valid Academic Session (sessionId) is required'),
});

export type BackendCreateStudentDto = z.infer<typeof BackendCreateStudentSchema>;

export const BackendUpdateStudentSchema = BackendCreateStudentSchema.partial();
export type BackendUpdateStudentDto = z.infer<typeof BackendUpdateStudentSchema>;

export const BackendStudentFilterQuerySchema = StudentFilterQuerySchema.extend({
  sessionId: z.string().uuid('Invalid sessionId filter format').optional(),
  courseId: z.string().uuid('Invalid courseId filter format').optional(),
  search: z.preprocess(
    (v) => (typeof v === 'string' ? v.trim() || undefined : v),
    z.string().optional(),
  ),
});
export type BackendStudentFilterQueryDto = z.infer<typeof BackendStudentFilterQuerySchema>;

export const ALLOWED_UPLOAD_MIMES = [
  'image/jpeg',
  'image/png',
  'image/webp',
  'application/pdf',
] as const;

export const MAX_UPLOAD_SIZE_BYTES = 10 * 1024 * 1024;

export class UploadIntentDto {
  @TrimString()
  @IsString()
  @IsNotEmpty()
  @MaxLength(255)
  fileName!: string;

  @TrimString()
  @IsString()
  @IsIn([...ALLOWED_UPLOAD_MIMES])
  mimeType!: string;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(MAX_UPLOAD_SIZE_BYTES)
  sizeBytes!: number;
}

export class PhotoUploadIntentDto {
  @TrimString()
  @IsString()
  @IsIn([...ALLOWED_UPLOAD_MIMES])
  mimeType!: string;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(MAX_UPLOAD_SIZE_BYTES)
  sizeBytes!: number;
}

export class ConfirmDocumentUploadDto {
  @TrimString()
  @IsString()
  @IsNotEmpty()
  @MaxLength(255)
  fileKey!: string;

  @TrimString()
  @IsString()
  @IsNotEmpty()
  @MaxLength(150)
  documentType!: string;
}
