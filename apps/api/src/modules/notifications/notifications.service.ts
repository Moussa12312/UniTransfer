import { Injectable } from '@nestjs/common';
import {
  DeliveryStatus,
  NotificationCategory,
  NotificationChannel,
  NotificationSeverity,
  Prisma,
  UserRole,
} from '@prisma/client';
import { PrismaService } from '../../common/prisma/prisma.service';

@Injectable()
export class NotificationsService {
  constructor(private readonly prisma: PrismaService) {}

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
    return client.notification.create({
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
      where: { role: UserRole.OWNER, status: 'ACTIVE' },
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
  }

  /**
   * Enregistrement trace des SMS (mode sandbox en dev, adaptateur fournisseur en prod).
   * Conforme Section 15 : un SMS n'est jamais une preuve de remise d'argent.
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
