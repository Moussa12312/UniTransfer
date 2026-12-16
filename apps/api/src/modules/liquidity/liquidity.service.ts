import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  CashMovementType,
  DisputeStatus,
  LiquidityRequestStatus,
  NotificationCategory,
  NotificationSeverity,
  ReservationStatus,
  UserRole,
} from '@prisma/client';
import {
  canTransitionLiquidityRequest,
  formatMoneyDisplay,
  LIQUIDITY_REQUEST_STATUS,
} from '@unitransfer/shared';
import { randomUUID } from 'crypto';
import { z } from 'zod';
import { AuthenticatedUser } from '../../common/decorators/current-user.decorator';
import { PrismaService } from '../../common/prisma/prisma.service';
import { generateReference } from '../../common/utils/reference.util';
import { validateWithZod } from '../../common/utils/zod.util';
import { AuditService } from '../audit/audit.service';
import { NotificationsService } from '../notifications/notifications.service';

const createLiquidityRequestSchema = z.object({
  targetOperatorId: z.string().uuid(),
  paymentMethodId: z.string().uuid(),
  requestedAmountMinor: z.string().regex(/^[1-9]\d{0,17}$/, 'Montant invalide'),
  reason: z.string().trim().min(3, 'Motif requis').max(300),
});

const respondLiquiditySchema = z.object({
  decision: z.enum([
    'ACCEPT_FULL',
    'PROPOSE_PARTIAL',
    'REJECT',
    'ACCEPT_PROPOSAL',
    'CANCEL_RESERVED',
  ]),
  proposedAmountMinor: z.string().regex(/^[1-9]\d{0,17}$/).optional(),
  rejectionReason: z.string().trim().max(300).optional(),
});

const resolveDisputeSchema = z.object({
  decision: z.enum(['CONFIRM', 'CANCEL']),
  resolutionNote: z.string().trim().min(5, 'Justification requise (5 car. min)').max(500),
});

@Injectable()
export class LiquidityService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly notifications: NotificationsService,
  ) {}

  private assertTransition(
    from: LiquidityRequestStatus,
    to: LiquidityRequestStatus,
  ) {
    if (
      !canTransitionLiquidityRequest(
        from as (typeof LIQUIDITY_REQUEST_STATUS)[keyof typeof LIQUIDITY_REQUEST_STATUS],
        to as (typeof LIQUIDITY_REQUEST_STATUS)[keyof typeof LIQUIDITY_REQUEST_STATUS],
      )
    ) {
      throw new ConflictException(
        `Transition de demande de liquidités interdite : ${from} -> ${to}`,
      );
    }
  }

  async listRequests(user: AuthenticatedUser) {
    if (user.role !== UserRole.OWNER && user.role !== UserRole.OPERATOR) {
      throw new ForbiddenException(
        'Accès réservé aux rôles métier (Propriétaire / Opérateur)',
      );
    }

    const where =
      user.role === UserRole.OPERATOR
        ? {
            OR: [
              { requesterOperatorId: user.id },
              { targetOperatorId: user.id },
            ],
          }
        : undefined;

    return this.prisma.liquidityRequest.findMany({
      where,
      include: {
        requesterOperator: {
          select: {
            id: true,
            firstName: true,
            lastName: true,
            operatorCode: true,
            agency: true,
          },
        },
        targetOperator: {
          select: {
            id: true,
            firstName: true,
            lastName: true,
            operatorCode: true,
            agency: true,
          },
        },
        country: true,
        paymentMethod: { include: { currency: true } },
        disputes: true,
      },
      orderBy: { createdAt: 'desc' },
      take: 100,
    });
  }

  /**
   * Creer une demande de liquidites entre operateurs du MEME pays, MEME devise et MEME moyen (Section 10.1).
   */
  async createRequest(rawDto: unknown, actor: AuthenticatedUser) {
    const dto = validateWithZod(createLiquidityRequestSchema, rawDto);

    if (actor.role !== UserRole.OPERATOR || !actor.countryId || !actor.agencyId) {
      throw new ForbiddenException(
        'Seul un opérateur affecté peut demander des liquidités',
      );
    }
    if (dto.targetOperatorId === actor.id) {
      throw new BadRequestException(
        'Vous ne pouvez pas vous envoyer une demande à vous-même',
      );
    }

    const requestedAmountMinor = BigInt(dto.requestedAmountMinor);

    const [requester, target, pm] = await Promise.all([
      this.prisma.user.findUniqueOrThrow({ where: { id: actor.id } }),
      this.prisma.user.findUnique({ where: { id: dto.targetOperatorId } }),
      this.prisma.paymentMethod.findUnique({
        where: { id: dto.paymentMethodId },
        include: { currency: true },
      }),
    ]);

    if (requester.liquidityBlocked) {
      throw new ForbiddenException(
        'Vos transferts de liquidités sont temporairement bloqués',
      );
    }
    if (!target || target.role !== UserRole.OPERATOR || target.status !== 'ACTIVE') {
      throw new NotFoundException('Opérateur sollicité introuvable ou inactif');
    }
    if (target.liquidityBlocked) {
      throw new BadRequestException(
        "L'opérateur sollicité est bloqué pour les transferts de liquidités",
      );
    }
    if (target.countryId !== actor.countryId) {
      throw new BadRequestException(
        'Les transferts de liquidités ne sont autorisés qu’entre opérateurs du même pays',
      );
    }
    if (!pm || !pm.isActive || pm.countryId !== actor.countryId) {
      throw new BadRequestException('Moyen de paiement invalide pour ce pays');
    }

    const limit = await this.prisma.operationalLimit.findFirst({
      where: {
        isActive: true,
        OR: [{ operatorId: actor.id }, { countryId: actor.countryId }],
      },
      orderBy: { createdAt: 'desc' },
    });

    if (
      limit?.maxPerLiquidityTransferMinor &&
      requestedAmountMinor > limit.maxPerLiquidityTransferMinor
    ) {
      const maxFmt = formatMoneyDisplay(
        limit.maxPerLiquidityTransferMinor,
        pm.currency.decimals,
        pm.currency.symbol,
      );
      throw new BadRequestException(
        `Le montant demandé dépasse le plafond autorisé par transfert (${maxFmt})`,
      );
    }

    // Re-Audit N20 : appliquer maxLiquidityTransfersPerDay et maxLiquidityBalanceMinor
    if (
      limit?.maxLiquidityTransfersPerDay &&
      typeof this.prisma.liquidityRequest.count === 'function'
    ) {
      const startOfDay = new Date();
      startOfDay.setUTCHours(0, 0, 0, 0);
      const todayCount = await this.prisma.liquidityRequest.count({
        where: {
          requesterOperatorId: actor.id,
          createdAt: { gte: startOfDay },
          status: {
            notIn: [
              LiquidityRequestStatus.REJECTED,
              LiquidityRequestStatus.CANCELLED,
              LiquidityRequestStatus.EXPIRED,
            ],
          },
        },
      });
      if (todayCount >= limit.maxLiquidityTransfersPerDay) {
        throw new BadRequestException(
          `Plafond journalier atteint : maximum ${limit.maxLiquidityTransfersPerDay} demande(s) de liquidités par jour`,
        );
      }
    }

    if (
      limit?.maxLiquidityBalanceMinor &&
      typeof this.prisma.liquidityAccount?.findUnique === 'function'
    ) {
      const requesterAcc = await this.prisma.liquidityAccount.findUnique({
        where: {
          countryId_agencyId_operatorId_currencyCode_paymentMethodId: {
            countryId: actor.countryId,
            agencyId: actor.agencyId,
            operatorId: actor.id,
            currencyCode: pm.currencyCode,
            paymentMethodId: pm.id,
          },
        },
      });
      const currentBal = requesterAcc?.calculatedBalanceMinor ?? 0n;
      if (currentBal + requestedAmountMinor > limit.maxLiquidityBalanceMinor) {
        const maxBalFmt = formatMoneyDisplay(
          limit.maxLiquidityBalanceMinor,
          pm.currency.decimals,
          pm.currency.symbol,
        );
        throw new BadRequestException(
          `Cette demande ferait dépasser votre plafond de solde de caisse autorisé (${maxBalFmt})`,
        );
      }
    }

    const delayMinutes = limit?.confirmationDelayMinutes ?? 120;

    const req = await this.prisma.liquidityRequest.create({
      data: {
        reference: generateReference('LIQ'),
        requesterOperatorId: actor.id,
        targetOperatorId: target.id,
        countryId: actor.countryId,
        currencyCode: pm.currencyCode,
        paymentMethodId: pm.id,
        requestedAmountMinor,
        status: LiquidityRequestStatus.SENT,
        reason: dto.reason,
        expiresAt: new Date(Date.now() + delayMinutes * 60_000),
      },
      include: {
        requesterOperator: { select: { id: true, firstName: true, lastName: true } },
        targetOperator: { select: { id: true, firstName: true, lastName: true } },
        paymentMethod: { include: { currency: true } },
      },
    });

    const amountFmt = formatMoneyDisplay(
      requestedAmountMinor,
      pm.currency.decimals,
      pm.currency.symbol,
    );

    await this.notifications.notifyUser({
      userId: target.id,
      category: NotificationCategory.LIQUIDITY_REQUEST,
      severity: NotificationSeverity.INFO,
      title: 'Nouvelle demande de liquidités',
      message: `${actor.firstName} ${actor.lastName} demande ${amountFmt} (${pm.name}).`,
      targetUrl: '/operator/cashbox',
    });

    await this.audit.log({
      actorId: actor.id,
      actorRole: actor.role,
      action: 'LIQUIDITY_REQUEST_CREATED',
      entityType: 'LiquidityRequest',
      entityId: req.id,
      afterJson: req,
    });

    return req;
  }

  /**
   * Reponse a une demande avec machine d'etats stricte, verrous FOR UPDATE et increment/decrement atomique (C3).
   */
  async respondToRequest(
    requestId: string,
    rawDto: unknown,
    actor: AuthenticatedUser,
  ) {
    const dto = validateWithZod(respondLiquiditySchema, rawDto);

    return this.prisma.$transaction(
      async (tx) => {
        const lock = await tx.$queryRaw<Array<{ id: string }>>`
          SELECT id FROM "LiquidityRequest" WHERE id = ${requestId} FOR UPDATE
        `;
        if (lock.length === 0) {
          throw new NotFoundException('Demande de liquidités introuvable');
        }

        const req = await tx.liquidityRequest.findUniqueOrThrow({
          where: { id: requestId },
          include: { paymentMethod: { include: { currency: true } } },
        });

        if (
          req.expiresAt &&
          req.expiresAt < new Date() &&
          (req.status === LiquidityRequestStatus.SENT ||
            req.status === LiquidityRequestStatus.PARTIAL_PROPOSED)
        ) {
          await tx.liquidityRequest.update({
            where: { id: req.id },
            data: { status: LiquidityRequestStatus.EXPIRED },
          });
          throw new ConflictException('Cette demande de liquidités a expiré');
        }

        // 1. Rejet strictement limite a SENT / PARTIAL_PROPOSED (C3 : jamais sur ACCEPTED_RESERVED ou FINALIZED)
        if (dto.decision === 'REJECT') {
          if (
            actor.id !== req.targetOperatorId &&
            actor.id !== req.requesterOperatorId
          ) {
            throw new ForbiddenException('Accès refusé');
          }
          this.assertTransition(req.status, LiquidityRequestStatus.REJECTED);

          const updated = await tx.liquidityRequest.update({
            where: { id: req.id },
            data: {
              status: LiquidityRequestStatus.REJECTED,
              rejectionReason: dto.rejectionReason || 'Refusée',
            },
          });
          await this.audit.log(
            {
              actorId: actor.id,
              actorRole: actor.role,
              action: 'LIQUIDITY_REQUEST_REJECTED',
              entityType: 'LiquidityRequest',
              entityId: req.id,
              beforeJson: { status: req.status },
              afterJson: { status: updated.status },
              reason: dto.rejectionReason,
            },
            tx,
          );
          return updated;
        }

        // 2. Annulation propre d'une demande ACCEPTED_RESERVED avec liberation atomique de la reservation (C3)
        if (dto.decision === 'CANCEL_RESERVED') {
          if (
            actor.id !== req.targetOperatorId &&
            actor.id !== req.requesterOperatorId
          ) {
            throw new ForbiddenException('Accès refusé');
          }
          if (req.status !== LiquidityRequestStatus.ACCEPTED_RESERVED || !req.agreedAmountMinor) {
            throw new ConflictException(
              `Annulation de réservation impossible en statut ${req.status}`,
            );
          }
          this.assertTransition(req.status, LiquidityRequestStatus.CANCELLED);

          const targetUser = await tx.user.findUniqueOrThrow({
            where: { id: req.targetOperatorId },
          });
          const senderAcc = await tx.liquidityAccount.findUniqueOrThrow({
            where: {
              countryId_agencyId_operatorId_currencyCode_paymentMethodId: {
                countryId: req.countryId,
                agencyId: targetUser.agencyId!,
                operatorId: req.targetOperatorId,
                currencyCode: req.currencyCode,
                paymentMethodId: req.paymentMethodId,
              },
            },
          });

          await tx.$queryRaw`
            SELECT id FROM "LiquidityAccount" WHERE id = ${senderAcc.id} FOR UPDATE
          `;
          await tx.liquidityAccount.update({
            where: { id: senderAcc.id },
            data: { reservedBalanceMinor: { decrement: req.agreedAmountMinor } },
          });
          await tx.fundReservation.updateMany({
            where: { referenceId: req.id, status: ReservationStatus.ACTIVE },
            data: { status: ReservationStatus.RELEASED, releasedAt: new Date() },
          });

          const updated = await tx.liquidityRequest.update({
            where: { id: req.id },
            data: {
              status: LiquidityRequestStatus.CANCELLED,
              rejectionReason: dto.rejectionReason || 'Annulée avant remise',
            },
          });
          await this.audit.log(
            {
              actorId: actor.id,
              actorRole: actor.role,
              action: 'LIQUIDITY_RESERVATION_CANCELLED',
              entityType: 'LiquidityRequest',
              entityId: req.id,
              beforeJson: { status: req.status },
              afterJson: { status: updated.status },
              reason: dto.rejectionReason,
            },
            tx,
          );
          return updated;
        }

        // 3. Contre-proposition partielle
        if (dto.decision === 'PROPOSE_PARTIAL') {
          if (actor.id !== req.targetOperatorId) {
            throw new ForbiddenException(
              'Seul l’opérateur sollicité peut proposer un montant partiel',
            );
          }
          this.assertTransition(req.status, LiquidityRequestStatus.PARTIAL_PROPOSED);

          const proposed = BigInt(dto.proposedAmountMinor || '0');
          if (proposed <= 0n || proposed >= req.requestedAmountMinor) {
            throw new BadRequestException(
              'La contre-proposition doit être strictement inférieure au montant demandé et positive',
            );
          }
          const updated = await tx.liquidityRequest.update({
            where: { id: req.id },
            data: {
              status: LiquidityRequestStatus.PARTIAL_PROPOSED,
              proposedAmountMinor: proposed,
            },
          });

          const propFmt = formatMoneyDisplay(
            proposed,
            req.paymentMethod.currency.decimals,
            req.paymentMethod.currency.symbol,
          );
          await this.notifications.notifyUser(
            {
              userId: req.requesterOperatorId,
              category: NotificationCategory.LIQUIDITY_REQUEST,
              severity: NotificationSeverity.INFO,
              title: 'Contre-proposition reçue',
              message: `Montant proposé : ${propFmt} (${req.paymentMethod.name}).`,
              targetUrl: '/operator/cashbox',
            },
            tx,
          );
          return updated;
        }

        // 4. ACCEPT_FULL (par target) ou ACCEPT_PROPOSAL (par requester) -> RESERVATION IMMEDIATE
        let agreedAmount: bigint;
        if (dto.decision === 'ACCEPT_FULL') {
          if (actor.id !== req.targetOperatorId || req.status !== LiquidityRequestStatus.SENT) {
            throw new ForbiddenException('Action non autorisée sur cette demande');
          }
          agreedAmount = req.requestedAmountMinor;
        } else {
          if (
            actor.id !== req.requesterOperatorId ||
            req.status !== LiquidityRequestStatus.PARTIAL_PROPOSED ||
            !req.proposedAmountMinor
          ) {
            throw new ForbiddenException('Aucune proposition partielle à accepter');
          }
          agreedAmount = req.proposedAmountMinor;
        }
        this.assertTransition(req.status, LiquidityRequestStatus.ACCEPTED_RESERVED);

        const targetUser = await tx.user.findUniqueOrThrow({
          where: { id: req.targetOperatorId },
        });
        if (targetUser.liquidityBlocked) {
          throw new ForbiddenException(
            "L'opérateur expéditeur est bloqué pour les transferts de liquidités",
          );
        }
        if (!targetUser.agencyId) {
          throw new BadRequestException('Agence expéditeur manquante');
        }

        const senderAccount = await tx.liquidityAccount.findUnique({
          where: {
            countryId_agencyId_operatorId_currencyCode_paymentMethodId: {
              countryId: req.countryId,
              agencyId: targetUser.agencyId,
              operatorId: req.targetOperatorId,
              currencyCode: req.currencyCode,
              paymentMethodId: req.paymentMethodId,
            },
          },
        });
        if (!senderAccount || !senderAccount.isActive) {
          throw new NotFoundException('Compte de liquidité expéditeur introuvable ou inactif');
        }

        await tx.$queryRaw`
          SELECT id FROM "LiquidityAccount" WHERE id = ${senderAccount.id} FOR UPDATE
        `;
        const lockedSenderAcc = await tx.liquidityAccount.findUniqueOrThrow({
          where: { id: senderAccount.id },
        });

        const available =
          lockedSenderAcc.calculatedBalanceMinor - lockedSenderAcc.reservedBalanceMinor;
        if (available < agreedAmount) {
          throw new ConflictException({
            code: 'INSUFFICIENT_LIQUIDITY',
            message: 'Solde disponible insuffisant pour réserver ce montant',
            availableMinor: available.toString(),
          });
        }

        await tx.liquidityAccount.update({
          where: { id: lockedSenderAcc.id },
          data: { reservedBalanceMinor: { increment: agreedAmount } },
        });

        await tx.fundReservation.create({
          data: {
            liquidityAccountId: lockedSenderAcc.id,
            amountMinor: agreedAmount,
            purpose: 'INTERNAL_LIQUIDITY_TRANSFER',
            referenceId: req.id,
            status: ReservationStatus.ACTIVE,
            expiresAt: req.expiresAt,
          },
        });

        const updated = await tx.liquidityRequest.update({
          where: { id: req.id },
          data: {
            agreedAmountMinor: agreedAmount,
            status: LiquidityRequestStatus.ACCEPTED_RESERVED,
          },
        });

        const agreedFmt = formatMoneyDisplay(
          agreedAmount,
          req.paymentMethod.currency.decimals,
          req.paymentMethod.currency.symbol,
        );
        await this.notifications.notifyUser(
          {
            userId: req.requesterOperatorId,
            category: NotificationCategory.LIQUIDITY_REQUEST,
            severity: NotificationSeverity.SUCCESS,
            title: 'Demande de fonds acceptée',
            message: `${agreedFmt} réservés sur ${req.paymentMethod.name}. En attente de remise effective.`,
            targetUrl: '/operator/cashbox',
          },
          tx,
        );

        await this.audit.log(
          {
            actorId: actor.id,
            actorRole: actor.role,
            action: 'LIQUIDITY_REQUEST_ACCEPTED_RESERVED',
            entityType: 'LiquidityRequest',
            entityId: req.id,
            afterJson: { agreedAmountMinor: agreedAmount },
          },
          tx,
        );

        return updated;
      },
      { timeout: 15000, maxWait: 5000 },
    );
  }

  /**
   * L'expediteur declare la remise effective des fonds (avec verrou et preuve obligatoire au-dela du seuil).
   */
  async declareHandover(
    requestId: string,
    dto: { proofReference?: string; externalFeeMinor?: string },
    actor: AuthenticatedUser,
  ) {
    return this.prisma.$transaction(async (tx) => {
      const lock = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT id FROM "LiquidityRequest" WHERE id = ${requestId} FOR UPDATE
      `;
      if (lock.length === 0) throw new NotFoundException('Demande introuvable');

      const req = await tx.liquidityRequest.findUniqueOrThrow({
        where: { id: requestId },
        include: { paymentMethod: true },
      });
      if (req.targetOperatorId !== actor.id) {
        throw new ForbiddenException(
          "Seul l'opérateur expéditeur peut déclarer la remise",
        );
      }
      this.assertTransition(req.status, LiquidityRequestStatus.HANDOVER_DECLARED);
      if (!req.agreedAmountMinor) {
        throw new BadRequestException('Montant convenu manquant');
      }

      const proofRequired =
        req.paymentMethod.alwaysRequireProof ||
        (req.paymentMethod.proofThresholdMinor > 0n &&
          req.agreedAmountMinor >= req.paymentMethod.proofThresholdMinor);

      if (proofRequired && !dto.proofReference?.trim()) {
        throw new BadRequestException(
          'Une référence ou preuve justificative est obligatoire pour ce montant / moyen de paiement',
        );
      }

      const externalFee = dto.externalFeeMinor
        ? BigInt(dto.externalFeeMinor)
        : 0n;
      if (externalFee < 0n) {
        throw new BadRequestException('Les frais externes ne peuvent être négatifs');
      }

      const updated = await tx.liquidityRequest.update({
        where: { id: req.id },
        data: {
          status: LiquidityRequestStatus.HANDOVER_DECLARED,
          proofReference: dto.proofReference?.trim() || null,
          externalFeeMinor: externalFee,
          handoverDeclaredAt: new Date(),
        },
      });

      await this.notifications.notifyUser(
        {
          userId: req.requesterOperatorId,
          category: NotificationCategory.LIQUIDITY_REQUEST,
          severity: NotificationSeverity.INFO,
          title: 'Remise de liquidités déclarée',
          message: `Veuillez vérifier et confirmer la réception effective (${req.reference}).`,
          targetUrl: '/operator/cashbox',
        },
        tx,
      );

      return updated;
    });
  }

  /**
   * Le destinataire confirme la reception reelle -> ecritures equilibrees debit/credit atomiques (increment/decrement).
   */
  async confirmReceipt(requestId: string, actor: AuthenticatedUser) {
    return this.prisma.$transaction(
      async (tx) => {
        const lock = await tx.$queryRaw<Array<{ id: string }>>`
          SELECT id FROM "LiquidityRequest" WHERE id = ${requestId} FOR UPDATE
        `;
        if (lock.length === 0) throw new NotFoundException('Demande introuvable');

        const req = await tx.liquidityRequest.findUniqueOrThrow({
          where: { id: requestId },
          include: { paymentMethod: { include: { currency: true } } },
        });
        if (req.requesterOperatorId !== actor.id) {
          throw new ForbiddenException(
            'Seul le destinataire peut confirmer la réception',
          );
        }
        this.assertTransition(req.status, LiquidityRequestStatus.RECEIPT_CONFIRMED);
        if (!req.agreedAmountMinor) {
          throw new BadRequestException('Montant convenu manquant');
        }

        const [senderUser, receiverUser] = await Promise.all([
          tx.user.findUniqueOrThrow({ where: { id: req.targetOperatorId } }),
          tx.user.findUniqueOrThrow({ where: { id: req.requesterOperatorId } }),
        ]);

        const senderAcc = await tx.liquidityAccount.findUniqueOrThrow({
          where: {
            countryId_agencyId_operatorId_currencyCode_paymentMethodId: {
              countryId: req.countryId,
              agencyId: senderUser.agencyId!,
              operatorId: senderUser.id,
              currencyCode: req.currencyCode,
              paymentMethodId: req.paymentMethodId,
            },
          },
        });

        let receiverAcc = await tx.liquidityAccount.findUnique({
          where: {
            countryId_agencyId_operatorId_currencyCode_paymentMethodId: {
              countryId: req.countryId,
              agencyId: receiverUser.agencyId!,
              operatorId: receiverUser.id,
              currencyCode: req.currencyCode,
              paymentMethodId: req.paymentMethodId,
            },
          },
        });
        if (!receiverAcc) {
          receiverAcc = await tx.liquidityAccount.create({
            data: {
              countryId: req.countryId,
              agencyId: receiverUser.agencyId!,
              operatorId: receiverUser.id,
              currencyCode: req.currencyCode,
              paymentMethodId: req.paymentMethodId,
            },
          });
        }

        // Verrou ordonne par ID pour eviter tout deadlock
        const [firstId, secondId] = [senderAcc.id, receiverAcc.id].sort();
        await tx.$queryRaw`SELECT id FROM "LiquidityAccount" WHERE id = ${firstId} FOR UPDATE`;
        await tx.$queryRaw`SELECT id FROM "LiquidityAccount" WHERE id = ${secondId} FOR UPDATE`;

        const lockedSender = await tx.liquidityAccount.findUniqueOrThrow({
          where: { id: senderAcc.id },
        });
        const amount = req.agreedAmountMinor;
        if (lockedSender.calculatedBalanceMinor < amount) {
          throw new ConflictException(
            'Solde expéditeur insuffisant pour finaliser le transfert interne',
          );
        }

        const groupId = randomUUID();
        const releaseReserve =
          lockedSender.reservedBalanceMinor >= amount
            ? amount
            : lockedSender.reservedBalanceMinor;

        const updatedSender = await tx.liquidityAccount.update({
          where: { id: lockedSender.id },
          data: {
            calculatedBalanceMinor: { decrement: amount },
            reservedBalanceMinor: { decrement: releaseReserve },
          },
        });

        const updatedReceiver = await tx.liquidityAccount.update({
          where: { id: receiverAcc.id },
          data: { calculatedBalanceMinor: { increment: amount } },
        });

        await tx.fundReservation.updateMany({
          where: { referenceId: req.id, status: ReservationStatus.ACTIVE },
          data: { status: ReservationStatus.CONSUMED, releasedAt: new Date() },
        });

        await tx.cashMovement.createMany({
          data: [
            {
              reference: generateReference('LOUT'),
              liquidityAccountId: updatedSender.id,
              type: CashMovementType.INTERNAL_LIQUIDITY_OUT,
              amountDeltaMinor: -amount,
              balanceAfterMinor: updatedSender.calculatedBalanceMinor,
              transactionGroupId: groupId,
              liquidityRequestId: req.id,
              sourceOrDest: `Vers ${receiverUser.firstName} ${receiverUser.lastName}`,
              externalFeeMinor: req.externalFeeMinor,
              reason: `Transfert interne ${req.reference}`,
              actorId: actor.id,
            },
            {
              reference: generateReference('LIN'),
              liquidityAccountId: updatedReceiver.id,
              type: CashMovementType.INTERNAL_LIQUIDITY_IN,
              amountDeltaMinor: amount,
              balanceAfterMinor: updatedReceiver.calculatedBalanceMinor,
              transactionGroupId: groupId,
              liquidityRequestId: req.id,
              sourceOrDest: `De ${senderUser.firstName} ${senderUser.lastName}`,
              reason: `Transfert interne ${req.reference}`,
              actorId: actor.id,
            },
          ],
        });

        const now = new Date();
        const updated = await tx.liquidityRequest.update({
          where: { id: req.id },
          data: {
            status: LiquidityRequestStatus.FINALIZED,
            receiptConfirmedAt: now,
            finalizedAt: now,
          },
        });

        const amtFmt = formatMoneyDisplay(
          amount,
          req.paymentMethod.currency.decimals,
          req.paymentMethod.currency.symbol,
        );
        await this.notifications.notifyAllOwners(
          {
            category: NotificationCategory.LIQUIDITY_REQUEST,
            severity: NotificationSeverity.SUCCESS,
            title: `Transfert interne finalisé (${req.reference})`,
            message: `${amtFmt} (${req.paymentMethod.name}) transférés entre ${senderUser.firstName} et ${receiverUser.firstName}.`,
            targetUrl: '/owner/activities',
          },
          tx,
        );

        await this.audit.log(
          {
            actorId: actor.id,
            actorRole: actor.role,
            action: 'LIQUIDITY_TRANSFER_FINALIZED',
            entityType: 'LiquidityRequest',
            entityId: req.id,
            afterJson: { amountMinor: amount, transactionGroupId: groupId },
          },
          tx,
        );

        return updated;
      },
      { timeout: 15000, maxWait: 5000 },
    );
  }

  /**
   * Contestation -> verrou FOR UPDATE + garde de statut stricte (C3 : uniquement ACCEPTED_RESERVED | HANDOVER_DECLARED).
   */
  async openDispute(
    requestId: string,
    reason: string,
    actor: AuthenticatedUser,
  ) {
    const trimmed = String(reason ?? '').trim();
    if (trimmed.length < 5) {
      throw new BadRequestException(
        'Veuillez décrire le motif du litige (5 caractères minimum)',
      );
    }

    return this.prisma.$transaction(async (tx) => {
      const lock = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT id FROM "LiquidityRequest" WHERE id = ${requestId} FOR UPDATE
      `;
      if (lock.length === 0) throw new NotFoundException('Demande introuvable');

      const req = await tx.liquidityRequest.findUniqueOrThrow({
        where: { id: requestId },
      });
      if (
        actor.id !== req.requesterOperatorId &&
        actor.id !== req.targetOperatorId
      ) {
        throw new ForbiddenException('Accès refusé');
      }

      // Garde machine d'etats (empeche d'ouvrir un litige sur FINALIZED / REJECTED / CANCELLED)
      this.assertTransition(req.status, LiquidityRequestStatus.DISPUTED);

      await tx.liquidityRequest.update({
        where: { id: req.id },
        data: { status: LiquidityRequestStatus.DISPUTED },
      });

      const dispute = await tx.dispute.create({
        data: {
          reference: generateReference('DSP'),
          liquidityRequestId: req.id,
          openedById: actor.id,
          reason: trimmed,
          status: DisputeStatus.OPEN,
        },
      });

      await this.notifications.notifyAllOwners(
        {
          category: NotificationCategory.ALERT_ANOMALY,
          severity: NotificationSeverity.CRITICAL,
          title: `Litige liquidité ouvert (${dispute.reference})`,
          message: `Demande ${req.reference} contestée. Fonds maintenus bloqués jusqu’à votre décision.`,
          targetUrl: '/owner/notifications',
        },
        tx,
      );

      await this.audit.log(
        {
          actorId: actor.id,
          actorRole: actor.role,
          action: 'DISPUTE_OPENED',
          entityType: 'Dispute',
          entityId: dispute.id,
          reason: trimmed,
        },
        tx,
      );

      return dispute;
    });
  }

  /**
   * Arbitrage proprietaire d'un litige avec validation Zod stricte, verrous FOR UPDATE ordonnes et increment/decrement atomique (C3).
   */
  async resolveDispute(
    disputeId: string,
    rawDto: unknown,
    actor: AuthenticatedUser,
  ) {
    const dto = validateWithZod(resolveDisputeSchema, rawDto);

    return this.prisma.$transaction(
      async (tx) => {
        const lockDispute = await tx.$queryRaw<Array<{ id: string }>>`
          SELECT id FROM "Dispute" WHERE id = ${disputeId} FOR UPDATE
        `;
        if (lockDispute.length === 0) {
          throw new NotFoundException('Litige introuvable');
        }

        const dispute = await tx.dispute.findUniqueOrThrow({
          where: { id: disputeId },
        });
        if (
          dispute.status !== DisputeStatus.OPEN &&
          dispute.status !== DisputeStatus.UNDER_INVESTIGATION
        ) {
          throw new ConflictException('Ce litige est déjà résolu');
        }

        if (dispute.liquidityRequestId) {
          await tx.$queryRaw`
            SELECT id FROM "LiquidityRequest" WHERE id = ${dispute.liquidityRequestId} FOR UPDATE
          `;
          const req = await tx.liquidityRequest.findUniqueOrThrow({
            where: { id: dispute.liquidityRequestId },
          });

          // Garde critique : la demande DOIT etre en statut DISPUTED (empeche tout rejeu!)
          if (req.status !== LiquidityRequestStatus.DISPUTED) {
            throw new ConflictException(
              `Demande non arbitrable (statut actuel : ${req.status})`,
            );
          }

          if (req.agreedAmountMinor) {
            const [senderUser, receiverUser] = await Promise.all([
              tx.user.findUniqueOrThrow({ where: { id: req.targetOperatorId } }),
              tx.user.findUniqueOrThrow({ where: { id: req.requesterOperatorId } }),
            ]);

            const senderAcc = await tx.liquidityAccount.findUniqueOrThrow({
              where: {
                countryId_agencyId_operatorId_currencyCode_paymentMethodId: {
                  countryId: req.countryId,
                  agencyId: senderUser.agencyId!,
                  operatorId: senderUser.id,
                  currencyCode: req.currencyCode,
                  paymentMethodId: req.paymentMethodId,
                },
              },
            });

            if (dto.decision === 'CANCEL') {
              await tx.$queryRaw`SELECT id FROM "LiquidityAccount" WHERE id = ${senderAcc.id} FOR UPDATE`;
              const lockedSender = await tx.liquidityAccount.findUniqueOrThrow({
                where: { id: senderAcc.id },
              });
              const releaseAmt =
                lockedSender.reservedBalanceMinor >= req.agreedAmountMinor
                  ? req.agreedAmountMinor
                  : lockedSender.reservedBalanceMinor;

              await tx.liquidityAccount.update({
                where: { id: lockedSender.id },
                data: { reservedBalanceMinor: { decrement: releaseAmt } },
              });
              await tx.fundReservation.updateMany({
                where: { referenceId: req.id, status: ReservationStatus.ACTIVE },
                data: { status: ReservationStatus.RELEASED, releasedAt: new Date() },
              });
              await tx.liquidityRequest.update({
                where: { id: req.id },
                data: { status: LiquidityRequestStatus.CANCELLED },
              });
            } else {
              let receiverAcc = await tx.liquidityAccount.findUnique({
                where: {
                  countryId_agencyId_operatorId_currencyCode_paymentMethodId: {
                    countryId: req.countryId,
                    agencyId: receiverUser.agencyId!,
                    operatorId: receiverUser.id,
                    currencyCode: req.currencyCode,
                    paymentMethodId: req.paymentMethodId,
                  },
                },
              });
              if (!receiverAcc) {
                receiverAcc = await tx.liquidityAccount.create({
                  data: {
                    countryId: req.countryId,
                    agencyId: receiverUser.agencyId!,
                    operatorId: receiverUser.id,
                    currencyCode: req.currencyCode,
                    paymentMethodId: req.paymentMethodId,
                  },
                });
              }

              // Verrous ordonnes par ID
              const [firstId, secondId] = [senderAcc.id, receiverAcc.id].sort();
              await tx.$queryRaw`SELECT id FROM "LiquidityAccount" WHERE id = ${firstId} FOR UPDATE`;
              await tx.$queryRaw`SELECT id FROM "LiquidityAccount" WHERE id = ${secondId} FOR UPDATE`;

              const lockedSender = await tx.liquidityAccount.findUniqueOrThrow({
                where: { id: senderAcc.id },
              });
              const amt = req.agreedAmountMinor;
              if (lockedSender.calculatedBalanceMinor < amt) {
                throw new ConflictException(
                  'Solde expéditeur insuffisant pour confirmer ce litige',
                );
              }
              const releaseAmt =
                lockedSender.reservedBalanceMinor >= amt
                  ? amt
                  : lockedSender.reservedBalanceMinor;

              const groupId = randomUUID();
              const updatedSender = await tx.liquidityAccount.update({
                where: { id: lockedSender.id },
                data: {
                  calculatedBalanceMinor: { decrement: amt },
                  reservedBalanceMinor: { decrement: releaseAmt },
                },
              });
              const updatedReceiver = await tx.liquidityAccount.update({
                where: { id: receiverAcc.id },
                data: { calculatedBalanceMinor: { increment: amt } },
              });

              await tx.fundReservation.updateMany({
                where: { referenceId: req.id, status: ReservationStatus.ACTIVE },
                data: { status: ReservationStatus.CONSUMED, releasedAt: new Date() },
              });

              await tx.cashMovement.createMany({
                data: [
                  {
                    reference: generateReference('LOUT'),
                    liquidityAccountId: updatedSender.id,
                    type: CashMovementType.INTERNAL_LIQUIDITY_OUT,
                    amountDeltaMinor: -amt,
                    balanceAfterMinor: updatedSender.calculatedBalanceMinor,
                    transactionGroupId: groupId,
                    liquidityRequestId: req.id,
                    reason: `Arbitrage litige ${dispute.reference}`,
                    actorId: actor.id,
                  },
                  {
                    reference: generateReference('LIN'),
                    liquidityAccountId: updatedReceiver.id,
                    type: CashMovementType.INTERNAL_LIQUIDITY_IN,
                    amountDeltaMinor: amt,
                    balanceAfterMinor: updatedReceiver.calculatedBalanceMinor,
                    transactionGroupId: groupId,
                    liquidityRequestId: req.id,
                    reason: `Arbitrage litige ${dispute.reference}`,
                    actorId: actor.id,
                  },
                ],
              });

              await tx.liquidityRequest.update({
                where: { id: req.id },
                data: {
                  status: LiquidityRequestStatus.FINALIZED,
                  finalizedAt: new Date(),
                },
              });
            }
          }
        }

        const resolved = await tx.dispute.update({
          where: { id: dispute.id },
          data: {
            status:
              dto.decision === 'CONFIRM'
                ? DisputeStatus.RESOLVED_CONFIRMED
                : DisputeStatus.RESOLVED_CANCELLED,
            resolvedById: actor.id,
            resolutionNote: dto.resolutionNote,
            resolvedAt: new Date(),
          },
        });

        await this.audit.log(
          {
            actorId: actor.id,
            actorRole: actor.role,
            action: 'DISPUTE_RESOLVED',
            entityType: 'Dispute',
            entityId: dispute.id,
            afterJson: resolved,
            reason: dto.resolutionNote,
          },
          tx,
        );

        return resolved;
      },
      { timeout: 15000, maxWait: 5000 },
    );
  }
}
