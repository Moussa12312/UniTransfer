import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { AccountStatus, UserRole } from '@prisma/client';
import * as argon2 from 'argon2';
import { z } from 'zod';
import { AuthenticatedUser } from '../../common/decorators/current-user.decorator';
import { PrismaService } from '../../common/prisma/prisma.service';
import { parseLimit } from '../../common/utils/pagination.util';
import { generateReference } from '../../common/utils/reference.util';
import { validateWithZod } from '../../common/utils/zod.util';
import { AuditService } from '../audit/audit.service';

const resetOperatorPasswordSchema = z.object({
  newPassword: z
    .string()
    .min(10, 'Le nouveau mot de passe doit contenir au moins 10 caractères')
    .max(128),
  reason: z.string().trim().max(250).optional(),
});

const unlockOperatorSchema = z.object({
  reason: z.string().trim().min(3, 'Un motif est requis (3 caractères min.)').max(250),
});

const updateStatusSchema = z.object({
  status: z.nativeEnum(AccountStatus),
  reason: z.string().trim().max(250).optional(),
});

@Injectable()
export class OperatorsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async listOperators(filters?: {
    countryId?: string;
    agencyId?: string;
    status?: AccountStatus;
  }) {
    const users = await this.prisma.user.findMany({
      where: {
        role: UserRole.OPERATOR,
        ...(filters?.countryId ? { countryId: filters.countryId } : {}),
        ...(filters?.agencyId ? { agencyId: filters.agencyId } : {}),
        ...(filters?.status ? { status: filters.status } : {}),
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
        failedLoginAttempts: true,
        lockedUntil: true,
        mfaEnabled: true,
        liquidityBlocked: true,
        liquidityBlockReason: true,
        lastLoginAt: true,
        createdAt: true,
        country: true,
        agency: true,
        operatorPaymentMethods: {
          where: { isActive: true },
          include: { paymentMethod: true },
        },
        liquidityAccounts: {
          include: { paymentMethod: true, currency: true },
        },
        _count: {
          select: { originTransfers: true, payouts: true, validatedTickets: true },
        },
      },
      orderBy: { createdAt: 'desc' },
    });

    return users.map((u) => ({
      ...u,
      liquidityAccounts: u.liquidityAccounts.map((acc) => ({
        ...acc,
        availableBalanceMinor: acc.calculatedBalanceMinor - acc.reservedBalanceMinor,
      })),
    }));
  }

  /**
   * Liste minimale des collegues du meme pays pour initier une demande de liquidites (Section 4.2 & 10.1).
   * N'expose jamais les donnees privees ni les soldes des autres operateurs.
   */
  async listSameCountryPeers(actor: AuthenticatedUser) {
    if (!actor.countryId) return [];
    return this.prisma.user.findMany({
      where: {
        role: UserRole.OPERATOR,
        status: AccountStatus.ACTIVE,
        liquidityBlocked: false,
        countryId: actor.countryId,
        id: { not: actor.id },
      },
      select: {
        id: true,
        operatorCode: true,
        firstName: true,
        lastName: true,
        agency: { select: { id: true, name: true, city: true } },
        operatorPaymentMethods: {
          where: { isActive: true },
          select: { paymentMethodId: true },
        },
      },
      orderBy: { firstName: 'asc' },
    });
  }

  async createOperator(
    dto: {
      email: string;
      password: string;
      firstName: string;
      lastName: string;
      phone: string;
      countryId: string;
      agencyId: string;
      paymentMethodIds: string[];
    },
    actor: AuthenticatedUser,
  ) {
    const email = dto.email.trim().toLowerCase();
    const exists = await this.prisma.user.findUnique({ where: { email } });
    if (exists) throw new ConflictException('Cette adresse e-mail est déjà utilisée');

    const agency = await this.prisma.agency.findUnique({
      where: { id: dto.agencyId },
    });
    if (!agency || agency.countryId !== dto.countryId) {
      throw new BadRequestException("L'agence ne correspond pas au pays sélectionné");
    }

    const passwordHash = await argon2.hash(dto.password, { type: argon2.argon2id });
    const operatorCode = generateReference('OP').slice(0, 14);

    return this.prisma.$transaction(async (tx) => {
      const created = await tx.user.create({
        data: {
          operatorCode,
          email,
          passwordHash,
          firstName: dto.firstName,
          lastName: dto.lastName,
          phone: dto.phone,
          role: UserRole.OPERATOR,
          countryId: dto.countryId,
          agencyId: dto.agencyId,
        },
      });

      if (dto.paymentMethodIds.length > 0) {
        const methods = await tx.paymentMethod.findMany({
          where: {
            id: { in: dto.paymentMethodIds },
            countryId: dto.countryId,
            isActive: true,
          },
        });

        for (const pm of methods) {
          await tx.operatorPaymentMethod.create({
            data: { userId: created.id, paymentMethodId: pm.id },
          });
          await tx.liquidityAccount.create({
            data: {
              countryId: dto.countryId,
              agencyId: dto.agencyId,
              operatorId: created.id,
              currencyCode: pm.currencyCode,
              paymentMethodId: pm.id,
            },
          });
        }
      }

      await this.audit.log(
        {
          actorId: actor.id,
          actorRole: actor.role,
          action: 'OPERATOR_CREATED',
          entityType: 'User',
          entityId: created.id,
          afterJson: {
            email: created.email,
            operatorCode: created.operatorCode,
            countryId: created.countryId,
            agencyId: created.agencyId,
            paymentMethodIds: dto.paymentMethodIds,
          },
        },
        tx,
      );

      const { passwordHash: _p, mfaSecretEncrypted: _m, ...safe } = created;
      return safe;
    });
  }

  async updateStatus(
    id: string,
    body: unknown,
    actor: AuthenticatedUser,
  ) {
    const { status, reason } = validateWithZod(updateStatusSchema, body);
    const before = await this.prisma.user.findUnique({ where: { id } });
    if (!before || before.role !== UserRole.OPERATOR) {
      throw new NotFoundException('Opérateur introuvable');
    }

    const updated = await this.prisma.$transaction(async (tx) => {
      const u = await tx.user.update({ where: { id }, data: { status } });
      if (status !== AccountStatus.ACTIVE) {
        // Revoque immediatement les sessions actives en cas de suspension/blocage
        await tx.userSession.updateMany({
          where: { userId: id, revokedAt: null },
          data: { revokedAt: new Date() },
        });
      }
      await this.audit.log(
        {
          actorId: actor.id,
          actorRole: actor.role,
          action: 'OPERATOR_STATUS_UPDATED',
          entityType: 'User',
          entityId: id,
          beforeJson: { status: before.status },
          afterJson: { status: u.status },
          reason,
        },
        tx,
      );
      return u;
    });

    const { passwordHash: _p, mfaSecretEncrypted: _m, ...safe } = updated;
    return safe;
  }

  /**
   * Reinitialisation du mot de passe d'un operateur par le proprietaire (Audit H4).
   * Revoque toutes les sessions actives et debloque le compte si verrouille.
   */
  async resetOperatorPassword(
    id: string,
    body: unknown,
    actor: AuthenticatedUser,
  ) {
    const dto = validateWithZod(resetOperatorPasswordSchema, body);
    const target = await this.prisma.user.findUnique({ where: { id } });
    if (!target || target.role !== UserRole.OPERATOR) {
      throw new NotFoundException('Opérateur introuvable');
    }

    const passwordHash = await argon2.hash(dto.newPassword, { type: argon2.argon2id });
    const now = new Date();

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
        data: { revokedAt: now },
      });

      await this.audit.log(
        {
          actorId: actor.id,
          actorRole: actor.role,
          action: 'OPERATOR_PASSWORD_RESET',
          entityType: 'User',
          entityId: id,
          afterJson: { sessionsRevoked: true, unlocked: true },
          reason: dto.reason ?? 'Réinitialisation mot de passe par le propriétaire',
        },
        tx,
      );

      return u;
    });

    const { passwordHash: _p, mfaSecretEncrypted: _m, ...safe } = updated;
    return safe;
  }

  /**
   * Deverrouillage explicite d'un compte operateur apres tentatives echouees (Audit H4).
   */
  async unlockOperator(
    id: string,
    body: unknown,
    actor: AuthenticatedUser,
  ) {
    const dto = validateWithZod(unlockOperatorSchema, body);
    const target = await this.prisma.user.findUnique({ where: { id } });
    if (!target || target.role !== UserRole.OPERATOR) {
      throw new NotFoundException('Opérateur introuvable');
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
          action: 'OPERATOR_UNLOCKED',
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
          reason: dto.reason,
        },
        tx,
      );

      return u;
    });

    const { passwordHash: _p, mfaSecretEncrypted: _m, ...safe } = updated;
    return safe;
  }

  async toggleLiquidityBlock(
    id: string,
    blocked: boolean,
    reason: string,
    actor: AuthenticatedUser,
  ) {
    if (!reason || reason.trim().length < 3) {
      throw new BadRequestException('Un motif est obligatoire pour bloquer/débloquer');
    }
    const before = await this.prisma.user.findUnique({ where: { id } });
    if (!before || before.role !== UserRole.OPERATOR) {
      throw new NotFoundException('Opérateur introuvable');
    }

    const updated = await this.prisma.user.update({
      where: { id },
      data: {
        liquidityBlocked: blocked,
        liquidityBlockReason: blocked ? reason.trim() : null,
        liquidityBlockedAt: blocked ? new Date() : null,
        liquidityBlockedById: blocked ? actor.id : null,
      },
    });

    await this.audit.log({
      actorId: actor.id,
      actorRole: actor.role,
      action: blocked ? 'OPERATOR_LIQUIDITY_BLOCKED' : 'OPERATOR_LIQUIDITY_UNBLOCKED',
      entityType: 'User',
      entityId: id,
      beforeJson: { liquidityBlocked: before.liquidityBlocked },
      afterJson: { liquidityBlocked: updated.liquidityBlocked },
      reason,
    });

    const { passwordHash: _p, mfaSecretEncrypted: _m, ...safe } = updated;
    return safe;
  }

  async listActivities(filters?: {
    operatorId?: string;
    countryId?: string;
    agencyId?: string;
    limit?: number;
  }) {
    const take = parseLimit(filters?.limit, 50, 200);
    return this.prisma.auditLog.findMany({
      where: {
        actorRole: UserRole.OPERATOR,
        ...(filters?.operatorId ? { actorId: filters.operatorId } : {}),
        ...(filters?.countryId || filters?.agencyId
          ? {
              actor: {
                ...(filters.countryId ? { countryId: filters.countryId } : {}),
                ...(filters.agencyId ? { agencyId: filters.agencyId } : {}),
              },
            }
          : {}),
      },
      include: {
        actor: {
          select: {
            id: true,
            operatorCode: true,
            firstName: true,
            lastName: true,
            country: { select: { code: true, name: true } },
            agency: { select: { code: true, name: true } },
          },
        },
      },
      orderBy: { createdAt: 'desc' },
      take,
    });
  }
}
