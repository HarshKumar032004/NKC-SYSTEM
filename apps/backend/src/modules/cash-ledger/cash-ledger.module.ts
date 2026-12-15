import { Global, Module } from '@nestjs/common';
import { CashLedgerController } from './cash-ledger.controller';
import { CashLedgerService } from './cash-ledger.service';

@Global()
@Module({
  controllers: [CashLedgerController],
  providers: [CashLedgerService],
  exports: [CashLedgerService],
})
export class CashLedgerModule {}
