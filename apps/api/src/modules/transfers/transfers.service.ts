import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import {
  CashMovementType,
  CorridorStatus,
  NotificationCategory,
  NotificationSeverity,
  TicketStatus,
  TransferStatus,
  UserRole,
  WithdrawalMode,
} from '@prisma/client';
import {
  calculateTransferQuote,
  canTransitionTicket,
  canTransitionTransfer,
  formatMoneyDisplay,
  TRANSFER_STATUS,
  TICKET_STATUS,
} from '@unitransfer/shared';
import * as QRCode from 'qrcode';
import { z } from 'zod';
import { AuthenticatedUser } from '../../common/decorators/current-user.decorator';
import { PrismaService } from '../../common/prisma/prisma.service';
import {
  decryptAesGcm,
  encryptAesGcm,
  sha256Hex,
  signQuoteToken,
  verifyQuoteToken,
} from '../../common/utils/crypto.util';
import { parseLimit } from '../../common/utils/pagination.util';
import {
  generateReference,
  generateTicketCode,
} from '../../common/utils/reference.util';
import { validateWithZod } from '../../common/utils/zod.util';
import { AuditService } from '../audit/audit.service';
import { NotificationsService } from '../notifications/notifications.service';
import { WhatsAppCloudService } from '../notifications/whatsapp-cloud.service';
import {
  buildTransferReceiptPdf,
  buildWithdrawalTicketPdf,
} from './receipt-pdf.builder';

const QUOTE_TTL_MS = 5 * 60_000;

const partySchema = z.object({
  firstName: z.string().trim().min(1, 'Prénom requis').max(80),
  lastName: z.string().trim().min(1, 'Nom requis').max(80),
  phone: z.string().trim().min(5, 'Téléphone requis').max(30),
  idType: z.string().trim().max(40).optional(),
  idNumber: z.string().trim().max(60).optional(),
});

const quoteRequestSchema = z.object({
  corridorId: z.string().uuid('Corridor invalide'),
  principalOriginMinor: z.string().regex(/^\d+$/, 'Montant en unités mineures invalide'),
});

const createTransferSchema = z.object({
  corridorId: z.string().uuid('Corridor invalide'),
  principalOriginMinor: z.string().regex(/^\d+$/, 'Montant invalide'),
  originPaymentMethodId: z.string().uuid('Moyen de paiement invalide'),
  plannedDestPaymentMethodId: z.string().uuid().optional().nullable(),
  withdrawalMode: z.nativeEnum(WithdrawalMode),
  sender: partySchema,
  beneficiary: partySchema,
  confirmFundsReceived: z.boolean(),
  notes: z.string().trim().max(500).optional(),
  // Re-Audit N7 : le jeton de devis signe est desormais strictement obligatoire
  quoteToken: z.string().min(10, 'Jeton de devis signé obligatoire').max(2048),
});

const executePayoutSchema = z.object({
  paymentMethodId: z.string().uuid('Moyen de paiement invalide'),
  beneficiaryIdVerified: z.boolean(),
  beneficiaryIdType: z.string().trim().max(40).optional(),
  beneficiaryIdNumber: z.string().trim().max(60).optional(),
  proofReference: z.string().trim().max(120).optional(),
  switchReason: z.string().trim().max(250).optional(),
  beneficiaryConsentToSwitch: z.boolean().optional(),
  ticketCode: z.string().trim().max(40).optional(),
});

function normalizeIdNumber(value: string): string {
  return value.replace(/[\s-]+/g, '').toUpperCase();
}

function encryptIdNumberAtRest(raw: string | undefined): string | undefined {
  const cleaned = raw?.trim();
  if (!cleaned) return undefined;
  return `enc:${encryptAesGcm(cleaned)}`;
}

function decryptIdNumberSafe(stored: string | null | undefined): string | null {
  if (!stored) return null;
  if (stored.startsWith('enc:')) {
    try {
      return decryptAesGcm(stored.slice(4));
    } catch {
      return null;
    }
  }
  return stored;
}

function maskIdNumber(value: string | null | undefined): string | null {
  const plain = decryptIdNumberSafe(value);
  if (!plain) return null;
  const trimmed = plain.trim();
  if (trimmed.length <= 4) return '****';
  return `${'*'.repeat(Math.min(trimmed.length - 4, 8))}${trimmed.slice(-4)}`;
}

function formatIdNumberForRole(
  value: string | null | undefined,
  role: UserRole,
): string | null {
  if (role === UserRole.OWNER) return decryptIdNumberSafe(value);
  if (role === UserRole.OPERATOR) return maskIdNumber(value);
  throw new ForbiddenException('Accès refusé à cette donnée');
}

@Injectable()
export class TransfersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly notifications: NotificationsService,
    private readonly whatsapp?: WhatsAppCloudService,
  ) {}

  private assertBusinessRole(user?: AuthenticatedUser) {
    if (user && user.role !== UserRole.OWNER && user.role !== UserRole.OPERATOR) {
      throw new ForbiddenException(
        'Accès réservé aux rôles métier (Propriétaire / Opérateur)',
      );
    }
  }

  private async computeQuote(
    corridorIdInput: string,
    principalOriginMinorInput: string,
  ) {
    const { corridorId, principalOriginMinor: principalOriginMinorStr } =
      validateWithZod(quoteRequestSchema, {
        corridorId: corridorIdInput,
        principalOriginMinor: principalOriginMinorInput,
      });
    const corridor = await this.prisma.corridor.findUnique({
      where: { id: corridorId },
      include: {
        originCountry: true,
        destinationCountry: true,
        exchangeRates: {
          where: { isActive: true },
          orderBy: { effectiveFrom: 'desc' },
          take: 1,
        },
        feeRules: {
          where: { isActive: true },
          orderBy: { effectiveFrom: 'desc' },
          take: 1,
        },
      },
    });
    if (!corridor) throw new NotFoundException('Corridor introuvable');
    if (corridor.status !== CorridorStatus.ACTIVE) {
      throw new BadRequestException('Ce corridor est actuellement suspendu ou fermé');
    }

    const rateRec = corridor.exchangeRates[0];
    const feeRec = corridor.feeRules[0];
    if (!rateRec || !feeRec) {
      throw new BadRequestException(
        'Taux de change ou règle de frais manquante sur ce corridor',
      );
    }

    const [originCurrency, destCurrency] = await Promise.all([
      this.prisma.currency.findUniqueOrThrow({
        where: { code: corridor.originCurrencyCode },
      }),
      this.prisma.currency.findUniqueOrThrow({
        where: { code: corridor.destinationCurrencyCode },
      }),
    ]);

    const principalOriginMinor = BigInt(principalOriginMinorStr);
    if (
      principalOriginMinor < corridor.minAmountOriginMinor ||
      principalOriginMinor > corridor.maxAmountOriginMinor
    ) {
      throw new BadRequestException(
        `Le montant doit être compris entre ${formatMoneyDisplay(corridor.minAmountOriginMinor, originCurrency.decimals, originCurrency.symbol)} et ${formatMoneyDisplay(corridor.maxAmountOriginMinor, originCurrency.decimals, originCurrency.symbol)}`,
      );
    }

    const calc = calculateTransferQuote({
      principalOriginMinor,
      originDecimals: originCurrency.decimals,
      destinationDecimals: destCurrency.decimals,
      exchangeRate: rateRec.rate.toString(),
      feeFixedOriginMinor: feeRec.feeFixedOriginMinor,
      feePercentBps: feeRec.feePercentBps,
      commissionFixedOriginMinor: feeRec.commissionFixedOriginMinor,
      commissionPercentBps: feeRec.commissionPercentBps,
    });

    const quoteExpiresAt = new Date(Date.now() + QUOTE_TTL_MS);
    const quoteToken = signQuoteToken({
      corridorId: corridor.id,
      principalOriginMinor: calc.principalOriginMinor.toString(),
      rateVersionId: rateRec.id,
      feeRuleVersionId: feeRec.id,
      netPayoutDestinationMinor: calc.netPayoutDestinationMinor.toString(),
      exp: quoteExpiresAt.getTime(),
    });

    return {
      corridorId: corridor.id,
      corridorName: corridor.name,
      originCurrency,
      destinationCurrency: destCurrency,
      rateVersionId: rateRec.id,
      feeRuleVersionId: feeRec.id,
      allowedWithdrawalModes: corridor.allowedWithdrawalModes,
      quoteToken,
      quoteExpiresAt: quoteExpiresAt.toISOString(),
      ...calc,
    };
  }

  async quote(
    corridorIdInput: string,
    principalOriginMinorInput: string,
    actor?: AuthenticatedUser,
  ) {
    this.assertBusinessRole(actor);
    const full = await this.computeQuote(
      corridorIdInput,
      principalOriginMinorInput,
    );
    // M3 : ne pas exposer la marge/commission du proprietaire aux operateurs
    if (actor?.role === UserRole.OPERATOR) {
      const { commissionOriginMinor: _hidden, ...operatorQuote } = full;
      return operatorQuote;
    }
    return full;
  }

  async createTransfer(
    rawDto: unknown,
    actor: AuthenticatedUser,
    idempotencyKey?: string,
  ) {
    this.assertBusinessRole(actor);
    const dto = validateWithZod(createTransferSchema, rawDto);

    if (!dto.confirmFundsReceived) {
      throw new BadRequestException(
        "L'opérateur doit confirmer la réception effective des fonds avant création",
      );
    }
    if (!actor.agencyId || !actor.countryId) {
      throw new ForbiddenException(
        'Votre compte doit être rattaché à un pays et une agence pour créer un transfert',
      );
    }

    const endpoint = 'POST /transfers';
    const requestHash = sha256Hex(JSON.stringify(dto));

    const quote = await this.computeQuote(dto.corridorId, dto.principalOriginMinor);

    // Verification cryptographique OBLIGATOIRE du devis signe (Audit H2 + Re-Audit N7)
    const verifiedQuote = verifyQuoteToken(dto.quoteToken);
    const matches =
      verifiedQuote !== null &&
      verifiedQuote.corridorId === quote.corridorId &&
      verifiedQuote.principalOriginMinor === quote.principalOriginMinor.toString() &&
      verifiedQuote.rateVersionId === quote.rateVersionId &&
      verifiedQuote.feeRuleVersionId === quote.feeRuleVersionId &&
      verifiedQuote.netPayoutDestinationMinor ===
        quote.netPayoutDestinationMinor.toString();

    if (!matches) {
      throw new ConflictException({
        code: 'QUOTE_EXPIRED',
        message:
          'Le devis a expiré ou les conditions tarifaires ont changé. Veuillez recalculer le devis avant de valider.',
      });
    }
    const corridor = await this.prisma.corridor.findUniqueOrThrow({
      where: { id: dto.corridorId },
    });

    if (actor.role === UserRole.OPERATOR && corridor.originCountryId !== actor.countryId) {
      throw new ForbiddenException(
        "Vous ne pouvez initier un transfert que depuis votre pays d'affectation",
      );
    }

    if (!corridor.allowedWithdrawalModes.includes(dto.withdrawalMode)) {
      throw new BadRequestException(
        `Le mode de retrait ${dto.withdrawalMode} n'est pas autorisé sur ce corridor`,
      );
    }

    // Verification que l'operateur est autorise a utiliser le moyen d'origine
    const originMethod = await this.prisma.paymentMethod.findUnique({
      where: { id: dto.originPaymentMethodId },
    });
    if (
      !originMethod ||
      !originMethod.isActive ||
      originMethod.countryId !== corridor.originCountryId ||
      originMethod.currencyCode !== corridor.originCurrencyCode
    ) {
      throw new BadRequestException("Moyen de collecte d'origine invalide ou inactif");
    }

    // M2 : valider plannedDestPaymentMethodId s'il est fourni
    if (dto.plannedDestPaymentMethodId) {
      const plannedDest = await this.prisma.paymentMethod.findUnique({
        where: { id: dto.plannedDestPaymentMethodId },
      });
      if (
        !plannedDest ||
        !plannedDest.isActive ||
        plannedDest.countryId !== corridor.destinationCountryId ||
        plannedDest.currencyCode !== corridor.destinationCurrencyCode
      ) {
        throw new BadRequestException(
          'Moyen de retrait prévu à destination invalide ou inactif',
        );
      }
    }

    if (actor.role === UserRole.OPERATOR) {
      const assigned = await this.prisma.operatorPaymentMethod.findUnique({
        where: {
          userId_paymentMethodId: {
            userId: actor.id,
            paymentMethodId: originMethod.id,
          },
        },
      });
      if (!assigned || !assigned.isActive) {
        throw new ForbiddenException("Vous n'êtes pas autorisé à utiliser ce moyen de paiement");
      }
    }

    const initialStatus = corridor.autoAvailableOnOriginReceipt
      ? TransferStatus.AVAILABLE_FOR_PAYOUT
      : TransferStatus.PENDING_DESTINATION_SETTLEMENT;

    const txOutcome = await this.prisma.$transaction(async (tx) => {
      // Re-Audit N3 : verrou transactionnel atomique sur la cle d'idempotence (anti-double transfert concurrent)
      if (idempotencyKey) {
        const lockKey = `${actor.id}:${endpoint}:${idempotencyKey}`;
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${lockKey}))`;
        const existingKey = await tx.idempotencyKey.findUnique({
          where: {
            actorId_endpoint_key: {
              actorId: actor.id,
              endpoint,
              key: idempotencyKey,
            },
          },
        });
        if (existingKey) {
          if (existingKey.expiresAt > new Date()) {
            if (existingKey.requestHash !== requestHash) {
              throw new UnprocessableEntityException({
                code: 'IDEMPOTENCY_KEY_CONFLICT',
                message:
                  "Cette clé d'idempotence a déjà été utilisée avec des paramètres différents.",
              });
            }
            if (existingKey.responseBody) {
              return { replayed: true as const, body: existingKey.responseBody };
            }
          } else {
            await tx.idempotencyKey.delete({
              where: {
                actorId_endpoint_key: {
                  actorId: actor.id,
                  endpoint,
                  key: idempotencyKey,
                },
              },
            });
          }
        }
      }

      // Verrouiller le compte de liquidite d'origine de l'operateur
      let originAccount = await tx.liquidityAccount.findUnique({
        where: {
          countryId_agencyId_operatorId_currencyCode_paymentMethodId: {
            countryId: actor.countryId!,
            agencyId: actor.agencyId!,
            operatorId: actor.id,
            currencyCode: corridor.originCurrencyCode,
            paymentMethodId: originMethod.id,
          },
        },
      });

      if (!originAccount) {
        originAccount = await tx.liquidityAccount.create({
          data: {
            countryId: actor.countryId!,
            agencyId: actor.agencyId!,
            operatorId: actor.id,
            currencyCode: corridor.originCurrencyCode,
            paymentMethodId: originMethod.id,
          },
        });
      }

      await tx.$queryRaw`
        SELECT id FROM "LiquidityAccount" WHERE id = ${originAccount.id} FOR UPDATE
      `;
      const lockedAcc = await tx.liquidityAccount.findUniqueOrThrow({
        where: { id: originAccount.id },
      });

      const sender = await tx.customerParty.create({
        data: {
          firstName: dto.sender.firstName.trim(),
          lastName: dto.sender.lastName.trim(),
          phone: dto.sender.phone.trim(),
          countryId: corridor.originCountryId,
          idType: dto.sender.idType?.trim(),
          idNumber: encryptIdNumberAtRest(dto.sender.idNumber),
        },
      });

      const beneficiary = await tx.customerParty.create({
        data: {
          firstName: dto.beneficiary.firstName.trim(),
          lastName: dto.beneficiary.lastName.trim(),
          phone: dto.beneficiary.phone.trim(),
          countryId: corridor.destinationCountryId,
          idType: dto.beneficiary.idType?.trim(),
          idNumber: encryptIdNumberAtRest(dto.beneficiary.idNumber),
        },
      });

      const reference = generateReference('UT');
      const now = new Date();

      const transfer = await tx.transfer.create({
        data: {
          reference,
          corridorId: corridor.id,
          originCountryId: corridor.originCountryId,
          destinationCountryId: corridor.destinationCountryId,
          originAgencyId: actor.agencyId!,
          originOperatorId: actor.id,
          senderId: sender.id,
          beneficiaryId: beneficiary.id,
          originPaymentMethodId: originMethod.id,
          plannedDestPaymentMethodId: dto.plannedDestPaymentMethodId ?? null,
          withdrawalMode: dto.withdrawalMode,
          status: initialStatus,
          originReceivedAt: now,
          availableAt:
            initialStatus === TransferStatus.AVAILABLE_FOR_PAYOUT ? now : null,
          notes: dto.notes?.trim(),
          financialSnapshot: {
            create: {
              originCurrencyCode: corridor.originCurrencyCode,
              destinationCurrencyCode: corridor.destinationCurrencyCode,
              originDecimals: quote.originCurrency.decimals,
              destinationDecimals: quote.destinationCurrency.decimals,
              principalOriginMinor: quote.principalOriginMinor,
              feeOriginMinor: quote.feeOriginMinor,
              totalPaidOriginMinor: quote.totalPaidOriginMinor,
              commissionOriginMinor: quote.commissionOriginMinor,
              exchangeRate: quote.exchangeRate,
              grossDestinationMinor: quote.grossDestinationMinor,
              netPayoutDestMinor: quote.netPayoutDestinationMinor,
              exchangeRateId: quote.rateVersionId,
              feeRuleId: quote.feeRuleVersionId,
            },
          },
          events: {
            create: [
              {
                fromStatus: null,
                toStatus: TransferStatus.FUNDS_RECEIVED_ORIGIN,
                actorId: actor.id,
                reason: 'Fonds reçus à l’origine et transfert enregistré',
              },
              {
                fromStatus: TransferStatus.FUNDS_RECEIVED_ORIGIN,
                toStatus: initialStatus,
                actorId: actor.id,
                reason: corridor.autoAvailableOnOriginReceipt
                  ? 'Règle corridor : disponible immédiatement pour retrait'
                  : 'En attente de règlement / mise à disposition à destination',
              },
            ],
          },
        },
        include: {
          corridor: { include: { originCountry: true, destinationCountry: true } },
          sender: true,
          beneficiary: true,
          originPaymentMethod: true,
          plannedDestPaymentMethod: true,
          financialSnapshot: true,
          events: true,
        },
      });

      // Crediter la caisse d'origine du montant total remis par l'expediteur
      const newBalance = lockedAcc.calculatedBalanceMinor + quote.totalPaidOriginMinor;
      await tx.liquidityAccount.update({
        where: { id: lockedAcc.id },
        data: { calculatedBalanceMinor: newBalance },
      });

      await tx.cashMovement.create({
        data: {
          reference: generateReference('MOV'),
          liquidityAccountId: lockedAcc.id,
          type: CashMovementType.TRANSFER_ORIGIN_IN,
          amountDeltaMinor: quote.totalPaidOriginMinor,
          balanceAfterMinor: newBalance,
          transferId: transfer.id,
          sourceOrDest: `Expéditeur: ${sender.firstName} ${sender.lastName}`,
          reason: `Collecte transfert ${transfer.reference}`,
          actorId: actor.id,
        },
      });

      await this.audit.log(
        {
          actorId: actor.id,
          actorRole: actor.role,
          action: 'TRANSFER_CREATED',
          entityType: 'Transfer',
          entityId: transfer.id,
          afterJson: {
            reference: transfer.reference,
            status: transfer.status,
            totalPaidOriginMinor: quote.totalPaidOriginMinor,
            netPayoutDestMinor: quote.netPayoutDestinationMinor,
          },
        },
        tx,
      );

      if (idempotencyKey) {
        const serializedBody = JSON.parse(
          JSON.stringify(transfer, (_k, v) =>
            typeof v === 'bigint' ? v.toString() : v,
          ),
        );
        // Re-Audit N3 : create strict sous verrou advisory (jamais upsert)
        await tx.idempotencyKey.create({
          data: {
            key: idempotencyKey,
            actorId: actor.id,
            endpoint,
            requestHash,
            responseCode: 201,
            responseBody: serializedBody,
            expiresAt: new Date(Date.now() + 24 * 3600 * 1000),
          },
        });
      }

      return { replayed: false as const, transfer };
    }, { timeout: 25000, maxWait: 10000 });

    if (txOutcome.replayed) {
      return txOutcome.body;
    }
    const result = txOutcome.transfer;

    // Notifications, SMS & WhatsApp POST-COMMIT (ne bloque ni ne ralentit la transaction SQL — Audit H6/H9)
    const netFormatted = formatMoneyDisplay(
      quote.netPayoutDestinationMinor,
      quote.destinationCurrency.decimals,
      quote.destinationCurrency.symbol,
    );
    const totalPaidFormatted = formatMoneyDisplay(
      quote.totalPaidOriginMinor,
      quote.originCurrency.decimals,
      quote.originCurrency.symbol,
    );

    void Promise.allSettled([
      this.notifications.logSmsNotification({
        recipient: result.sender.phone,
        templateCode: 'TRANSFER_CREATED_SENDER',
        payloadSummary: `Ref ${result.reference} reçu. Montant net bénéficiaire: ${netFormatted}`,
      }),
      this.notifications.notifyAllOwners({
        category: NotificationCategory.TRANSFER,
        severity: NotificationSeverity.INFO,
        title: `Nouveau transfert ${result.reference}`,
        message: `${actor.firstName} ${actor.lastName} a créé un transfert (${corridor.name}) de ${netFormatted} net.`,
        targetUrl: `/owner/transfers`,
      }),
      this.notifications.notifyCountryOperators(corridor.destinationCountryId, {
        category: NotificationCategory.TRANSFER,
        severity:
          initialStatus === TransferStatus.AVAILABLE_FOR_PAYOUT
            ? NotificationSeverity.SUCCESS
            : NotificationSeverity.INFO,
        title:
          initialStatus === TransferStatus.AVAILABLE_FOR_PAYOUT
            ? `Nouveau transfert disponible (${result.reference})`
            : `Nouveau transfert enregistré (${result.reference})`,
        message: `Montant net à payer : ${netFormatted} (${corridor.name}).`,
        targetUrl: '/operator/payouts',
        excludeUserId: actor.id,
      }),
    ]);

    if (this.whatsapp && result.financialSnapshot) {
      this.whatsapp.dispatchTransferCreated({
        reference: result.reference,
        corridorName: corridor.name,
        senderName: `${result.sender.firstName} ${result.sender.lastName}`,
        senderPhone: result.sender.phone,
        beneficiaryName: `${result.beneficiary.firstName} ${result.beneficiary.lastName}`,
        beneficiaryPhone: result.beneficiary.phone,
        totalPaidFormatted,
        netPayoutFormatted: netFormatted,
        isImmediatelyAvailable: result.status === TransferStatus.AVAILABLE_FOR_PAYOUT,
      });
    }

    return result;
  }

  async listTransfers(
    user: AuthenticatedUser,
    filters?: {
      search?: string;
      status?: TransferStatus;
      corridorId?: string;
      countryId?: string;
      limit?: number;
    },
  ) {
    this.assertBusinessRole(user);
    const take = parseLimit(filters?.limit, 50, 200);
    const search = filters?.search?.trim();

    const scopeWhere =
      user.role === UserRole.OWNER
        ? {}
        : {
            OR: [
              { originOperatorId: user.id },
              ...(user.countryId ? [{ destinationCountryId: user.countryId }] : []),
            ],
          };

    const rows = await this.prisma.transfer.findMany({
      where: {
        AND: [
          scopeWhere,
          ...(filters?.status ? [{ status: filters.status }] : []),
          ...(filters?.corridorId ? [{ corridorId: filters.corridorId }] : []),
          ...(filters?.countryId
            ? [
                {
                  OR: [
                    { originCountryId: filters.countryId },
                    { destinationCountryId: filters.countryId },
                  ],
                },
              ]
            : []),
          ...(search
            ? [
                {
                  OR: [
                    { reference: { contains: search, mode: 'insensitive' as const } },
                    {
                      beneficiary: {
                        OR: [
                          { firstName: { contains: search, mode: 'insensitive' as const } },
                          { lastName: { contains: search, mode: 'insensitive' as const } },
                          { phone: { contains: search, mode: 'insensitive' as const } },
                        ],
                      },
                    },
                    {
                      sender: {
                        OR: [
                          { firstName: { contains: search, mode: 'insensitive' as const } },
                          { lastName: { contains: search, mode: 'insensitive' as const } },
                          { phone: { contains: search, mode: 'insensitive' as const } },
                        ],
                      },
                    },
                    {
                      tickets: {
                        some: { code: { equals: search.toUpperCase() } },
                      },
                    },
                  ],
                },
              ]
            : []),
        ],
      },
      include: {
        corridor: { include: { originCountry: true, destinationCountry: true } },
        sender: true,
        beneficiary: true,
        originOperator: { select: { id: true, firstName: true, lastName: true, operatorCode: true } },
        originAgency: { select: { id: true, code: true, name: true } },
        originPaymentMethod: true,
        plannedDestPaymentMethod: true,
        financialSnapshot: true,
        tickets: {
          select: {
            id: true,
            status: true,
            expiresAt: true,
            createdAt: true,
            ...(user.role === UserRole.OWNER ? { code: true } : {}),
          },
          orderBy: { createdAt: 'desc' },
          take: 3,
        },
        payout: { include: { paymentMethod: true, operator: { select: { firstName: true, lastName: true } } } },
      },
      orderBy: { createdAt: 'desc' },
      take,
    });

    // Re-Audit N16 : dechiffrer cote serveur pour OWNER, masquer pour OPERATOR (jamais enc:...)
    return rows.map((row) => ({
      ...row,
      sender: {
        ...row.sender,
        idNumber: formatIdNumberForRole(row.sender.idNumber, user.role),
      },
      beneficiary: {
        ...row.beneficiary,
        hasRegisteredIdNumber: Boolean(row.beneficiary.idNumber),
        idNumber: formatIdNumberForRole(row.beneficiary.idNumber, user.role),
      },
      payout: row.payout
        ? {
            ...row.payout,
            beneficiaryIdNumber: formatIdNumberForRole(
              row.payout.beneficiaryIdNumber,
              user.role,
            ),
          }
        : null,
    }));
  }

  async getTransferById(id: string, user: AuthenticatedUser) {
    this.assertBusinessRole(user);
    const transfer = await this.prisma.transfer.findUnique({
      where: { id },
      include: {
        corridor: { include: { originCountry: true, destinationCountry: true } },
        sender: true,
        beneficiary: true,
        originAgency: true,
        originOperator: { select: { id: true, firstName: true, lastName: true, operatorCode: true } },
        originPaymentMethod: true,
        plannedDestPaymentMethod: true,
        financialSnapshot: true,
        events: { orderBy: { createdAt: 'asc' } },
        tickets: { orderBy: { createdAt: 'desc' } },
        payout: {
          include: {
            paymentMethod: true,
            agency: true,
            operator: { select: { id: true, firstName: true, lastName: true } },
          },
        },
        paymentMethodChanges: { orderBy: { createdAt: 'desc' } },
      },
    });
    if (!transfer) throw new NotFoundException('Transfert introuvable');

    if (
      user.role === UserRole.OPERATOR &&
      transfer.originOperatorId !== user.id &&
      transfer.destinationCountryId !== user.countryId
    ) {
      throw new ForbiddenException('Accès non autorisé à ce transfert');
    }

    // Re-Audit N8 + N16 : masquer les codes/QR de tickets pour les operateurs en detail,
    // et dechiffrer (OWNER) / masquer (OPERATOR) les numeros de pieces d'identite
    return {
      ...transfer,
      sender: {
        ...transfer.sender,
        idNumber: formatIdNumberForRole(transfer.sender.idNumber, user.role),
      },
      beneficiary: {
        ...transfer.beneficiary,
        hasRegisteredIdNumber: Boolean(transfer.beneficiary.idNumber),
        idNumber: formatIdNumberForRole(transfer.beneficiary.idNumber, user.role),
      },
      tickets:
        user.role === UserRole.OPERATOR
          ? transfer.tickets.map(({ code: _c, qrPayload: _q, ...safeTicket }) => safeTicket)
          : transfer.tickets,
      payout: transfer.payout
        ? {
            ...transfer.payout,
            beneficiaryIdNumber: formatIdNumberForRole(
              transfer.payout.beneficiaryIdNumber,
              user.role,
            ),
          }
        : null,
    };
  }

  async transitionStatus(
    id: string,
    nextStatus: TransferStatus,
    reason: string,
    actor: AuthenticatedUser,
  ) {
    const trimmedReason = String(reason ?? '').trim();
    if (nextStatus === TransferStatus.CANCELLED && trimmedReason.length < 10) {
      throw new BadRequestException(
        "Un motif d'annulation détaillé (10 caractères minimum) est obligatoire",
      );
    }

    return this.prisma.$transaction(
      async (tx) => {
        // Verrou atomique sur le transfert pour eviter toute course annulation <-> paiement (C2)
        const locked = await tx.$queryRaw<Array<{ id: string }>>`
          SELECT id FROM "Transfer" WHERE id = ${id} FOR UPDATE
        `;
        if (locked.length === 0) {
          throw new NotFoundException('Transfert introuvable');
        }

        const transfer = await tx.transfer.findUniqueOrThrow({
          where: { id },
          include: { financialSnapshot: true, payout: true },
        });

        if (transfer.payout || transfer.status === TransferStatus.PAID) {
          throw new ConflictException(
            'Impossible de modifier un transfert déjà payé au bénéficiaire',
          );
        }

        if (
          !canTransitionTransfer(
            transfer.status as (typeof TRANSFER_STATUS)[keyof typeof TRANSFER_STATUS],
            nextStatus as (typeof TRANSFER_STATUS)[keyof typeof TRANSFER_STATUS],
          )
        ) {
          throw new ConflictException(
            `Transition de statut interdite : ${transfer.status} -> ${nextStatus}`,
          );
        }

        // Revoquer/bloquer les tickets actifs si le transfert est annule ou mis en revue (C2)
        if (
          nextStatus === TransferStatus.CANCELLED ||
          nextStatus === TransferStatus.UNDER_REVIEW
        ) {
          await tx.withdrawalTicket.updateMany({
            where: {
              transferId: id,
              status: {
                in: [TicketStatus.VALID, TicketStatus.PRESENTED_VALIDATED],
              },
            },
            data: {
              status:
                nextStatus === TransferStatus.CANCELLED
                  ? TicketStatus.CANCELLED
                  : TicketStatus.BLOCKED,
            },
          });
        }

        // Contre-passation comptable en caisse d'origine en cas d'annulation (H1)
        if (
          nextStatus === TransferStatus.CANCELLED &&
          transfer.financialSnapshot
        ) {
          const snap = transfer.financialSnapshot;
          const originAcc = await tx.liquidityAccount.findUnique({
            where: {
              countryId_agencyId_operatorId_currencyCode_paymentMethodId: {
                countryId: transfer.originCountryId,
                agencyId: transfer.originAgencyId,
                operatorId: transfer.originOperatorId,
                currencyCode: snap.originCurrencyCode,
                paymentMethodId: transfer.originPaymentMethodId,
              },
            },
            include: { currency: true },
          });

          if (originAcc) {
            await tx.$queryRaw`
              SELECT id FROM "LiquidityAccount" WHERE id = ${originAcc.id} FOR UPDATE
            `;
            const lockedOriginAcc = await tx.liquidityAccount.findUniqueOrThrow({
              where: { id: originAcc.id },
              include: { currency: true },
            });
            // Re-Audit N9 : verifier le solde disponible avant remboursement pour eviter P2004 / 500
            const availableOrigin =
              lockedOriginAcc.calculatedBalanceMinor -
              lockedOriginAcc.reservedBalanceMinor;
            if (availableOrigin < snap.totalPaidOriginMinor) {
              throw new ConflictException({
                code: 'INSUFFICIENT_BALANCE_FOR_REFUND',
                message:
                  "Solde disponible insuffisant en caisse d'origine pour rembourser cette annulation. Régularisez d'abord la caisse.",
                requiredMinor: snap.totalPaidOriginMinor.toString(),
                availableMinor: availableOrigin.toString(),
              });
            }

            const updatedAcc = await tx.liquidityAccount.update({
              where: { id: originAcc.id },
              data: {
                calculatedBalanceMinor: { decrement: snap.totalPaidOriginMinor },
              },
            });

            await tx.cashMovement.create({
              data: {
                reference: generateReference('REF'),
                liquidityAccountId: originAcc.id,
                type: CashMovementType.TRANSFER_REFUND_OUT,
                amountDeltaMinor: -snap.totalPaidOriginMinor,
                balanceAfterMinor: updatedAcc.calculatedBalanceMinor,
                transferId: id,
                sourceOrDest: 'Remboursement expéditeur (annulation)',
                reason: `Annulation transfert ${transfer.reference} : ${trimmedReason}`,
                actorId: actor.id,
              },
            });

            const refundFormatted = formatMoneyDisplay(
              snap.totalPaidOriginMinor,
              originAcc.currency.decimals,
              originAcc.currency.symbol,
            );
            await this.notifications.notifyUser(
              {
                userId: transfer.originOperatorId,
                category: NotificationCategory.TRANSFER,
                severity: NotificationSeverity.WARNING,
                title: `Transfert annulé (${transfer.reference})`,
                message: `Contre-passation de ${refundFormatted} effectuée sur votre caisse. Motif : ${trimmedReason}`,
                targetUrl: '/operator/history',
              },
              tx,
            );
          }
        }

        const updated = await tx.transfer.update({
          where: { id },
          data: {
            status: nextStatus,
            ...(nextStatus === TransferStatus.AVAILABLE_FOR_PAYOUT
              ? { availableAt: new Date() }
              : {}),
          },
        });

        await tx.transferEvent.create({
          data: {
            transferId: id,
            fromStatus: transfer.status,
            toStatus: nextStatus,
            actorId: actor.id,
            reason: trimmedReason || `Transition vers ${nextStatus}`,
          },
        });

        await this.audit.log(
          {
            actorId: actor.id,
            actorRole: actor.role,
            action: `TRANSFER_STATUS_${nextStatus}`,
            entityType: 'Transfer',
            entityId: id,
            beforeJson: { status: transfer.status },
            afterJson: { status: nextStatus },
            reason: trimmedReason,
          },
          tx,
        );

        if (nextStatus === TransferStatus.AVAILABLE_FOR_PAYOUT) {
          await this.notifications.notifyCountryOperators(
            transfer.destinationCountryId,
            {
              category: NotificationCategory.TRANSFER,
              severity: NotificationSeverity.SUCCESS,
              title: `Transfert disponible pour retrait (${transfer.reference})`,
              message:
                'Les fonds sont confirmés à destination. Prêt pour paiement.',
              targetUrl: '/operator/payouts',
            },
            tx,
          );
        }

        return updated;
      },
      { timeout: 15000, maxWait: 5000 },
    );
  }

  // ---------------- TICKETS DE RETRAIT (Section 8) ----------------
  async issueTicket(transferId: string, actor: AuthenticatedUser) {
    this.assertBusinessRole(actor);
    if (!actor.agencyId) {
      throw new ForbiddenException('Agence requise pour émettre un ticket');
    }

    const transfer = await this.prisma.transfer.findUnique({
      where: { id: transferId },
      include: { corridor: true, financialSnapshot: true, beneficiary: true },
    });
    if (!transfer) throw new NotFoundException('Transfert introuvable');

    if (
      actor.role === UserRole.OPERATOR &&
      transfer.destinationCountryId !== actor.countryId
    ) {
      throw new ForbiddenException(
        'Seul un opérateur du pays de destination peut émettre un ticket de retrait',
      );
    }

    if (transfer.status !== TransferStatus.AVAILABLE_FOR_PAYOUT) {
      throw new BadRequestException(
        `Impossible d'émettre un ticket : statut actuel ${transfer.status}`,
      );
    }

    const code = generateTicketCode();
    const expiresAt = new Date(
      Date.now() + transfer.corridor.ticketValidityMinutes * 60_000,
    );
    const qrPayload = JSON.stringify({
      type: 'UNITRANSFER_TICKET',
      code,
      ref: transfer.reference,
    });

    return this.prisma.$transaction(async (tx) => {
      const ticket = await tx.withdrawalTicket.create({
        data: {
          code,
          transferId: transfer.id,
          issuerOperatorId: actor.id,
          issuerAgencyId: actor.agencyId!,
          expiresAt,
          status: TicketStatus.VALID,
          qrPayload,
        },
      });

      await tx.transfer.update({
        where: { id: transfer.id },
        data: { status: TransferStatus.TICKET_ISSUED },
      });

      await tx.transferEvent.create({
        data: {
          transferId: transfer.id,
          fromStatus: transfer.status,
          toStatus: TransferStatus.TICKET_ISSUED,
          actorId: actor.id,
          reason: `Ticket ${code} émis (expire le ${expiresAt.toISOString()})`,
        },
      });

      await this.audit.log(
        {
          actorId: actor.id,
          actorRole: actor.role,
          action: 'TICKET_ISSUED',
          entityType: 'WithdrawalTicket',
          entityId: ticket.id,
          afterJson: { code, transferId: transfer.id, expiresAt },
        },
        tx,
      );

      const qrDataUrl = await QRCode.toDataURL(qrPayload);
      return { ...ticket, qrDataUrl };
    });
  }

  /**
   * Validation d'un ticket (Section 8.3 & 12.4 — Durci C2).
   * REGLE NON NEGOCIABLE :
   * - Verrouille le transfert associe et exige Transfer.status === TICKET_ISSUED (ne ressuscite JAMAIS un transfert annule ou en revue).
   * - La validation d'un ticket NE VAUT JAMAIS PAIEMENT et NE DEBITE AUCUNE CAISSE.
   */
  async validateTicket(codeInput: string, actor: AuthenticatedUser) {
    this.assertBusinessRole(actor);
    const code = String(codeInput ?? '').trim().toUpperCase();
    if (!/^TKT-[A-Z0-9]{4}-[A-Z0-9]{4}-[A-Z0-9]{4}$/.test(code)) {
      throw new BadRequestException('Format de code ticket invalide');
    }

    return this.prisma.$transaction(
      async (tx) => {
        const ref = await tx.withdrawalTicket.findUnique({
          where: { code },
          select: { id: true, transferId: true },
        });
        if (!ref) throw new NotFoundException('Ticket introuvable');

        // Verrou atomique sur le transfert parent avant toute verification de statut (C2)
        await tx.$queryRaw`
          SELECT id FROM "Transfer" WHERE id = ${ref.transferId} FOR UPDATE
        `;

        const ticket = await tx.withdrawalTicket.findUniqueOrThrow({
          where: { id: ref.id },
          include: {
            transfer: {
              include: {
                beneficiary: true,
                financialSnapshot: true,
                corridor: true,
              },
            },
          },
        });

        if (
          actor.role === UserRole.OPERATOR &&
          ticket.transfer.destinationCountryId !== actor.countryId
        ) {
          throw new ForbiddenException('Ce ticket ne concerne pas votre pays');
        }

        // Re-Audit N8 : interdire l'auto-validation du ticket par l'operateur emetteur
        if (
          actor.role === UserRole.OPERATOR &&
          ticket.issuerOperatorId === actor.id
        ) {
          throw new ForbiddenException({
            code: 'TICKET_SELF_VALIDATION_FORBIDDEN',
            message:
              "L'opérateur qui a émis ce ticket ne peut pas le valider lui-même. Un autre opérateur doit confirmer la présentation par le bénéficiaire.",
          });
        }

        // Garde stricte de machine d'etats sur le transfert (empeche resurrection CANCELLED / UNDER_REVIEW / PAID)
        if (ticket.transfer.status !== TransferStatus.TICKET_ISSUED) {
          throw new ConflictException(
            `Impossible de valider ce ticket : le transfert est en statut ${ticket.transfer.status}`,
          );
        }

        if (ticket.expiresAt < new Date()) {
          if (ticket.status === TicketStatus.VALID) {
            await tx.withdrawalTicket.update({
              where: { id: ticket.id },
              data: { status: TicketStatus.EXPIRED },
            });
          }
          throw new BadRequestException('Ce ticket est expiré');
        }

        if (
          !canTransitionTicket(
            ticket.status as (typeof TICKET_STATUS)[keyof typeof TICKET_STATUS],
            TICKET_STATUS.PRESENTED_VALIDATED,
          )
        ) {
          throw new ConflictException(
            `Ticket non validable (statut actuel : ${ticket.status})`,
          );
        }

        const updatedTicket = await tx.withdrawalTicket.update({
          where: { id: ticket.id },
          data: {
            status: TicketStatus.PRESENTED_VALIDATED,
            validatorOperatorId: actor.id,
            validatorAgencyId: actor.agencyId,
            validatedAt: new Date(),
          },
        });

        // Le transfert passe a TICKET_VALIDATED (JAMAIS PAID ici !)
        await tx.transfer.update({
          where: { id: ticket.transferId },
          data: { status: TransferStatus.TICKET_VALIDATED },
        });

        await tx.transferEvent.create({
          data: {
            transferId: ticket.transferId,
            fromStatus: ticket.transfer.status,
            toStatus: TransferStatus.TICKET_VALIDATED,
            actorId: actor.id,
            reason: `Ticket ${ticket.code} vérifié et validé (en attente de remise des fonds)`,
          },
        });

        await this.audit.log(
          {
            actorId: actor.id,
            actorRole: actor.role,
            action: 'TICKET_VALIDATED',
            entityType: 'WithdrawalTicket',
            entityId: ticket.id,
            beforeJson: { status: ticket.status },
            afterJson: { status: updatedTicket.status },
          },
          tx,
        );

        return {
          ticket: updatedTicket,
          transfer: ticket.transfer,
          warning:
            'Ticket validé uniquement. Procédez maintenant au paiement effectif dans « Retrait / Paiement ».',
        };
      },
      { timeout: 15000, maxWait: 5000 },
    );
  }

  // ---------------- PAIEMENT ATOMIQUE ANTI-DOUBLE PAIEMENT (Section 7 & 21.3) ----------------
  async executePayout(
    transferId: string,
    rawDto: unknown,
    actor: AuthenticatedUser,
    idempotencyKey?: string,
  ) {
    this.assertBusinessRole(actor);
    const dto = validateWithZod(executePayoutSchema, rawDto);

    if (!dto.beneficiaryIdVerified) {
      throw new BadRequestException(
        "La vérification d'identité du bénéficiaire est obligatoire avant remise des fonds",
      );
    }
    if (!actor.agencyId || !actor.countryId) {
      throw new ForbiddenException('Opérateur non affecté à une agence');
    }

    const endpoint = `POST /transfers/${transferId}/payout`;
    const requestHash = sha256Hex(JSON.stringify(dto));

    const txOutcome = await this.prisma.$transaction(async (tx) => {
      // Re-Audit N3 : verrou transactionnel atomique sur la cle d'idempotence
      if (idempotencyKey) {
        const lockKey = `${actor.id}:${endpoint}:${idempotencyKey}`;
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${lockKey}))`;
        const existing = await tx.idempotencyKey.findUnique({
          where: {
            actorId_endpoint_key: {
              actorId: actor.id,
              endpoint,
              key: idempotencyKey,
            },
          },
        });
        if (existing) {
          if (existing.expiresAt > new Date()) {
            if (existing.requestHash !== requestHash) {
              throw new UnprocessableEntityException({
                code: 'IDEMPOTENCY_KEY_CONFLICT',
                message:
                  "Cette clé d'idempotence a déjà été utilisée avec des paramètres de paiement différents.",
              });
            }
            if (existing.responseBody) {
              return { replayed: true as const, body: existing.responseBody };
            }
          } else {
            await tx.idempotencyKey.delete({
              where: {
                actorId_endpoint_key: {
                  actorId: actor.id,
                  endpoint,
                  key: idempotencyKey,
                },
              },
            });
          }
        }
      }

      // 1. Verrou atomique pessimiste sur le transfert
      const lockTransfer = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT id FROM "Transfer" WHERE id = ${transferId} FOR UPDATE
      `;
      if (lockTransfer.length === 0) {
        throw new NotFoundException('Transfert introuvable');
      }

      const transfer = await tx.transfer.findUniqueOrThrow({
        where: { id: transferId },
        include: {
          corridor: true,
          financialSnapshot: true,
          beneficiary: true,
          sender: true,
          payout: true,
          tickets: { orderBy: { createdAt: 'desc' } },
        },
      });

      // 2. Controles anti-double paiement et statut
      if (transfer.payout || transfer.status === TransferStatus.PAID) {
        throw new ConflictException({
          code: 'TRANSFER_ALREADY_PAID',
          message: 'Ce transfert a déjà été payé et ne peut pas être payé une seconde fois.',
        });
      }

      const payableStatuses: TransferStatus[] = [
        TransferStatus.AVAILABLE_FOR_PAYOUT,
        TransferStatus.TICKET_VALIDATED,
      ];
      if (!payableStatuses.includes(transfer.status)) {
        throw new ConflictException({
          code: 'TRANSFER_NOT_PAYABLE',
          message: `Paiement refusé : statut actuel ${transfer.status}`,
        });
      }

      // Appliquer le mode de retrait configure sur le transfert (H3)
      if (
        transfer.withdrawalMode === WithdrawalMode.TICKET &&
        transfer.status !== TransferStatus.TICKET_VALIDATED
      ) {
        throw new ConflictException({
          code: 'TICKET_REQUIRED',
          message:
            'Ce transfert exige l’émission et la validation préalable d’un ticket avant paiement.',
        });
      }

      if (
        actor.role === UserRole.OPERATOR &&
        transfer.destinationCountryId !== actor.countryId
      ) {
        throw new ForbiddenException(
          'Ce transfert ne peut être payé que dans son pays de destination',
        );
      }

      // Controle de correspondance piece d'identite beneficiaire si renseignee a l'envoi (Audit H3 + M5)
      const storedBenefId = decryptIdNumberSafe(transfer.beneficiary.idNumber)?.trim();
      if (storedBenefId) {
        const providedId = dto.beneficiaryIdNumber?.trim();
        if (!providedId) {
          throw new BadRequestException({
            code: 'BENEFICIARY_ID_REQUIRED',
            message:
              "Le numéro de pièce d'identité du bénéficiaire est obligatoire pour ce transfert.",
          });
        }
        if (normalizeIdNumber(providedId) !== normalizeIdNumber(storedBenefId)) {
          // Alerte proprietaire hors transaction (pour survivre au rollback de l'exception)
          void this.notifications.notifyAllOwners({
            category: NotificationCategory.ALERT_ANOMALY,
            severity: NotificationSeverity.CRITICAL,
            title: `Anomalie pièce d'identité (${transfer.reference})`,
            message: `${actor.firstName} ${actor.lastName} a saisi un numéro de pièce ne correspondant pas au bénéficiaire enregistré.`,
            targetUrl: '/owner/transfers',
          });
          throw new ConflictException({
            code: 'BENEFICIARY_ID_MISMATCH',
            message:
              "Le numéro de pièce d'identité ne correspond pas à celui enregistré pour le bénéficiaire.",
          });
        }
      }

      const snapshot = transfer.financialSnapshot;
      if (!snapshot) {
        throw new BadRequestException('Instantané financier introuvable');
      }

      // 3. Controle du moyen de paiement (Option C : changement explicite avec accord beneficiaire)
      const isSwitchedMethod =
        transfer.plannedDestPaymentMethodId !== null &&
        transfer.plannedDestPaymentMethodId !== dto.paymentMethodId;

      if (isSwitchedMethod) {
        if (!transfer.corridor.allowDestinationMethodSwitch) {
          throw new ForbiddenException(
            'Le changement de moyen de paiement à destination est interdit sur ce corridor',
          );
        }
        if (!dto.beneficiaryConsentToSwitch || !dto.switchReason?.trim()) {
          throw new BadRequestException(
            "Le changement de moyen de paiement requiert l'accord explicite du bénéficiaire et un motif",
          );
        }
      }

      // 4. Verrou atomique sur le compte de liquidite de l'operateur pour ce moyen/devise precis
      const account = await tx.liquidityAccount.findUnique({
        where: {
          countryId_agencyId_operatorId_currencyCode_paymentMethodId: {
            countryId: actor.countryId!,
            agencyId: actor.agencyId!,
            operatorId: actor.id,
            currencyCode: snapshot.destinationCurrencyCode,
            paymentMethodId: dto.paymentMethodId,
          },
        },
        include: { paymentMethod: true, currency: true },
      });

      if (!account || !account.isActive || !account.paymentMethod.isActive) {
        throw new ForbiddenException(
          "Vous ne disposez pas d'un compte de liquidité ou d'un moyen de paiement actif",
        );
      }

      if (actor.role === UserRole.OPERATOR) {
        const assignment = await tx.operatorPaymentMethod.findUnique({
          where: {
            userId_paymentMethodId: {
              userId: actor.id,
              paymentMethodId: dto.paymentMethodId,
            },
          },
        });
        if (!assignment || !assignment.isActive) {
          throw new ForbiddenException(
            "Vous n'êtes plus autorisé à utiliser ce moyen de paiement",
          );
        }
      }

      await tx.$queryRaw`
        SELECT id FROM "LiquidityAccount" WHERE id = ${account.id} FOR UPDATE
      `;
      const lockedAccount = await tx.liquidityAccount.findUniqueOrThrow({
        where: { id: account.id },
        include: { paymentMethod: true, currency: true },
      });

      const availableMinor =
        lockedAccount.calculatedBalanceMinor - lockedAccount.reservedBalanceMinor;

      if (availableMinor < snapshot.netPayoutDestMinor) {
        // Proposer uniquement les alternatives autorisees et suffisamment approvisionnees (Section 7.5)
        const alternatives = transfer.corridor.allowDestinationMethodSwitch
          ? (
              await tx.liquidityAccount.findMany({
                where: {
                  operatorId: actor.id,
                  countryId: actor.countryId!,
                  currencyCode: snapshot.destinationCurrencyCode,
                  isActive: true,
                  paymentMethodId: { not: dto.paymentMethodId },
                },
                include: { paymentMethod: true },
              })
            )
              .filter(
                (a) =>
                  a.calculatedBalanceMinor - a.reservedBalanceMinor >=
                  snapshot.netPayoutDestMinor,
              )
              .map((a) => ({
                paymentMethodId: a.paymentMethodId,
                name: a.paymentMethod.name,
                availableMinor: (
                  a.calculatedBalanceMinor - a.reservedBalanceMinor
                ).toString(),
              }))
          : [];

        throw new ConflictException({
          code: 'INSUFFICIENT_LIQUIDITY',
          message: `Solde disponible insuffisant sur ${lockedAccount.paymentMethod.name}`,
          requiredMinor: snapshot.netPayoutDestMinor.toString(),
          availableMinor: availableMinor.toString(),
          availableAlternatives: alternatives,
        });
      }

      // 5. Validation ticket associe si present
      let consumedTicketId: string | null = null;
      if (transfer.status === TransferStatus.TICKET_VALIDATED || dto.ticketCode) {
        const ticket = transfer.tickets.find(
          (t) =>
            t.status === TicketStatus.PRESENTED_VALIDATED &&
            (!dto.ticketCode || t.code === dto.ticketCode.trim().toUpperCase()),
        );
        if (!ticket) {
          throw new BadRequestException(
            'Un ticket validé est requis pour payer ce transfert',
          );
        }
        if (ticket.expiresAt < new Date()) {
          throw new BadRequestException('Le ticket associé est expiré');
        }
        await tx.withdrawalTicket.update({
          where: { id: ticket.id },
          data: { status: TicketStatus.CONSUMED },
        });
        consumedTicketId = ticket.id;
      }

      // 6. Enregistrement du changement de moyen (Option C) si applicable
      if (isSwitchedMethod) {
        await tx.paymentMethodChangeLog.create({
          data: {
            transferId: transfer.id,
            oldPaymentMethodId: transfer.plannedDestPaymentMethodId,
            newPaymentMethodId: dto.paymentMethodId,
            reason: dto.switchReason!.trim(),
            beneficiaryConsent: true,
            operatorId: actor.id,
          },
        });
      }

      // 7. Debit atomique du compte de liquidite + Creation Payout (UNIQUE transferId) + Statut PAID
      const updatedAccount = await tx.liquidityAccount.update({
        where: { id: lockedAccount.id },
        data: {
          calculatedBalanceMinor: { decrement: snapshot.netPayoutDestMinor },
        },
      });
      const newBalance = updatedAccount.calculatedBalanceMinor;

      const payoutRef = generateReference('PAY');
      const now = new Date();

      const payout = await tx.payout.create({
        data: {
          reference: payoutRef,
          transferId: transfer.id,
          ticketId: consumedTicketId,
          operatorId: actor.id,
          agencyId: actor.agencyId!,
          paymentMethodId: dto.paymentMethodId,
          currencyCode: snapshot.destinationCurrencyCode,
          amountMinor: snapshot.netPayoutDestMinor,
          beneficiaryIdVerified: true,
          beneficiaryIdType: dto.beneficiaryIdType?.trim(),
          beneficiaryIdNumber: encryptIdNumberAtRest(dto.beneficiaryIdNumber),
          proofReference: dto.proofReference?.trim(),
          paidAt: now,
        },
        include: {
          paymentMethod: true,
          agency: true,
          operator: { select: { id: true, firstName: true, lastName: true } },
        },
      });

      await tx.cashMovement.create({
        data: {
          reference: generateReference('MOV'),
          liquidityAccountId: lockedAccount.id,
          type: CashMovementType.TRANSFER_PAYOUT_OUT,
          amountDeltaMinor: -snapshot.netPayoutDestMinor,
          balanceAfterMinor: newBalance,
          transferId: transfer.id,
          payoutId: payout.id,
          sourceOrDest: `Bénéficiaire: ${transfer.beneficiary.firstName} ${transfer.beneficiary.lastName}`,
          reason: `Paiement transfert ${transfer.reference}`,
          actorId: actor.id,
        },
      });

      await tx.transfer.update({
        where: { id: transfer.id },
        data: { status: TransferStatus.PAID, paidAt: now },
      });

      await tx.transferEvent.create({
        data: {
          transferId: transfer.id,
          fromStatus: transfer.status,
          toStatus: TransferStatus.PAID,
          actorId: actor.id,
          reason: `Remise des fonds confirmée via ${lockedAccount.paymentMethod.name} (${payoutRef})`,
        },
      });

      // Calcul des alertes & resumes pour dispatch POST-COMMIT (Audit H6/H9)
      const remainingAvailable = newBalance - lockedAccount.reservedBalanceMinor;
      const isLowBalance =
        lockedAccount.lowBalanceAlertMinor > 0n &&
        remainingAvailable <= lockedAccount.lowBalanceAlertMinor;
      const remFormatted = isLowBalance
        ? formatMoneyDisplay(
            remainingAvailable,
            lockedAccount.currency.decimals,
            lockedAccount.currency.symbol,
          )
        : null;

      const paidFormatted = formatMoneyDisplay(
        snapshot.netPayoutDestMinor,
        lockedAccount.currency.decimals,
        lockedAccount.currency.symbol,
      );

      await this.audit.log(
        {
          actorId: actor.id,
          actorRole: actor.role,
          action: 'TRANSFER_PAID',
          entityType: 'Payout',
          entityId: payout.id,
          afterJson: {
            transferId: transfer.id,
            payoutRef,
            amountMinor: snapshot.netPayoutDestMinor,
            paymentMethodId: dto.paymentMethodId,
            isSwitchedMethod,
          },
        },
        tx,
      );

      if (idempotencyKey) {
        const serializedPayout = JSON.parse(
          JSON.stringify(payout, (_k, v) =>
            typeof v === 'bigint' ? v.toString() : v,
          ),
        );
        await tx.idempotencyKey.create({
          data: {
            key: idempotencyKey,
            actorId: actor.id,
            endpoint,
            requestHash,
            responseCode: 201,
            responseBody: serializedPayout,
            expiresAt: new Date(Date.now() + 24 * 3600 * 1000),
          },
        });
      }

      return {
        replayed: false as const,
        payout,
        postCommit: {
          reference: transfer.reference,
          payoutReference: payoutRef,
          originOperatorId: transfer.originOperatorId,
          senderName: `${transfer.sender.firstName} ${transfer.sender.lastName}`,
          senderPhone: transfer.sender.phone,
          beneficiaryName: `${transfer.beneficiary.firstName} ${transfer.beneficiary.lastName}`,
          beneficiaryPhone: transfer.beneficiary.phone,
          paidFormatted,
          paymentMethodName: lockedAccount.paymentMethod.name,
          currencyCode: lockedAccount.currencyCode,
          remFormatted,
        },
      };
    }, { timeout: 25000, maxWait: 10000 });

    if (txOutcome.replayed) {
      return txOutcome.body;
    }
    const { payout, postCommit } = txOutcome;

    // Notifications, alertes solde bas, SMS & WhatsApp POST-COMMIT (H6/H9)
    const notifTasks: Array<Promise<unknown>> = [
      this.notifications.logSmsNotification({
        recipient: postCommit.beneficiaryPhone,
        templateCode: 'TRANSFER_PAID_BENEFICIARY',
        payloadSummary: `Paiement confirmé (${postCommit.reference}) : ${postCommit.paidFormatted}`,
      }),
      this.notifications.notifyAllOwners({
        category: NotificationCategory.PAYOUT,
        severity: NotificationSeverity.SUCCESS,
        title: `Transfert payé — ${postCommit.reference}`,
        message: `${postCommit.paidFormatted} remis via ${postCommit.paymentMethodName} par ${actor.firstName} ${actor.lastName}.`,
        targetUrl: '/owner/transfers',
      }),
    ];

    if (postCommit.remFormatted) {
      notifTasks.push(
        this.notifications.notifyUser({
          userId: actor.id,
          category: NotificationCategory.ALERT_ANOMALY,
          severity: NotificationSeverity.WARNING,
          title: `Solde ${postCommit.paymentMethodName} bas`,
          message: `Seulement ${postCommit.remFormatted} disponibles restants.`,
          targetUrl: '/operator/cashbox',
        }),
        this.notifications.notifyAllOwners({
          category: NotificationCategory.ALERT_ANOMALY,
          severity: NotificationSeverity.WARNING,
          title: `Caisse faible — ${actor.firstName} ${actor.lastName}`,
          message: `${postCommit.paymentMethodName} (${postCommit.currencyCode}) : ${postCommit.remFormatted} restants.`,
          targetUrl: '/owner/operators',
        }),
      );
    }

    if (postCommit.originOperatorId !== actor.id) {
      notifTasks.push(
        this.notifications.notifyUser({
          userId: postCommit.originOperatorId,
          category: NotificationCategory.PAYOUT,
          severity: NotificationSeverity.SUCCESS,
          title: `Transfert ${postCommit.reference} payé`,
          message: `Paiement confirmé au bénéficiaire (${postCommit.paidFormatted}).`,
          targetUrl: '/operator/history',
        }),
      );
    }

    void Promise.allSettled(notifTasks);

    if (this.whatsapp) {
      this.whatsapp.dispatchTransferPaid({
        reference: postCommit.reference,
        payoutReference: postCommit.payoutReference,
        senderName: postCommit.senderName,
        senderPhone: postCommit.senderPhone,
        beneficiaryName: postCommit.beneficiaryName,
        beneficiaryPhone: postCommit.beneficiaryPhone,
        paidFormatted: postCommit.paidFormatted,
        paymentMethodName: postCommit.paymentMethodName,
      });
    }

    return payout;
  }

  // ---------------- GENERATION DE RECU PDF PREMIUM (Section 13) ----------------
  async generateReceiptPdf(
    transferId: string,
    user: AuthenticatedUser,
  ): Promise<{ buffer: Buffer; filename: string }> {
    const transfer = await this.getTransferById(transferId, user);
    const snap = transfer.financialSnapshot;
    if (!snap) throw new BadRequestException('Instantané financier absent');

    const safeRef = transfer.reference.replace(/[^A-Za-z0-9_-]/g, '');
    const isPaid = transfer.status === TransferStatus.PAID && Boolean(transfer.payout);
    const filename = `${isPaid ? 'recu-paiement' : 'recu-transfert'}-${safeRef || 'transfer'}.pdf`;

    const [originCur, destCur] = await Promise.all([
      this.prisma.currency.findUniqueOrThrow({ where: { code: snap.originCurrencyCode } }),
      this.prisma.currency.findUniqueOrThrow({ where: { code: snap.destinationCurrencyCode } }),
    ]);

    const buffer = await buildTransferReceiptPdf(
      {
        ...transfer,
        financialSnapshot: snap,
      },
      originCur,
      destCur,
    );

    return { buffer, filename };
  }

  // ---------------- GENERATION DE TICKET DE RETRAIT PDF (Section 8) ----------------
  async generateTicketPdf(
    transferId: string,
    user: AuthenticatedUser,
  ): Promise<{ buffer: Buffer; filename: string }> {
    const transfer = await this.getTransferById(transferId, user);
    const snap = transfer.financialSnapshot;
    if (!snap) throw new BadRequestException('Instantané financier absent');

    const latestTicket = await this.prisma.withdrawalTicket.findFirst({
      where: {
        transferId: transfer.id,
        status: {
          in: [TicketStatus.VALID, TicketStatus.PRESENTED_VALIDATED],
        },
      },
      include: {
        issuerOperator: { select: { firstName: true, lastName: true } },
      },
      orderBy: { createdAt: 'desc' },
    });

    if (!latestTicket) {
      throw new NotFoundException(
        'Aucun ticket de retrait actif trouvé pour ce transfert',
      );
    }

    // Re-Audit N8 : limiter le telechargement du ticket PDF a l'operateur emetteur ou au proprietaire
    if (
      user.role === UserRole.OPERATOR &&
      latestTicket.issuerOperatorId !== user.id
    ) {
      throw new ForbiddenException(
        "Seul l'opérateur émetteur ou le propriétaire peut télécharger le PDF de ce ticket",
      );
    }

    const destCur = await this.prisma.currency.findUniqueOrThrow({
      where: { code: snap.destinationCurrencyCode },
    });

    const safeCode = latestTicket.code.replace(/[^A-Za-z0-9_-]/g, '');
    const filename = `ticket-${safeCode || 'retrait'}.pdf`;

    const buffer = await buildWithdrawalTicketPdf(
      {
        code: latestTicket.code,
        status: latestTicket.status,
        expiresAt: latestTicket.expiresAt,
        createdAt: latestTicket.createdAt,
        qrPayload: latestTicket.qrPayload,
        issuerName: `${latestTicket.issuerOperator.firstName} ${latestTicket.issuerOperator.lastName}`,
        transfer: {
          ...transfer,
          financialSnapshot: snap,
        },
      },
      destCur,
    );

    return { buffer, filename };
  }
}
