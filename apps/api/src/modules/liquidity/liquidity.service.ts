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
import { randomUUID } from 'crypto';
import { AuthenticatedUser } from '../../common/decorators/current-user.decorator';
import { PrismaService } from '../../common/prisma/prisma.service';
import { generateReference } from '../../common/utils/reference.util';
import { AuditService } from '../audit/audit.service';
import { NotificationsService } from '../notifications/notifications.service';

@Injectable()
export class LiquidityService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly notifications: NotificationsService,
  ) {}

  async listRequests(user: AuthenticatedUser) {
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
          select: { id: true, firstName: true, lastName: true, operatorCode: true, agency: true },
        },
        targetOperator: {
          select: { id: true, firstName: true, lastName: true, operatorCode: true, agency: true },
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
  async createRequest(
    dto: {
      targetOperatorId: string;
      paymentMethodId: string;
      requestedAmountMinor: string;
      reason: string;
    },
    actor: AuthenticatedUser,
  ) {
    if (actor.role !== UserRole.OPERATOR || !actor.countryId || !actor.agencyId) {
      throw new ForbiddenException('Seul un opérateur affecté peut demander des liquidités');
    }
    if (dto.targetOperatorId === actor.id) {
      throw new BadRequestException('Vous ne pouvez pas vous envoyer une demande à vous-même');
    }

    const requestedAmountMinor = BigInt(dto.requestedAmountMinor);
    if (requestedAmountMinor <= 0n) {
      throw new BadRequestException('Le montant demandé doit être positif');
    }

    const [requester, target, pm] = await Promise.all([
      this.prisma.user.findUniqueOrThrow({ where: { id: actor.id } }),
      this.prisma.user.findUnique({ where: { id: dto.targetOperatorId } }),
      this.prisma.paymentMethod.findUnique({ where: { id: dto.paymentMethodId } }),
    ]);

    if (requester.liquidityBlocked) {
      throw new ForbiddenException('Vos transferts de liquidités sont temporairement bloqués');
    }
    if (!target || target.role !== UserRole.OPERATOR || target.status !== 'ACTIVE') {
      throw new NotFoundException('Opérateur sollicité introuvable ou inactif');
    }
    if (target.liquidityBlocked) {
      throw new BadRequestException("L'opérateur sollicité est bloqué pour les transferts de liquidités");
    }
    if (target.countryId !== actor.countryId) {
      throw new BadRequestException(
        'Les transferts de liquidités ne sont autorisés qu’entre opérateurs du même pays',
      );
    }
    if (!pm || !pm.isActive || pm.countryId !== actor.countryId) {
      throw new BadRequestException('Moyen de paiement invalide pour ce pays');
    }

    // Verification des limites configurables (Section 10.5)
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
      throw new BadRequestException(
        `Le montant demandé dépasse le plafond autorisé par transfert (${limit.maxPerLiquidityTransferMinor.toString()})`,
      );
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
        reason: dto.reason.trim(),
        expiresAt: new Date(Date.now() + delayMinutes * 60_000),
      },
      include: {
        requesterOperator: { select: { id: true, firstName: true, lastName: true } },
        targetOperator: { select: { id: true, firstName: true, lastName: true } },
        paymentMethod: { include: { currency: true } },
      },
    });

    await this.notifications.notifyUser({
      userId: target.id,
      category: NotificationCategory.LIQUIDITY_REQUEST,
      severity: NotificationSeverity.INFO,
      title: 'Nouvelle demande de liquidités',
      message: `${actor.firstName} ${actor.lastName} demande ${requestedAmountMinor.toString()} ${pm.currencyCode} (${pm.name}).`,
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
   * Reponse a une demande : ACCEPT_FULL | PROPOSE_PARTIAL | REJECT | ACCEPT_PARTIAL (par demandeur).
   * REGLE VALIDEE : Reservation immediate des fonds des l'acceptation du montant convenu (Section 10.1).
   */
  async respondToRequest(
    requestId: string,
    dto: {
      decision: 'ACCEPT_FULL' | 'PROPOSE_PARTIAL' | 'REJECT' | 'ACCEPT_PROPOSAL';
      proposedAmountMinor?: string;
      rejectionReason?: string;
    },
    actor: AuthenticatedUser,
  ) {
    return this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`
        SELECT id FROM "LiquidityRequest" WHERE id = ${requestId} FOR UPDATE
      `;
      const req = await tx.liquidityRequest.findUnique({
        where: { id: requestId },
        include: { paymentMethod: true },
      });
      if (!req) throw new NotFoundException('Demande de liquidités introuvable');

      if (dto.decision === 'REJECT') {
        if (
          actor.id !== req.targetOperatorId &&
          actor.id !== req.requesterOperatorId
        ) {
          throw new ForbiddenException('Accès refusé');
        }
        const updated = await tx.liquidityRequest.update({
          where: { id: req.id },
          data: {
            status: LiquidityRequestStatus.REJECTED,
            rejectionReason: dto.rejectionReason?.trim() || 'Refusée',
          },
        });
        await this.audit.log(
          {
            actorId: actor.id,
            actorRole: actor.role,
            action: 'LIQUIDITY_REQUEST_REJECTED',
            entityType: 'LiquidityRequest',
            entityId: req.id,
            reason: dto.rejectionReason,
          },
          tx,
        );
        return updated;
      }

      if (dto.decision === 'PROPOSE_PARTIAL') {
        if (actor.id !== req.targetOperatorId || req.status !== LiquidityRequestStatus.SENT) {
          throw new ForbiddenException('Seul l’opérateur sollicité peut proposer un montant partiel');
        }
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
        await this.notifications.notifyUser(
          {
            userId: req.requesterOperatorId,
            category: NotificationCategory.LIQUIDITY_REQUEST,
            severity: NotificationSeverity.INFO,
            title: 'Contre-proposition reçue',
            message: `Montant proposé : ${proposed.toString()} ${req.currencyCode} (${req.paymentMethod.name}).`,
            targetUrl: '/operator/cashbox',
          },
          tx,
        );
        return updated;
      }

      // ACCEPT_FULL (par target) ou ACCEPT_PROPOSAL (par requester) -> RESERVATION IMMEDIATE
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

      // Verrouiller le compte de l'operateur expediteur (targetOperator) et reserver
      const targetUser = await tx.user.findUniqueOrThrow({
        where: { id: req.targetOperatorId },
      });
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
      if (!senderAccount) {
        throw new NotFoundException('Compte de liquidité expéditeur introuvable');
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
        data: {
          reservedBalanceMinor: lockedSenderAcc.reservedBalanceMinor + agreedAmount,
        },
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

      await this.notifications.notifyUser(
        {
          userId: req.requesterOperatorId,
          category: NotificationCategory.LIQUIDITY_REQUEST,
          severity: NotificationSeverity.SUCCESS,
          title: 'Demande de fonds acceptée',
          message: `${agreedAmount.toString()} ${req.currencyCode} réservés sur ${req.paymentMethod.name}. En attente de remise effective.`,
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
    });
  }

  /**
   * L'expediteur declare la remise effective des fonds (avec preuve obligatoire au-dela du seuil).
   */
  async declareHandover(
    requestId: string,
    dto: { proofReference?: string; externalFeeMinor?: string },
    actor: AuthenticatedUser,
  ) {
    const req = await this.prisma.liquidityRequest.findUnique({
      where: { id: requestId },
      include: { paymentMethod: true },
    });
    if (!req) throw new NotFoundException('Demande introuvable');
    if (req.targetOperatorId !== actor.id) {
      throw new ForbiddenException("Seul l'opérateur expéditeur peut déclarer la remise");
    }
    if (req.status !== LiquidityRequestStatus.ACCEPTED_RESERVED || !req.agreedAmountMinor) {
      throw new BadRequestException('La demande doit être acceptée et réservée avant remise');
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

    const updated = await this.prisma.liquidityRequest.update({
      where: { id: req.id },
      data: {
        status: LiquidityRequestStatus.HANDOVER_DECLARED,
        proofReference: dto.proofReference?.trim() || null,
        externalFeeMinor: BigInt(dto.externalFeeMinor || '0'),
        handoverDeclaredAt: new Date(),
      },
    });

    await this.notifications.notifyUser({
      userId: req.requesterOperatorId,
      category: NotificationCategory.LIQUIDITY_REQUEST,
      severity: NotificationSeverity.INFO,
      title: 'Remise de liquidités déclarée',
      message: `Veuillez vérifier et confirmer la réception effective (${req.reference}).`,
      targetUrl: '/operator/cashbox',
    });

    return updated;
  }

  /**
   * Le destinataire confirme la reception reelle -> ecritures equilibrees debit/credit atomiques (Section 10.3).
   */
  async confirmReceipt(requestId: string, actor: AuthenticatedUser) {
    return this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`
        SELECT id FROM "LiquidityRequest" WHERE id = ${requestId} FOR UPDATE
      `;
      const req = await tx.liquidityRequest.findUnique({
        where: { id: requestId },
        include: { paymentMethod: true },
      });
      if (!req) throw new NotFoundException('Demande introuvable');
      if (req.requesterOperatorId !== actor.id) {
        throw new ForbiddenException('Seul le destinataire peut confirmer la réception');
      }
      if (
        req.status !== LiquidityRequestStatus.HANDOVER_DECLARED ||
        !req.agreedAmountMinor
      ) {
        throw new BadRequestException(
          'La remise doit être déclarée avant confirmation de réception',
        );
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

      const [lockedSender, lockedReceiver] = await Promise.all([
        tx.liquidityAccount.findUniqueOrThrow({ where: { id: senderAcc.id } }),
        tx.liquidityAccount.findUniqueOrThrow({ where: { id: receiverAcc.id } }),
      ]);

      const amount = req.agreedAmountMinor;
      const groupId = randomUUID();

      const senderNewBalance = lockedSender.calculatedBalanceMinor - amount;
      const senderNewReserved =
        lockedSender.reservedBalanceMinor >= amount
          ? lockedSender.reservedBalanceMinor - amount
          : 0n;
      const receiverNewBalance = lockedReceiver.calculatedBalanceMinor + amount;

      await tx.liquidityAccount.update({
        where: { id: lockedSender.id },
        data: {
          calculatedBalanceMinor: senderNewBalance,
          reservedBalanceMinor: senderNewReserved,
        },
      });

      await tx.liquidityAccount.update({
        where: { id: lockedReceiver.id },
        data: { calculatedBalanceMinor: receiverNewBalance },
      });

      await tx.fundReservation.updateMany({
        where: { referenceId: req.id, status: ReservationStatus.ACTIVE },
        data: { status: ReservationStatus.CONSUMED, releasedAt: new Date() },
      });

      await tx.cashMovement.createMany({
        data: [
          {
            reference: generateReference('LOUT'),
            liquidityAccountId: lockedSender.id,
            type: CashMovementType.INTERNAL_LIQUIDITY_OUT,
            amountDeltaMinor: -amount,
            balanceAfterMinor: senderNewBalance,
            transactionGroupId: groupId,
            liquidityRequestId: req.id,
            sourceOrDest: `Vers ${receiverUser.firstName} ${receiverUser.lastName}`,
            externalFeeMinor: req.externalFeeMinor,
            reason: `Transfert interne ${req.reference}`,
            actorId: actor.id,
          },
          {
            reference: generateReference('LIN'),
            liquidityAccountId: lockedReceiver.id,
            type: CashMovementType.INTERNAL_LIQUIDITY_IN,
            amountDeltaMinor: amount,
            balanceAfterMinor: receiverNewBalance,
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

      await this.notifications.notifyAllOwners(
        {
          category: NotificationCategory.LIQUIDITY_REQUEST,
          severity: NotificationSeverity.SUCCESS,
          title: `Transfert interne finalisé (${req.reference})`,
          message: `${amount.toString()} ${req.currencyCode} (${req.paymentMethod.name}) transférés entre ${senderUser.firstName} et ${receiverUser.firstName}.`,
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
    });
  }

  /**
   * Contestation -> litige bloque jusqu'a arbitrage du proprietaire (Section 10.4).
   */
  async openDispute(
    requestId: string,
    reason: string,
    actor: AuthenticatedUser,
  ) {
    if (!reason || reason.trim().length < 5) {
      throw new BadRequestException('Veuillez décrire le motif du litige');
    }

    return this.prisma.$transaction(async (tx) => {
      const req = await tx.liquidityRequest.findUnique({ where: { id: requestId } });
      if (!req) throw new NotFoundException('Demande introuvable');
      if (
        actor.id !== req.requesterOperatorId &&
        actor.id !== req.targetOperatorId
      ) {
        throw new ForbiddenException('Accès refusé');
      }

      await tx.liquidityRequest.update({
        where: { id: req.id },
        data: { status: LiquidityRequestStatus.DISPUTED },
      });

      const dispute = await tx.dispute.create({
        data: {
          reference: generateReference('DSP'),
          liquidityRequestId: req.id,
          openedById: actor.id,
          reason: reason.trim(),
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
          reason,
        },
        tx,
      );

      return dispute;
    });
  }

  async resolveDispute(
    disputeId: string,
    dto: { decision: 'CONFIRM' | 'CANCEL'; resolutionNote: string },
    actor: AuthenticatedUser,
  ) {
    return this.prisma.$transaction(async (tx) => {
      const dispute = await tx.dispute.findUnique({
        where: { id: disputeId },
        include: { liquidityRequest: true },
      });
      if (!dispute) throw new NotFoundException('Litige introuvable');
      if (dispute.status !== DisputeStatus.OPEN && dispute.status !== DisputeStatus.UNDER_INVESTIGATION) {
        throw new ConflictException('Ce litige est déjà résolu');
      }

      const req = dispute.liquidityRequest;
      if (req && req.agreedAmountMinor) {
        const senderUser = await tx.user.findUniqueOrThrow({
          where: { id: req.targetOperatorId },
        });
        const senderAcc = await tx.liquidityAccount.findUnique({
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

        if (dto.decision === 'CANCEL' && senderAcc) {
          // Liberer la reservation sans crediter le destinataire
          await tx.liquidityAccount.update({
            where: { id: senderAcc.id },
            data: {
              reservedBalanceMinor:
                senderAcc.reservedBalanceMinor >= req.agreedAmountMinor
                  ? senderAcc.reservedBalanceMinor - req.agreedAmountMinor
                  : 0n,
            },
          });
          await tx.fundReservation.updateMany({
            where: { referenceId: req.id, status: ReservationStatus.ACTIVE },
            data: { status: ReservationStatus.RELEASED, releasedAt: new Date() },
          });
          await tx.liquidityRequest.update({
            where: { id: req.id },
            data: { status: LiquidityRequestStatus.CANCELLED },
          });
        } else if (dto.decision === 'CONFIRM' && senderAcc) {
          const receiverUser = await tx.user.findUniqueOrThrow({
            where: { id: req.requesterOperatorId },
          });
          const receiverAcc = await tx.liquidityAccount.findUniqueOrThrow({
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
          const amt = req.agreedAmountMinor;
          const groupId = randomUUID();

          await tx.liquidityAccount.update({
            where: { id: senderAcc.id },
            data: {
              calculatedBalanceMinor: senderAcc.calculatedBalanceMinor - amt,
              reservedBalanceMinor:
                senderAcc.reservedBalanceMinor >= amt
                  ? senderAcc.reservedBalanceMinor - amt
                  : 0n,
            },
          });
          await tx.liquidityAccount.update({
            where: { id: receiverAcc.id },
            data: {
              calculatedBalanceMinor: receiverAcc.calculatedBalanceMinor + amt,
            },
          });
          await tx.fundReservation.updateMany({
            where: { referenceId: req.id, status: ReservationStatus.ACTIVE },
            data: { status: ReservationStatus.CONSUMED, releasedAt: new Date() },
          });
          await tx.cashMovement.createMany({
            data: [
              {
                reference: generateReference('LOUT'),
                liquidityAccountId: senderAcc.id,
                type: CashMovementType.INTERNAL_LIQUIDITY_OUT,
                amountDeltaMinor: -amt,
                balanceAfterMinor: senderAcc.calculatedBalanceMinor - amt,
                transactionGroupId: groupId,
                liquidityRequestId: req.id,
                reason: `Arbitrage litige ${dispute.reference}`,
                actorId: actor.id,
              },
              {
                reference: generateReference('LIN'),
                liquidityAccountId: receiverAcc.id,
                type: CashMovementType.INTERNAL_LIQUIDITY_IN,
                amountDeltaMinor: amt,
                balanceAfterMinor: receiverAcc.calculatedBalanceMinor + amt,
                transactionGroupId: groupId,
                liquidityRequestId: req.id,
                reason: `Arbitrage litige ${dispute.reference}`,
                actorId: actor.id,
              },
            ],
          });
          await tx.liquidityRequest.update({
            where: { id: req.id },
            data: { status: LiquidityRequestStatus.FINALIZED, finalizedAt: new Date() },
          });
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
          resolutionNote: dto.resolutionNote.trim(),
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
    });
  }
}
