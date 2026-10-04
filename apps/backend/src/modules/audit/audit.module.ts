import { Module } from '@nestjs/common';
import { AuditListener } from './audit.listener';
import { PrismaModule } from '../../prisma/prisma.module';

@Module({
  imports: [PrismaModule],
  providers: [AuditListener],
  // Export if needed by other modules, though listeners are typically registered globally
})
export class AuditModule {}
