import { Module } from '@nestjs/common';
import { BullModule } from '@nestjs/bullmq';
import { StudentsService } from './students.service';
import { StudentsRecordsService } from './students-records.service';
import { StudentsController } from './students.controller';
import { StorageModule } from '../storage/storage.module';

@Module({
  imports: [
    StorageModule,
    BullModule.registerQueue({ name: 'fee-reminders' }),
  ],
  controllers: [StudentsController],
  providers: [StudentsService, StudentsRecordsService],
  exports: [StudentsService, StudentsRecordsService],
})
export class StudentsModule {}
