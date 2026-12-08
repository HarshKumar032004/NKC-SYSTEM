import { describe, it } from 'node:test';
import assert from 'node:assert';
import { BadRequestException, HttpStatus } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { AllExceptionsFilter } from './all-exceptions.filter';

function createMockHost() {
  let capturedStatus = 0;
  let capturedBody: any = null;

  const mockReply = {
    status(code: number) {
      capturedStatus = code;
      return this;
    },
    send(payload: any) {
      capturedBody = payload;
      return this;
    },
  };

  const mockRequest = {
    url: '/api/v1/test',
    id: 'req-123',
  };

  const host = {
    switchToHttp: () => ({
      getRequest: () => mockRequest,
      getResponse: () => mockReply,
    }),
  } as any;

  return {
    host,
    getStatus: () => capturedStatus,
    getBody: () => capturedBody,
  };
}

describe('AllExceptionsFilter — Clear, Direct Error Payloads', () => {
  const filter = new AllExceptionsFilter();

  it('formats Prisma P2002 with clear duplicate field name and fieldErrors', () => {
    const mock = createMockHost();
    const err = new Prisma.PrismaClientKnownRequestError('Unique failed', {
      code: 'P2002',
      clientVersion: '6.19.3',
      meta: { target: ['email'] },
    });

    filter.catch(err, mock.host);

    assert.strictEqual(mock.getStatus(), HttpStatus.CONFLICT);
    assert.strictEqual(mock.getBody().statusCode, 409);
    assert.strictEqual(mock.getBody().error, 'Conflict');
    assert.strictEqual(mock.getBody().message, 'This email address is already registered.');
    assert.deepStrictEqual(mock.getBody().fieldErrors, {
      email: 'This email address is already registered.',
    });
  });

  it('formats Prisma P2002 composite branch constraint cleanly', () => {
    const mock = createMockHost();
    const err = new Prisma.PrismaClientKnownRequestError('Unique failed', {
      code: 'P2002',
      clientVersion: '6.19.3',
      meta: { target: ['branch_id', 'code'] },
    });

    filter.catch(err, mock.host);
    assert.strictEqual(mock.getBody().message, 'Branch code already exists.');
    assert.deepStrictEqual(mock.getBody().fieldErrors, {
      code: 'Branch code already exists.',
    });
  });

  it('formats Prisma P2025 as clear not-found message', () => {
    const mock = createMockHost();
    const err = new Prisma.PrismaClientKnownRequestError('Not found', {
      code: 'P2025',
      clientVersion: '6.19.3',
    });

    filter.catch(err, mock.host);

    assert.strictEqual(mock.getStatus(), HttpStatus.NOT_FOUND);
    assert.strictEqual(mock.getBody().error, 'Not Found');
    assert.strictEqual(mock.getBody().message, 'The requested record could not be found.');
  });

  it('formats Prisma P2003 as clear foreign key message', () => {
    const mock = createMockHost();
    const err = new Prisma.PrismaClientKnownRequestError('FK constraint', {
      code: 'P2003',
      clientVersion: '6.19.3',
    });

    filter.catch(err, mock.host);

    assert.strictEqual(mock.getStatus(), HttpStatus.BAD_REQUEST);
    assert.strictEqual(mock.getBody().error, 'Bad Request');
    assert.strictEqual(
      mock.getBody().message,
      'Selected reference (course, batch, session, or branch) is invalid or no longer exists.',
    );
  });

  it('maps PostgreSQL 42501 / RLS violation errors to 403 Forbidden with readable message and rich server log', () => {
    const mock = createMockHost();
    const rlsErr = new Error(
      'Raw query failed. Code: `42501`. Message: `new row violates row-level security policy for table "branches"`',
    );
    const warnings: string[] = [];
    const origWarn = (filter as any).logger.warn.bind((filter as any).logger);
    (filter as any).logger.warn = (msg: string) => {
      warnings.push(msg);
      origWarn(msg);
    };

    try {
      filter.catch(rlsErr, mock.host);
    } finally {
      (filter as any).logger.warn = origWarn;
    }

    assert.strictEqual(mock.getStatus(), HttpStatus.FORBIDDEN);
    assert.strictEqual(mock.getBody().error, 'Forbidden');
    assert.strictEqual(
      mock.getBody().message,
      'You do not have permission to perform this action in this branch.',
    );
    assert.ok(warnings.some((w) => w.includes('table=branches') && w.includes('/api/v1/test') && w.includes('code=42501')));
  });

  it('normalizes class-validator array messages and preserves fieldErrors', () => {
    const mock = createMockHost();
    const err = new BadRequestException({
      statusCode: 400,
      message: ['Invalid email format', 'property extraField should not exist'],
      fieldErrors: { email: 'Invalid email format' },
      error: 'Bad Request',
    });

    filter.catch(err, mock.host);

    assert.strictEqual(mock.getStatus(), HttpStatus.BAD_REQUEST);
    assert.strictEqual(mock.getBody().error, 'Bad Request');
    assert.strictEqual(
      mock.getBody().message,
      "Invalid email format; Field 'extraField' is not allowed.",
    );
    assert.deepStrictEqual(mock.getBody().fieldErrors, {
      email: 'Invalid email format',
    });
  });

  it('sanitizes internal server errors in production without leaking stack or internals', () => {
    const prevEnv = process.env.NODE_ENV;
    process.env.NODE_ENV = 'production';
    try {
      const mock = createMockHost();
      filter.catch(new Error('SELECT * FROM secret_table failed at pg_pool.ts:99'), mock.host);

      assert.strictEqual(mock.getStatus(), HttpStatus.INTERNAL_SERVER_ERROR);
      assert.strictEqual(mock.getBody().error, 'Internal Server Error');
      assert.strictEqual(
        mock.getBody().message,
        'An unexpected server error occurred. Please try again shortly.',
      );
      assert.strictEqual(mock.getBody().stack, undefined);
    } finally {
      process.env.NODE_ENV = prevEnv;
    }
  });
});
