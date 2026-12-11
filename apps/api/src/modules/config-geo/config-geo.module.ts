import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { ConfigGeoController } from './config-geo.controller';
import { ConfigGeoService } from './config-geo.service';

@Module({
  imports: [AuthModule],
  controllers: [ConfigGeoController],
  providers: [ConfigGeoService],
  exports: [ConfigGeoService],
})
export class ConfigGeoModule {}
