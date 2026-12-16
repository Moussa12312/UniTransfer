import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Param,
  Patch,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { NotificationCategory, UserRole } from '@prisma/client';
import { Request } from 'express';
import {
  AuthenticatedUser,
  CurrentUser,
} from '../../common/decorators/current-user.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { RolesGuard } from '../../common/guards/roles.guard';
import { NotificationsService } from './notifications.service';
import { WhatsAppCloudService } from './whatsapp-cloud.service';

@ApiTags('Notifications, Web Push & WhatsApp')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(UserRole.OWNER, UserRole.OPERATOR)
@Controller('notifications')
export class NotificationsController {
  constructor(
    private readonly service: NotificationsService,
    private readonly whatsapp: WhatsAppCloudService,
  ) {}

  @Get()
  list(
    @CurrentUser() user: AuthenticatedUser,
    @Query('category') category?: NotificationCategory,
    @Query('unreadOnly') unreadOnly?: string,
    @Query('limit') limit?: string,
  ) {
    return this.service.listForUser(user.id, {
      category,
      unreadOnly: unreadOnly === 'true',
      limit: limit ? Number(limit) : undefined,
    });
  }

  @Patch(':id/read')
  markRead(@CurrentUser() user: AuthenticatedUser, @Param('id') id: string) {
    return this.service.markRead(user.id, id);
  }

  @Post('read-all')
  markAllRead(@CurrentUser() user: AuthenticatedUser) {
    return this.service.markAllRead(user.id);
  }

  @Get('push/vapid-public-key')
  getVapidKey() {
    return { publicKey: this.service.getVapidPublicKey() };
  }

  @Post('push/subscribe')
  subscribePush(
    @CurrentUser() user: AuthenticatedUser,
    @Body()
    body: {
      endpoint?: string;
      keys?: { p256dh?: string; auth?: string };
    },
    @Req() req: Request,
  ) {
    if (!body?.endpoint || !body?.keys?.p256dh || !body?.keys?.auth) {
      throw new BadRequestException('Souscription Web Push incomplète');
    }
    return this.service.savePushSubscription(
      user.id,
      {
        endpoint: body.endpoint,
        keys: { p256dh: body.keys.p256dh, auth: body.keys.auth },
      },
      req.headers['user-agent'],
    );
  }

  @Post('push/unsubscribe')
  unsubscribePush(
    @CurrentUser() user: AuthenticatedUser,
    @Body('endpoint') endpoint: string,
  ) {
    if (!endpoint) throw new BadRequestException('Endpoint requis');
    return this.service.removePushSubscription(user.id, endpoint);
  }

  @Post('push/test')
  testPush(@CurrentUser() user: AuthenticatedUser) {
    return this.service.sendTestPush(user.id);
  }

  @Roles(UserRole.OWNER, UserRole.SUPER_ADMIN)
  @Get('whatsapp/status')
  whatsappStatus(@CurrentUser() user: AuthenticatedUser) {
    return this.whatsapp.getStatusOverview(user.role === UserRole.SUPER_ADMIN);
  }

  @Roles(UserRole.OWNER, UserRole.SUPER_ADMIN)
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @Post('whatsapp/test')
  whatsappTest(@Body('phone') phone: string) {
    return this.whatsapp.sendTestMessage(phone);
  }
}
