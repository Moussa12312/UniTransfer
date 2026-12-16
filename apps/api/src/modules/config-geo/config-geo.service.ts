import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  CorridorStatus,
  PaymentMethodCategory,
  UserRole,
  WithdrawalMode,
} from '@prisma/client';
import { z } from 'zod';
import { AuthenticatedUser } from '../../common/decorators/current-user.decorator';
import { PrismaService } from '../../common/prisma/prisma.service';
import { validateWithZod } from '../../common/utils/zod.util';
import { AuditService } from '../audit/audit.service';

const toggleCountrySchema = z.object({
  isActive: z.boolean(),
});

const updatePaymentMethodSchema = z.object({
  name: z.string().trim().min(2).max(100).optional(),
  isActive: z.boolean().optional(),
  alwaysRequireProof: z.boolean().optional(),
  proofThresholdMinor: z.string().regex(/^\d+$/).optional(),
  depositApprovalThresholdMinor: z.string().regex(/^\d+$/).optional(),
  providerName: z.string().trim().max(80).nullable().optional(),
});

const updateRateSchema = z.object({
  rate: z.string().regex(/^\d+(\.\d{1,8})?$/, 'Taux de change invalide'),
  confirmLargeDelta: z.boolean().optional(),
});

const updateFeesSchema = z.object({
  feeFixedOriginMinor: z.string().regex(/^\d+$/, 'Frais fixe invalide'),
  feePercentBps: z.number().int().min(0).max(5000),
  commissionFixedOriginMinor: z.string().regex(/^\d+$/, 'Commission fixe invalide'),
  commissionPercentBps: z.number().int().min(0).max(5000),
});

const updateCorridorStatusSchema = z.object({
  status: z.nativeEnum(CorridorStatus),
});

const upsertLimitSchema = z.object({
  countryId: z.string().uuid().optional().nullable(),
  currencyCode: z.string().trim().min(3).max(5).optional().nullable(),
  paymentMethodId: z.string().uuid().optional().nullable(),
  agencyId: z.string().uuid().optional().nullable(),
  operatorId: z.string().uuid().optional().nullable(),
  maxPerLiquidityTransferMinor: z.string().regex(/^\d+$/).optional().nullable(),
  maxLiquidityTransfersPerDay: z.number().int().min(1).max(1000).optional().nullable(),
  maxLiquidityBalanceMinor: z.string().regex(/^\d+$/).optional().nullable(),
  confirmationDelayMinutes: z.number().int().min(5).max(1440).optional(),
});

@Injectable()
export class ConfigGeoService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  private assertBusinessRole(user?: AuthenticatedUser) {
    if (user && user.role !== UserRole.OWNER && user.role !== UserRole.OPERATOR) {
      throw new ForbiddenException(
        'Accès réservé aux rôles métier (Propriétaire / Opérateur)',
      );
    }
  }

  // ---------------- DEVISES ----------------
  listCurrencies() {
    return this.prisma.currency.findMany({ orderBy: { code: 'asc' } });
  }

  async createCurrency(
    dto: { code: string; name: string; symbol: string; decimals: number },
    actor: AuthenticatedUser,
  ) {
    const existing = await this.prisma.currency.findUnique({
      where: { code: dto.code },
    });
    if (existing) throw new ConflictException(`La devise ${dto.code} existe déjà`);

    const created = await this.prisma.currency.create({ data: dto });
    await this.audit.log({
      actorId: actor.id,
      actorRole: actor.role,
      action: 'CURRENCY_CREATED',
      entityType: 'Currency',
      entityId: created.code,
      afterJson: created,
    });
    return created;
  }

  // ---------------- PAYS ----------------
  async listCountries(activeOnly = false, user?: AuthenticatedUser) {
    this.assertBusinessRole(user);
    if (user?.role === UserRole.OPERATOR) {
      return this.prisma.country.findMany({
        where: { isActive: true },
        select: {
          id: true,
          code: true,
          name: true,
          dialCode: true,
          timezone: true,
          defaultLocale: true,
          isActive: true,
          currencies: { include: { currency: true } },
        },
        orderBy: { name: 'asc' },
      });
    }
    return this.prisma.country.findMany({
      where: activeOnly ? { isActive: true } : undefined,
      include: {
        currencies: { include: { currency: true } },
        _count: { select: { agencies: true, paymentMethods: true, users: true } },
      },
      orderBy: { name: 'asc' },
    });
  }

  async createCountry(
    dto: {
      code: string;
      name: string;
      dialCode: string;
      timezone: string;
      defaultLocale: string;
      currencyCodes: string[];
    },
    actor: AuthenticatedUser,
  ) {
    const existing = await this.prisma.country.findUnique({
      where: { code: dto.code },
    });
    if (existing) throw new ConflictException(`Le pays ${dto.code} existe déjà`);

    const country = await this.prisma.country.create({
      data: {
        code: dto.code,
        name: dto.name,
        dialCode: dto.dialCode,
        timezone: dto.timezone,
        defaultLocale: dto.defaultLocale,
        currencies: {
          create: dto.currencyCodes.map((code, idx) => ({
            currencyCode: code,
            isDefault: idx === 0,
          })),
        },
      },
      include: { currencies: { include: { currency: true } } },
    });

    await this.audit.log({
      actorId: actor.id,
      actorRole: actor.role,
      action: 'COUNTRY_CREATED',
      entityType: 'Country',
      entityId: country.id,
      afterJson: country,
    });
    return country;
  }

  async toggleCountry(id: string, body: unknown, actor: AuthenticatedUser) {
    const { isActive } = validateWithZod(toggleCountrySchema, body);
    const before = await this.prisma.country.findUnique({ where: { id } });
    if (!before) throw new NotFoundException('Pays introuvable');
    const updated = await this.prisma.country.update({
      where: { id },
      data: { isActive },
    });
    await this.audit.log({
      actorId: actor.id,
      actorRole: actor.role,
      action: 'COUNTRY_STATUS_CHANGED',
      entityType: 'Country',
      entityId: id,
      beforeJson: { isActive: before.isActive },
      afterJson: { isActive: updated.isActive },
    });
    return updated;
  }

  // ---------------- AGENCES ----------------
  listAgencies(countryId?: string, user?: AuthenticatedUser) {
    this.assertBusinessRole(user);
    // M3 : un operateur ne voit que les agences actives de son pays (champs minimaux)
    if (user?.role === UserRole.OPERATOR) {
      if (!user.countryId) return [];
      return this.prisma.agency.findMany({
        where: { countryId: user.countryId, isActive: true },
        select: {
          id: true,
          code: true,
          name: true,
          city: true,
          countryId: true,
          isActive: true,
        },
        orderBy: { name: 'asc' },
      });
    }
    return this.prisma.agency.findMany({
      where: countryId ? { countryId } : undefined,
      include: {
        country: true,
        paymentMethods: { include: { paymentMethod: true } },
        _count: { select: { users: true } },
      },
      orderBy: { name: 'asc' },
    });
  }

  async createAgency(
    dto: {
      code: string;
      name: string;
      countryId: string;
      city: string;
      address?: string;
      phone?: string;
    },
    actor: AuthenticatedUser,
  ) {
    const agency = await this.prisma.agency.create({
      data: dto,
      include: { country: true },
    });
    await this.audit.log({
      actorId: actor.id,
      actorRole: actor.role,
      action: 'AGENCY_CREATED',
      entityType: 'Agency',
      entityId: agency.id,
      afterJson: agency,
    });
    return agency;
  }

  // ---------------- MOYENS DE PAIEMENT (Section 5.4) ----------------
  async listPaymentMethods(
    user: AuthenticatedUser,
    filters?: { countryId?: string; currencyCode?: string },
  ) {
    this.assertBusinessRole(user);
    if (user.role === UserRole.OPERATOR) {
      // L'operateur ne voit que ses moyens autorises et actifs (Section 21.1)
      const assignments = await this.prisma.operatorPaymentMethod.findMany({
        where: {
          userId: user.id,
          isActive: true,
          paymentMethod: {
            isActive: true,
            ...(filters?.countryId ? { countryId: filters.countryId } : {}),
            ...(filters?.currencyCode ? { currencyCode: filters.currencyCode } : {}),
          },
        },
        include: {
          paymentMethod: { include: { country: true, currency: true } },
        },
      });
      return assignments.map((a) => {
        const {
          configEncryptedJson: _cfg,
          maxOperationMinor: _maxOp,
          ...safePm
        } = a.paymentMethod;
        return safePm;
      });
    }

    return this.prisma.paymentMethod.findMany({
      where: {
        ...(filters?.countryId ? { countryId: filters.countryId } : {}),
        ...(filters?.currencyCode ? { currencyCode: filters.currencyCode } : {}),
      },
      include: { country: true, currency: true },
      orderBy: [{ country: { name: 'asc' } }, { name: 'asc' }],
    });
  }

  async createPaymentMethod(
    dto: {
      code: string;
      name: string;
      category: PaymentMethodCategory;
      countryId: string;
      currencyCode: string;
      providerName?: string;
      alwaysRequireProof?: boolean;
      proofThresholdMinor?: string;
    },
    actor: AuthenticatedUser,
  ) {
    const existing = await this.prisma.paymentMethod.findUnique({
      where: { code: dto.code },
    });
    if (existing) {
      throw new ConflictException(`Le moyen de paiement ${dto.code} existe déjà`);
    }

    const pm = await this.prisma.paymentMethod.create({
      data: {
        code: dto.code,
        name: dto.name,
        category: dto.category,
        countryId: dto.countryId,
        currencyCode: dto.currencyCode,
        providerName: dto.providerName,
        alwaysRequireProof: dto.alwaysRequireProof ?? false,
        proofThresholdMinor: BigInt(dto.proofThresholdMinor ?? '0'),
      },
      include: { country: true, currency: true },
    });

    await this.audit.log({
      actorId: actor.id,
      actorRole: actor.role,
      action: 'PAYMENT_METHOD_CREATED',
      entityType: 'PaymentMethod',
      entityId: pm.id,
      afterJson: pm,
    });
    return pm;
  }

  async updatePaymentMethod(
    id: string,
    rawDto: unknown,
    actor: AuthenticatedUser,
  ) {
    const dto = validateWithZod(updatePaymentMethodSchema, rawDto);
    // Jamais de suppression physique : uniquement desactivation (Section 5.4 & 21.1)
    const before = await this.prisma.paymentMethod.findUnique({ where: { id } });
    if (!before) throw new NotFoundException('Moyen de paiement introuvable');

    // Re-Audit N13 : interdire la desactivation si des caisses ont un solde non nul ou reserve
    if (dto.isActive === false && before.isActive) {
      const nonZeroCount = await this.prisma.liquidityAccount.count({
        where: {
          paymentMethodId: id,
          OR: [
            { calculatedBalanceMinor: { not: 0n } },
            { reservedBalanceMinor: { not: 0n } },
          ],
        },
      });
      if (nonZeroCount > 0) {
        throw new ConflictException({
          code: 'PAYMENT_METHOD_HAS_NONZERO_BALANCES',
          message:
            'Impossible de désactiver ce moyen de paiement tant que des caisses associées ont un solde non nul ou réservé.',
        });
      }
    }

    const updated = await this.prisma.paymentMethod.update({
      where: { id },
      data: {
        ...(dto.name ? { name: dto.name.trim() } : {}),
        ...(dto.isActive !== undefined ? { isActive: dto.isActive } : {}),
        ...(dto.alwaysRequireProof !== undefined
          ? { alwaysRequireProof: dto.alwaysRequireProof }
          : {}),
        ...(dto.proofThresholdMinor !== undefined
          ? { proofThresholdMinor: BigInt(dto.proofThresholdMinor) }
          : {}),
        ...(dto.depositApprovalThresholdMinor !== undefined
          ? {
              depositApprovalThresholdMinor: BigInt(
                dto.depositApprovalThresholdMinor,
              ),
            }
          : {}),
        ...(dto.providerName !== undefined ? { providerName: dto.providerName } : {}),
      },
      include: { country: true, currency: true },
    });

    await this.audit.log({
      actorId: actor.id,
      actorRole: actor.role,
      action: 'PAYMENT_METHOD_UPDATED',
      entityType: 'PaymentMethod',
      entityId: id,
      beforeJson: before,
      afterJson: updated,
    });
    return updated;
  }

  // ---------------- CORRIDORS, TAUX & FRAIS (Sections 5.3 & 11.5) ----------------
  async listCorridors(user: AuthenticatedUser) {
    this.assertBusinessRole(user);
    const where =
      user.role === UserRole.OPERATOR && user.countryId
        ? {
            status: CorridorStatus.ACTIVE,
            OR: [
              { originCountryId: user.countryId },
              { destinationCountryId: user.countryId },
            ],
          }
        : undefined;

    const corridors = await this.prisma.corridor.findMany({
      where,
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
      orderBy: { name: 'asc' },
    });

    // M3 : masquer la commission interne du proprietaire aux operateurs
    if (user.role === UserRole.OPERATOR) {
      return corridors.map((c) => ({
        ...c,
        feeRules: c.feeRules.map((r) => ({
          id: r.id,
          corridorId: r.corridorId,
          feeFixedOriginMinor: r.feeFixedOriginMinor,
          feePercentBps: r.feePercentBps,
          effectiveFrom: r.effectiveFrom,
          isActive: r.isActive,
        })),
      }));
    }

    return corridors;
  }

  async createCorridor(
    dto: {
      name: string;
      originCountryId: string;
      destinationCountryId: string;
      originCurrencyCode: string;
      destinationCurrencyCode: string;
      exchangeRate: string;
      feeFixedOriginMinor: string;
      feePercentBps: number;
      commissionFixedOriginMinor: string;
      commissionPercentBps: number;
      minAmountOriginMinor: string;
      maxAmountOriginMinor: string;
      allowedWithdrawalModes: WithdrawalMode[];
      autoAvailableOnOriginReceipt: boolean;
      allowDestinationMethodSwitch: boolean;
      ticketValidityMinutes: number;
      status: CorridorStatus;
    },
    actor: AuthenticatedUser,
  ) {
    // M2 : validations de coherence metier strictes
    if (dto.originCountryId === dto.destinationCountryId) {
      throw new BadRequestException(
        "Le pays d'origine et le pays de destination doivent être différents",
      );
    }
    const rateNum = Number(dto.exchangeRate);
    if (!Number.isFinite(rateNum) || rateNum <= 0) {
      throw new BadRequestException('Le taux de change initial doit être strictement positif');
    }
    if (BigInt(dto.minAmountOriginMinor) > BigInt(dto.maxAmountOriginMinor)) {
      throw new BadRequestException('Le montant minimum ne peut dépasser le maximum');
    }

    const [originCountry, destCountry, originCurr, destCurr] = await Promise.all([
      this.prisma.country.findUnique({ where: { id: dto.originCountryId } }),
      this.prisma.country.findUnique({ where: { id: dto.destinationCountryId } }),
      this.prisma.currency.findUnique({ where: { code: dto.originCurrencyCode } }),
      this.prisma.currency.findUnique({ where: { code: dto.destinationCurrencyCode } }),
    ]);

    if (!originCountry || !originCountry.isActive || !destCountry || !destCountry.isActive) {
      throw new BadRequestException('Les pays sélectionnés doivent exister et être actifs');
    }
    if (!originCurr || !destCurr) {
      throw new BadRequestException('Les devises sélectionnées sont introuvables');
    }

    const corridor = await this.prisma.$transaction(async (tx) => {
      const created = await tx.corridor.create({
        data: {
          name: dto.name,
          originCountryId: dto.originCountryId,
          destinationCountryId: dto.destinationCountryId,
          originCurrencyCode: dto.originCurrencyCode,
          destinationCurrencyCode: dto.destinationCurrencyCode,
          minAmountOriginMinor: BigInt(dto.minAmountOriginMinor),
          maxAmountOriginMinor: BigInt(dto.maxAmountOriginMinor),
          allowedWithdrawalModes: dto.allowedWithdrawalModes,
          autoAvailableOnOriginReceipt: dto.autoAvailableOnOriginReceipt,
          allowDestinationMethodSwitch: dto.allowDestinationMethodSwitch,
          ticketValidityMinutes: dto.ticketValidityMinutes,
          status: dto.status,
          exchangeRates: {
            create: {
              rate: dto.exchangeRate,
              createdById: actor.id,
            },
          },
          feeRules: {
            create: {
              feeFixedOriginMinor: BigInt(dto.feeFixedOriginMinor),
              feePercentBps: dto.feePercentBps,
              commissionFixedOriginMinor: BigInt(dto.commissionFixedOriginMinor),
              commissionPercentBps: dto.commissionPercentBps,
              createdById: actor.id,
            },
          },
        },
        include: {
          originCountry: true,
          destinationCountry: true,
          exchangeRates: { where: { isActive: true } },
          feeRules: { where: { isActive: true } },
        },
      });

      await this.audit.log(
        {
          actorId: actor.id,
          actorRole: actor.role,
          action: 'CORRIDOR_CREATED',
          entityType: 'Corridor',
          entityId: created.id,
          afterJson: created,
        },
        tx,
      );

      return created;
    });

    return corridor;
  }

  async updateCorridorRate(
    corridorId: string,
    rawDto: unknown,
    actor: AuthenticatedUser,
  ) {
    const { rate, confirmLargeDelta } = validateWithZod(updateRateSchema, rawDto);
    const numericRate = Number(rate);
    if (!Number.isFinite(numericRate) || numericRate <= 0) {
      throw new BadRequestException('Taux de change invalide');
    }
    const corridor = await this.prisma.corridor.findUnique({
      where: { id: corridorId },
    });
    if (!corridor) throw new NotFoundException('Corridor introuvable');

    return this.prisma.$transaction(async (tx) => {
      const previous = await tx.exchangeRate.findFirst({
        where: { corridorId, isActive: true },
        orderBy: { effectiveFrom: 'desc' },
      });

      // Garde anti-faute de frappe : variation > 50% requiert confirmLargeDelta=true (Audit H2)
      if (previous && !confirmLargeDelta) {
        const prevVal = Number(previous.rate.toString());
        if (prevVal > 0) {
          const deltaRatio = Math.abs(numericRate - prevVal) / prevVal;
          if (deltaRatio > 0.5) {
            throw new BadRequestException({
              code: 'RATE_DELTA_TOO_LARGE',
              message: `Variation de taux supérieure à 50% (${prevVal} → ${numericRate}). Confirmez explicitement avec confirmLargeDelta: true.`,
            });
          }
        }
      }

      await tx.exchangeRate.updateMany({
        where: { corridorId, isActive: true },
        data: { isActive: false, effectiveTo: new Date() },
      });

      const created = await tx.exchangeRate.create({
        data: { corridorId, rate, createdById: actor.id },
      });

      await this.audit.log(
        {
          actorId: actor.id,
          actorRole: actor.role,
          action: 'EXCHANGE_RATE_UPDATED',
          entityType: 'Corridor',
          entityId: corridorId,
          beforeJson: previous,
          afterJson: created,
        },
        tx,
      );

      return created;
    });
  }

  async updateCorridorFees(
    corridorId: string,
    rawDto: unknown,
    actor: AuthenticatedUser,
  ) {
    const dto = validateWithZod(updateFeesSchema, rawDto);
    const corridor = await this.prisma.corridor.findUnique({
      where: { id: corridorId },
    });
    if (!corridor) throw new NotFoundException('Corridor introuvable');

    return this.prisma.$transaction(async (tx) => {
      const previous = await tx.feeCommissionRule.findFirst({
        where: { corridorId, isActive: true },
        orderBy: { effectiveFrom: 'desc' },
      });

      await tx.feeCommissionRule.updateMany({
        where: { corridorId, isActive: true },
        data: { isActive: false, effectiveTo: new Date() },
      });

      const created = await tx.feeCommissionRule.create({
        data: {
          corridorId,
          feeFixedOriginMinor: BigInt(dto.feeFixedOriginMinor),
          feePercentBps: dto.feePercentBps,
          commissionFixedOriginMinor: BigInt(dto.commissionFixedOriginMinor),
          commissionPercentBps: dto.commissionPercentBps,
          createdById: actor.id,
        },
      });

      await this.audit.log(
        {
          actorId: actor.id,
          actorRole: actor.role,
          action: 'FEE_COMMISSION_RULE_UPDATED',
          entityType: 'Corridor',
          entityId: corridorId,
          beforeJson: previous,
          afterJson: created,
        },
        tx,
      );

      return created;
    });
  }

  async updateCorridorStatus(
    corridorId: string,
    rawDto: unknown,
    actor: AuthenticatedUser,
  ) {
    const { status } = validateWithZod(updateCorridorStatusSchema, rawDto);
    const before = await this.prisma.corridor.findUnique({
      where: { id: corridorId },
    });
    if (!before) throw new NotFoundException('Corridor introuvable');

    const updated = await this.prisma.corridor.update({
      where: { id: corridorId },
      data: { status },
    });

    await this.audit.log({
      actorId: actor.id,
      actorRole: actor.role,
      action: 'CORRIDOR_STATUS_CHANGED',
      entityType: 'Corridor',
      entityId: corridorId,
      beforeJson: { status: before.status },
      afterJson: { status: updated.status },
    });
    return updated;
  }

  // ---------------- LIMITES OPERATIONNELLES (Section 10.5) ----------------
  listLimits() {
    return this.prisma.operationalLimit.findMany({
      orderBy: { createdAt: 'desc' },
    });
  }

  async upsertLimit(rawDto: unknown, actor: AuthenticatedUser) {
    const dto = validateWithZod(upsertLimitSchema, rawDto);
    const created = await this.prisma.operationalLimit.create({
      data: {
        countryId: dto.countryId ?? null,
        currencyCode: dto.currencyCode ?? null,
        paymentMethodId: dto.paymentMethodId ?? null,
        agencyId: dto.agencyId ?? null,
        operatorId: dto.operatorId ?? null,
        maxPerLiquidityTransferMinor: dto.maxPerLiquidityTransferMinor
          ? BigInt(dto.maxPerLiquidityTransferMinor)
          : null,
        maxLiquidityTransfersPerDay: dto.maxLiquidityTransfersPerDay ?? null,
        maxLiquidityBalanceMinor: dto.maxLiquidityBalanceMinor
          ? BigInt(dto.maxLiquidityBalanceMinor)
          : null,
        confirmationDelayMinutes: dto.confirmationDelayMinutes ?? 120,
      },
    });

    await this.audit.log({
      actorId: actor.id,
      actorRole: actor.role,
      action: 'OPERATIONAL_LIMIT_CREATED',
      entityType: 'OperationalLimit',
      entityId: created.id,
      afterJson: created,
    });
    return created;
  }

  async updateLimit(id: string, rawDto: unknown, actor: AuthenticatedUser) {
    const dto = validateWithZod(
      upsertLimitSchema.extend({ isActive: z.boolean().optional() }),
      rawDto,
    );
    const before = await this.prisma.operationalLimit.findUnique({ where: { id } });
    if (!before) throw new NotFoundException('Limite opérationnelle introuvable');

    const updated = await this.prisma.operationalLimit.update({
      where: { id },
      data: {
        ...(dto.maxPerLiquidityTransferMinor !== undefined
          ? {
              maxPerLiquidityTransferMinor: dto.maxPerLiquidityTransferMinor
                ? BigInt(dto.maxPerLiquidityTransferMinor)
                : null,
            }
          : {}),
        ...(dto.maxLiquidityTransfersPerDay !== undefined
          ? { maxLiquidityTransfersPerDay: dto.maxLiquidityTransfersPerDay }
          : {}),
        ...(dto.maxLiquidityBalanceMinor !== undefined
          ? {
              maxLiquidityBalanceMinor: dto.maxLiquidityBalanceMinor
                ? BigInt(dto.maxLiquidityBalanceMinor)
                : null,
            }
          : {}),
        ...(dto.confirmationDelayMinutes !== undefined
          ? { confirmationDelayMinutes: dto.confirmationDelayMinutes }
          : {}),
        ...(dto.isActive !== undefined ? { isActive: dto.isActive } : {}),
      },
    });

    await this.audit.log({
      actorId: actor.id,
      actorRole: actor.role,
      action: 'OPERATIONAL_LIMIT_UPDATED',
      entityType: 'OperationalLimit',
      entityId: id,
      beforeJson: before,
      afterJson: updated,
    });
    return updated;
  }
}
