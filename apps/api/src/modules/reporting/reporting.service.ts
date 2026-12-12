import { Injectable } from '@nestjs/common';
import {
  DisputeStatus,
  LiquidityRequestStatus,
  TransferStatus,
  UserRole,
} from '@prisma/client';
import { AuthenticatedUser } from '../../common/decorators/current-user.decorator';
import { PrismaService } from '../../common/prisma/prisma.service';

/**
 * Echappement anti-CSV Injection (Audit M4) :
 * Prefixe par une apostrophe toute cellule commencant par =, +, -, @, \t ou \r
 * et double les guillemets internes.
 */
export function escapeCsvCell(raw: string | number | bigint | null | undefined): string {
  const str = String(raw ?? '').replace(/\r?\n/g, ' ');
  const safe = /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
  const escaped = safe.replace(/"/g, '""');
  return `"${escaped}"`;
}

@Injectable()
export class ReportingService {
  constructor(private readonly prisma: PrismaService) {}

  async getOwnerDashboardSummary(
    ownerId: string,
    filters?: { countryId?: string },
  ) {
    const startOfToday = new Date();
    startOfToday.setUTCHours(0, 0, 0, 0);

    const countryFilter = filters?.countryId
      ? {
          OR: [
            { originCountryId: filters.countryId },
            { destinationCountryId: filters.countryId },
          ],
        }
      : {};

    const [
      totalTransfers,
      todayTransfers,
      statusGroups,
      activeOperatorsCount,
      openDisputesCount,
      unreadNotificationsCount,
      liquidityAccounts,
      sentByOriginCurrency,
      paidByDestCurrency,
      recentTransfers,
    ] = await Promise.all([
      this.prisma.transfer.count({ where: countryFilter }),
      this.prisma.transfer.count({
        where: { ...countryFilter, createdAt: { gte: startOfToday } },
      }),
      this.prisma.transfer.groupBy({
        by: ['status'],
        where: countryFilter,
        _count: { _all: true },
      }),
      this.prisma.user.count({
        where: {
          role: UserRole.OPERATOR,
          status: 'ACTIVE',
          ...(filters?.countryId ? { countryId: filters.countryId } : {}),
        },
      }),
      this.prisma.dispute.count({
        where: { status: { in: [DisputeStatus.OPEN, DisputeStatus.UNDER_INVESTIGATION] } },
      }),
      // Filtre sur l'utilisateur courant (Audit H9)
      this.prisma.notification.count({
        where: { readAt: null, userId: ownerId },
      }),
      this.prisma.liquidityAccount.findMany({
        where: {
          isActive: true,
          ...(filters?.countryId ? { countryId: filters.countryId } : {}),
        },
        include: { country: true, currency: true, paymentMethod: true },
      }),
      // Agregation SQL directe par devise (Audit H9 — plus de chargement complet en memoire)
      this.prisma.transferFinancialSnapshot.groupBy({
        by: ['originCurrencyCode'],
        where: {
          transfer: {
            ...countryFilter,
            status: { not: TransferStatus.CANCELLED },
          },
        },
        _sum: {
          principalOriginMinor: true,
          feeOriginMinor: true,
          commissionOriginMinor: true,
        },
      }),
      this.prisma.transferFinancialSnapshot.groupBy({
        by: ['destinationCurrencyCode'],
        where: {
          transfer: {
            ...countryFilter,
            status: TransferStatus.PAID,
          },
        },
        _sum: {
          netPayoutDestMinor: true,
        },
      }),
      this.prisma.transfer.findMany({
        where: countryFilter,
        include: {
          corridor: true,
          sender: true,
          beneficiary: true,
          financialSnapshot: true,
        },
        orderBy: { createdAt: 'desc' },
        take: 10,
      }),
    ]);

    const statusCounts: Record<string, number> = {};
    for (const g of statusGroups) {
      statusCounts[g.status] = g._count._all;
    }

    const lowBalanceAlerts = liquidityAccounts.filter(
      (a) =>
        a.lowBalanceAlertMinor > 0n &&
        a.calculatedBalanceMinor - a.reservedBalanceMinor <= a.lowBalanceAlertMinor,
    );

    // Agregation reelle par devise (sans jamais melanger les devises)
    const financialsByCurrency: Record<
      string,
      {
        currencyCode: string;
        sentPrincipalMinor: bigint;
        feesMinor: bigint;
        commissionsMinor: bigint;
        paidVolumeMinor: bigint;
      }
    > = {};

    for (const g of sentByOriginCurrency) {
      financialsByCurrency[g.originCurrencyCode] = {
        currencyCode: g.originCurrencyCode,
        sentPrincipalMinor: g._sum.principalOriginMinor ?? 0n,
        feesMinor: g._sum.feeOriginMinor ?? 0n,
        commissionsMinor: g._sum.commissionOriginMinor ?? 0n,
        paidVolumeMinor: 0n,
      };
    }

    for (const g of paidByDestCurrency) {
      if (!financialsByCurrency[g.destinationCurrencyCode]) {
        financialsByCurrency[g.destinationCurrencyCode] = {
          currencyCode: g.destinationCurrencyCode,
          sentPrincipalMinor: 0n,
          feesMinor: 0n,
          commissionsMinor: 0n,
          paidVolumeMinor: 0n,
        };
      }
      financialsByCurrency[g.destinationCurrencyCode].paidVolumeMinor =
        g._sum.netPayoutDestMinor ?? 0n;
    }

    // Liquidites disponibles par devise
    const liquidityByCurrency: Record<
      string,
      {
        currencyCode: string;
        symbol: string;
        decimals: number;
        totalAvailableMinor: bigint;
        totalReservedMinor: bigint;
      }
    > = {};
    for (const acc of liquidityAccounts) {
      if (!liquidityByCurrency[acc.currencyCode]) {
        liquidityByCurrency[acc.currencyCode] = {
          currencyCode: acc.currencyCode,
          symbol: acc.currency.symbol,
          decimals: acc.currency.decimals,
          totalAvailableMinor: 0n,
          totalReservedMinor: 0n,
        };
      }
      liquidityByCurrency[acc.currencyCode].totalAvailableMinor +=
        acc.calculatedBalanceMinor - acc.reservedBalanceMinor;
      liquidityByCurrency[acc.currencyCode].totalReservedMinor +=
        acc.reservedBalanceMinor;
    }

    return {
      kpis: {
        totalTransfers,
        todayTransfers,
        pendingTransfers:
          (statusCounts[TransferStatus.AVAILABLE_FOR_PAYOUT] ?? 0) +
          (statusCounts[TransferStatus.PENDING_DESTINATION_SETTLEMENT] ?? 0) +
          (statusCounts[TransferStatus.TICKET_ISSUED] ?? 0) +
          (statusCounts[TransferStatus.TICKET_VALIDATED] ?? 0),
        paidTransfers: statusCounts[TransferStatus.PAID] ?? 0,
        blockedOrReviewTransfers: statusCounts[TransferStatus.UNDER_REVIEW] ?? 0,
        activeOperatorsCount,
        openDisputesCount,
        lowBalanceAlertsCount: lowBalanceAlerts.length,
        unreadNotificationsCount,
      },
      statusCounts,
      financialsByCurrency: Object.values(financialsByCurrency),
      liquidityByCurrency: Object.values(liquidityByCurrency),
      recentTransfers,
    };
  }

  async getOperatorHomeSummary(user: AuthenticatedUser) {
    const [accounts, notifications, unreadCount, pendingPayouts, pendingLiquidity, recentTransfers] =
      await Promise.all([
        this.prisma.liquidityAccount.findMany({
          where: { operatorId: user.id, isActive: true },
          include: { paymentMethod: true, currency: true },
          orderBy: { paymentMethod: { name: 'asc' } },
        }),
        this.prisma.notification.findMany({
          where: { userId: user.id },
          orderBy: { createdAt: 'desc' },
          take: 5,
        }),
        this.prisma.notification.count({
          where: { userId: user.id, readAt: null },
        }),
        user.countryId
          ? this.prisma.transfer.findMany({
              where: {
                destinationCountryId: user.countryId,
                status: {
                  in: [
                    TransferStatus.AVAILABLE_FOR_PAYOUT,
                    TransferStatus.TICKET_VALIDATED,
                  ],
                },
              },
              include: { beneficiary: true, financialSnapshot: true, corridor: true },
              orderBy: { createdAt: 'desc' },
              take: 5,
            })
          : [],
        this.prisma.liquidityRequest.findMany({
          where: {
            OR: [{ requesterOperatorId: user.id }, { targetOperatorId: user.id }],
            status: {
              in: [
                LiquidityRequestStatus.SENT,
                LiquidityRequestStatus.PARTIAL_PROPOSED,
                LiquidityRequestStatus.ACCEPTED_RESERVED,
                LiquidityRequestStatus.HANDOVER_DECLARED,
              ],
            },
          },
          include: {
            requesterOperator: { select: { firstName: true, lastName: true } },
            targetOperator: { select: { firstName: true, lastName: true } },
            paymentMethod: { include: { currency: true } },
          },
          orderBy: { createdAt: 'desc' },
          take: 5,
        }),
        this.prisma.transfer.findMany({
          where: {
            OR: [
              { originOperatorId: user.id },
              { payout: { operatorId: user.id } },
            ],
          },
          include: { beneficiary: true, sender: true, financialSnapshot: true },
          orderBy: { createdAt: 'desc' },
          take: 5,
        }),
      ]);

    const enrichedAccounts = accounts.map((a) => ({
      ...a,
      availableBalanceMinor: a.calculatedBalanceMinor - a.reservedBalanceMinor,
      isLowBalance:
        a.lowBalanceAlertMinor > 0n &&
        a.calculatedBalanceMinor - a.reservedBalanceMinor <= a.lowBalanceAlertMinor,
    }));

    return {
      cashbox: {
        accounts: enrichedAccounts,
      },
      notifications: {
        items: notifications,
        unreadCount,
      },
      pendingPayouts,
      pendingLiquidity,
      recentTransfers,
    };
  }

  async exportTransfersCsv(): Promise<string> {
    const transfers = await this.prisma.transfer.findMany({
      include: {
        corridor: true,
        sender: true,
        beneficiary: true,
        financialSnapshot: true,
        originOperator: { select: { firstName: true, lastName: true } },
      },
      orderBy: { createdAt: 'desc' },
      take: 1000,
    });

    const header = [
      'Reference',
      'Date',
      'Corridor',
      'Statut',
      'Expediteur',
      'Beneficiaire',
      'DeviseOrigine',
      'PrincipalOrigine',
      'FraisOrigine',
      'CommissionOrigine',
      'Taux',
      'DeviseDest',
      'NetBeneficiaire',
      'OperateurOrigine',
    ].join(';');

    const lines = transfers.map((t) => {
      const s = t.financialSnapshot;
      return [
        escapeCsvCell(t.reference),
        escapeCsvCell(t.createdAt.toISOString()),
        escapeCsvCell(t.corridor.name),
        escapeCsvCell(t.status),
        escapeCsvCell(`${t.sender.firstName} ${t.sender.lastName}`),
        escapeCsvCell(`${t.beneficiary.firstName} ${t.beneficiary.lastName}`),
        escapeCsvCell(s?.originCurrencyCode ?? ''),
        escapeCsvCell(s?.principalOriginMinor.toString() ?? ''),
        escapeCsvCell(s?.feeOriginMinor.toString() ?? ''),
        escapeCsvCell(s?.commissionOriginMinor.toString() ?? ''),
        escapeCsvCell(s?.exchangeRate.toString() ?? ''),
        escapeCsvCell(s?.destinationCurrencyCode ?? ''),
        escapeCsvCell(s?.netPayoutDestMinor.toString() ?? ''),
        escapeCsvCell(`${t.originOperator.firstName} ${t.originOperator.lastName}`),
      ].join(';');
    });

    return [header, ...lines].join('\n');
  }
}
