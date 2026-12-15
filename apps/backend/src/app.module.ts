import { Logger, Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { ThrottlerModule, type ThrottlerStorage } from '@nestjs/throttler';
import { ThrottlerStorageRedisService } from '@nest-lab/throttler-storage-redis';
import { Redis } from 'ioredis';
import { runWithTimeout } from './common/cache/hot-lookup-cache';

import { appConfig, databaseConfig, redisConfig } from './config/env.config';
import { envValidationSchema, EnvVars } from './config/env.schema';
import { HealthModule } from './health/health.module';
import { PrismaModule } from './prisma/prisma.module';
import { AuthModule } from './auth/auth.module';
import { CaslModule } from './casl/casl.module';
import { RedisModule } from './redis/redis.module';
import { StudentsModule } from './modules/students/students.module';
import { AdmissionsModule } from './modules/admissions/admissions.module';
import { FeesModule } from './modules/fees/fees.module';
import { TimetableModule } from './modules/timetable/timetable.module';
import { AttendanceModule } from './modules/attendance/attendance.module';
import { ExamsModule } from './modules/exams/exams.module';
import { NotificationsModule } from './modules/notifications/notifications.module';
import { ReportsModule } from './modules/reports/reports.module';
import { PrivacyModule } from './modules/privacy/privacy.module';
import { HrModule } from './modules/hr/hr.module';
import { OperationsModule } from './modules/operations/operations.module';
import { StorageModule } from './modules/storage/storage.module';
import { EmailModule } from './modules/email/email.module';
import { AlertsModule } from './modules/alerts/alerts.module';
import { BranchesModule } from './modules/branches/branches.module';
import { MaintenanceModule } from './modules/maintenance/maintenance.module';
import { UsersModule } from './modules/users/users.module';
import { AuditModule } from './modules/audit/audit.module';
import { EmployeesModule } from './modules/employees/employees.module';
import { SettingsModule } from './modules/settings/settings.module';
import { BankAccountsModule } from './modules/bank-accounts/bank-accounts.module';
import { CashLedgerModule } from './modules/cash-ledger/cash-ledger.module';
import { WhatsappModule } from './modules/whatsapp/whatsapp.module';
import { EventEmitterModule } from '@nestjs/event-emitter';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      cache: true,
      expandVariables: true,
      validationSchema: envValidationSchema,
      validationOptions: {
        abortEarly: false,
        allowUnknown: true,
      },
      load: [appConfig, databaseConfig, redisConfig],
    }),
    ThrottlerModule.forRootAsync({
      imports: [ConfigModule],
      inject: [ConfigService],
      useFactory: (config: ConfigService<EnvVars>) => {
        const logger = new Logger('ThrottlerModule');
        const redisUrl = config.get<string>('REDIS_URL');
        const redisClient = redisUrl
          ? new Redis(redisUrl, {
              tls: redisUrl.startsWith('rediss://') ? {} : undefined,
              connectTimeout: 3000,
              commandTimeout: 1200,
              maxRetriesPerRequest: 1,
              enableReadyCheck: false,
              enableOfflineQueue: false,
              keepAlive: 10000,
            })
          : new Redis({
              host: config.get<string>('REDIS_HOST'),
              port: config.get<number>('REDIS_PORT'),
              connectTimeout: 3000,
              commandTimeout: 1200,
              maxRetriesPerRequest: 1,
              enableReadyCheck: false,
              enableOfflineQueue: false,
              keepAlive: 10000,
            });
        redisClient.on('error', (err) => {
          logger.warn(`Throttler Redis transient error: ${err.message}`);
        });

        const baseStorage = new ThrottlerStorageRedisService(redisClient);
        const resilientStorage: ThrottlerStorage = {
          async increment(key, ttl, limit, blockDuration, throttlerName) {
            const res = await runWithTimeout(
              baseStorage.increment(key, ttl, limit, blockDuration, throttlerName),
              1200,
              'Throttler Redis increment',
              logger,
            );
            if (res.timedOut || res.failed || !res.value) {
              return {
                totalHits: 1,
                timeToExpire: Math.ceil(ttl / 1000),
                isBlocked: false,
                timeToBlockExpire: 0,
              };
            }
            return res.value;
          },
        };

        return {
          throttlers: [{ ttl: 60000, limit: 100 }], // 100 requests per minute by default
          storage: resilientStorage,
        };
      },
    }),
    PrismaModule,
    RedisModule,
    EmailModule,
    CaslModule,
    AuthModule,
    HealthModule,
    StudentsModule,
    AdmissionsModule,
    FeesModule,
    TimetableModule,
    AttendanceModule,
    ExamsModule,
    NotificationsModule,
    ReportsModule,
    PrivacyModule,
    HrModule,
    OperationsModule,
    AlertsModule,
    BranchesModule,
    MaintenanceModule,
    UsersModule,
    AuditModule,
    EmployeesModule,
    SettingsModule,
    BankAccountsModule,
    CashLedgerModule,
    WhatsappModule,
    EventEmitterModule.forRoot(),
  ],
  providers: [
    {
      provide: require('@nestjs/core').APP_GUARD,
      useClass: require('@nestjs/throttler').ThrottlerGuard,
    }
  ]
})
export class AppModule {}
