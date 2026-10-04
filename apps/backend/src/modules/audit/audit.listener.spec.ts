import { Test, TestingModule } from '@nestjs/testing';
import { AuditListener } from './audit.listener';
import { PrismaService } from '../../prisma/prisma.service';
import { AuditLogEvent } from '../../common/interceptors/audit.interceptor';
import { Logger } from '@nestjs/common';
import { AuditAction } from '@prisma/client';

describe('AuditListener', () => {
  let listener: AuditListener;
  let prisma: PrismaService;
  let loggerErrorSpy: jest.SpyInstance;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        AuditListener,
        {
          provide: PrismaService,
          useValue: {
            auditLog: {
              create: jest.fn(),
            },
          },
        },
      ],
    }).compile();

    listener = module.get<AuditListener>(AuditListener);
    prisma = module.get<PrismaService>(PrismaService);
    
    // Spy on the logger
    loggerErrorSpy = jest.spyOn(Logger.prototype, 'error').mockImplementation(() => {});
  });

  afterEach(() => {
    jest.clearAllMocks();
  });

  it('should be defined', () => {
    expect(listener).toBeDefined();
  });

  it('should save audit log successfully', async () => {
    const event: AuditLogEvent = {
      action: AuditAction.LOGIN,
      entity: 'User',
      entityId: '123',
    };

    (prisma.auditLog.create as jest.Mock).mockResolvedValue({ id: 'log-1' });

    await listener.handleAuditLogEvent(event);

    expect(prisma.auditLog.create).toHaveBeenCalledWith({
      data: {
        userId: undefined,
        action: AuditAction.LOGIN,
        entity: 'User',
        entityId: '123',
        ipAddress: undefined,
        userAgent: undefined,
        newData: undefined,
      },
    });
    expect(loggerErrorSpy).not.toHaveBeenCalled();
  });

  it('should silently handle and log errors without throwing', async () => {
    const event: AuditLogEvent = {
      action: AuditAction.DELETE,
      entity: 'Student',
      entityId: '456',
    };

    (prisma.auditLog.create as jest.Mock).mockRejectedValue(new Error('DB Connection Failed'));

    // Should not throw
    await expect(listener.handleAuditLogEvent(event)).resolves.not.toThrow();

    expect(prisma.auditLog.create).toHaveBeenCalled();
    expect(loggerErrorSpy).toHaveBeenCalledWith(
      expect.stringContaining('Failed to persist audit log for entity Student [456]: DB Connection Failed')
    );
  });
});
