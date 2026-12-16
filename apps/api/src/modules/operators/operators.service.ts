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
import { generateOperatorCode } from '../../common/utils/reference.util';
import { validateWithZod } from '../../common/utils/zod.util';
import { AuditService } from '../audit/audit.service';

const updateAssignmentsSchema = z.object({
  agencyId: z.string().uuid().optional(),
  paymentMethodIds: z.array(z.string().uuid()).min(1).optional(),
});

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

    const [country, agency] = await Promise.all([
      this.prisma.country.findUnique({ where: { id: dto.countryId } }),
      this.prisma.agency.findUnique({ where: { id: dto.agencyId } }),
    ]);
    if (!country || !country.isActive) {
      throw new BadRequestException('Le pays sélectionné est introuvable ou inactif');
    }
    if (!agency || !agency.isActive || agency.countryId !== dto.countryId) {
      throw new BadRequestException("L'agence sélectionnée est inactive ou ne correspond pas au pays");
    }

    const uniqueMethodIds = Array.from(new Set(dto.paymentMethodIds));
    const validMethods =
      uniqueMethodIds.length > 0
        ? await this.prisma.paymentMethod.findMany({
            where: {
              id: { in: uniqueMethodIds },
              countryId: dto.countryId,
              isActive: true,
            },
          })
        : [];
    if (validMethods.length !== uniqueMethodIds.length) {
      throw new BadRequestException(
        'Un ou plusieurs moyens de paiement sélectionnés sont invalides ou inactifs pour ce pays',
      );
    }

    const passwordHash = await argon2.hash(dto.password, { type: argon2.argon2id });
    const operatorCode = generateOperatorCode();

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

      for (const pm of validMethods) {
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
          mustChangePassword: true,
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
          afterJson: {
            sessionsRevoked: true,
            unlocked: true,
            mustChangePassword: true,
          },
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
   * Deverrouillage explicite d'un compte operateur apres tentatives echouees (Audit H4 + Re-Audit N12).
   * Ne reactive JAMAIS un compte suspendu ou bloque pour fraude.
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

  /**
   * Reinitialisation MFA d'un operateur ayant perdu son telephone (Re-Audit N12).
   */
  async resetOperatorMfa(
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
          mfaEnabled: false,
          mfaSecretEncrypted: null,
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
          action: 'OPERATOR_MFA_RESET',
          entityType: 'User',
          entityId: id,
          beforeJson: { mfaEnabled: target.mfaEnabled },
          afterJson: { mfaEnabled: false, sessionsRevoked: true },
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

  /**
   * Mise a jour de l'agence et/ou des moyens de paiement autorises d'un operateur (Audit M2).
   */
  async updateAssignments(
    id: string,
    rawBody: unknown,
    actor: AuthenticatedUser,
  ) {
    const dto = validateWithZod(updateAssignmentsSchema, rawBody);
    const op = await this.prisma.user.findUnique({ where: { id } });
    if (!op || op.role !== UserRole.OPERATOR || !op.countryId) {
      throw new NotFoundException('Opérateur introuvable');
    }

    let nextAgencyId = op.agencyId;
    if (dto.agencyId) {
      const agency = await this.prisma.agency.findUnique({
        where: { id: dto.agencyId },
      });
      if (!agency || !agency.isActive || agency.countryId !== op.countryId) {
        throw new BadRequestException(
          "L'agence doit être active et appartenir au pays de l'opérateur",
        );
      }
      nextAgencyId = agency.id;
    }

    const validMethods = dto.paymentMethodIds
      ? await this.prisma.paymentMethod.findMany({
          where: {
            id: { in: Array.from(new Set(dto.paymentMethodIds)) },
            countryId: op.countryId,
            isActive: true,
          },
        })
      : null;

    if (
      validMethods &&
      dto.paymentMethodIds &&
      validMethods.length !== new Set(dto.paymentMethodIds).size
    ) {
      throw new BadRequestException(
        'Un ou plusieurs moyens de paiement sont invalides ou inactifs pour ce pays',
      );
    }

    return this.prisma.$transaction(async (tx) => {
      // Re-Audit N13 : refuser changement d'agence ou retrait de moyen de paiement tant que des soldes restent non nuls
      if (dto.agencyId && dto.agencyId !== op.agencyId) {
        const nonZeroAgencyBalances = await tx.liquidityAccount.count({
          where: {
            operatorId: id,
            agencyId: op.agencyId ?? undefined,
            OR: [
              { calculatedBalanceMinor: { not: 0n } },
              { reservedBalanceMinor: { not: 0n } },
            ],
          },
        });
        if (nonZeroAgencyBalances > 0) {
          throw new ConflictException({
            code: 'OPERATOR_AGENCY_HAS_NONZERO_BALANCES',
            message:
              "Impossible de changer l'agence de cet opérateur tant que ses caisses actuelles ont un solde non nul ou réservé. Transférez ou remettez les soldes à zéro d'abord.",
          });
        }
        await tx.user.update({
          where: { id },
          data: { agencyId: nextAgencyId },
        });
      }

      if (validMethods && nextAgencyId) {
        const activeIds = validMethods.map((m) => m.id);
        const nonZeroRemovedMethods = await tx.liquidityAccount.count({
          where: {
            operatorId: id,
            paymentMethodId: { notIn: activeIds },
            OR: [
              { calculatedBalanceMinor: { not: 0n } },
              { reservedBalanceMinor: { not: 0n } },
            ],
          },
        });
        if (nonZeroRemovedMethods > 0) {
          throw new ConflictException({
            code: 'OPERATOR_METHOD_HAS_NONZERO_BALANCES',
            message:
              "Impossible de retirer un moyen de paiement tant que la caisse associée a un solde non nul ou réservé.",
          });
        }

        await tx.operatorPaymentMethod.updateMany({
          where: { userId: id, paymentMethodId: { notIn: activeIds } },
          data: { isActive: false },
        });

        for (const pm of validMethods) {
          await tx.operatorPaymentMethod.upsert({
            where: { userId_paymentMethodId: { userId: id, paymentMethodId: pm.id } },
            update: { isActive: true },
            create: { userId: id, paymentMethodId: pm.id, isActive: true },
          });

          await tx.liquidityAccount.upsert({
            where: {
              countryId_agencyId_operatorId_currencyCode_paymentMethodId: {
                countryId: op.countryId!,
                agencyId: nextAgencyId,
                operatorId: id,
                currencyCode: pm.currencyCode,
                paymentMethodId: pm.id,
              },
            },
            update: { isActive: true },
            create: {
              countryId: op.countryId!,
              agencyId: nextAgencyId,
              operatorId: id,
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
          action: 'OPERATOR_ASSIGNMENTS_UPDATED',
          entityType: 'User',
          entityId: id,
          afterJson: {
            agencyId: nextAgencyId,
            paymentMethodIds: dto.paymentMethodIds,
          },
        },
        tx,
      );

      return { id, agencyId: nextAgencyId, updated: true };
    });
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
