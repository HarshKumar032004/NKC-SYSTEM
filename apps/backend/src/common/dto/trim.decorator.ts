import { Transform } from 'class-transformer';

/**
 * Trims leading and trailing whitespace from string DTO fields.
 * Combined with @IsNotEmpty(), whitespace-only inputs become "" and fail validation cleanly.
 */
export function TrimString(): PropertyDecorator {
  return Transform(({ value }) => (typeof value === 'string' ? value.trim() : value));
}

/**
 * Trims string DTO fields and converts empty/whitespace-only strings to undefined,
 * allowing @IsOptional() validators to skip blank optional inputs.
 */
export function EmptyToUndefined(): PropertyDecorator {
  return Transform(({ value }) => {
    if (typeof value !== 'string') {
      return value;
    }
    const trimmed = value.trim();
    return trimmed === '' ? undefined : trimmed;
  });
}
