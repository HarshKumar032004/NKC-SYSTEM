import { PipeTransform, ArgumentMetadata, BadRequestException, Injectable } from '@nestjs/common';
import { ZodSchema } from 'zod';

@Injectable()
export class ZodValidationPipe implements PipeTransform {
  constructor(private schema: ZodSchema) {}

  transform(value: any, metadata: ArgumentMetadata) {
    if (metadata.type !== 'body' && metadata.type !== 'query') {
      return value;
    }

    try {
      return this.schema.parse(value);
    } catch (error: any) {
      const issues = Array.isArray(error?.issues)
        ? error.issues
        : Array.isArray(error?.errors)
          ? error.errors
          : [];

      const fieldErrors: Record<string, string> = {};
      const readableIssues = issues
        .map((issue: any) => {
          const path =
            Array.isArray(issue?.path) && issue.path.length > 0 ? issue.path.join('.') : '';
          const msg = typeof issue?.message === 'string' ? issue.message : 'Invalid value';
          const fieldKey = path || 'root';
          if (!fieldErrors[fieldKey]) {
            fieldErrors[fieldKey] = msg;
          }
          return path ? `${path}: ${msg}` : msg;
        })
        .filter(Boolean);

      const message =
        readableIssues.length > 0
          ? readableIssues.join('; ')
          : 'Invalid request payload.';

      throw new BadRequestException({
        statusCode: 400,
        error: 'Bad Request',
        message,
        ...(Object.keys(fieldErrors).length > 0 ? { fieldErrors } : {}),
        errors: issues,
      });
    }
  }
}
