import { Controller, Get, Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { APP_GUARD, APP_INTERCEPTOR } from '@nestjs/core';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { BigIntSerializerInterceptor } from './common/interceptors/bigint.interceptor';
import { PrismaModule } from './common/prisma/prisma.module';
import { validateEnv } from './config/env.validation';
import { AuditModule } from './modules/audit/audit.module';
import { AuthModule } from './modules/auth/auth.module';
import { CashboxModule } from './modules/cashbox/cashbox.module';
import { ConfigGeoModule } from './modules/config-geo/config-geo.module';
import { LiquidityModule } from './modules/liquidity/liquidity.module';
import { NotificationsModule } from './modules/notifications/notifications.module';
import { OperatorsModule } from './modules/operators/operators.module';
import { ReportingModule } from './modules/reporting/reporting.module';
import { TransfersModule } from './modules/transfers/transfers.module';

@Controller('health')
class HealthController {
  @Get()
  check() {
    return { status: 'ok', service: 'unitransfer-api', timestamp: new Date().toISOString() };
  }
}

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      envFilePath: ['../../.env', '.env'],
      validate: validateEnv,
    }),
    ThrottlerModule.forRoot([{ ttl: 60_000, limit: 120 }]),
    PrismaModule,
    AuditModule,
    NotificationsModule,
    AuthModule,
    ConfigGeoModule,
    OperatorsModule,
    CashboxModule,
    TransfersModule,
    LiquidityModule,
    ReportingModule,
  ],
  controllers: [HealthController],
  providers: [
    { provide: APP_GUARD, useClass: ThrottlerGuard },
    { provide: APP_INTERCEPTOR, useClass: BigIntSerializerInterceptor },
  ],
})
export class AppModule {}
