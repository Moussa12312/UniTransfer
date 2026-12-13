import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  AccountStatus,
  DisputeStatus,
  TransferStatus,
  UserRole,
} from '@prisma/client';
import * as argon2 from 'argon2';
import { z } from 'zod';
import { AuthenticatedUser } from '../../common/decorators/current-user.decorator';
import { PrismaService } from '../../common/prisma/prisma.service';
import { parseLimit } from '../../common/utils/pagination.util';
import { validateWithZod } from '../../common/utils/zod.util';
import { AuditService } from '../audit/audit.service';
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

const updateUserAccountSchema = z.object({
  firstName: z.string().trim().min(2, 'Prénom requis (2 car. min.)').max(80).optional(),
  lastName: z.string().trim().min(2, 'Nom requis (2 car. min.)').max(80).optional(),
  email: z.string().trim().email('Adresse e-mail invalide').max(150).optional(),
  phone: z.string().trim().min(6, 'Téléphone invalide').max(30).nullable().optional(),
  status: z.nativeEnum(AccountStatus).optional(),
  role: z.enum([UserRole.OWNER, UserRole.OPERATOR]).optional(),
  countryId: z.string().uuid().nullable().optional(),
  agencyId: z.string().uuid().nullable().optional(),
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

@Injectable()
export class SuperAdminService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly expiry: ExpiryService,
    private readonly whatsapp?: WhatsAppCloudService,
  ) {}

  async getPlatformOverview() {
    const startOfToday = new Date();
    startOfToday.setUTCHours(0, 0, 0, 0);
    const now = new Date();
    const last24h = new Date(Date.now() - 24 * 3600 * 1000);

    const dbStart = Date.now();
    await this.prisma.$queryRaw`SELECT 1`;
    const dbLatencyMs = Date.now() - dbStart;

    const [
      ownersTotal,
      ownersActive,
      operatorsTotal,
      operatorsActive,
      countriesTotal,
      agenciesTotal,
      corridorsActive,
      transfersTotal,
      transfersPaid,
      transfersToday,
      openDisputesCount,
      activeSessionsCount,
      securityEvents24h,
      recentSecurityEvents,
      recentAudits,
    ] = await Promise.all([
      this.prisma.user.count({ where: { role: UserRole.OWNER } }),
      this.prisma.user.count({
        where: { role: UserRole.OWNER, status: AccountStatus.ACTIVE },
      }),
      this.prisma.user.count({ where: { role: UserRole.OPERATOR } }),
      this.prisma.user.count({
        where: { role: UserRole.OPERATOR, status: AccountStatus.ACTIVE },
      }),
      this.prisma.country.count({ where: { isActive: true } }),
      this.prisma.agency.count({ where: { isActive: true } }),
      this.prisma.corridor.count({ where: { status: 'ACTIVE' } }),
      this.prisma.transfer.count(),
      this.prisma.transfer.count({ where: { status: TransferStatus.PAID } }),
      this.prisma.transfer.count({ where: { createdAt: { gte: startOfToday } } }),
      this.prisma.dispute.count({
        where: {
          status: { in: [DisputeStatus.OPEN, DisputeStatus.UNDER_INVESTIGATION] },
        },
      }),
      this.prisma.userSession.count({
        where: { revokedAt: null, expiresAt: { gt: now } },
      }),
      this.prisma.securityEvent.count({
        where: { createdAt: { gte: last24h } },
      }),
      this.prisma.securityEvent.findMany({
        orderBy: { createdAt: 'desc' },
        take: 25,
      }),
      this.prisma.auditLog.findMany({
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
        operatorsTotal,
        operatorsActive,
        countriesTotal,
        agenciesTotal,
        corridorsActive,
        transfersTotal,
        transfersPaid,
        transfersToday,
        openDisputesCount,
        activeSessionsCount,
        securityEvents24h,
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
      },
      recentSecurityEvents,
      recentAudits,
    };
  }

  /**
   * Liste de tous les comptes de la plateforme avec filtres role / statut / recherche.
   */
  async listUsers(filters?: {
    role?: UserRole;
    status?: AccountStatus;
    search?: string;
  }) {
    const now = new Date();
    const q = filters?.search?.trim();

    const users = await this.prisma.user.findMany({
      where: {
        ...(filters?.role ? { role: filters.role } : {}),
        ...(filters?.status ? { status: filters.status } : {}),
        ...(q
          ? {
              OR: [
                { email: { contains: q, mode: 'insensitive' } },
                { firstName: { contains: q, mode: 'insensitive' } },
                { lastName: { contains: q, mode: 'insensitive' } },
                { phone: { contains: q, mode: 'insensitive' } },
                { operatorCode: { contains: q, mode: 'insensitive' } },
              ],
            }
          : {}),
      },
      select: {
        id: true,
        operatorCode: true,
        email: true,
        firstName: true,
        lastName: true,
        phone: true,
        role: true,
        status: true,
        mfaEnabled: true,
        failedLoginAttempts: true,
        lockedUntil: true,
        liquidityBlocked: true,
        lastLoginAt: true,
        createdAt: true,
        countryId: true,
        agencyId: true,
        country: { select: { id: true, code: true, name: true } },
        agency: { select: { id: true, code: true, name: true, city: true } },
        sessions: {
          where: { revokedAt: null, expiresAt: { gt: now } },
          select: { id: true, createdAt: true, ipAddress: true },
        },
        _count: {
          select: { originTransfers: true, payouts: true },
        },
      },
      orderBy: [{ role: 'asc' }, { createdAt: 'desc' }],
    });

    return users.map((u) => ({
      ...u,
      activeSessionsCount: u.sessions.length,
    }));
  }

  async listOwners() {
    return this.listUsers({ role: UserRole.OWNER });
  }

  async listGeoOptions() {
    const [countries, agencies] = await Promise.all([
      this.prisma.country.findMany({
        select: { id: true, code: true, name: true, isActive: true },
        orderBy: { name: 'asc' },
      }),
      this.prisma.agency.findMany({
        select: { id: true, code: true, name: true, city: true, countryId: true, isActive: true },
        orderBy: { name: 'asc' },
      }),
    ]);
    return { countries, agencies };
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
   * Modification complete d'un compte (Proprietaire ou Operateur) par le Super Admin.
   * Permet d'editer nom, prenom, email, telephone, statut, role, pays/agence et reset MFA.
   */
  async updateUserAccount(
    id: string,
    rawBody: unknown,
    actor: AuthenticatedUser,
  ) {
    const dto = validateWithZod(updateUserAccountSchema, rawBody);
    const target = await this.prisma.user.findUnique({ where: { id } });
    if (!target) {
      throw new NotFoundException('Compte utilisateur introuvable');
    }

    // Protection contre auto-verrouillage / auto-retrogradation du Super Admin courant
    if (target.id === actor.id) {
      if (dto.status && dto.status !== AccountStatus.ACTIVE) {
        throw new BadRequestException(
          'Vous ne pouvez pas suspendre votre propre compte Super Admin',
        );
      }
      if (dto.role) {
        throw new BadRequestException(
          'Vous ne pouvez pas modifier votre propre rôle Super Admin',
        );
      }
    }

    const nextEmail = dto.email ? dto.email.trim().toLowerCase() : undefined;
    if (nextEmail && nextEmail !== target.email) {
      const collision = await this.prisma.user.findUnique({
        where: { email: nextEmail },
      });
      if (collision) {
        throw new ConflictException('Cette adresse e-mail est déjà attribuée à un autre compte');
      }
    }

    const nextRole = target.role === UserRole.SUPER_ADMIN ? UserRole.SUPER_ADMIN : (dto.role ?? target.role);
    let nextCountryId = dto.countryId !== undefined ? dto.countryId : target.countryId;
    let nextAgencyId = dto.agencyId !== undefined ? dto.agencyId : target.agencyId;

    if (nextRole === UserRole.OPERATOR && nextAgencyId) {
      const agency = await this.prisma.agency.findUnique({
        where: { id: nextAgencyId },
      });
      if (!agency) {
        throw new BadRequestException('Agence sélectionnée introuvable');
      }
      if (nextCountryId && agency.countryId !== nextCountryId) {
        throw new BadRequestException("L'agence ne correspond pas au pays sélectionné");
      }
      nextCountryId = agency.countryId;
    } else if (nextRole === UserRole.OWNER) {
      if (dto.role === UserRole.OWNER) {
        nextCountryId = null;
        nextAgencyId = null;
      }
    }

    const shouldRevokeSessions =
      (dto.status && dto.status !== AccountStatus.ACTIVE) ||
      (dto.role && dto.role !== target.role) ||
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
          ...(target.role !== UserRole.SUPER_ADMIN && dto.role !== undefined
            ? { role: dto.role }
            : {}),
          ...(target.role !== UserRole.SUPER_ADMIN
            ? { countryId: nextCountryId, agencyId: nextAgencyId }
            : {}),
          ...(dto.resetMfa
            ? { mfaEnabled: false, mfaSecretEncrypted: null }
            : {}),
        },
        include: {
          country: { select: { id: true, code: true, name: true } },
          agency: { select: { id: true, code: true, name: true, city: true } },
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
          action: 'USER_ACCOUNT_UPDATED_BY_SUPERADMIN',
          entityType: 'User',
          entityId: id,
          beforeJson: {
            firstName: target.firstName,
            lastName: target.lastName,
            email: target.email,
            phone: target.phone,
            role: target.role,
            status: target.status,
            countryId: target.countryId,
            agencyId: target.agencyId,
            mfaEnabled: target.mfaEnabled,
          },
          afterJson: {
            firstName: u.firstName,
            lastName: u.lastName,
            email: u.email,
            phone: u.phone,
            role: u.role,
            status: u.status,
            countryId: u.countryId,
            agencyId: u.agencyId,
            mfaEnabled: u.mfaEnabled,
            sessionsRevoked: shouldRevokeSessions,
          },
          reason: dto.reason ?? 'Modification du compte par le Super Admin',
        },
        tx,
      );

      return u;
    });

    const { passwordHash: _p, mfaSecretEncrypted: _m, ...safe } = updated;
    return safe;
  }

  async updateOwnerStatus(
    id: string,
    rawBody: unknown,
    actor: AuthenticatedUser,
    requireOwnerOnly = true,
  ) {
    const { status, reason } = validateWithZod(updateOwnerStatusSchema, rawBody);
    const target = await this.prisma.user.findUnique({ where: { id } });
    if (!target || (requireOwnerOnly && target.role !== UserRole.OWNER)) {
      throw new NotFoundException('Propriétaire introuvable');
    }
    if (target.id === actor.id && status !== AccountStatus.ACTIVE) {
      throw new BadRequestException(
        'Vous ne pouvez pas suspendre votre propre compte',
      );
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

    const { passwordHash: _p, mfaSecretEncrypted: _m, ...safe } = updated;
    return safe;
  }

  async unlockAccount(
    id: string,
    rawBody: unknown,
    actor: AuthenticatedUser,
    requireOwnerOnly = false,
  ) {
    const { reason } = validateWithZod(unlockSchema, rawBody ?? {});
    const target = await this.prisma.user.findUnique({ where: { id } });
    if (!target || (requireOwnerOnly && target.role !== UserRole.OWNER)) {
      throw new NotFoundException('Compte introuvable');
    }

    const updated = await this.prisma.$transaction(async (tx) => {
      const u = await tx.user.update({
        where: { id },
        data: {
          status: AccountStatus.ACTIVE,
          failedLoginAttempts: 0,
          lockedUntil: null,
        },
      });
      await this.audit.log(
        {
          actorId: actor.id,
          actorRole: actor.role,
          action: 'USER_UNLOCKED_BY_SUPERADMIN',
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

    const { passwordHash: _p, mfaSecretEncrypted: _m, ...safe } = updated;
    return safe;
  }

  async resetAccountPassword(
    id: string,
    rawBody: unknown,
    actor: AuthenticatedUser,
    requireOwnerOnly = false,
  ) {
    const dto = validateWithZod(resetPasswordSchema, rawBody);
    const target = await this.prisma.user.findUnique({ where: { id } });
    if (!target || (requireOwnerOnly && target.role !== UserRole.OWNER)) {
      throw new NotFoundException('Compte introuvable');
    }

    const passwordHash = await argon2.hash(dto.newPassword, {
      type: argon2.argon2id,
    });

    const updated = await this.prisma.$transaction(async (tx) => {
      const u = await tx.user.update({
        where: { id },
        data: {
          passwordHash,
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
          action: 'USER_PASSWORD_RESET_BY_SUPERADMIN',
          entityType: 'User',
          entityId: id,
          afterJson: { sessionsRevoked: true, unlocked: true },
          reason: dto.reason ?? 'Réinitialisation mot de passe par Super Admin',
        },
        tx,
      );
      return u;
    });

    const { passwordHash: _p, mfaSecretEncrypted: _m, ...safe } = updated;
    return safe;
  }

  async revokeAccountSessions(
    id: string,
    actor: AuthenticatedUser,
    requireOwnerOnly = false,
  ) {
    const target = await this.prisma.user.findUnique({ where: { id } });
    if (!target || (requireOwnerOnly && target.role !== UserRole.OWNER)) {
      throw new NotFoundException('Compte introuvable');
    }

    const res = await this.prisma.userSession.updateMany({
      where: { userId: id, revokedAt: null },
      data: { revokedAt: new Date() },
    });

    await this.audit.log({
      actorId: actor.id,
      actorRole: actor.role,
      action: 'USER_SESSIONS_REVOKED_BY_SUPERADMIN',
      entityType: 'User',
      entityId: id,
      afterJson: { revokedCount: res.count },
    });

    return { revokedCount: res.count };
  }

  async listActiveSessions(limit?: number) {
    const take = parseLimit(limit, 60, 200);
    const now = new Date();
    return this.prisma.userSession.findMany({
      where: { revokedAt: null, expiresAt: { gt: now } },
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
    });
    if (!session) {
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

  async listSecurityEvents(limit?: number) {
    const take = parseLimit(limit, 50, 200);
    return this.prisma.securityEvent.findMany({
      orderBy: { createdAt: 'desc' },
      take,
    });
  }

  async listAuditLogs(filters?: { search?: string; limit?: number }) {
    const take = parseLimit(filters?.limit, 60, 200);
    const q = filters?.search?.trim();
    return this.prisma.auditLog.findMany({
      where: q
        ? {
            OR: [
              { action: { contains: q, mode: 'insensitive' } },
              { entityType: { contains: q, mode: 'insensitive' } },
              { reason: { contains: q, mode: 'insensitive' } },
            ],
          }
        : undefined,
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
