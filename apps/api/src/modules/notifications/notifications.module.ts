import { Global, Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { NotificationsController } from './notifications.controller';
import { NotificationsService } from './notifications.service';
import { WhatsAppCloudService } from './whatsapp-cloud.service';

@Global()
@Module({
  imports: [AuthModule],
  controllers: [NotificationsController],
  providers: [NotificationsService, WhatsAppCloudService],
  exports: [NotificationsService, WhatsAppCloudService],
})
export class NotificationsModule {}
