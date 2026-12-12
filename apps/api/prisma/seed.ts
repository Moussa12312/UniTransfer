import {
  CashMovementType,
  CorridorStatus,
  NotificationCategory,
  NotificationChannel,
  NotificationSeverity,
  PaymentMethodCategory,
  PrismaClient,
  UserRole,
  WithdrawalMode,
} from '@prisma/client';
import * as argon2 from 'argon2';

const prisma = new PrismaClient();

async function main() {
  console.log('Seeding UniTransfer database...');

  // 1. Devises
  const currencies = [
    { code: 'XOF', name: 'Franc CFA (BCEAO)', symbol: 'FCFA', decimals: 0 },
    { code: 'EUR', name: 'Euro', symbol: '€', decimals: 2 },
    { code: 'USD', name: 'Dollar américain', symbol: '$', decimals: 2 },
  ];

  for (const c of currencies) {
    await prisma.currency.upsert({
      where: { code: c.code },
      update: c,
      create: c,
    });
  }

  // 2. Pays
  const mali = await prisma.country.upsert({
    where: { code: 'ML' },
    update: {},
    create: {
      code: 'ML',
      name: 'Mali',
      dialCode: '+223',
      timezone: 'Africa/Bamako',
      defaultLocale: 'fr-FR',
    },
  });

  const france = await prisma.country.upsert({
    where: { code: 'FR' },
    update: {},
    create: {
      code: 'FR',
      name: 'France',
      dialCode: '+33',
      timezone: 'Europe/Paris',
      defaultLocale: 'fr-FR',
    },
  });

  const senegal = await prisma.country.upsert({
    where: { code: 'SN' },
    update: {},
    create: {
      code: 'SN',
      name: 'Sénégal',
      dialCode: '+221',
      timezone: 'Africa/Dakar',
      defaultLocale: 'fr-FR',
    },
  });

  // Liaisons Pays <-> Devises
  const ccLinks = [
    { countryId: mali.id, currencyCode: 'XOF', isDefault: true },
    { countryId: senegal.id, currencyCode: 'XOF', isDefault: true },
    { countryId: france.id, currencyCode: 'EUR', isDefault: true },
  ];
  for (const link of ccLinks) {
    await prisma.countryCurrency.upsert({
      where: {
        countryId_currencyCode: {
          countryId: link.countryId,
          currencyCode: link.currencyCode,
        },
      },
      update: { isDefault: link.isDefault },
      create: link,
    });
  }

  // 3. Agences
  const agencyBamako = await prisma.agency.upsert({
    where: { code: 'ML-BKO-01' },
    update: {},
    create: {
      code: 'ML-BKO-01',
      name: 'Agence Bamako Centre',
      countryId: mali.id,
      city: 'Bamako',
      address: 'Avenue de la Nation, Bamako',
      phone: '+22320220001',
    },
  });

  const agencyParis = await prisma.agency.upsert({
    where: { code: 'FR-PAR-01' },
    update: {},
    create: {
      code: 'FR-PAR-01',
      name: 'Agence Paris Nord',
      countryId: france.id,
      city: 'Paris',
      address: '12 Rue de la Gare, 75010 Paris',
      phone: '+33142000001',
    },
  });

  // 4. Moyens de paiement configurables (Section 5.4)
  const pmDefs = [
    {
      code: 'ML_CASH_XOF',
      name: 'Espèces',
      category: PaymentMethodCategory.CASH,
      countryId: mali.id,
      currencyCode: 'XOF',
      providerName: 'Caisse Physique',
      proofThresholdMinor: 500000n,
    },
    {
      code: 'ML_ORANGE_XOF',
      name: 'Orange Money',
      category: PaymentMethodCategory.MOBILE_MONEY,
      countryId: mali.id,
      currencyCode: 'XOF',
      providerName: 'Orange Mali',
      proofThresholdMinor: 250000n,
    },
    {
      code: 'ML_MOOV_XOF',
      name: 'Moov Money',
      category: PaymentMethodCategory.MOBILE_MONEY,
      countryId: mali.id,
      currencyCode: 'XOF',
      providerName: 'Moov Africa Malitel',
      proofThresholdMinor: 250000n,
    },
    {
      code: 'ML_BANK_XOF',
      name: 'Banque',
      category: PaymentMethodCategory.BANK,
      countryId: mali.id,
      currencyCode: 'XOF',
      providerName: 'Virement Bancaire Local',
      alwaysRequireProof: true,
      proofThresholdMinor: 0n,
    },
    {
      code: 'FR_CASH_EUR',
      name: 'Espèces EUR',
      category: PaymentMethodCategory.CASH,
      countryId: france.id,
      currencyCode: 'EUR',
      providerName: 'Caisse Physique',
      proofThresholdMinor: 100000n, // 1000.00 EUR
    },
    {
      code: 'FR_BANK_EUR',
      name: 'Virement SEPA',
      category: PaymentMethodCategory.BANK,
      countryId: france.id,
      currencyCode: 'EUR',
      providerName: 'Banque SEPA',
      alwaysRequireProof: true,
      proofThresholdMinor: 0n,
    },
  ];

  const paymentMethods: Record<string, { id: string; currencyCode: string; countryId: string }> = {};
  for (const pm of pmDefs) {
    const rec = await prisma.paymentMethod.upsert({
      where: { code: pm.code },
      update: pm,
      create: pm,
    });
    paymentMethods[pm.code] = rec;
  }

  // Affectations agences <-> moyens
  for (const code of ['ML_CASH_XOF', 'ML_ORANGE_XOF', 'ML_MOOV_XOF', 'ML_BANK_XOF']) {
    await prisma.agencyPaymentMethod.upsert({
      where: {
        agencyId_paymentMethodId: {
          agencyId: agencyBamako.id,
          paymentMethodId: paymentMethods[code].id,
        },
      },
      update: { isActive: true },
      create: { agencyId: agencyBamako.id, paymentMethodId: paymentMethods[code].id },
    });
  }
  for (const code of ['FR_CASH_EUR', 'FR_BANK_EUR']) {
    await prisma.agencyPaymentMethod.upsert({
      where: {
        agencyId_paymentMethodId: {
          agencyId: agencyParis.id,
          paymentMethodId: paymentMethods[code].id,
        },
      },
      update: { isActive: true },
      create: { agencyId: agencyParis.id, paymentMethodId: paymentMethods[code].id },
    });
  }

  // 5. Utilisateurs initiaux (Proprietaire + 2 Operateurs)
  // M7 : interdire les mots de passe de demonstration par defaut en production
  if (
    process.env.NODE_ENV === 'production' &&
    (!process.env.SEED_OWNER_PASSWORD || !process.env.SEED_OPERATOR_PASSWORD)
  ) {
    throw new Error(
      'En production, SEED_OWNER_PASSWORD et SEED_OPERATOR_PASSWORD doivent être explicitement définis.',
    );
  }
  const ownerPassword = process.env.SEED_OWNER_PASSWORD || 'Owner@UniTransfer2026!';
  const operatorPassword = process.env.SEED_OPERATOR_PASSWORD || 'Operator@UniTransfer2026!';

  const owner = await prisma.user.upsert({
    where: { email: 'owner@unitransfer.local' },
    update: {},
    create: {
      email: 'owner@unitransfer.local',
      passwordHash: await argon2.hash(ownerPassword, { type: argon2.argon2id }),
      firstName: 'Moussa',
      lastName: 'Coulibaly',
      phone: '+22370000001',
      role: UserRole.OWNER,
    },
  });

  const operatorMali = await prisma.user.upsert({
    where: { email: 'ousmane@unitransfer.local' },
    update: {},
    create: {
      operatorCode: 'OP-ML-001',
      email: 'ousmane@unitransfer.local',
      passwordHash: await argon2.hash(operatorPassword, { type: argon2.argon2id }),
      firstName: 'Ousmane',
      lastName: 'Traoré',
      phone: '+22376000002',
      role: UserRole.OPERATOR,
      countryId: mali.id,
      agencyId: agencyBamako.id,
    },
  });

  const operatorFrance = await prisma.user.upsert({
    where: { email: 'amara@unitransfer.local' },
    update: {},
    create: {
      operatorCode: 'OP-FR-001',
      email: 'amara@unitransfer.local',
      passwordHash: await argon2.hash(operatorPassword, { type: argon2.argon2id }),
      firstName: 'Amara',
      lastName: 'Diallo',
      phone: '+33610000003',
      role: UserRole.OPERATOR,
      countryId: france.id,
      agencyId: agencyParis.id,
    },
  });

  // Affectations Operateurs <-> Moyens + Comptes de liquidites separes
  const maliBalances: Array<{ code: string; balance: bigint; alert: bigint }> = [
    { code: 'ML_CASH_XOF', balance: 1_200_000n, alert: 200_000n },
    { code: 'ML_ORANGE_XOF', balance: 850_000n, alert: 150_000n },
    { code: 'ML_MOOV_XOF', balance: 500_000n, alert: 100_000n },
    { code: 'ML_BANK_XOF', balance: 300_000n, alert: 100_000n },
  ];

  for (const item of maliBalances) {
    const pm = paymentMethods[item.code];
    await prisma.operatorPaymentMethod.upsert({
      where: {
        userId_paymentMethodId: { userId: operatorMali.id, paymentMethodId: pm.id },
      },
      update: { isActive: true },
      create: { userId: operatorMali.id, paymentMethodId: pm.id },
    });

    const acc = await prisma.liquidityAccount.upsert({
      where: {
        countryId_agencyId_operatorId_currencyCode_paymentMethodId: {
          countryId: mali.id,
          agencyId: agencyBamako.id,
          operatorId: operatorMali.id,
          currencyCode: 'XOF',
          paymentMethodId: pm.id,
        },
      },
      update: {},
      create: {
        countryId: mali.id,
        agencyId: agencyBamako.id,
        operatorId: operatorMali.id,
        currencyCode: 'XOF',
        paymentMethodId: pm.id,
        calculatedBalanceMinor: item.balance,
        reservedBalanceMinor: 0n,
        verifiedBalanceMinor: item.balance,
        lowBalanceAlertMinor: item.alert,
      },
    });

    const ref = `INIT-${item.code}-OPML001`;
    await prisma.cashMovement.upsert({
      where: { reference: ref },
      update: {},
      create: {
        reference: ref,
        liquidityAccountId: acc.id,
        type: CashMovementType.DEPOSIT_SUPPLY,
        amountDeltaMinor: item.balance,
        balanceAfterMinor: item.balance,
        sourceOrDest: 'Approvisionnement initial Propriétaire',
        reason: 'Dotation initiale vérifiée',
        actorId: owner.id,
      },
    });
  }

  for (const item of [
    { code: 'FR_CASH_EUR', balance: 500_000n, alert: 50_000n }, // 5 000,00 EUR
    { code: 'FR_BANK_EUR', balance: 1_200_000n, alert: 100_000n }, // 12 000,00 EUR
  ]) {
    const pm = paymentMethods[item.code];
    await prisma.operatorPaymentMethod.upsert({
      where: {
        userId_paymentMethodId: { userId: operatorFrance.id, paymentMethodId: pm.id },
      },
      update: { isActive: true },
      create: { userId: operatorFrance.id, paymentMethodId: pm.id },
    });

    const acc = await prisma.liquidityAccount.upsert({
      where: {
        countryId_agencyId_operatorId_currencyCode_paymentMethodId: {
          countryId: france.id,
          agencyId: agencyParis.id,
          operatorId: operatorFrance.id,
          currencyCode: 'EUR',
          paymentMethodId: pm.id,
        },
      },
      update: {},
      create: {
        countryId: france.id,
        agencyId: agencyParis.id,
        operatorId: operatorFrance.id,
        currencyCode: 'EUR',
        paymentMethodId: pm.id,
        calculatedBalanceMinor: item.balance,
        reservedBalanceMinor: 0n,
        verifiedBalanceMinor: item.balance,
        lowBalanceAlertMinor: item.alert,
      },
    });

    const ref = `INIT-${item.code}-OPFR001`;
    await prisma.cashMovement.upsert({
      where: { reference: ref },
      update: {},
      create: {
        reference: ref,
        liquidityAccountId: acc.id,
        type: CashMovementType.DEPOSIT_SUPPLY,
        amountDeltaMinor: item.balance,
        balanceAfterMinor: item.balance,
        sourceOrDest: 'Approvisionnement initial Propriétaire',
        reason: 'Dotation initiale vérifiée',
        actorId: owner.id,
      },
    });
  }

  // 6. Corridors initiaux (France -> Mali et Mali -> France)
  const corridorFrMl = await prisma.corridor.upsert({
    where: {
      originCountryId_destinationCountryId_originCurrencyCode_destinationCurrencyCode: {
        originCountryId: france.id,
        destinationCountryId: mali.id,
        originCurrencyCode: 'EUR',
        destinationCurrencyCode: 'XOF',
      },
    },
    update: {},
    create: {
      name: 'France (EUR) → Mali (XOF)',
      originCountryId: france.id,
      destinationCountryId: mali.id,
      originCurrencyCode: 'EUR',
      destinationCurrencyCode: 'XOF',
      status: CorridorStatus.ACTIVE,
      allowedWithdrawalModes: [WithdrawalMode.DIRECT, WithdrawalMode.TICKET],
      autoAvailableOnOriginReceipt: true,
      allowDestinationMethodSwitch: true,
      ticketValidityMinutes: 1440,
      minAmountOriginMinor: 1000n, // 10,00 EUR
      maxAmountOriginMinor: 500000n, // 5 000,00 EUR
    },
  });

  const existingRateFrMl = await prisma.exchangeRate.findFirst({
    where: { corridorId: corridorFrMl.id, isActive: true },
  });
  if (!existingRateFrMl) {
    await prisma.exchangeRate.create({
      data: {
        corridorId: corridorFrMl.id,
        rate: '655.95700000',
        createdById: owner.id,
      },
    });
  }

  const existingFeeFrMl = await prisma.feeCommissionRule.findFirst({
    where: { corridorId: corridorFrMl.id, isActive: true },
  });
  if (!existingFeeFrMl) {
    await prisma.feeCommissionRule.create({
      data: {
        corridorId: corridorFrMl.id,
        feeFixedOriginMinor: 250n, // 2,50 EUR
        feePercentBps: 150, // 1.50%
        commissionFixedOriginMinor: 100n,
        commissionPercentBps: 50, // 0.50%
        createdById: owner.id,
      },
    });
  }

  const corridorMlFr = await prisma.corridor.upsert({
    where: {
      originCountryId_destinationCountryId_originCurrencyCode_destinationCurrencyCode: {
        originCountryId: mali.id,
        destinationCountryId: france.id,
        originCurrencyCode: 'XOF',
        destinationCurrencyCode: 'EUR',
      },
    },
    update: {},
    create: {
      name: 'Mali (XOF) → France (EUR)',
      originCountryId: mali.id,
      destinationCountryId: france.id,
      originCurrencyCode: 'XOF',
      destinationCurrencyCode: 'EUR',
      status: CorridorStatus.ACTIVE,
      allowedWithdrawalModes: [WithdrawalMode.DIRECT, WithdrawalMode.TICKET],
      autoAvailableOnOriginReceipt: true,
      allowDestinationMethodSwitch: true,
      ticketValidityMinutes: 1440,
      minAmountOriginMinor: 5000n,
      maxAmountOriginMinor: 3000000n,
    },
  });

  const existingRateMlFr = await prisma.exchangeRate.findFirst({
    where: { corridorId: corridorMlFr.id, isActive: true },
  });
  if (!existingRateMlFr) {
    await prisma.exchangeRate.create({
      data: {
        corridorId: corridorMlFr.id,
        rate: '0.00152449',
        createdById: owner.id,
      },
    });
  }

  const existingFeeMlFr = await prisma.feeCommissionRule.findFirst({
    where: { corridorId: corridorMlFr.id, isActive: true },
  });
  if (!existingFeeMlFr) {
    await prisma.feeCommissionRule.create({
      data: {
        corridorId: corridorMlFr.id,
        feeFixedOriginMinor: 1500n,
        feePercentBps: 150,
        commissionFixedOriginMinor: 500n,
        commissionPercentBps: 50,
        createdById: owner.id,
      },
    });
  }

  // 7. Modeles de notification par defaut (Section 15)
  const templates = [
    {
      code: 'TRANSFER_CREATED_SENDER',
      locale: 'fr-FR',
      channel: NotificationChannel.SMS,
      bodyTemplate:
        'UniTransfer: Vos fonds ont bien ete recus (Ref {{reference}}). Montant a recevoir: {{netPayout}}.',
    },
    {
      code: 'TRANSFER_PAID_BENEFICIARY',
      locale: 'fr-FR',
      channel: NotificationChannel.SMS,
      bodyTemplate:
        'UniTransfer: Paiement confirme pour le transfert {{reference}} ({{amount}}). Merci.',
    },
  ];
  for (const t of templates) {
    await prisma.notificationTemplate.upsert({
      where: {
        code_locale_channel: {
          code: t.code,
          locale: t.locale,
          channel: t.channel,
        },
      },
      update: t,
      create: t,
    });
  }

  // 8. Notification de bienvenue reelle
  const existingWelcomeNotif = await prisma.notification.findFirst({
    where: { userId: operatorMali.id },
  });
  if (!existingWelcomeNotif) {
    await prisma.notification.create({
      data: {
        userId: operatorMali.id,
        category: NotificationCategory.ADMIN_MESSAGE,
        severity: NotificationSeverity.INFO,
        title: 'Caisse initialisée',
        message: 'Vos 4 comptes de liquidités (Espèces, Orange Money, Moov Money, Banque) sont actifs.',
        targetUrl: '/operator/cashbox',
      },
    });
  }

  console.log('Seed completed successfully.');
  console.log(`Owner login: owner@unitransfer.local`);
  console.log(`Operator Mali login: ousmane@unitransfer.local`);
  console.log(`Operator France login: amara@unitransfer.local`);
}

main()
  .catch((err) => {
    console.error(err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
