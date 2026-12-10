import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type { FastifyReply, FastifyRequest } from 'fastify';
import type { ApiErrorResponse } from '@nkc/shared-types';

const HTTP_ERROR_NAMES: Record<number, string> = {
  400: 'Bad Request',
  401: 'Unauthorized',
  403: 'Forbidden',
  404: 'Not Found',
  405: 'Method Not Allowed',
  409: 'Conflict',
  413: 'Payload Too Large',
  422: 'Unprocessable Entity',
  429: 'Too Many Requests',
  500: 'Internal Server Error',
  502: 'Bad Gateway',
  503: 'Service Unavailable',
  504: 'Gateway Timeout',
};

const FIELD_LABELS: Record<string, string> = {
  email: 'email',
  code: 'code',
  sku: 'SKU',
  name: 'name',
  phone: 'phone number',
  enrollment_number: 'enrollment number',
  enrollmentNumber: 'enrollment number',
  roll_number: 'roll number',
  rollNumber: 'roll number',
  aadhar_number: 'Aadhaar number',
  aadharNumber: 'Aadhaar number',
  receipt_number: 'receipt number',
  receiptNumber: 'receipt number',
  invoice_no: 'invoice number',
  invoiceNo: 'invoice number',
  file_key: 'file key',
  fileKey: 'file key',
  transaction_id: 'transaction',
  transactionId: 'transaction',
  user_id: 'user',
  student_id: 'student',
  batch_id: 'batch',
  teacher_id: 'teacher',
  subject_id: 'subject',
};

const KNOWN_TABLE_PREFIXES = [
  'attendance_records_',
  'notification_templates_',
  'payment_transactions_',
  'inventory_items_',
  'payroll_records_',
  'fee_structures_',
  'fee_installments_',
  'fee_invoices_',
  'exam_results_',
  'enrollments_',
  'documents_',
  'students_',
  'branches_',
  'subjects_',
  'courses_',
  'receipts_',
  'users_',
  'leads_',
];

function formatFieldName(raw: string): string {
  const trimmed = raw.trim();
  if (FIELD_LABELS[trimmed]) {
    return FIELD_LABELS[trimmed];
  }
  return trimmed
    .replace(/_id$/, '')
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replace(/_/g, ' ')
    .trim()
    .toLowerCase();
}

function extractUniqueFields(target: unknown): string[] {
  if (Array.isArray(target) && target.length > 0) {
    const stringFields = target
      .filter((item): item is string => typeof item === 'string' && item.trim().length > 0);
    if (stringFields.length === 0) return [];

    // Strip redundant tenant branch_id when paired with a domain uniqueness column
    return stringFields.length > 1
      ? stringFields.filter((f) => f !== 'branch_id' && f !== 'branchId')
      : stringFields;
  }

  if (typeof target === 'string' && target.trim().length > 0) {
    let cleaned = target.trim().replace(/_(key|idx|index)$/i, '');
    for (const prefix of KNOWN_TABLE_PREFIXES) {
      if (cleaned.startsWith(prefix)) {
        cleaned = cleaned.slice(prefix.length);
        break;
      }
    }
    return [cleaned];
  }

  return [];
}

function formatUniqueTarget(target: unknown): string | null {
  const fields = extractUniqueFields(target);
  if (fields.length === 0) return null;

  const finalFields = fields.map(formatFieldName);
  if (finalFields.length === 1) return finalFields[0];
  if (finalFields.length === 2) return `${finalFields[0]} and ${finalFields[1]}`;
  return `${finalFields.slice(0, -1).join(', ')}, and ${finalFields[finalFields.length - 1]}`;
}

function buildUniqueConflictDetails(target: unknown): {
  message: string;
  fieldErrors?: Record<string, string>;
} {
  const fields = extractUniqueFields(target);
  const primary = fields[0];

  if (primary === 'email') {
    const msg = 'This email address is already registered.';
    return { message: msg, fieldErrors: { email: msg } };
  }
  if (primary === 'code') {
    const msg = 'Branch code already exists.';
    return { message: msg, fieldErrors: { code: msg } };
  }
  if (primary === 'roll_number' || primary === 'rollNumber') {
    const msg = 'Roll number already exists in this branch.';
    return { message: msg, fieldErrors: { rollNumber: msg } };
  }
  if (primary === 'enrollment_number' || primary === 'enrollmentNumber') {
    const msg = 'A student with this enrollment number already exists.';
    return { message: msg, fieldErrors: { enrollmentNumber: msg } };
  }

  const fieldLabel = formatUniqueTarget(target);
  const msg = fieldLabel
    ? `A record with this ${fieldLabel} already exists.`
    : 'A record with these details already exists.';

  if (fields.length === 1 && primary) {
    return { message: msg, fieldErrors: { [primary]: msg } };
  }
  return { message: msg };
}

function cleanValidationString(msg: string): string {
  const trimmed = msg.trim();
  const nonWhitelistMatch = /^property\s+([^\s]+)\s+should not exist$/i.exec(trimmed);
  if (nonWhitelistMatch) {
    return `Field '${nonWhitelistMatch[1]}' is not allowed.`;
  }
  return trimmed;
}

function extractFieldErrors(respObj: Record<string, unknown>): Record<string, string> | undefined {
  const collected: Record<string, string> = {};

  if (respObj.fieldErrors && typeof respObj.fieldErrors === 'object' && !Array.isArray(respObj.fieldErrors)) {
    for (const [key, val] of Object.entries(respObj.fieldErrors as Record<string, unknown>)) {
      if (typeof val === 'string' && val.trim().length > 0 && key.trim().length > 0) {
        collected[key.trim()] = val.trim();
      }
    }
  }

  if (Array.isArray(respObj.errors)) {
    for (const item of respObj.errors) {
      if (typeof item === 'object' && item !== null) {
        const issue = item as { path?: unknown; field?: unknown; message?: unknown };
        const msg = typeof issue.message === 'string' ? issue.message.trim() : '';
        if (!msg) continue;

        let fieldKey = '';
        if (Array.isArray(issue.path) && issue.path.length > 0) {
          fieldKey = issue.path.join('.');
        } else if (typeof issue.path === 'string' && issue.path.trim().length > 0) {
          fieldKey = issue.path.trim();
        } else if (typeof issue.field === 'string' && issue.field.trim().length > 0) {
          fieldKey = issue.field.trim();
        }

        if (fieldKey && !collected[fieldKey]) {
          collected[fieldKey] = cleanValidationString(msg);
        }
      }
    }
  }

  return Object.keys(collected).length > 0 ? collected : undefined;
}

function isRlsPermissionError(exception: unknown): boolean {
  if (!exception || typeof exception !== 'object') return false;
  const err = exception as { code?: unknown; meta?: { code?: unknown }; message?: unknown };
  if (err.code === '42501' || err.meta?.code === '42501') {
    return true;
  }
  if (typeof err.message === 'string') {
    return (
      /row-level security policy/i.test(err.message) ||
      /\b42501\b/.test(err.message) ||
      /permission denied for (table|schema|relation)/i.test(err.message)
    );
  }
  return false;
}

@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  private readonly logger = new Logger(AllExceptionsFilter.name);

  catch(exception: unknown, host: ArgumentsHost): void {
    const ctx = host.switchToHttp();
    const request = ctx.getRequest<FastifyRequest>();
    const reply = ctx.getResponse<FastifyReply>();
    const isProd = process.env.NODE_ENV === 'production';

    let status = HttpStatus.INTERNAL_SERVER_ERROR;
    let message = 'An unexpected server error occurred. Please try again shortly.';
    let errorName = HTTP_ERROR_NAMES[HttpStatus.INTERNAL_SERVER_ERROR];
    let fieldErrors: Record<string, string> | undefined;

    if (exception instanceof HttpException) {
      status = exception.getStatus();
      errorName = HTTP_ERROR_NAMES[status] || 'Error';
      const response = exception.getResponse();

      if (typeof response === 'string') {
        message =
          status === HttpStatus.TOO_MANY_REQUESTS && response.startsWith('ThrottlerException:')
            ? 'Too many requests. Please slow down and try again later.'
            : response;
      } else if (typeof response === 'object' && response !== null) {
        const respObj = response as Record<string, unknown>;
        if (typeof respObj.error === 'string' && respObj.error.trim().length > 0) {
          errorName = respObj.error;
        }
        fieldErrors = extractFieldErrors(respObj);

        if (Array.isArray(respObj.message)) {
          const cleaned = Array.from(
            new Set(
              respObj.message
                .filter((m): m is string => typeof m === 'string' && m.trim().length > 0)
                .map(cleanValidationString),
            ),
          );
          message = cleaned.length > 0 ? cleaned.join('; ') : errorName;
        } else if (typeof respObj.message === 'string' && respObj.message.trim().length > 0) {
          message =
            status === HttpStatus.TOO_MANY_REQUESTS &&
            respObj.message.startsWith('ThrottlerException:')
              ? 'Too many requests. Please slow down and try again later.'
              : respObj.message;
        } else if (fieldErrors) {
          message = Object.values(fieldErrors).join('; ');
        } else {
          message = errorName;
        }
      }
    } else if (isRlsPermissionError(exception)) {
      status = HttpStatus.FORBIDDEN;
      errorName = HTTP_ERROR_NAMES[HttpStatus.FORBIDDEN];
      const errObj = exception as {
        code?: unknown;
        message?: unknown;
        meta?: { code?: unknown; message?: unknown; table?: unknown; constraint?: unknown };
      };
      const rawMsg = String(errObj?.meta?.message ?? errObj?.message ?? '42501');
      if (/permanently retained and cannot be deleted/i.test(rawMsg)) {
        message = /leads/i.test(rawMsg)
          ? 'Leads are permanently retained and cannot be deleted.'
          : 'Audit logs are immutable and permanently retained and cannot be deleted.';
      } else {
        message = 'You do not have permission to perform this action in this branch.';
      }
      const extractedTable = rawMsg.match(/for (?:table|relation) "([^"]+)"/i)?.[1];
      this.logger.warn(
        `PostgreSQL permission/RLS violation blocked [${request.method ?? 'HTTP'} ${request.url}] code=${String(errObj?.meta?.code ?? errObj?.code ?? '42501')} table=${String(errObj?.meta?.table ?? extractedTable ?? 'unknown')} constraint=${String(errObj?.meta?.constraint ?? 'none')} message=${rawMsg}`,
      );
    } else if (exception instanceof Prisma.PrismaClientKnownRequestError) {
      switch (exception.code) {
        case 'P2002': {
          status = HttpStatus.CONFLICT;
          const uniqueDetails = buildUniqueConflictDetails(exception.meta?.target);
          message = uniqueDetails.message;
          fieldErrors = uniqueDetails.fieldErrors;
          break;
        }
        case 'P2025': {
          status = HttpStatus.NOT_FOUND;
          message = 'The requested record could not be found.';
          break;
        }
        case 'P2003': {
          status = HttpStatus.BAD_REQUEST;
          message =
            'Selected reference (batch, session, or branch) is invalid or no longer exists.';
          break;
        }
        case 'P2000': {
          status = HttpStatus.BAD_REQUEST;
          message = 'One of the provided fields exceeds the maximum allowed length.';
          break;
        }
        case 'P2011': {
          status = HttpStatus.BAD_REQUEST;
          message = 'A required field is missing.';
          break;
        }
        case 'P2034': {
          status = HttpStatus.CONFLICT;
          message = 'Transaction conflict occurred. Please retry your request.';
          break;
        }
        default: {
          status = HttpStatus.BAD_REQUEST;
          message = isProd ? 'Database operation failed.' : exception.message;
          break;
        }
      }
      errorName = HTTP_ERROR_NAMES[status] || 'Database Error';
      this.logger.error(
        `Prisma error [${exception.code}]: ${exception.message}`,
        exception.stack,
      );
    } else if (exception instanceof Prisma.PrismaClientValidationError) {
      status = HttpStatus.BAD_REQUEST;
      errorName = HTTP_ERROR_NAMES[status];
      message = 'Invalid data provided for database operation.';
      this.logger.error(`Prisma validation error: ${exception.message}`, exception.stack);
    } else if (exception instanceof Prisma.PrismaClientInitializationError) {
      status = HttpStatus.SERVICE_UNAVAILABLE;
      errorName = HTTP_ERROR_NAMES[status];
      message = 'Database service is temporarily unavailable. Please try again shortly.';
      this.logger.error(`Prisma initialization error: ${exception.message}`, exception.stack);
    } else if (exception instanceof Prisma.PrismaClientUnknownRequestError) {
      status = HttpStatus.INTERNAL_SERVER_ERROR;
      errorName = HTTP_ERROR_NAMES[status];
      message = isProd ? 'An unexpected database error occurred.' : exception.message;
      this.logger.error(`Prisma unknown error: ${exception.message}`, exception.stack);
    } else if (exception instanceof Error) {
      const fastifyStatus = (exception as any)?.statusCode;
      if (typeof fastifyStatus === 'number' && fastifyStatus >= 400 && fastifyStatus < 500) {
        status = fastifyStatus;
        errorName = HTTP_ERROR_NAMES[status] || 'Bad Request';
        message =
          (exception as any)?.code === 'FST_ERR_CTP_INVALID_JSON_BODY'
            ? 'Malformed JSON in request body.'
            : isProd
              ? errorName
              : exception.message;
      } else {
        status = HttpStatus.INTERNAL_SERVER_ERROR;
        errorName = HTTP_ERROR_NAMES[status];
        message = isProd
          ? 'An unexpected server error occurred. Please try again shortly.'
          : exception.message;
        this.logger.error(exception.message, exception.stack);
      }
    }

    const errorResponse: ApiErrorResponse = {
      statusCode: status,
      error: errorName,
      message,
      ...(fieldErrors ? { fieldErrors } : {}),
      timestamp: new Date().toISOString(),
      path: request.url,
      requestId: request.id,
    };

    void reply.status(status).send(errorResponse);
  }
}
