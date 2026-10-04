import { AuditInterceptor } from './audit.interceptor';
import { Reflector } from '@nestjs/core';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { ExecutionContext, CallHandler } from '@nestjs/common';
import { of } from 'rxjs';
import { AUDIT_META_KEY } from '../decorators/audit.decorator';
import { AuditAction } from '@prisma/client';

describe('AuditInterceptor', () => {
  let interceptor: AuditInterceptor;
  let reflector: jest.Mocked<Reflector>;
  let eventEmitter: jest.Mocked<EventEmitter2>;

  beforeEach(() => {
    reflector = {
      get: jest.fn(),
    } as any;
    eventEmitter = {
      emit: jest.fn(),
    } as any;
    interceptor = new AuditInterceptor(reflector, eventEmitter);
  });

  it('should emit audit event on success if decorator is present', (done) => {
    reflector.get.mockReturnValue({ action: AuditAction.UPDATE, entity: 'User' });
    const req = {
      user: { id: 'user-1' },
      ip: '127.0.0.1',
      headers: { 'user-agent': 'Jest' },
      params: { id: 'obj-1' },
    };
    const context = {
      getHandler: jest.fn(),
      switchToHttp: () => ({ getRequest: () => req }),
    } as unknown as ExecutionContext;

    const responseData = { id: 'obj-1', success: true };
    const next: CallHandler = {
      handle: () => of(responseData),
    };

    interceptor.intercept(context, next).subscribe({
      next: () => {
        expect(eventEmitter.emit).toHaveBeenCalledWith('audit.log', {
          userId: 'user-1',
          action: AuditAction.UPDATE,
          entity: 'User',
          entityId: 'obj-1',
          ipAddress: '127.0.0.1',
          userAgent: 'Jest',
          newData: responseData,
        });
        done();
      },
    });
  });

  it('should skip if no decorator', (done) => {
    reflector.get.mockReturnValue(undefined);
    const context = {
      getHandler: jest.fn(),
      switchToHttp: () => ({ getRequest: () => ({}) }),
    } as unknown as ExecutionContext;
    const next: CallHandler = {
      handle: () => of({}),
    };

    interceptor.intercept(context, next).subscribe({
      next: () => {
        expect(eventEmitter.emit).not.toHaveBeenCalled();
        done();
      },
    });
  });
});
