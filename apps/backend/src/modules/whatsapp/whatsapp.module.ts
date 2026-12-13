import { Module } from '@nestjs/common';
import { BullModule } from '@nestjs/bullmq';
import { WhatsappController } from './whatsapp.controller';
import { WhatsappService } from './whatsapp.service';
import { WhatsappProcessor, WHATSAPP_DISPATCH_QUEUE } from './whatsapp.processor';

@Module({
  imports: [
    BullModule.registerQueue({
      name: WHATSAPP_DISPATCH_QUEUE,
      defaultJobOptions: {
        attempts: 3,
        backoff: {
          type: 'exponential',
          delay: 2000,
        },
        removeOnComplete: {
          count: 2000,
          age: 86400,
        },
        removeOnFail: {
          count: 5000,
          age: 604800,
        },
      },
    }),
  ],
  controllers: [WhatsappController],
  providers: [WhatsappService, WhatsappProcessor],
  exports: [WhatsappService],
})
export class WhatsappModule {}
