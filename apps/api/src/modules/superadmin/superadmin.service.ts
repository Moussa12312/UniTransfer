import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import {
  AccountStatus,
  NotificationCategory,
  NotificationSeverity,
  UserRole,
} from '@prisma/client';
import * as argon2 from 'argon2';
import { z } from 'zod';
import { AuthenticatedUser } from '../../common/decorators/current-user.decorator';
import { PrismaService } from '../../common/prisma/prisma.service';
import { parseLimit } from '../../common/utils/pagination.util';
import { validateWithZod } from '../../common/utils/zod.util';
import { AuditService } from '../audit/audit.service';
import { NotificationsService } from '../notifications/notifications.service';
import { WhatsAppCloudService } from '../notifications/whatsapp-cloud.service';
import { ExpiryService } from '../scheduler/expiry.service';

const createOwnerSchema = z.object({
  firstName: z.string().trim().min(2, 'Prénom requis (2 car. min.)').max(80),
  lastName: z.string().trim().min(2, 'Nom requis (2 car. min.)').max(80),
  email: z.string().trim().email('Adresse e-mail invalide').max(150),
  phone: z.string().trim().min(6, 'Téléphone requis').max(30),
  password: z
    .string()
    .min(10, 'Le mot de passe initial doit contenir au moins 10 caractères')
    .max(128),
});

const updateOwnerSchema = z.object({
  firstName: z.string().trim().min(2, 'Prénom requis (2 car. min.)').max(80).optional(),
  lastName: z.string().trim().min(2, 'Nom requis (2 car. min.)').max(80).optional(),
  email: z.string().trim().email('Adresse e-mail invalide').max(150).optional(),
  phone: z.string().trim().min(6, 'Téléphone invalide').max(30).nullable().optional(),
  status: z.nativeEnum(AccountStatus).optional(),
  resetMfa: z.boolean().optional(),
  reason: z.string().trim().max(250).optional(),
});

const updateOwnerStatusSchema = z.object({
  status: z.nativeEnum(AccountStatus),
  reason: z.string().trim().max(250).optional(),
});

const resetPasswordSchema = z.object({
  newPassword: z
    .string()
    .min(10, 'Le nouveau mot de passe doit contenir au moins 10 caractères')
    .max(128),
  reason: z.string().trim().max(250).optional(),
});

const unlockSchema = z.object({
  reason: z.string().trim().min(3, 'Un motif est requis').max(250).optional(),
});

/**
 * Service Super Admin (Espace Developpeur).
 * Cloisonnement strict de confidentialite :
 * - Gere uniquement les comptes Proprietaires (OWNER) et l'infrastructure plateforme.
 * - N'expose JAMAIS les operateurs, transferts, caisses ni activites metier des proprietaires.
 */
@Injectable()
export class SuperAdminService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly expiry: ExpiryService,
    @Optional() private readonly whatsapp?: WhatsAppCloudService,
    @Optional() private readonly notifications?: NotificationsService,
  ) {}

  private async notifyOwnerSecurityAction(
    ownerId: string,
    title: string,
    message: string,
    action: string,
  ) {
    if (!this.notifications) return;
    try {
      await this.notifications.notifyUser({
        userId: ownerId,
        category: NotificationCategory.SECURITY,
        severity: NotificationSeverity.CRITICAL,
        title,
        message,
        targetUrl: '/owner/settings',
        metadata: { action, source: 'SUPER_ADMIN' },
      });
    } catch {
      // Ne jamais faire echouer la transaction deja commitee sur une erreur de notification
    }
  }

  async getPlatformOverview() {
    const now = new Date();
    const dbStart = Date.now();
    await this.prisma.$queryRaw`SELECT 1`;
    const dbLatencyMs = Date.now() - dbStart;

    const [
      ownersTotal,
      ownersActive,
      ownersSuspended,
      ownersMfaEnabled,
      ownerActiveSessionsCount,
      superAdminAudits,
    ] = await Promise.all([
      this.prisma.user.count({ where: { role: UserRole.OWNER } }),
      this.prisma.user.count({
        where: { role: UserRole.OWNER, status: AccountStatus.ACTIVE },
      }),
      this.prisma.user.count({
        where: { role: UserRole.OWNER, status: { not: AccountStatus.ACTIVE } },
      }),
      this.prisma.user.count({
        where: { role: UserRole.OWNER, mfaEnabled: true },
      }),
      this.prisma.userSession.count({
        where: {
          revokedAt: null,
          expiresAt: { gt: now },
          user: { role: { in: [UserRole.OWNER, UserRole.SUPER_ADMIN] } },
        },
      }),
      // Uniquement le journal des actions Super Admin (jamais les activites metier)
      this.prisma.auditLog.findMany({
        where: { actorRole: UserRole.SUPER_ADMIN },
        include: {
          actor: {
            select: { firstName: true, lastName: true, email: true, role: true },
          },
        },
        orderBy: { createdAt: 'desc' },
        take: 30,
      }),
    ]);

    const mem = process.memoryUsage();
    const waCfg = this.whatsapp?.getConfig();

    return {
      kpis: {
        ownersTotal,
        ownersActive,
        ownersSuspended,
        ownersMfaEnabled,
        ownerActiveSessionsCount,
      },
      system: {
        databaseStatus: 'connected',
        dbLatencyMs,
        nodeVersion: process.version,
        uptimeSeconds: Math.floor(process.uptime()),
        memoryRssMb: Math.round(mem.rss / 1024 / 1024),
        memoryHeapMb: Math.round(mem.heapUsed / 1024 / 1024),
        environment: process.env.NODE_ENV || 'development',
        webPushConfigured: Boolean(
          process.env.VAPID_PUBLIC_KEY && process.env.VAPID_PRIVATE_KEY,
        ),
        whatsappConfigured: Boolean(waCfg?.configured),
        whatsappMode: waCfg?.useTemplates ? 'template' : 'text',
        whatsappApiVersion: waCfg?.apiVersion ?? 'v21.0',
      },
      recentSuperAdminAudits: superAdminAudits,
    };
  }

  /**
   * Liste strictement limitee aux comptes Proprietaires (OWNER).
   * Aucun operateur n'est jamais retourne.
   */
  async listOwners(filters?: { status?: AccountStatus; search?: string }) {
    const now = new Date();
    const q = filters?.search?.trim();

    const owners = await this.prisma.user.findMany({
      where: {
        role: UserRole.OWNER,
        ...(filters?.status ? { status: filters.status } : {}),
        ...(q
          ? {
              OR: [
                { email: { contains: q, mode: 'insensitive' } },
                { firstName: { contains: q, mode: 'insensitive' } },
                { lastName: { contains: q, mode: 'insensitive' } },
                { phone: { contains: q, mode: 'insensitive' } },
              ],
            }
          : {}),
      },
      select: {
        id: true,
        email: true,
        firstName: true,
        lastName: true,
        phone: true,
        role: true,
        status: true,
        mfaEnabled: true,
        failedLoginAttempts: true,
        lockedUntil: true,
        lastLoginAt: true,
        createdAt: true,
        sessions: {
          where: { revokedAt: null, expiresAt: { gt: now } },
          select: { id: true, createdAt: true, ipAddress: true },
        },
      },
      orderBy: { createdAt: 'desc' },
    });

    return owners.map((o) => ({
      ...o,
      activeSessionsCount: o.sessions.length,
    }));
  }

  async createOwner(rawBody: unknown, actor: AuthenticatedUser) {
    const dto = validateWithZod(createOwnerSchema, rawBody);
    const email = dto.email.trim().toLowerCase();

    const existing = await this.prisma.user.findUnique({ where: { email } });
    if (existing) {
      throw new ConflictException('Cette adresse e-mail est déjà utilisée');
    }

    const passwordHash = await argon2.hash(dto.password, {
      type: argon2.argon2id,
    });

    const created = await this.prisma.$transaction(async (tx) => {
      const user = await tx.user.create({
        data: {
          email,
          passwordHash,
          firstName: dto.firstName,
          lastName: dto.lastName,
          phone: dto.phone,
          role: UserRole.OWNER,
          status: AccountStatus.ACTIVE,
          mustChangePassword: true,
        },
      });

      await this.audit.log(
        {
          actorId: actor.id,
          actorRole: actor.role,
          action: 'OWNER_CREATED_BY_SUPERADMIN',
          entityType: 'User',
          entityId: user.id,
          afterJson: {
            email: user.email,
            firstName: user.firstName,
            lastName: user.lastName,
            role: user.role,
          },
        },
        tx,
      );

      return user;
    });

    const { passwordHash: _p, mfaSecretEncrypted: _m, ...safe } = created;
    return safe;
  }

  /**
   * Modification d'un compte Proprietaire (OWNER uniquement).
   */
  async updateOwner(id: string, rawBody: unknown, actor: AuthenticatedUser) {
    const dto = validateWithZod(updateOwnerSchema, rawBody);
    const target = await this.prisma.user.findUnique({ where: { id } });
    if (!target || target.role !== UserRole.OWNER) {
      throw new NotFoundException('Propriétaire introuvable');
    }

    const nextEmail = dto.email ? dto.email.trim().toLowerCase() : undefined;
    if (nextEmail && nextEmail !== target.email) {
      const collision = await this.prisma.user.findUnique({
        where: { email: nextEmail },
      });
      if (collision) {
        throw new ConflictException(
          'Cette adresse e-mail est déjà attribuée à un autre compte',
        );
      }
    }

    const shouldRevokeSessions =
      (dto.status && dto.status !== AccountStatus.ACTIVE) ||
      Boolean(nextEmail && nextEmail !== target.email);

    const updated = await this.prisma.$transaction(async (tx) => {
      const u = await tx.user.update({
        where: { id },
        data: {
          ...(dto.firstName !== undefined ? { firstName: dto.firstName } : {}),
          ...(dto.lastName !== undefined ? { lastName: dto.lastName } : {}),
          ...(nextEmail !== undefined ? { email: nextEmail } : {}),
          ...(dto.phone !== undefined ? { phone: dto.phone } : {}),
          ...(dto.status !== undefined ? { status: dto.status } : {}),
          ...(dto.resetMfa
            ? { mfaEnabled: false, mfaSecretEncrypted: null }
            : {}),
        },
      });

      if (shouldRevokeSessions) {
        await tx.userSession.updateMany({
          where: { userId: id, revokedAt: null },
          data: { revokedAt: new Date() },
        });
      }

      await this.audit.log(
        {
          actorId: actor.id,
          actorRole: actor.role,
          action: 'OWNER_UPDATED_BY_SUPERADMIN',
          entityType: 'User',
          entityId: id,
          beforeJson: {
            firstName: target.firstName,
            lastName: target.lastName,
            email: target.email,
            phone: target.phone,
            status: target.status,
            mfaEnabled: target.mfaEnabled,
          },
          afterJson: {
            firstName: u.firstName,
            lastName: u.lastName,
            email: u.email,
            phone: u.phone,
            status: u.status,
            mfaEnabled: u.mfaEnabled,
            sessionsRevoked: shouldRevokeSessions,
          },
          reason: dto.reason ?? 'Modification du compte Propriétaire par Super Admin',
        },
        tx,
      );

      return u;
    });

    await this.notifyOwnerSecurityAction(
      id,
      'Modification de votre compte Propriétaire',
      `Un administrateur plateforme (${actor.email}) a modifié les informations de votre compte${dto.resetMfa ? ' (MFA réinitialisée)' : ''}${nextEmail && nextEmail !== target.email ? ' (e-mail modifié)' : ''}.`,
      'OWNER_UPDATED_BY_SUPERADMIN',
    );

    const { passwordHash: _p, mfaSecretEncrypted: _m, ...safe } = updated;
    return safe;
  }

  async updateOwnerStatus(
    id: string,
    rawBody: unknown,
    actor: AuthenticatedUser,
  ) {
    const { status, reason } = validateWithZod(updateOwnerStatusSchema, rawBody);
    const target = await this.prisma.user.findUnique({ where: { id } });
    if (!target || target.role !== UserRole.OWNER) {
      throw new NotFoundException('Propriétaire introuvable');
    }

    const updated = await this.prisma.$transaction(async (tx) => {
      const u = await tx.user.update({ where: { id }, data: { status } });
      if (status !== AccountStatus.ACTIVE) {
        await tx.userSession.updateMany({
          where: { userId: id, revokedAt: null },
          data: { revokedAt: new Date() },
        });
      }

      await this.audit.log(
        {
          actorId: actor.id,
          actorRole: actor.role,
          action: 'OWNER_STATUS_UPDATED_BY_SUPERADMIN',
          entityType: 'User',
          entityId: id,
          beforeJson: { status: target.status },
          afterJson: { status: u.status },
          reason: reason ?? 'Action Super Admin',
        },
        tx,
      );
      return u;
    });

    await this.notifyOwnerSecurityAction(
      id,
      'Statut de votre compte modifié',
      `Un administrateur plateforme (${actor.email}) a défini le statut de votre compte sur ${updated.status}.`,
      'OWNER_STATUS_UPDATED_BY_SUPERADMIN',
    );

    const { passwordHash: _p, mfaSecretEncrypted: _m, ...safe } = updated;
    return safe;
  }

  async unlockOwner(id: string, rawBody: unknown, actor: AuthenticatedUser) {
    const { reason } = validateWithZod(unlockSchema, rawBody ?? {});
    const target = await this.prisma.user.findUnique({ where: { id } });
    if (!target || target.role !== UserRole.OWNER) {
      throw new NotFoundException('Propriétaire introuvable');
    }

    // Re-Audit N12 : unlock ne reinitialise que le verrou de tentatives, jamais un statut SUSPENDED/BLOCKED
    const updated = await this.prisma.$transaction(async (tx) => {
      const u = await tx.user.update({
        where: { id },
        data: {
          failedLoginAttempts: 0,
          lockedUntil: null,
        },
      });
      await this.audit.log(
        {
          actorId: actor.id,
          actorRole: actor.role,
          action: 'OWNER_UNLOCKED_BY_SUPERADMIN',
          entityType: 'User',
          entityId: id,
          beforeJson: {
            status: target.status,
            failedLoginAttempts: target.failedLoginAttempts,
            lockedUntil: target.lockedUntil,
          },
          afterJson: {
            status: u.status,
            failedLoginAttempts: 0,
            lockedUntil: null,
          },
          reason: reason ?? 'Déverrouillage Super Admin',
        },
        tx,
      );
      return u;
    });

    await this.notifyOwnerSecurityAction(
      id,
      'Déverrouillage de votre compte',
      `Un administrateur plateforme (${actor.email}) a levé le verrouillage de connexion de votre compte.`,
      'OWNER_UNLOCKED_BY_SUPERADMIN',
    );

    const { passwordHash: _p, mfaSecretEncrypted: _m, ...safe } = updated;
    return safe;
  }

  async resetOwnerPassword(
    id: string,
    rawBody: unknown,
    actor: AuthenticatedUser,
  ) {
    const dto = validateWithZod(resetPasswordSchema, rawBody);
    const target = await this.prisma.user.findUnique({ where: { id } });
    if (!target || target.role !== UserRole.OWNER) {
      throw new NotFoundException('Propriétaire introuvable');
    }

    const passwordHash = await argon2.hash(dto.newPassword, {
      type: argon2.argon2id,
    });

    const updated = await this.prisma.$transaction(async (tx) => {
      const u = await tx.user.update({
        where: { id },
        data: {
          passwordHash,
          mustChangePassword: true,
          failedLoginAttempts: 0,
          lockedUntil: null,
        },
      });
      await tx.userSession.updateMany({
        where: { userId: id, revokedAt: null },
        data: { revokedAt: new Date() },
      });
      await this.audit.log(
        {
          actorId: actor.id,
          actorRole: actor.role,
          action: 'OWNER_PASSWORD_RESET_BY_SUPERADMIN',
          entityType: 'User',
          entityId: id,
          afterJson: {
            sessionsRevoked: true,
            unlocked: true,
            mustChangePassword: true,
          },
          reason: dto.reason ?? 'Réinitialisation mot de passe par Super Admin',
        },
        tx,
      );
      return u;
    });

    await this.notifyOwnerSecurityAction(
      id,
      'Mot de passe réinitialisé par un administrateur',
      `Un administrateur plateforme (${actor.email}) a réinitialisé votre mot de passe. Un changement obligatoire vous sera demandé à la prochaine connexion.`,
      'OWNER_PASSWORD_RESET_BY_SUPERADMIN',
    );

    const { passwordHash: _p, mfaSecretEncrypted: _m, ...safe } = updated;
    return safe;
  }

  async revokeOwnerSessions(id: string, actor: AuthenticatedUser) {
    const target = await this.prisma.user.findUnique({ where: { id } });
    if (!target || target.role !== UserRole.OWNER) {
      throw new NotFoundException('Propriétaire introuvable');
    }

    const res = await this.prisma.userSession.updateMany({
      where: { userId: id, revokedAt: null },
      data: { revokedAt: new Date() },
    });

    await this.audit.log({
      actorId: actor.id,
      actorRole: actor.role,
      action: 'OWNER_SESSIONS_REVOKED_BY_SUPERADMIN',
      entityType: 'User',
      entityId: id,
      afterJson: { revokedCount: res.count },
    });

    await this.notifyOwnerSecurityAction(
      id,
      'Sessions révoquées par un administrateur',
      `Un administrateur plateforme (${actor.email}) a révoqué ${res.count} session(s) active(s) de votre compte.`,
      'OWNER_SESSIONS_REVOKED_BY_SUPERADMIN',
    );

    return { revokedCount: res.count };
  }

  /**
   * Sessions actives uniquement pour les comptes OWNER et SUPER_ADMIN (jamais les operateurs).
   */
  async listAdminSessions(limit?: number) {
    const take = parseLimit(limit, 50, 150);
    const now = new Date();
    return this.prisma.userSession.findMany({
      where: {
        revokedAt: null,
        expiresAt: { gt: now },
        user: { role: { in: [UserRole.OWNER, UserRole.SUPER_ADMIN] } },
      },
      select: {
        id: true,
        userId: true,
        ipAddress: true,
        userAgent: true,
        createdAt: true,
        expiresAt: true,
        user: {
          select: {
            id: true,
            email: true,
            firstName: true,
            lastName: true,
            role: true,
          },
        },
      },
      orderBy: { createdAt: 'desc' },
      take,
    });
  }

  async revokeSingleSession(sessionId: string, actor: AuthenticatedUser) {
    const session = await this.prisma.userSession.findUnique({
      where: { id: sessionId },
      include: { user: { select: { role: true } } },
    });
    if (
      !session ||
      (session.user.role !== UserRole.OWNER &&
        session.user.role !== UserRole.SUPER_ADMIN)
    ) {
      throw new NotFoundException('Session introuvable');
    }
    if (session.id === actor.sessionId) {
      throw new BadRequestException(
        'Utilisez la déconnexion normale pour fermer votre propre session',
      );
    }

    await this.prisma.userSession.update({
      where: { id: sessionId },
      data: { revokedAt: new Date() },
    });

    await this.audit.log({
      actorId: actor.id,
      actorRole: actor.role,
      action: 'SESSION_REVOKED_BY_SUPERADMIN',
      entityType: 'UserSession',
      entityId: sessionId,
      afterJson: { targetUserId: session.userId },
    });

    return { revoked: true };
  }

  /**
   * Journal strictement limite aux actions du Super Admin (jamais l'activite des proprietaires/operateurs).
   */
  async listSuperAdminAuditLogs(filters?: { search?: string; limit?: number }) {
    const take = parseLimit(filters?.limit, 50, 150);
    const q = filters?.search?.trim();
    return this.prisma.auditLog.findMany({
      where: {
        actorRole: UserRole.SUPER_ADMIN,
        ...(q
          ? {
              OR: [
                { action: { contains: q, mode: 'insensitive' } },
                { reason: { contains: q, mode: 'insensitive' } },
              ],
            }
          : {}),
      },
      include: {
        actor: {
          select: { firstName: true, lastName: true, email: true, role: true },
        },
      },
      orderBy: { createdAt: 'desc' },
      take,
    });
  }

  async triggerMaintenanceExpiry(actor: AuthenticatedUser) {
    await this.expiry.runExpirySweep();
    await this.audit.log({
      actorId: actor.id,
      actorRole: actor.role,
      action: 'SUPERADMIN_MANUAL_EXPIRY_SWEEP',
      entityType: 'System',
      entityId: 'expiry-scheduler',
    });
    return { status: 'ok', ranAt: new Date().toISOString() };
  }
}
