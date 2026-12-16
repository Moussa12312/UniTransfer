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
  DepositRequestStatus,
  NotificationCategory,
  NotificationSeverity,
  UserRole,
} from '@prisma/client';
import { formatMoneyDisplay } from '@unitransfer/shared';
import { z } from 'zod';
import { AuthenticatedUser } from '../../common/decorators/current-user.decorator';
import { PrismaService } from '../../common/prisma/prisma.service';
import { generateReference } from '../../common/utils/reference.util';
import { validateWithZod } from '../../common/utils/zod.util';
import { AuditService } from '../audit/audit.service';
import { NotificationsService } from '../notifications/notifications.service';

const positiveMinorStr = z
  .string()
  .regex(/^[1-9]\d{0,17}$/, 'Montant entier strictement positif requis');

const nonNegativeMinorStr = z
  .string()
  .regex(/^\d{1,18}$/, 'Montant entier positif ou nul requis');

const openingSchema = z.object({
  liquidityAccountId: z.string().uuid(),
  declaredMinor: nonNegativeMinorStr,
  source: z.string().trim().min(2).max(120),
  note: z.string().trim().max(300).optional(),
});

const depositSchema = z.object({
  liquidityAccountId: z.string().uuid(),
  amountMinor: positiveMinorStr,
  source: z.string().trim().min(2).max(120),
  referenceExternal: z.string().trim().max(120).optional(),
  note: z.string().trim().max(300).optional(),
});

const outflowSchema = z.object({
  liquidityAccountId: z.string().uuid(),
  type: z.enum(['OWNER_REMITTANCE', 'PARTNER_RETURN', 'AUTHORIZED_EXPENSE']),
  amountMinor: positiveMinorStr,
  destination: z.string().trim().min(2).max(120),
  reason: z.string().trim().min(3, 'Un motif explicite est obligatoire').max(300),
});

const reconciliationSchema = z.object({
  liquidityAccountId: z.string().uuid(),
  declaredMinor: nonNegativeMinorStr,
  note: z.string().trim().min(3, 'Observation obligatoire').max(400),
});

const decideDepositSchema = z.object({
  decisionNote: z.string().trim().min(3, 'Note de décision requise').max(300).optional(),
});

const reviewDeclarationSchema = z.object({
  decision: z.enum(['VERIFY_ONLY', 'APPLY_ADJUSTMENT']),
  note: z.string().trim().min(5, 'Justification obligatoire (5 car. min)').max(400),
});

@Injectable()
export class CashboxService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly notifications: NotificationsService,
  ) {}

  private assertBusinessRole(user: AuthenticatedUser) {
    if (user.role !== UserRole.OWNER && user.role !== UserRole.OPERATOR) {
      throw new ForbiddenException(
        'Accès réservé aux rôles métier (Propriétaire / Opérateur)',
      );
    }
  }

  async listAccounts(
    user: AuthenticatedUser,
    filters?: {
      countryId?: string;
      agencyId?: string;
      operatorId?: string;
      currencyCode?: string;
    },
  ) {
    this.assertBusinessRole(user);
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
    this.assertBusinessRole(user);
    const parsedLimit = Number.isFinite(filters?.limit) ? filters!.limit! : 50;
    const take = Math.min(Math.max(parsedLimit, 1), 200);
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

  async listDepositRequests(
    user: AuthenticatedUser,
    status?: DepositRequestStatus,
  ) {
    this.assertBusinessRole(user);
    return this.prisma.cashDepositRequest.findMany({
      where: {
        ...(user.role === UserRole.OPERATOR ? { requestedById: user.id } : {}),
        ...(status ? { status } : {}),
      },
      include: {
        liquidityAccount: {
          include: {
            paymentMethod: true,
            currency: true,
            operator: {
              select: { id: true, firstName: true, lastName: true, operatorCode: true },
            },
          },
        },
      },
      orderBy: { createdAt: 'desc' },
      take: 100,
    });
  }

  async listDeclarations(
    user: AuthenticatedUser,
    status?: DeclarationStatus,
  ) {
    this.assertBusinessRole(user);
    return this.prisma.balanceDeclaration.findMany({
      where: {
        ...(user.role === UserRole.OPERATOR ? { operatorId: user.id } : {}),
        ...(status ? { status } : {}),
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
      take: 100,
    });
  }

  /**
   * Declaration d'ouverture de caisse (Section 9.4).
   * N'augmente JAMAIS artificiellement le solde calcule sans depot ou rapprochement valide.
   */
  async declareOpening(rawDto: unknown, actor: AuthenticatedUser) {
    this.assertBusinessRole(actor);
    const dto = validateWithZod(openingSchema, rawDto);
    const declaredMinor = BigInt(dto.declaredMinor);

    const account = await this.prisma.liquidityAccount.findUnique({
      where: { id: dto.liquidityAccountId },
      include: { paymentMethod: true, currency: true },
    });
    if (!account || !account.isActive) {
      throw new NotFoundException('Compte de liquidité introuvable ou inactif');
    }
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
        source: dto.source,
        note: dto.note,
        status,
      },
    });

    if (discrepancyMinor !== 0n) {
      const diffFmt = formatMoneyDisplay(
        discrepancyMinor,
        account.currency.decimals,
        account.currency.symbol,
      );
      await this.notifications.notifyAllOwners({
        category: NotificationCategory.ALERT_ANOMALY,
        severity: NotificationSeverity.WARNING,
        title: "Écart à l'ouverture de caisse",
        message: `${actor.firstName} ${actor.lastName} a déclaré un écart de ${diffFmt} sur ${account.paymentMethod.name}.`,
        targetUrl: '/owner/notifications',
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
   * Enregistrement d'un depot / approvisionnement (C4 — seuil configurable).
   * - Au-dessus ou egal au seuil (depositApprovalThresholdMinor) pour un operateur :
   *   cree une CashDepositRequest PENDING qui N'augmente PAS le solde tant que le Proprietaire ne l'approuve pas.
   * - En dessous du seuil (ou par le Proprietaire) : credit atomique immediat + audit + notification.
   */
  async recordDeposit(rawDto: unknown, actor: AuthenticatedUser) {
    this.assertBusinessRole(actor);
    const dto = validateWithZod(depositSchema, rawDto);
    const amountMinor = BigInt(dto.amountMinor);

    return this.prisma.$transaction(
      async (tx) => {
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

        if (!account.isActive || !account.paymentMethod.isActive) {
          throw new ConflictException(
            'Ce compte de caisse ou moyen de paiement est désactivé',
          );
        }

        if (actor.role === UserRole.OPERATOR && account.operatorId !== actor.id) {
          throw new ForbiddenException('Accès refusé à ce compte de caisse');
        }

        const amountFmt = formatMoneyDisplay(
          amountMinor,
          account.currency.decimals,
          account.currency.symbol,
        );

        // Re-Audit N10 : separer preuve obligatoire et approbation proprietaire,
        // et cumuler les depots journaliers de l'operateur pour bloquer le fractionnement
        if (
          actor.role === UserRole.OPERATOR &&
          account.paymentMethod.alwaysRequireProof &&
          !dto.referenceExternal?.trim()
        ) {
          throw new BadRequestException(
            'Une référence de preuve externe est obligatoire pour ce moyen de paiement',
          );
        }

        const threshold = account.paymentMethod.depositApprovalThresholdMinor;
        let exceedsThreshold = false;
        if (actor.role === UserRole.OPERATOR && threshold > 0n) {
          if (amountMinor >= threshold) {
            exceedsThreshold = true;
          } else if (typeof tx.cashDepositRequest?.aggregate === 'function') {
            const startOfDay = new Date();
            startOfDay.setUTCHours(0, 0, 0, 0);
            const agg = await tx.cashDepositRequest.aggregate({
              where: {
                requestedById: actor.id,
                liquidityAccountId: account.id,
                status: {
                  in: [DepositRequestStatus.APPROVED, DepositRequestStatus.PENDING],
                },
                createdAt: { gte: startOfDay },
              },
              _sum: { amountMinor: true },
            });
            const todayTotal = agg?._sum?.amountMinor ?? 0n;
            if (todayTotal + amountMinor >= threshold) {
              exceedsThreshold = true;
            }
          }
        }
        const requiresOwnerApproval =
          actor.role === UserRole.OPERATOR && exceedsThreshold;

        if (requiresOwnerApproval) {
          const req = await tx.cashDepositRequest.create({
            data: {
              reference: generateReference('DEPREQ'),
              liquidityAccountId: account.id,
              requestedById: actor.id,
              amountMinor,
              source: dto.source,
              referenceExternal: dto.referenceExternal || null,
              note: dto.note || null,
              status: DepositRequestStatus.PENDING,
            },
            include: {
              liquidityAccount: { include: { paymentMethod: true, currency: true } },
            },
          });

          await this.notifications.notifyAllOwners(
            {
              category: NotificationCategory.CASHBOX_DEPOSIT,
              severity: NotificationSeverity.WARNING,
              title: `Dépôt à approuver (${req.reference})`,
              message: `${actor.firstName} ${actor.lastName} demande la validation d’un dépôt de ${amountFmt} sur ${account.paymentMethod.name} (${dto.source}).`,
              targetUrl: '/owner/notifications',
            },
            tx,
          );

          await this.audit.log(
            {
              actorId: actor.id,
              actorRole: actor.role,
              action: 'CASHBOX_DEPOSIT_REQUESTED_PENDING',
              entityType: 'CashDepositRequest',
              entityId: req.id,
              afterJson: req,
            },
            tx,
          );

          return {
            status: DepositRequestStatus.PENDING,
            requiresApproval: true,
            depositRequest: req,
            message: `Montant supérieur ou égal au seuil de contrôle : dépôt enregistré en attente d'approbation du propriétaire.`,
          };
        }

        // Sous le seuil (ou execute par le Proprietaire) : credit atomique immediat
        const updatedAcc = await tx.liquidityAccount.update({
          where: { id: account.id },
          data: { calculatedBalanceMinor: { increment: amountMinor } },
        });

        const movement = await tx.cashMovement.create({
          data: {
            reference: generateReference('DEP'),
            liquidityAccountId: account.id,
            type: CashMovementType.DEPOSIT_SUPPLY,
            amountDeltaMinor: amountMinor,
            balanceAfterMinor: updatedAcc.calculatedBalanceMinor,
            sourceOrDest: dto.source,
            reason:
              [dto.referenceExternal, dto.note].filter(Boolean).join(' — ') ||
              null,
            actorId: actor.id,
          },
          include: {
            liquidityAccount: { include: { paymentMethod: true, currency: true } },
          },
        });

        await tx.cashDepositRequest.create({
          data: {
            reference: generateReference('DEPREQ'),
            liquidityAccountId: account.id,
            requestedById: actor.id,
            amountMinor,
            source: dto.source,
            referenceExternal: dto.referenceExternal || null,
            note: dto.note || null,
            status: DepositRequestStatus.APPROVED,
            decidedById: actor.id,
            decidedAt: new Date(),
            cashMovementId: movement.id,
          },
        });

        await this.notifications.notifyAllOwners(
          {
            category: NotificationCategory.CASHBOX_DEPOSIT,
            severity: NotificationSeverity.INFO,
            title: 'Nouveau dépôt / approvisionnement',
            message: `${actor.firstName} ${actor.lastName} a crédité ${amountFmt} sur ${account.paymentMethod.name} (${dto.source}).`,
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

        return {
          status: DepositRequestStatus.APPROVED,
          requiresApproval: false,
          movement,
        };
      },
      { timeout: 15000, maxWait: 5000 },
    );
  }

  /**
   * Approbation proprietaire d'un depot au-dessus du seuil (C4).
   */
  async approveDepositRequest(
    requestId: string,
    rawDto: unknown,
    actor: AuthenticatedUser,
  ) {
    const dto = validateWithZod(decideDepositSchema, rawDto ?? {});

    return this.prisma.$transaction(
      async (tx) => {
        const lock = await tx.$queryRaw<Array<{ id: string }>>`
          SELECT id FROM "CashDepositRequest" WHERE id = ${requestId} FOR UPDATE
        `;
        if (lock.length === 0) {
          throw new NotFoundException('Demande de dépôt introuvable');
        }

        const req = await tx.cashDepositRequest.findUniqueOrThrow({
          where: { id: requestId },
          include: {
            liquidityAccount: { include: { paymentMethod: true, currency: true } },
          },
        });

        if (req.status !== DepositRequestStatus.PENDING) {
          throw new ConflictException(
            `Cette demande a déjà été traitée (${req.status})`,
          );
        }

        await tx.$queryRaw`
          SELECT id FROM "LiquidityAccount" WHERE id = ${req.liquidityAccountId} FOR UPDATE
        `;
        const updatedAcc = await tx.liquidityAccount.update({
          where: { id: req.liquidityAccountId },
          data: { calculatedBalanceMinor: { increment: req.amountMinor } },
        });

        const movement = await tx.cashMovement.create({
          data: {
            reference: generateReference('DEP'),
            liquidityAccountId: req.liquidityAccountId,
            type: CashMovementType.DEPOSIT_SUPPLY,
            amountDeltaMinor: req.amountMinor,
            balanceAfterMinor: updatedAcc.calculatedBalanceMinor,
            sourceOrDest: req.source,
            reason:
              [req.referenceExternal, req.note, dto.decisionNote]
                .filter(Boolean)
                .join(' — ') || `Validation ${req.reference}`,
            actorId: actor.id,
          },
        });

        const approved = await tx.cashDepositRequest.update({
          where: { id: req.id },
          data: {
            status: DepositRequestStatus.APPROVED,
            decidedById: actor.id,
            decisionNote: dto.decisionNote || 'Approuvé par le propriétaire',
            decidedAt: new Date(),
            cashMovementId: movement.id,
          },
        });

        const amtFmt = formatMoneyDisplay(
          req.amountMinor,
          req.liquidityAccount.currency.decimals,
          req.liquidityAccount.currency.symbol,
        );

        await this.notifications.notifyUser(
          {
            userId: req.requestedById,
            category: NotificationCategory.CASHBOX_DEPOSIT,
            severity: NotificationSeverity.SUCCESS,
            title: `Dépôt approuvé (${req.reference})`,
            message: `${amtFmt} crédités sur ${req.liquidityAccount.paymentMethod.name}.`,
            targetUrl: '/operator/cashbox',
          },
          tx,
        );

        await this.audit.log(
          {
            actorId: actor.id,
            actorRole: actor.role,
            action: 'CASHBOX_DEPOSIT_APPROVED',
            entityType: 'CashDepositRequest',
            entityId: req.id,
            afterJson: { movementId: movement.id, amountMinor: req.amountMinor },
            reason: dto.decisionNote,
          },
          tx,
        );

        return { depositRequest: approved, movement };
      },
      { timeout: 15000, maxWait: 5000 },
    );
  }

  async rejectDepositRequest(
    requestId: string,
    rawDto: unknown,
    actor: AuthenticatedUser,
  ) {
    const dto = validateWithZod(decideDepositSchema, rawDto ?? {});
    if (!dto.decisionNote) {
      throw new BadRequestException('Un motif de rejet est obligatoire');
    }

    return this.prisma.$transaction(async (tx) => {
      const lock = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT id FROM "CashDepositRequest" WHERE id = ${requestId} FOR UPDATE
      `;
      if (lock.length === 0) {
        throw new NotFoundException('Demande de dépôt introuvable');
      }

      const req = await tx.cashDepositRequest.findUniqueOrThrow({
        where: { id: requestId },
      });
      if (req.status !== DepositRequestStatus.PENDING) {
        throw new ConflictException(`Demande déjà traitée (${req.status})`);
      }

      const rejected = await tx.cashDepositRequest.update({
        where: { id: req.id },
        data: {
          status: DepositRequestStatus.REJECTED,
          decidedById: actor.id,
          decisionNote: dto.decisionNote,
          decidedAt: new Date(),
        },
      });

      await this.notifications.notifyUser(
        {
          userId: req.requestedById,
          category: NotificationCategory.CASHBOX_DEPOSIT,
          severity: NotificationSeverity.WARNING,
          title: `Dépôt refusé (${req.reference})`,
          message: `Motif : ${dto.decisionNote}`,
          targetUrl: '/operator/deposits',
        },
        tx,
      );

      await this.audit.log(
        {
          actorId: actor.id,
          actorRole: actor.role,
          action: 'CASHBOX_DEPOSIT_REJECTED',
          entityType: 'CashDepositRequest',
          entityId: req.id,
          reason: dto.decisionNote,
        },
        tx,
      );

      return rejected;
    });
  }

  /**
   * Sortie de caisse categorisee avec validation Zod stricte du type (C4).
   */
  async recordOutflow(rawDto: unknown, actor: AuthenticatedUser) {
    this.assertBusinessRole(actor);
    const dto = validateWithZod(outflowSchema, rawDto);
    const amountMinor = BigInt(dto.amountMinor);

    return this.prisma.$transaction(
      async (tx) => {
        const lock = await tx.$queryRaw<Array<{ id: string }>>`
          SELECT id FROM "LiquidityAccount" WHERE id = ${dto.liquidityAccountId} FOR UPDATE
        `;
        if (lock.length === 0) {
          throw new NotFoundException('Compte de liquidité introuvable');
        }

        const account = await tx.liquidityAccount.findUniqueOrThrow({
          where: { id: dto.liquidityAccountId },
          include: { paymentMethod: true, currency: true },
        });
        if (!account.isActive || !account.paymentMethod.isActive) {
          throw new ConflictException('Compte de caisse ou moyen désactivé');
        }
        if (actor.role === UserRole.OPERATOR && account.operatorId !== actor.id) {
          throw new ForbiddenException('Accès refusé à ce compte de caisse');
        }

        const available =
          account.calculatedBalanceMinor - account.reservedBalanceMinor;
        if (available < amountMinor) {
          throw new ConflictException({
            code: 'INSUFFICIENT_LIQUIDITY',
            message: `Solde disponible insuffisant sur ${account.paymentMethod.name}`,
            availableMinor: available.toString(),
          });
        }

        const updatedAcc = await tx.liquidityAccount.update({
          where: { id: account.id },
          data: { calculatedBalanceMinor: { decrement: amountMinor } },
        });

        const movement = await tx.cashMovement.create({
          data: {
            reference: generateReference('OUT'),
            liquidityAccountId: account.id,
            type: dto.type as CashMovementType,
            amountDeltaMinor: -amountMinor,
            balanceAfterMinor: updatedAcc.calculatedBalanceMinor,
            sourceOrDest: dto.destination,
            reason: dto.reason,
            actorId: actor.id,
          },
        });

        const amtFmt = formatMoneyDisplay(
          amountMinor,
          account.currency.decimals,
          account.currency.symbol,
        );

        await this.notifications.notifyAllOwners(
          {
            category: NotificationCategory.CASHBOX_DEPOSIT,
            severity: NotificationSeverity.INFO,
            title: `Sortie de caisse (${dto.type})`,
            message: `${actor.firstName} ${actor.lastName} a sorti ${amtFmt} sur ${account.paymentMethod.name} (${dto.destination}).`,
            targetUrl: '/owner/activities',
          },
          tx,
        );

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
      },
      { timeout: 15000, maxWait: 5000 },
    );
  }

  /**
   * Rapprochement et declaration d'ecart (Section 9.7).
   */
  async declareReconciliation(rawDto: unknown, actor: AuthenticatedUser) {
    this.assertBusinessRole(actor);
    const dto = validateWithZod(reconciliationSchema, rawDto);
    const declaredMinor = BigInt(dto.declaredMinor);

    const account = await this.prisma.liquidityAccount.findUnique({
      where: { id: dto.liquidityAccountId },
      include: { paymentMethod: true, currency: true },
    });
    if (!account || !account.isActive) {
      throw new NotFoundException('Compte de liquidité introuvable ou inactif');
    }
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
        note: dto.note,
        status,
      },
    });

    if (discrepancyMinor !== 0n) {
      const diffFmt = formatMoneyDisplay(
        discrepancyMinor,
        account.currency.decimals,
        account.currency.symbol,
      );
      await this.notifications.notifyAllOwners({
        category: NotificationCategory.ALERT_ANOMALY,
        severity: NotificationSeverity.CRITICAL,
        title: 'Écart de caisse signalé',
        message: `Écart de ${diffFmt} déclaré par ${actor.firstName} ${actor.lastName} sur ${account.paymentMethod.name}.`,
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

  /**
   * Revue proprietaire d'une declaration / ecart de caisse avec mouvement correctif trace (C4).
   */
  async reviewDeclaration(
    declarationId: string,
    rawDto: unknown,
    actor: AuthenticatedUser,
  ) {
    const dto = validateWithZod(reviewDeclarationSchema, rawDto);

    return this.prisma.$transaction(async (tx) => {
      const lock = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT id FROM "BalanceDeclaration" WHERE id = ${declarationId} FOR UPDATE
      `;
      if (lock.length === 0) {
        throw new NotFoundException('Déclaration de solde introuvable');
      }

      const decl = await tx.balanceDeclaration.findUniqueOrThrow({
        where: { id: declarationId },
        include: {
          liquidityAccount: { include: { paymentMethod: true, currency: true } },
        },
      });
      if (decl.status === DeclarationStatus.RESOLVED) {
        throw new ConflictException('Cette déclaration est déjà résolue');
      }

      await tx.$queryRaw`
        SELECT id FROM "LiquidityAccount" WHERE id = ${decl.liquidityAccountId} FOR UPDATE
      `;

      const lockedAcc = await tx.liquidityAccount.findUniqueOrThrow({
        where: { id: decl.liquidityAccountId },
      });

      let correctionMovement = null;
      if (dto.decision === 'APPLY_ADJUSTMENT' && decl.discrepancyMinor !== 0n) {
        // Re-Audit N4 : refuser l'ajustement si le solde a evolue depuis la declaration
        if (lockedAcc.calculatedBalanceMinor !== decl.calculatedMinor) {
          throw new ConflictException({
            code: 'BALANCE_CHANGED_SINCE_DECLARATION',
            message:
              'Le solde de la caisse a changé depuis cette déclaration. Demandez une nouvelle déclaration de rapprochement avant ajustement.',
          });
        }
        // Re-Audit N9 : verifier que l'ajustement negatif ne viole pas reserved <= calculated ni calculated >= 0
        if (decl.discrepancyMinor < 0n) {
          const nextCalc = lockedAcc.calculatedBalanceMinor + decl.discrepancyMinor;
          if (nextCalc < 0n || nextCalc < lockedAcc.reservedBalanceMinor) {
            throw new ConflictException({
              code: 'INSUFFICIENT_BALANCE_FOR_ADJUSTMENT',
              message:
                'Ajustement négatif impossible : des fonds sont réservés ou le solde deviendrait négatif.',
            });
          }
        }

        const updatedAcc = await tx.liquidityAccount.update({
          where: { id: decl.liquidityAccountId },
          data: {
            calculatedBalanceMinor: { increment: decl.discrepancyMinor },
            verifiedBalanceMinor: decl.declaredMinor,
          },
        });
        correctionMovement = await tx.cashMovement.create({
          data: {
            reference: generateReference('ADJ'),
            liquidityAccountId: decl.liquidityAccountId,
            type: CashMovementType.ADJUSTMENT_CORRECTION,
            amountDeltaMinor: decl.discrepancyMinor,
            balanceAfterMinor: updatedAcc.calculatedBalanceMinor,
            sourceOrDest: 'Correction rapprochement propriétaire',
            reason: dto.note,
            actorId: actor.id,
          },
        });
      } else {
        await tx.liquidityAccount.update({
          where: { id: decl.liquidityAccountId },
          data: { verifiedBalanceMinor: decl.declaredMinor },
        });
      }

      const resolved = await tx.balanceDeclaration.update({
        where: { id: decl.id },
        data: {
          status: DeclarationStatus.RESOLVED,
          reviewedById: actor.id,
          reviewedAt: new Date(),
        },
      });

      await this.audit.log(
        {
          actorId: actor.id,
          actorRole: actor.role,
          action: 'CASHBOX_DECLARATION_REVIEWED',
          entityType: 'BalanceDeclaration',
          entityId: decl.id,
          afterJson: {
            decision: dto.decision,
            correctionMovementId: correctionMovement?.id ?? null,
          },
          reason: dto.note,
        },
        tx,
      );

      return { declaration: resolved, correctionMovement };
    });
  }
}
