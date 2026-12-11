import { z } from 'zod';
import {
  CORRIDOR_STATUS,
  PAYMENT_METHOD_CATEGORY,
  WITHDRAWAL_MODE,
} from './enums';

export const loginSchema = z.object({
  email: z.string().trim().email('Adresse e-mail invalide'),
  password: z.string().min(8, 'Mot de passe requis (8 caractères minimum)'),
  mfaCode: z.string().trim().length(6).optional(),
});

export const createCountrySchema = z.object({
  code: z.string().trim().toUpperCase().length(2, 'Code ISO-2 requis (ex: ML, FR)'),
  name: z.string().trim().min(2).max(100),
  dialCode: z.string().trim().regex(/^\+\d{1,4}$/, 'Indicatif invalide (ex: +223)'),
  timezone: z.string().trim().min(2).max(60),
  defaultLocale: z.string().trim().min(2).max(10).default('fr-FR'),
  currencyCodes: z.array(z.string().trim().toUpperCase().length(3)).min(1),
});

export const createCurrencySchema = z.object({
  code: z.string().trim().toUpperCase().length(3, 'Code ISO-3 requis (ex: XOF, EUR)'),
  name: z.string().trim().min(2).max(80),
  symbol: z.string().trim().min(1).max(12),
  decimals: z.number().int().min(0).max(6),
});

export const createAgencySchema = z.object({
  code: z.string().trim().toUpperCase().min(2).max(20),
  name: z.string().trim().min(2).max(120),
  countryId: z.string().uuid(),
  city: z.string().trim().min(2).max(80),
  address: z.string().trim().max(255).optional(),
  phone: z.string().trim().max(30).optional(),
});

export const createPaymentMethodSchema = z.object({
  code: z.string().trim().toUpperCase().min(2).max(40),
  name: z.string().trim().min(2).max(100),
  category: z.enum([
    PAYMENT_METHOD_CATEGORY.CASH,
    PAYMENT_METHOD_CATEGORY.MOBILE_MONEY,
    PAYMENT_METHOD_CATEGORY.BANK,
    PAYMENT_METHOD_CATEGORY.OTHER,
  ]),
  countryId: z.string().uuid(),
  currencyCode: z.string().trim().toUpperCase().length(3),
  providerName: z.string().trim().max(100).optional(),
  alwaysRequireProof: z.boolean().default(false),
  proofThresholdMinor: z.string().regex(/^\d+$/).default('0'),
});

export const createCorridorSchema = z.object({
  name: z.string().trim().min(3).max(140),
  originCountryId: z.string().uuid(),
  destinationCountryId: z.string().uuid(),
  originCurrencyCode: z.string().trim().toUpperCase().length(3),
  destinationCurrencyCode: z.string().trim().toUpperCase().length(3),
  exchangeRate: z.string().regex(/^\d+(\.\d{1,8})?$/, 'Taux décimal invalide'),
  feeFixedOriginMinor: z.string().regex(/^\d+$/).default('0'),
  feePercentBps: z.number().int().min(0).max(5000).default(0),
  commissionFixedOriginMinor: z.string().regex(/^\d+$/).default('0'),
  commissionPercentBps: z.number().int().min(0).max(5000).default(0),
  minAmountOriginMinor: z.string().regex(/^\d+$/).default('1'),
  maxAmountOriginMinor: z.string().regex(/^\d+$/),
  allowedWithdrawalModes: z
    .array(z.enum([WITHDRAWAL_MODE.DIRECT, WITHDRAWAL_MODE.TICKET]))
    .min(1),
  autoAvailableOnOriginReceipt: z.boolean().default(true),
  allowDestinationMethodSwitch: z.boolean().default(true),
  ticketValidityMinutes: z.number().int().min(15).max(43200).default(1440),
  status: z
    .enum([CORRIDOR_STATUS.ACTIVE, CORRIDOR_STATUS.SUSPENDED, CORRIDOR_STATUS.CLOSED])
    .default(CORRIDOR_STATUS.ACTIVE),
});

export const createOperatorSchema = z.object({
  email: z.string().trim().email(),
  password: z.string().min(10, '10 caractères minimum'),
  firstName: z.string().trim().min(2).max(80),
  lastName: z.string().trim().min(2).max(80),
  phone: z.string().trim().min(6).max(30),
  countryId: z.string().uuid(),
  agencyId: z.string().uuid(),
  paymentMethodIds: z.array(z.string().uuid()).default([]),
});
