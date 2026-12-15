import { Type } from 'class-transformer';
import { IsIn, IsInt, IsNotEmpty, IsString, Max, MaxLength, Min } from 'class-validator';
import { z } from 'zod';
import {
  AdmissionKitSelectionInputSchema,
  CreateStudentSchema,
  StudentFilterQuerySchema,
} from '@nkc/shared-types';
import { TrimString } from '../../../common/dto/trim.decorator';

const PHONE_REGEX = /^[0-9+\-()\s]{10,20}$/;
const PHOTO_KEY_REGEX = /^r2\/[a-zA-Z0-9/_\-.]+$/;

const blankOrNullToUndefined = (v: unknown): unknown => {
  if (v === null || v === undefined) return undefined;
  if (typeof v === 'string') {
    const trimmed = v.trim();
    return trimmed === '' ? undefined : trimmed;
  }
  return v;
};

const nullToUndefined = (v: unknown): unknown => (v === null ? undefined : v);

const optionalStudentEmailSchema = z.preprocess(
  blankOrNullToUndefined,
  z.string().email('Invalid student email').optional(),
);

const optionalStudentPhoneSchema = z.preprocess(
  blankOrNullToUndefined,
  z.string().regex(PHONE_REGEX, 'Phone must be 10-20 valid phone characters').optional(),
);

const optionalAadharSchema = z.preprocess(
  blankOrNullToUndefined,
  z
    .string()
    .min(12, 'Aadhaar number must be 12-20 characters')
    .max(20, 'Aadhaar number must be 12-20 characters')
    .optional(),
);

const optionalPhotoUrlSchema = z.preprocess(
  blankOrNullToUndefined,
  z
    .string()
    .max(2048, 'Photo URL is too long')
    .refine((val) => {
      if (PHOTO_KEY_REGEX.test(val)) return true;
      try {
        const parsed = new URL(val);
        return parsed.protocol === 'http:' || parsed.protocol === 'https:';
      } catch {
        return false;
      }
    }, 'Invalid photo URL or storage key')
    .optional(),
);

const optionalBloodGroupSchema = z.preprocess(
  blankOrNullToUndefined,
  z.enum(['A_POS', 'A_NEG', 'B_POS', 'B_NEG', 'AB_POS', 'AB_NEG', 'O_POS', 'O_NEG']).optional(),
);

const optionalDateSchema = z.preprocess((v) => {
  if (v instanceof Date && Number.isNaN(v.getTime())) return undefined;
  return blankOrNullToUndefined(v);
}, z.coerce.date().optional());

const GuardianInputSchema = z.object({
  id: z.preprocess(blankOrNullToUndefined, z.string().uuid().optional()),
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
    blankOrNullToUndefined,
    z.string().email('Invalid guardian email').optional(),
  ),
  occupation: z.preprocess(blankOrNullToUndefined, z.string().max(100).optional()),
  isPrimary: z.preprocess(
    (v) => (v === null || v === undefined ? false : v),
    z.boolean(),
  ),
});

const PINCODE_REGEX = /^[0-9A-Za-z\-\s]{4,12}$/;

const optionalCategorySchema = z.preprocess(
  blankOrNullToUndefined,
  z.string().trim().max(40, 'Category cannot exceed 40 characters').optional(),
);

const optionalNationalitySchema = z.preprocess(
  blankOrNullToUndefined,
  z.string().trim().max(80, 'Nationality cannot exceed 80 characters').optional(),
);

const optionalCityOrStateSchema = (label: string) =>
  z.preprocess(
    blankOrNullToUndefined,
    z.string().trim().max(100, `${label} cannot exceed 100 characters`).optional(),
  );

const optionalPincodeSchema = z.preprocess(
  blankOrNullToUndefined,
  z.string().trim().regex(PINCODE_REGEX, 'Pincode must be 4-12 valid characters').optional(),
);

const optionalEmergencyNameSchema = z.preprocess(
  blankOrNullToUndefined,
  z.string().trim().max(150, 'Emergency contact name cannot exceed 150 characters').optional(),
);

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
  photoUrl: optionalPhotoUrlSchema,
  bloodGroup: optionalBloodGroupSchema,
  category: optionalCategorySchema,
  nationality: optionalNationalitySchema,
  email: optionalStudentEmailSchema,
  phone: optionalStudentPhoneSchema,
  address: z.preprocess(blankOrNullToUndefined, z.string().trim().optional()),
  city: optionalCityOrStateSchema('City'),
  state: optionalCityOrStateSchema('State'),
  pincode: optionalPincodeSchema,
  emergencyContactName: optionalEmergencyNameSchema,
  emergencyContactPhone: optionalStudentPhoneSchema,
  aadharNumber: optionalAadharSchema,
  admissionDate: optionalDateSchema,
  previousSchool: z.preprocess(blankOrNullToUndefined, z.string().trim().max(255).optional()),
  enrollmentNumber: z.preprocess(blankOrNullToUndefined, z.string().trim().max(30).optional()),
  rollNumber: z.preprocess(blankOrNullToUndefined, z.string().trim().max(30).optional()),
  academicLevel: z.preprocess(
    blankOrNullToUndefined,
    z.enum(['JUNIOR', 'SENIOR']).optional(),
  ),
  hostelRoomType: z.preprocess(
    blankOrNullToUndefined,
    z.enum(['AC', 'NON_AC']).optional(),
  ),
  hasLaundry: z.preprocess(nullToUndefined, z.boolean().optional()),
  skills: z.preprocess(nullToUndefined, z.array(z.string()).optional()),
  leadId: z.preprocess(blankOrNullToUndefined, z.string().uuid().optional()),
  installmentsCount: z.preprocess(
    blankOrNullToUndefined,
    z.coerce.number().int().min(1).max(12).optional(),
  ),
  guardians: z.array(GuardianInputSchema).min(1, 'At least one guardian is required'),
  courseId: z.preprocess(
    blankOrNullToUndefined,
    z.string().uuid('Invalid Course (courseId) format').optional(),
  ),
  sessionId: z.string().uuid('Valid Academic Session (sessionId) is required'),
  admissionKitSelections: z.preprocess(
    nullToUndefined,
    z.array(AdmissionKitSelectionInputSchema).optional(),
  ),
});

export type BackendCreateStudentDto = z.infer<typeof BackendCreateStudentSchema>;

export const BackendUpdateStudentSchema = BackendCreateStudentSchema.partial().extend({
  dob: optionalDateSchema,
  courseId: z.preprocess(
    blankOrNullToUndefined,
    z.string().uuid('Invalid Course (courseId) format').optional(),
  ),
  sessionId: z.preprocess(
    blankOrNullToUndefined,
    z.string().uuid('Valid Academic Session (sessionId) is required').optional(),
  ),
  branchId: z.preprocess(blankOrNullToUndefined, z.string().uuid().optional()),
  batchId: z.preprocess(blankOrNullToUndefined, z.string().uuid().optional()),
  feeStructureIds: z.preprocess(nullToUndefined, z.array(z.string().uuid()).optional()),
  // Omit create-time defaults on PATCH so partial updates (e.g. { photoUrl }) do not overwrite DB fields.
  academicLevel: z.preprocess(
    nullToUndefined,
    z.enum(['JUNIOR', 'SENIOR']).nullable().optional(),
  ),
  isHosteler: z.preprocess(nullToUndefined, z.boolean().optional()),
  hostelRoomType: z.preprocess(
    nullToUndefined,
    z.enum(['AC', 'NON_AC']).nullable().optional(),
  ),
  hasLaundry: z.preprocess(nullToUndefined, z.boolean().optional()),
  discountPercent: z.preprocess(
    blankOrNullToUndefined,
    z.coerce.number().min(0).max(100).optional(),
  ),
  paymentType: z.preprocess(
    blankOrNullToUndefined,
    z.enum(['LUMP_SUM', 'INSTALLMENT']).optional(),
  ),
});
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
