import { describe, expect, it } from 'vitest';
import {
  calculateTransferQuote,
  formatMoneyDisplay,
  majorToMinor,
  minorToMajorString,
} from './money';

describe('Exact Money Arithmetic (Zero Float)', () => {
  it('converts major units to minor BigInt without float drift', () => {
    expect(majorToMinor('100.55', 2)).toBe(10055n);
    expect(majorToMinor('150,50', 2)).toBe(15050n);
    expect(majorToMinor('0.10', 2) + majorToMinor('0.20', 2)).toBe(30n);
    expect(majorToMinor('2850000', 0)).toBe(2_850_000n);
    expect(minorToMajorString(10055n, 2)).toBe('100.55');
    expect(minorToMajorString(2_850_000n, 0)).toBe('2850000');
  });

  it('M1: rejects excess fractional digits instead of silently truncating', () => {
    expect(() => majorToMinor('150.999', 2)).toThrow();
    expect(() => majorToMinor('1000.5', 0)).toThrow();
  });

  it('formats money cleanly for display', () => {
    expect(formatMoneyDisplay(2_850_000n, 0, 'FCFA', 'fr-FR')).toBe(
      '2 850 000 FCFA',
    );
    expect(formatMoneyDisplay(15050n, 2, '€', 'fr-FR')).toBe('150,50 €');
  });

  it('computes deterministic EUR -> XOF transfer quote', () => {
    // 100.00 EUR = 10000 centimes; frais = 2.50 EUR + 1.50% (1.50 EUR) = 4.00 EUR
    // Taux = 655.957 -> 65 596 FCFA (arrondi half-up de 65595.7)
    const quote = calculateTransferQuote({
      principalOriginMinor: 10_000n,
      originDecimals: 2,
      destinationDecimals: 0,
      exchangeRate: '655.95700000',
      feeFixedOriginMinor: 250n,
      feePercentBps: 150,
      commissionFixedOriginMinor: 100n,
      commissionPercentBps: 50,
    });

    expect(quote.feeOriginMinor).toBe(400n);
    expect(quote.totalPaidOriginMinor).toBe(10_400n);
    expect(quote.commissionOriginMinor).toBe(150n);
    expect(quote.netPayoutDestinationMinor).toBe(65_596n);
  });

  it('rejects non-positive principal or invalid decimals', () => {
    expect(() =>
      calculateTransferQuote({
        principalOriginMinor: 0n,
        originDecimals: 2,
        destinationDecimals: 0,
        exchangeRate: '655.957',
        feeFixedOriginMinor: 0n,
        feePercentBps: 0,
        commissionFixedOriginMinor: 0n,
        commissionPercentBps: 0,
      }),
    ).toThrow();
  });
});
