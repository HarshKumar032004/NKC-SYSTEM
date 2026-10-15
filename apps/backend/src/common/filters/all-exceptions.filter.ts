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

@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  private readonly logger = new Logger(AllExceptionsFilter.name);

  catch(exception: unknown, host: ArgumentsHost): void {
    const ctx = host.switchToHttp();
    const request = ctx.getRequest<FastifyRequest>();
    const reply = ctx.getResponse<FastifyReply>();

    let status = HttpStatus.INTERNAL_SERVER_ERROR;
    let message: string | object = 'Internal server error';

    if (exception instanceof HttpException) {
      status = exception.getStatus();
      message = exception.getResponse();
    } else if (exception instanceof Prisma.PrismaClientKnownRequestError) {
      switch (exception.code) {
        case 'P2002': {
          status = HttpStatus.CONFLICT;
          const target = exception.meta?.target;
          const fields = Array.isArray(target) ? target.join(', ') : target;
          message = fields
            ? `A record with this ${fields} already exists.`
            : 'A record with this field already exists.';
          break;
        }
        case 'P2025': {
          status = HttpStatus.NOT_FOUND;
          message = 'Record not found.';
          break;
        }
        case 'P2003': {
          status = HttpStatus.BAD_REQUEST;
          message = 'Referenced entity does not exist or is in use.';
          break;
        }
        case 'P2034': {
          status = HttpStatus.CONFLICT;
          message = 'Transaction conflict occurred. Please retry your request.';
          break;
        }
        default: {
          status = HttpStatus.BAD_REQUEST;
          message =
            process.env.NODE_ENV === 'production'
              ? 'Database operation failed.'
              : exception.message;
          break;
        }
      }
      this.logger.error(
        `Prisma error [${exception.code}]: ${exception.message}`,
        exception.stack,
      );
    } else if (exception instanceof Prisma.PrismaClientValidationError) {
      status = HttpStatus.BAD_REQUEST;
      message = 'Invalid data provided for database operation.';
      this.logger.error(`Prisma validation error: ${exception.message}`, exception.stack);
    } else if (exception instanceof Error) {
      status = HttpStatus.INTERNAL_SERVER_ERROR;
      message =
        process.env.NODE_ENV === 'production'
          ? 'An internal server error occurred.'
          : exception.message;
      this.logger.error(exception.message, exception.stack);
    }

    const errorResponse = {
      statusCode: status,
      timestamp: new Date().toISOString(),
      path: request.url,
      requestId: request.id,
      message:
        typeof message === 'object' && message !== null && 'message' in (message as object)
          ? (message as { message: unknown }).message
          : message,
    };

    void reply.status(status).send(errorResponse);
  }
}

