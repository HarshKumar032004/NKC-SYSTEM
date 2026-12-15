import { Global, Module } from '@nestjs/common';
import { PrismaService } from './prisma.service';
import { UtrValidationService } from '../common/finance/utr-validation.service';

@Global()
@Module({
  providers: [PrismaService, UtrValidationService],
  exports: [PrismaService, UtrValidationService],
})
export class PrismaModule {}
