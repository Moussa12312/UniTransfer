import { Injectable, Logger, Optional } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import {
  LiquidityRequestStatus,
  NotificationCategory,
  NotificationSeverity,
  ReservationStatus,
  TicketStatus,
  TransferStatus,
} from '@prisma/client';
import { PrismaService } from '../../common/prisma/prisma.service';
import { NotificationsService } from '../notifications/notifications.service';

/**
 * Tache planifiee d'expiration automatique & nettoyage (Audit H10).
 * - Expire les tickets de retrait arrives a echeance et remet le transfert en AVAILABLE_FOR_PAYOUT.
 * - Expire les demandes de liquidites arrivees a echeance et libere atomiquement les reservations.
 * - Purge les cles d'idempotence expirees et les vieilles sessions revoquees/expirees.
 */
@Injectable()
export class ExpiryService {
  private readonly logger = new Logger(ExpiryService.name);
  private isRunning = false;

  constructor(
    private readonly prisma: PrismaService,
    @Optional() private readonly notifications?: NotificationsService,
  ) {}

  @Cron('*/1 * * * *')
  async runExpirySweep(): Promise<void> {
    if (this.isRunning) return;
    this.isRunning = true;
    try {
      const [expiredTickets, expiredRequests] = await Promise.all([
        this.expireWithdrawalTickets(),
        this.expireLiquidityRequests(),
      ]);
      await this.purgeExpiredSecurityArtifacts();

      if (expiredTickets > 0 || expiredRequests > 0) {
        this.logger.log(
          `Expiry sweep: ${expiredTickets} ticket(s) expiré(s), ${expiredRequests} demande(s) de liquidités expirée(s).`,
        );
      }
    } catch (err) {
      this.logger.error(
        `Erreur pendant le sweep d'expiration: ${err instanceof Error ? err.message : String(err)}`,
      );
    } finally {
      this.isRunning = false;
    }
  }

  async expireWithdrawalTickets(): Promise<number> {
    const now = new Date();
    const candidates = await this.prisma.withdrawalTicket.findMany({
      where: {
        status: { in: [TicketStatus.VALID, TicketStatus.PRESENTED_VALIDATED] },
        expiresAt: { lt: now },
      },
      select: { id: true, transferId: true, code: true, issuerOperatorId: true },
      take: 50,
    });

    let count = 0;
    for (const candidate of candidates) {
      try {
        const processed = await this.prisma.$transaction(async (tx) => {
          await tx.$queryRaw`
            SELECT id FROM "Transfer" WHERE id = ${candidate.transferId} FOR UPDATE
          `;

          const ticket = await tx.withdrawalTicket.findUnique({
            where: { id: candidate.id },
            include: { transfer: { select: { id: true, status: true } } },
          });
          if (
            !ticket ||
            ticket.expiresAt >= now ||
            (ticket.status !== TicketStatus.VALID &&
              ticket.status !== TicketStatus.PRESENTED_VALIDATED)
          ) {
            return false;
          }

          await tx.withdrawalTicket.update({
            where: { id: ticket.id },
            data: { status: TicketStatus.EXPIRED },
          });

          if (
            ticket.transfer.status === TransferStatus.TICKET_ISSUED ||
            ticket.transfer.status === TransferStatus.TICKET_VALIDATED
          ) {
            await tx.transfer.update({
              where: { id: ticket.transferId },
              data: { status: TransferStatus.AVAILABLE_FOR_PAYOUT },
            });
            await tx.transferEvent.create({
              data: {
                transferId: ticket.transferId,
                fromStatus: ticket.transfer.status,
                toStatus: TransferStatus.AVAILABLE_FOR_PAYOUT,
                // Re-Audit N19 : acteur systeme (null) et non l'operateur emetteur
                actorId: null,
                reason: `[Système] Ticket ${candidate.code} expiré automatiquement — transfert remis disponible`,
              },
            });
          }

          return true;
        });
        if (processed) count++;
      } catch (err) {
        this.logger.warn(
          `Impossible d'expirer le ticket ${candidate.id}: ${err instanceof Error ? err.message : String(err)}`,
        );
      }
    }
    return count;
  }

  async expireLiquidityRequests(): Promise<number> {
    const now = new Date();
    const candidates = await this.prisma.liquidityRequest.findMany({
      where: {
        status: {
          in: [
            LiquidityRequestStatus.SENT,
            LiquidityRequestStatus.PARTIAL_PROPOSED,
            LiquidityRequestStatus.ACCEPTED_RESERVED,
          ],
        },
        expiresAt: { lt: now },
      },
      select: { id: true, reference: true, requesterOperatorId: true, targetOperatorId: true },
      take: 50,
    });

    let count = 0;
    for (const candidate of candidates) {
      try {
        const processed = await this.prisma.$transaction(async (tx) => {
          await tx.$queryRaw`
            SELECT id FROM "LiquidityRequest" WHERE id = ${candidate.id} FOR UPDATE
          `;

          const req = await tx.liquidityRequest.findUnique({
            where: { id: candidate.id },
          });
          if (
            !req ||
            !req.expiresAt ||
            req.expiresAt >= now ||
            (req.status !== LiquidityRequestStatus.SENT &&
              req.status !== LiquidityRequestStatus.PARTIAL_PROPOSED &&
              req.status !== LiquidityRequestStatus.ACCEPTED_RESERVED)
          ) {
            return false;
          }

          const activeReservations = await tx.fundReservation.findMany({
            where: {
              referenceId: req.id,
              status: ReservationStatus.ACTIVE,
            },
          });

          for (const res of activeReservations) {
            await tx.$queryRaw`
              SELECT id FROM "LiquidityAccount" WHERE id = ${res.liquidityAccountId} FOR UPDATE
            `;
            await tx.liquidityAccount.update({
              where: { id: res.liquidityAccountId },
              data: { reservedBalanceMinor: { decrement: res.amountMinor } },
            });
            await tx.fundReservation.update({
              where: { id: res.id },
              data: { status: ReservationStatus.RELEASED, releasedAt: now },
            });
          }

          await tx.liquidityRequest.update({
            where: { id: req.id },
            data: { status: LiquidityRequestStatus.EXPIRED },
          });

          return true;
        });
        if (processed) {
          count++;
          // Re-Audit N19 : notifier le demandeur de liquidites de l'expiration automatique
          if (this.notifications) {
            void this.notifications.notifyUser({
              userId: candidate.requesterOperatorId,
              category: NotificationCategory.LIQUIDITY_REQUEST,
              severity: NotificationSeverity.WARNING,
              title: `Demande de liquidités expirée (${candidate.reference})`,
              message:
                'Le délai de confirmation a expiré. Les éventuelles réservations ont été automatiquement libérées.',
              targetUrl: '/operator/cashbox',
            });
          }
        }
      } catch (err) {
        this.logger.warn(
          `Impossible d'expirer la demande de liquidités ${candidate.id}: ${err instanceof Error ? err.message : String(err)}`,
        );
      }
    }
    return count;
  }

  async purgeExpiredSecurityArtifacts(): Promise<void> {
    const now = new Date();
    const sevenDaysAgo = new Date(Date.now() - 7 * 24 * 3600 * 1000);

    await Promise.all([
      this.prisma.idempotencyKey.deleteMany({
        where: { expiresAt: { lt: now } },
      }),
      this.prisma.userSession.deleteMany({
        where: {
          OR: [
            { expiresAt: { lt: sevenDaysAgo } },
            { revokedAt: { lt: sevenDaysAgo } },
          ],
        },
      }),
    ]);
  }
}
