import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { AccountStatus, TransferStatus, UserRole } from '@prisma/client';
import * as argon2 from 'argon2';
import { z } from 'zod';
import { AuthenticatedUser } from '../../common/decorators/current-user.decorator';
import { PrismaService } from '../../common/prisma/prisma.service';
import { parseLimit } from '../../common/utils/pagination.util';
import { validateWithZod } from '../../common/utils/zod.util';
import { AuditService } from '../audit/audit.service';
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

const updateOwnerStatusSchema = z.object({
  status: z.nativeEnum(AccountStatus),
  reason: z.string().trim().max(250).optional(),
});

const resetOwnerPasswordSchema = z.object({
  newPassword: z
    .string()
    .min(10, 'Le nouveau mot de passe doit contenir au moins 10 caractères')
    .max(128),
  reason: z.string().trim().max(250).optional(),
});

const unlockOwnerSchema = z.object({
  reason: z.string().trim().min(3, 'Un motif est requis').max(250).optional(),
});

@Injectable()
export class SuperAdminService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly expiry: ExpiryService,
  ) {}

  async getPlatformOverview() {
    const startOfToday = new Date();
    startOfToday.setUTCHours(0, 0, 0, 0);
    const now = new Date();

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
      activeSessionsCount,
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
      this.prisma.userSession.count({
        where: { revokedAt: null, expiresAt: { gt: now } },
      }),
      this.prisma.securityEvent.findMany({
        orderBy: { createdAt: 'desc' },
        take: 15,
      }),
      this.prisma.auditLog.findMany({
        include: {
          actor: { select: { firstName: true, lastName: true, email: true, role: true } },
        },
        orderBy: { createdAt: 'desc' },
        take: 20,
      }),
    ]);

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
        activeSessionsCount,
      },
      recentSecurityEvents,
      recentAudits,
    };
  }

  async listOwners() {
    const now = new Date();
    const owners = await this.prisma.user.findMany({
      where: { role: UserRole.OWNER },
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

    const { passwordHash: _p, mfaSecretEncrypted: _m, ...safe } = updated;
    return safe;
  }

  async unlockOwner(id: string, rawBody: unknown, actor: AuthenticatedUser) {
    const { reason } = validateWithZod(unlockOwnerSchema, rawBody ?? {});
    const target = await this.prisma.user.findUnique({ where: { id } });
    if (!target || target.role !== UserRole.OWNER) {
      throw new NotFoundException('Propriétaire introuvable');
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

    const { passwordHash: _p, mfaSecretEncrypted: _m, ...safe } = updated;
    return safe;
  }

  async resetOwnerPassword(
    id: string,
    rawBody: unknown,
    actor: AuthenticatedUser,
  ) {
    const dto = validateWithZod(resetOwnerPasswordSchema, rawBody);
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

    return { revokedCount: res.count };
  }

  async listSecurityEvents(limit?: number) {
    const take = parseLimit(limit, 50, 200);
    return this.prisma.securityEvent.findMany({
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
