import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import {
  AccountStatus,
  DeliveryStatus,
  NotificationCategory,
  NotificationChannel,
  NotificationSeverity,
  Prisma,
  UserRole,
} from '@prisma/client';
import * as webpush from 'web-push';
import { PrismaService } from '../../common/prisma/prisma.service';

export interface PushPayload {
  title: string;
  body: string;
  url?: string;
  tag?: string;
}

@Injectable()
export class NotificationsService implements OnModuleInit {
  private readonly logger = new Logger(NotificationsService.name);
  private pushConfigured = false;

  constructor(private readonly prisma: PrismaService) {}

  onModuleInit() {
    const pub = process.env.VAPID_PUBLIC_KEY;
    const priv = process.env.VAPID_PRIVATE_KEY;
    const subject = process.env.VAPID_SUBJECT || 'mailto:admin@unitransfer.local';
    if (pub && priv) {
      webpush.setVapidDetails(subject, pub, priv);
      this.pushConfigured = true;
      this.logger.log('Web Push (VAPID) configuré et actif');
    } else {
      this.logger.warn('Clés VAPID absentes — Web Push désactivé');
    }
  }

  getVapidPublicKey(): string | null {
    return process.env.VAPID_PUBLIC_KEY || null;
  }

  async savePushSubscription(
    userId: string,
    sub: { endpoint: string; keys: { p256dh: string; auth: string } },
    userAgent?: string,
  ) {
    return this.prisma.pushSubscription.upsert({
      where: { endpoint: sub.endpoint },
      update: {
        userId,
        p256dh: sub.keys.p256dh,
        auth: sub.keys.auth,
        userAgent: userAgent ?? null,
      },
      create: {
        userId,
        endpoint: sub.endpoint,
        p256dh: sub.keys.p256dh,
        auth: sub.keys.auth,
        userAgent: userAgent ?? null,
      },
    });
  }

  async removePushSubscription(userId: string, endpoint: string) {
    await this.prisma.pushSubscription.deleteMany({
      where: { userId, endpoint },
    });
    return { success: true };
  }

  /**
   * Envoi Web Push asynchrone hors de l'app (iOS PWA, Android Chrome, Desktop).
   * Minimise les donnees sensibles sur ecran verrouille (Section 12.6).
   */
  private dispatchPushAsync(userIds: string[], payload: PushPayload) {
    if (!this.pushConfigured || userIds.length === 0) return;

    void (async () => {
      try {
        const subs = await this.prisma.pushSubscription.findMany({
          where: { userId: { in: userIds } },
        });
        if (subs.length === 0) return;

        const bodyJson = JSON.stringify({
          title: payload.title,
          body: payload.body,
          url: payload.url || '/',
          tag: payload.tag || `ut-${Date.now()}`,
        });

        await Promise.allSettled(
          subs.map(async (s) => {
            try {
              await webpush.sendNotification(
                {
                  endpoint: s.endpoint,
                  keys: { p256dh: s.p256dh, auth: s.auth },
                },
                bodyJson,
                { TTL: 3600, urgency: 'high' },
              );
            } catch (err: unknown) {
              const statusCode = (err as { statusCode?: number })?.statusCode;
              if (statusCode === 404 || statusCode === 410) {
                await this.prisma.pushSubscription
                  .delete({ where: { id: s.id } })
                  .catch(() => {});
              } else {
                this.logger.warn(
                  `Échec Web Push (${statusCode ?? 'unknown'}) pour user ${s.userId}`,
                );
              }
            }
          }),
        );
      } catch (err) {
        this.logger.error('Erreur dispatchPushAsync', err);
      }
    })();
  }

  async sendTestPush(userId: string) {
    const subs = await this.prisma.pushSubscription.findMany({
      where: { userId },
    });
    if (subs.length === 0) {
      return { sent: 0, message: 'Aucun appareil abonné aux notifications Push.' };
    }

    const notif = await this.notifyUser({
      userId,
      category: NotificationCategory.ADMIN_MESSAGE,
      severity: NotificationSeverity.SUCCESS,
      title: 'UniTransfer — Test Push actif',
      message: 'Les notifications hors application fonctionnent sur cet appareil.',
      targetUrl: '/',
    });

    return { sent: subs.length, notificationId: notif.id };
  }

  async notifyUser(
    input: {
      userId: string;
      category: NotificationCategory;
      severity?: NotificationSeverity;
      title: string;
      message: string;
      targetUrl?: string;
      metadata?: Record<string, unknown>;
    },
    tx?: Prisma.TransactionClient,
  ) {
    const client = tx ?? this.prisma;
    const created = await client.notification.create({
      data: {
        userId: input.userId,
        category: input.category,
        severity: input.severity ?? NotificationSeverity.INFO,
        title: input.title,
        message: input.message,
        targetUrl: input.targetUrl,
        metadata: input.metadata as Prisma.InputJsonValue | undefined,
      },
    });

    this.dispatchPushAsync([input.userId], {
      title: input.title,
      body: input.message,
      url: input.targetUrl,
    });

    return created;
  }

  async notifyAllOwners(
    input: {
      category: NotificationCategory;
      severity?: NotificationSeverity;
      title: string;
      message: string;
      targetUrl?: string;
      metadata?: Record<string, unknown>;
    },
    tx?: Prisma.TransactionClient,
  ) {
    const client = tx ?? this.prisma;
    const owners = await client.user.findMany({
      where: { role: UserRole.OWNER, status: AccountStatus.ACTIVE },
      select: { id: true },
    });
    if (owners.length === 0) return;

    await client.notification.createMany({
      data: owners.map((o) => ({
        userId: o.id,
        category: input.category,
        severity: input.severity ?? NotificationSeverity.INFO,
        title: input.title,
        message: input.message,
        targetUrl: input.targetUrl,
        metadata: input.metadata as Prisma.InputJsonValue | undefined,
      })),
    });

    this.dispatchPushAsync(
      owners.map((o) => o.id),
      {
        title: input.title,
        body: input.message,
        url: input.targetUrl,
      },
    );
  }

  /**
   * Notifie tous les operateurs actifs d'un pays donne (ex: pays de destination d'un transfert).
   * Met a jour instantanement leur cloche de notifications ET declenche un Web Push OS.
   */
  async notifyCountryOperators(
    countryId: string,
    input: {
      category: NotificationCategory;
      severity?: NotificationSeverity;
      title: string;
      message: string;
      targetUrl?: string;
      excludeUserId?: string;
      metadata?: Record<string, unknown>;
    },
    tx?: Prisma.TransactionClient,
  ) {
    const client = tx ?? this.prisma;
    const operators = await client.user.findMany({
      where: {
        role: UserRole.OPERATOR,
        status: AccountStatus.ACTIVE,
        countryId,
        ...(input.excludeUserId ? { id: { not: input.excludeUserId } } : {}),
      },
      select: { id: true },
    });
    if (operators.length === 0) return;

    await client.notification.createMany({
      data: operators.map((op) => ({
        userId: op.id,
        category: input.category,
        severity: input.severity ?? NotificationSeverity.INFO,
        title: input.title,
        message: input.message,
        targetUrl: input.targetUrl,
        metadata: input.metadata as Prisma.InputJsonValue | undefined,
      })),
    });

    this.dispatchPushAsync(
      operators.map((op) => op.id),
      {
        title: input.title,
        body: input.message,
        url: input.targetUrl,
      },
    );
  }

  /**
   * Enregistrement trace des SMS (mode sandbox en dev, adaptateur fournisseur en prod).
   */
  async logSmsNotification(
    input: {
      recipient: string;
      templateCode: string;
      payloadSummary: string;
    },
    tx?: Prisma.TransactionClient,
  ) {
    const client = tx ?? this.prisma;
    const provider = process.env.SMS_PROVIDER || 'sandbox';
    return client.notificationDeliveryLog.create({
      data: {
        channel: NotificationChannel.SMS,
        recipient: input.recipient,
        templateCode: input.templateCode,
        payloadSummary: input.payloadSummary,
        status: DeliveryStatus.SENT,
        providerRef: `${provider.toUpperCase()}-${Date.now()}`,
        attempts: 1,
      },
    });
  }

  async listForUser(
    userId: string,
    filters?: { category?: NotificationCategory; unreadOnly?: boolean; limit?: number },
  ) {
    const take = Math.min(Math.max(filters?.limit ?? 40, 1), 150);
    const [items, unreadCount] = await Promise.all([
      this.prisma.notification.findMany({
        where: {
          userId,
          ...(filters?.category ? { category: filters.category } : {}),
          ...(filters?.unreadOnly ? { readAt: null } : {}),
        },
        orderBy: { createdAt: 'desc' },
        take,
      }),
      this.prisma.notification.count({
        where: { userId, readAt: null },
      }),
    ]);

    return { items, unreadCount };
  }

  async markRead(userId: string, id: string) {
    await this.prisma.notification.updateMany({
      where: { id, userId, readAt: null },
      data: { readAt: new Date() },
    });
    return { success: true };
  }

  async markAllRead(userId: string) {
    const res = await this.prisma.notification.updateMany({
      where: { userId, readAt: null },
      data: { readAt: new Date() },
    });
    return { success: true, count: res.count };
  }
}
