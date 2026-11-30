import { Type } from 'class-transformer';
import { IsIn, IsInt, IsNotEmpty, IsString, Max, MaxLength, Min } from 'class-validator';

export const ALLOWED_UPLOAD_MIMES = [
  'image/jpeg',
  'image/png',
  'image/webp',
  'application/pdf',
] as const;

export const MAX_UPLOAD_SIZE_BYTES = 10 * 1024 * 1024;

export class UploadIntentDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(255)
  fileName!: string;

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
  @IsString()
  @IsNotEmpty()
  @MaxLength(255)
  fileKey!: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(150)
  documentType!: string;
}
