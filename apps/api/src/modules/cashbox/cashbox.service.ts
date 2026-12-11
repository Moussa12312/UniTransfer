import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  CashMovementType,
  DeclarationStatus,
  DeclarationType,
  NotificationCategory,
  NotificationSeverity,
  UserRole,
} from '@prisma/client';
import { AuthenticatedUser } from '../../common/decorators/current-user.decorator';
import { PrismaService } from '../../common/prisma/prisma.service';
import { generateReference } from '../../common/utils/reference.util';
import { AuditService } from '../audit/audit.service';
import { NotificationsService } from '../notifications/notifications.service';

@Injectable()
export class CashboxService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly notifications: NotificationsService,
  ) {}

  async listAccounts(
    user: AuthenticatedUser,
    filters?: {
      countryId?: string;
      agencyId?: string;
      operatorId?: string;
      currencyCode?: string;
    },
  ) {
    const where =
      user.role === UserRole.OPERATOR
        ? { operatorId: user.id, isActive: true }
        : {
            ...(filters?.countryId ? { countryId: filters.countryId } : {}),
            ...(filters?.agencyId ? { agencyId: filters.agencyId } : {}),
            ...(filters?.operatorId ? { operatorId: filters.operatorId } : {}),
            ...(filters?.currencyCode ? { currencyCode: filters.currencyCode } : {}),
          };

    const accounts = await this.prisma.liquidityAccount.findMany({
      where,
      include: {
        country: true,
        agency: true,
        operator: {
          select: { id: true, operatorCode: true, firstName: true, lastName: true },
        },
        currency: true,
        paymentMethod: true,
      },
      orderBy: [{ currencyCode: 'asc' }, { paymentMethod: { name: 'asc' } }],
    });

    return accounts.map((acc) => {
      const availableBalanceMinor =
        acc.calculatedBalanceMinor - acc.reservedBalanceMinor;
      return {
        ...acc,
        availableBalanceMinor,
        isLowBalance:
          acc.lowBalanceAlertMinor > 0n &&
          availableBalanceMinor <= acc.lowBalanceAlertMinor,
      };
    });
  }

  async listMovements(
    user: AuthenticatedUser,
    filters?: {
      liquidityAccountId?: string;
      type?: CashMovementType;
      limit?: number;
    },
  ) {
    const take = Math.min(Math.max(filters?.limit ?? 50, 1), 200);
    return this.prisma.cashMovement.findMany({
      where: {
        ...(filters?.liquidityAccountId
          ? { liquidityAccountId: filters.liquidityAccountId }
          : {}),
        ...(filters?.type ? { type: filters.type } : {}),
        ...(user.role === UserRole.OPERATOR
          ? { liquidityAccount: { operatorId: user.id } }
          : {}),
      },
      include: {
        liquidityAccount: {
          include: {
            paymentMethod: true,
            currency: true,
            operator: { select: { id: true, firstName: true, lastName: true } },
          },
        },
      },
      orderBy: { createdAt: 'desc' },
      take,
    });
  }

  /**
   * Declaration d'ouverture de caisse (Section 9.4).
   * N'augmente JAMAIS artificiellement le solde calcule sans depot ou rapprochement valide.
   */
  async declareOpening(
    dto: {
      liquidityAccountId: string;
      declaredMinor: string;
      source: string;
      note?: string;
    },
    actor: AuthenticatedUser,
  ) {
    const declaredMinor = BigInt(dto.declaredMinor);
    if (declaredMinor < 0n) {
      throw new BadRequestException('Le montant déclaré ne peut être négatif');
    }

    const account = await this.prisma.liquidityAccount.findUnique({
      where: { id: dto.liquidityAccountId },
      include: { paymentMethod: true },
    });
    if (!account) throw new NotFoundException('Compte de liquidité introuvable');
    if (actor.role === UserRole.OPERATOR && account.operatorId !== actor.id) {
      throw new ForbiddenException('Accès refusé à ce compte de caisse');
    }

    const discrepancyMinor = declaredMinor - account.calculatedBalanceMinor;
    const status =
      discrepancyMinor === 0n
        ? DeclarationStatus.VERIFIED
        : DeclarationStatus.DISCREPANCY_FLAGGED;

    const declaration = await this.prisma.balanceDeclaration.create({
      data: {
        liquidityAccountId: account.id,
        operatorId: actor.id,
        type: DeclarationType.OPENING,
        calculatedMinor: account.calculatedBalanceMinor,
        declaredMinor,
        discrepancyMinor,
        source: dto.source.trim(),
        note: dto.note?.trim(),
        status,
      },
    });

    if (discrepancyMinor !== 0n) {
      await this.notifications.notifyAllOwners({
        category: NotificationCategory.ALERT_ANOMALY,
        severity: NotificationSeverity.WARNING,
        title: "Écart à l'ouverture de caisse",
        message: `${actor.firstName} ${actor.lastName} a déclaré un écart sur ${account.paymentMethod.name} (${account.currencyCode}).`,
        targetUrl: '/owner/operators',
      });
    }

    await this.audit.log({
      actorId: actor.id,
      actorRole: actor.role,
      action: 'CASHBOX_OPENING_DECLARED',
      entityType: 'BalanceDeclaration',
      entityId: declaration.id,
      afterJson: declaration,
    });

    return declaration;
  }

  /**
   * Enregistrement d'un depot / approvisionnement recu (Section 9.5).
   */
  async recordDeposit(
    dto: {
      liquidityAccountId: string;
      amountMinor: string;
      source: string;
      referenceExternal?: string;
      note?: string;
    },
    actor: AuthenticatedUser,
  ) {
    const amountMinor = BigInt(dto.amountMinor);
    if (amountMinor <= 0n) {
      throw new BadRequestException('Le montant du dépôt doit être strictement positif');
    }

    return this.prisma.$transaction(async (tx) => {
      const rows = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT id FROM "LiquidityAccount" WHERE id = ${dto.liquidityAccountId} FOR UPDATE
      `;
      if (rows.length === 0) {
        throw new NotFoundException('Compte de liquidité introuvable');
      }

      const account = await tx.liquidityAccount.findUniqueOrThrow({
        where: { id: dto.liquidityAccountId },
        include: { paymentMethod: true, currency: true },
      });

      if (actor.role === UserRole.OPERATOR && account.operatorId !== actor.id) {
        throw new ForbiddenException('Accès refusé à ce compte de caisse');
      }

      const newBalance = account.calculatedBalanceMinor + amountMinor;

      await tx.liquidityAccount.update({
        where: { id: account.id },
        data: { calculatedBalanceMinor: newBalance },
      });

      const movement = await tx.cashMovement.create({
        data: {
          reference: generateReference('DEP'),
          liquidityAccountId: account.id,
          type: CashMovementType.DEPOSIT_SUPPLY,
          amountDeltaMinor: amountMinor,
          balanceAfterMinor: newBalance,
          sourceOrDest: dto.source.trim(),
          reason: [dto.referenceExternal, dto.note].filter(Boolean).join(' — ') || null,
          actorId: actor.id,
        },
        include: {
          liquidityAccount: { include: { paymentMethod: true, currency: true } },
        },
      });

      await this.notifications.notifyAllOwners(
        {
          category: NotificationCategory.CASHBOX_DEPOSIT,
          severity: NotificationSeverity.INFO,
          title: 'Nouveau dépôt / approvisionnement',
          message: `${actor.firstName} ${actor.lastName} a enregistré un dépôt de ${amountMinor.toString()} ${account.currency.symbol} sur ${account.paymentMethod.name} (${dto.source}).`,
          targetUrl: '/owner/activities',
        },
        tx,
      );

      await this.audit.log(
        {
          actorId: actor.id,
          actorRole: actor.role,
          action: 'CASHBOX_DEPOSIT_RECORDED',
          entityType: 'CashMovement',
          entityId: movement.id,
          afterJson: movement,
        },
        tx,
      );

      return movement;
    });
  }

  /**
   * Sortie de caisse categorisee (Section 9.6).
   */
  async recordOutflow(
    dto: {
      liquidityAccountId: string;
      type: 'OWNER_REMITTANCE' | 'PARTNER_RETURN' | 'AUTHORIZED_EXPENSE';
      amountMinor: string;
      destination: string;
      reason: string;
    },
    actor: AuthenticatedUser,
  ) {
    const amountMinor = BigInt(dto.amountMinor);
    if (amountMinor <= 0n) {
      throw new BadRequestException('Le montant de sortie doit être strictement positif');
    }
    if (!dto.reason || dto.reason.trim().length < 3) {
      throw new BadRequestException('Un motif explicite est obligatoire');
    }

    return this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`
        SELECT id FROM "LiquidityAccount" WHERE id = ${dto.liquidityAccountId} FOR UPDATE
      `;

      const account = await tx.liquidityAccount.findUnique({
        where: { id: dto.liquidityAccountId },
        include: { paymentMethod: true, currency: true },
      });
      if (!account) throw new NotFoundException('Compte de liquidité introuvable');
      if (actor.role === UserRole.OPERATOR && account.operatorId !== actor.id) {
        throw new ForbiddenException('Accès refusé à ce compte de caisse');
      }

      const available = account.calculatedBalanceMinor - account.reservedBalanceMinor;
      if (available < amountMinor) {
        throw new ConflictException({
          code: 'INSUFFICIENT_LIQUIDITY',
          message: `Solde disponible insuffisant sur ${account.paymentMethod.name}`,
          availableMinor: available.toString(),
        });
      }

      const newBalance = account.calculatedBalanceMinor - amountMinor;
      await tx.liquidityAccount.update({
        where: { id: account.id },
        data: { calculatedBalanceMinor: newBalance },
      });

      const movement = await tx.cashMovement.create({
        data: {
          reference: generateReference('OUT'),
          liquidityAccountId: account.id,
          type: dto.type as CashMovementType,
          amountDeltaMinor: -amountMinor,
          balanceAfterMinor: newBalance,
          sourceOrDest: dto.destination.trim(),
          reason: dto.reason.trim(),
          actorId: actor.id,
        },
      });

      await this.audit.log(
        {
          actorId: actor.id,
          actorRole: actor.role,
          action: 'CASHBOX_OUTFLOW_RECORDED',
          entityType: 'CashMovement',
          entityId: movement.id,
          afterJson: movement,
          reason: dto.reason,
        },
        tx,
      );

      return movement;
    });
  }

  /**
   * Rapprochement et declaration d'ecart (Section 9.7).
   */
  async declareReconciliation(
    dto: {
      liquidityAccountId: string;
      declaredMinor: string;
      note: string;
    },
    actor: AuthenticatedUser,
  ) {
    const declaredMinor = BigInt(dto.declaredMinor);
    const account = await this.prisma.liquidityAccount.findUnique({
      where: { id: dto.liquidityAccountId },
      include: { paymentMethod: true, currency: true },
    });
    if (!account) throw new NotFoundException('Compte de liquidité introuvable');
    if (actor.role === UserRole.OPERATOR && account.operatorId !== actor.id) {
      throw new ForbiddenException('Accès refusé à ce compte de caisse');
    }

    const discrepancyMinor = declaredMinor - account.calculatedBalanceMinor;
    const status =
      discrepancyMinor === 0n
        ? DeclarationStatus.VERIFIED
        : DeclarationStatus.DISCREPANCY_FLAGGED;

    const declaration = await this.prisma.balanceDeclaration.create({
      data: {
        liquidityAccountId: account.id,
        operatorId: actor.id,
        type: DeclarationType.RECONCILIATION,
        calculatedMinor: account.calculatedBalanceMinor,
        declaredMinor,
        discrepancyMinor,
        note: dto.note.trim(),
        status,
      },
    });

    if (discrepancyMinor !== 0n) {
      await this.notifications.notifyAllOwners({
        category: NotificationCategory.ALERT_ANOMALY,
        severity: NotificationSeverity.CRITICAL,
        title: 'Écart de caisse signalé',
        message: `Écart de ${discrepancyMinor.toString()} ${account.currency.symbol} déclaré par ${actor.firstName} ${actor.lastName} sur ${account.paymentMethod.name}.`,
        targetUrl: '/owner/notifications',
      });
    }

    await this.audit.log({
      actorId: actor.id,
      actorRole: actor.role,
      action: 'CASHBOX_RECONCILIATION_DECLARED',
      entityType: 'BalanceDeclaration',
      entityId: declaration.id,
      afterJson: declaration,
      reason: dto.note,
    });

    return declaration;
  }
}
