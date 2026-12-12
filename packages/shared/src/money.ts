/**
 * Utilitaires monétaires exacts (zéro flottant).
 * Tous les montants sont représentés en unités mineures (BigInt),
 * ex. XOF (0 décimale) -> 1 FCFA = 1n ; EUR (2 décimales) -> 1,50 EUR = 150n.
 * Les taux de change sont exprimés sous forme de chaîne décimale exacte (ex: "655.95700000").
 */

const RATE_SCALE = 100_000_000n; // 10^8

export function parseDecimalToScaledBigInt(
  decimalStr: string,
  scaleDecimals: number = 8,
): bigint {
  const cleaned = decimalStr.trim().replace(/\s+/g, '').replace(',', '.');
  if (!/^-?\d+(\.\d+)?$/.test(cleaned)) {
    throw new Error(`Montant décimal invalide : "${decimalStr}"`);
  }
  const negative = cleaned.startsWith('-');
  const unsigned = negative ? cleaned.slice(1) : cleaned;
  const [intPart, fracPart = ''] = unsigned.split('.');
  if (fracPart.length > scaleDecimals) {
    throw new Error(
      `Maximum ${scaleDecimals} décimale(s) autorisée(s) pour cette devise`,
    );
  }
  const paddedFrac = fracPart.padEnd(scaleDecimals, '0');
  const factor = 10n ** BigInt(scaleDecimals);
  const result = BigInt(intPart) * factor + BigInt(paddedFrac || '0');
  return negative ? -result : result;
}

export function majorToMinor(amountMajor: string, decimals: number): bigint {
  if (decimals < 0 || decimals > 6) {
    throw new Error(`Unsupported currency decimals: ${decimals}`);
  }
  return parseDecimalToScaledBigInt(amountMajor, decimals);
}

export function minorToMajorString(amountMinor: bigint, decimals: number): string {
  const negative = amountMinor < 0n;
  const abs = negative ? -amountMinor : amountMinor;
  if (decimals === 0) {
    return `${negative ? '-' : ''}${abs.toString()}`;
  }
  const factor = 10n ** BigInt(decimals);
  const intPart = abs / factor;
  const fracPart = (abs % factor).toString().padStart(decimals, '0');
  return `${negative ? '-' : ''}${intPart.toString()}.${fracPart}`;
}

export function formatMoneyDisplay(
  amountMinor: bigint | string | number,
  decimals: number,
  symbol: string,
  locale: string = 'fr-FR',
): string {
  const val = typeof amountMinor === 'bigint' ? amountMinor : BigInt(amountMinor);
  const majorStr = minorToMajorString(val, decimals);
  const negative = majorStr.startsWith('-');
  const unsigned = negative ? majorStr.slice(1) : majorStr;
  const [intPart, fracPart] = unsigned.split('.');

  const sep = locale.startsWith('fr') ? ' ' : ',';
  const decSep = locale.startsWith('fr') ? ',' : '.';
  const formattedInt = intPart.replace(/\B(?=(\d{3})+(?!\d))/g, sep);
  const fullNum = fracPart !== undefined ? `${formattedInt}${decSep}${fracPart}` : formattedInt;
  return `${negative ? '-' : ''}${fullNum} ${symbol}`;
}

/**
 * Arrondi demi-supérieur (half-up) pour division entière exacte.
 */
export function divideRoundHalfUp(numerator: bigint, denominator: bigint): bigint {
  if (denominator <= 0n) {
    throw new Error('Denominator must be strictly positive');
  }
  const negative = numerator < 0n;
  const absNum = negative ? -numerator : numerator;
  const quotient = absNum / denominator;
  const remainder = absNum % denominator;
  const rounded = remainder * 2n >= denominator ? quotient + 1n : quotient;
  return negative ? -rounded : rounded;
}

export interface QuoteCalculationInput {
  principalOriginMinor: bigint;
  originDecimals: number;
  destinationDecimals: number;
  exchangeRate: string; // Ex: "655.95700000" (1 unité origine = X unités destination)
  feeFixedOriginMinor: bigint;
  feePercentBps: number; // Basis points: 100 bps = 1.00%
  commissionFixedOriginMinor: bigint;
  commissionPercentBps: number;
}

export interface QuoteCalculationResult {
  principalOriginMinor: bigint;
  feeOriginMinor: bigint;
  totalPaidOriginMinor: bigint;
  commissionOriginMinor: bigint;
  exchangeRate: string;
  grossDestinationMinor: bigint;
  netPayoutDestinationMinor: bigint;
}

/**
 * Moteur de calcul financier déterministe (Section 6.4).
 * Ne dépend d'aucun flottant JS.
 */
export function calculateTransferQuote(
  input: QuoteCalculationInput,
): QuoteCalculationResult {
  if (input.principalOriginMinor <= 0n) {
    throw new Error('Principal amount must be strictly positive');
  }
  if (input.feePercentBps < 0 || input.commissionPercentBps < 0) {
    throw new Error('Fee/commission basis points cannot be negative');
  }

  const rateScaled = parseDecimalToScaledBigInt(input.exchangeRate, 8);
  if (rateScaled <= 0n) {
    throw new Error('Exchange rate must be strictly positive');
  }

  const percentFee = divideRoundHalfUp(
    input.principalOriginMinor * BigInt(input.feePercentBps),
    10_000n,
  );
  const feeOriginMinor = input.feeFixedOriginMinor + percentFee;
  const totalPaidOriginMinor = input.principalOriginMinor + feeOriginMinor;

  const percentCommission = divideRoundHalfUp(
    input.principalOriginMinor * BigInt(input.commissionPercentBps),
    10_000n,
  );
  const commissionOriginMinor = input.commissionFixedOriginMinor + percentCommission;

  // Conversion exacte origine (originDecimals) -> destination (destinationDecimals)
  const originFactor = 10n ** BigInt(input.originDecimals);
  const destFactor = 10n ** BigInt(input.destinationDecimals);

  const numerator = input.principalOriginMinor * rateScaled * destFactor;
  const denominator = RATE_SCALE * originFactor;
  const grossDestinationMinor = divideRoundHalfUp(numerator, denominator);

  return {
    principalOriginMinor: input.principalOriginMinor,
    feeOriginMinor,
    totalPaidOriginMinor,
    commissionOriginMinor,
    exchangeRate: input.exchangeRate,
    grossDestinationMinor,
    netPayoutDestinationMinor: grossDestinationMinor,
  };
}
