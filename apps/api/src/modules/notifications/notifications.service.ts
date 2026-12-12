import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  Logger,
  OnModuleInit,
} from '@nestjs/common';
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

// Liste blanche stricte anti-SSRF pour les endpoints Web Push (H6)
const ALLOWED_PUSH_HOSTS: RegExp[] = [
  /^fcm\.googleapis\.com$/i,
  /^android\.googleapis\.com$/i,
  /^updates\.push\.services\.mozilla\.com$/i,
  /^push\.services\.mozilla\.com$/i,
  /\.push\.apple\.com$/i,
  /\.notify\.windows\.com$/i,
];

export function assertAllowedPushEndpoint(raw: string): string {
  const trimmed = String(raw ?? '').trim();
  if (trimmed.length < 16 || trimmed.length > 600) {
    throw new BadRequestException('Endpoint Web Push invalide');
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new BadRequestException('URL Web Push malformée');
  }
  if (parsed.protocol !== 'https:') {
    throw new BadRequestException('Seul HTTPS est autorisé pour Web Push');
  }
  if (!ALLOWED_PUSH_HOSTS.some((re) => re.test(parsed.hostname))) {
    throw new BadRequestException(
      'Fournisseur Web Push non autorisé (protection SSRF)',
    );
  }
  return trimmed;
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
    const endpoint = assertAllowedPushEndpoint(sub.endpoint);

    const existing = await this.prisma.pushSubscription.findUnique({
      where: { endpoint },
    });
    if (existing && existing.userId !== userId) {
      throw new ForbiddenException(
        'Cet abonnement appareil appartient déjà à un autre compte',
      );
    }

    return this.prisma.pushSubscription.upsert({
      where: { endpoint },
      update: {
        p256dh: sub.keys.p256dh,
        auth: sub.keys.auth,
        userAgent: userAgent ?? null,
      },
      create: {
        userId,
        endpoint,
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
   * Envoi Web Push post-commit securise (H6) :
   * - Attend le prochain tour + verifie que la notification existe bien en base (evite faux push sur rollback).
   * - Corps neutre sur ecran verrouille (Section 12.6 : aucune PII ni montant detaille).
   * - Timeout reseau strict (5s).
   */
  private schedulePostCommitPush(
    userIds: string[],
    payload: PushPayload,
    verifyNotificationId?: string,
  ) {
    if (!this.pushConfigured || userIds.length === 0) return;

    setTimeout(() => {
      void (async () => {
        try {
          if (verifyNotificationId) {
            const exists = await this.prisma.notification.findUnique({
              where: { id: verifyNotificationId },
              select: { id: true },
            });
            if (!exists) return; // Transaction annulee (rollback) -> ne rien envoyer
          }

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
                  { TTL: 3600, urgency: 'high', timeout: 5000 },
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
          this.logger.error('Erreur schedulePostCommitPush', err);
        }
      })();
    }, 250);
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

    // Corps neutre sur ecran verrouille (Section 12.6 / H6)
    this.schedulePostCommitPush(
      [input.userId],
      {
        title: 'UniTransfer',
        body: `${input.title} — Ouvrez l’application pour consulter les détails.`,
        url: input.targetUrl,
      },
      created.id,
    );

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

    const first = await client.notification.create({
      data: {
        userId: owners[0].id,
        category: input.category,
        severity: input.severity ?? NotificationSeverity.INFO,
        title: input.title,
        message: input.message,
        targetUrl: input.targetUrl,
        metadata: input.metadata as Prisma.InputJsonValue | undefined,
      },
    });

    if (owners.length > 1) {
      await client.notification.createMany({
        data: owners.slice(1).map((o) => ({
          userId: o.id,
          category: input.category,
          severity: input.severity ?? NotificationSeverity.INFO,
          title: input.title,
          message: input.message,
          targetUrl: input.targetUrl,
          metadata: input.metadata as Prisma.InputJsonValue | undefined,
        })),
      });
    }

    this.schedulePostCommitPush(
      owners.map((o) => o.id),
      {
        title: 'UniTransfer — Supervision',
        body: `${input.title} — Ouvrez l’application pour consulter.`,
        url: input.targetUrl,
      },
      first.id,
    );
  }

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

    const first = await client.notification.create({
      data: {
        userId: operators[0].id,
        category: input.category,
        severity: input.severity ?? NotificationSeverity.INFO,
        title: input.title,
        message: input.message,
        targetUrl: input.targetUrl,
        metadata: input.metadata as Prisma.InputJsonValue | undefined,
      },
    });

    if (operators.length > 1) {
      await client.notification.createMany({
        data: operators.slice(1).map((op) => ({
          userId: op.id,
          category: input.category,
          severity: input.severity ?? NotificationSeverity.INFO,
          title: input.title,
          message: input.message,
          targetUrl: input.targetUrl,
          metadata: input.metadata as Prisma.InputJsonValue | undefined,
        })),
      });
    }

    this.schedulePostCommitPush(
      operators.map((op) => op.id),
      {
        title: 'UniTransfer — Nouvelle opération',
        body: `${input.title} — Ouvrez l’application pour traiter.`,
        url: input.targetUrl,
      },
      first.id,
    );
  }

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
        status: provider === 'sandbox' ? DeliveryStatus.SKIPPED : DeliveryStatus.SENT,
        providerRef: `${provider.toUpperCase()}-${Date.now()}`,
        attempts: 1,
      },
    });
  }

  async listForUser(
    userId: string,
    filters?: { category?: NotificationCategory; unreadOnly?: boolean; limit?: number },
  ) {
    const parsedLimit = Number.isFinite(filters?.limit) ? filters!.limit! : 40;
    const take = Math.min(Math.max(parsedLimit, 1), 150);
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
