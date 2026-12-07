import { Global, Module } from '@nestjs/common';
import { APP_INTERCEPTOR } from '@nestjs/core';
import { AuditListener } from './audit.listener';
import { AuditService } from './audit.service';
import { AuditController } from './audit.controller';
import { ActivityAuditInterceptor } from './activity-audit.interceptor';
import { PrismaModule } from '../../prisma/prisma.module';
import { CaslModule } from '../../casl/casl.module';

@Global()
@Module({
  imports: [PrismaModule, CaslModule],
  controllers: [AuditController],
  providers: [
    AuditListener,
    AuditService,
    {
      provide: APP_INTERCEPTOR,
      useClass: ActivityAuditInterceptor,
    },
  ],
  exports: [AuditService],
})
export class AuditModule {}
