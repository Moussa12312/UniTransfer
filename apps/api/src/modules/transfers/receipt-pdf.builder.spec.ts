import { TransferStatus, WithdrawalMode } from '@prisma/client';
import { describe, expect, it } from 'vitest';
import {
  buildTransferReceiptPdf,
  buildWithdrawalTicketPdf,
  ReceiptTransferData,
} from './receipt-pdf.builder';

describe('Receipt PDF Builder — Reçus Premium & Tickets QR', () => {
  const sampleTransfer: ReceiptTransferData = {
    reference: 'UT-261213-ABCD1234',
    status: TransferStatus.AVAILABLE_FOR_PAYOUT,
    withdrawalMode: WithdrawalMode.TICKET,
    createdAt: new Date('2026-12-13T01:30:00Z'),
    corridor: {
      name: 'Mali (XOF) → France (EUR)',
      originCountry: { name: 'Mali', code: 'ML' },
      destinationCountry: { name: 'France', code: 'FR' },
    },
    originAgency: { name: 'Agence Bamako Centre', city: 'Bamako', code: 'ML-BKO-01' },
    originOperator: { firstName: 'Ousmane', lastName: 'Traoré', operatorCode: 'OP-ML-001' },
    sender: { firstName: 'Moussa', lastName: 'Kɔnɛ', phone: '+22370000001' },
    beneficiary: { firstName: 'Ismaila', lastName: 'Coulibaly', phone: '+33610000003' },
    originPaymentMethod: { name: 'Espèces' },
    financialSnapshot: {
      originCurrencyCode: 'XOF',
      destinationCurrencyCode: 'EUR',
      principalOriginMinor: 655_957n,
      feeOriginMinor: 11_339n,
      totalPaidOriginMinor: 667_296n,
      exchangeRate: '0.00152449',
      netPayoutDestMinor: 100_000n,
    },
    payout: null,
  };

  it('génère un reçu de transfert PDF valide avec QR code et caractères Unicode/Bambara', async () => {
    const buf = await buildTransferReceiptPdf(
      sampleTransfer,
      { code: 'XOF', symbol: 'FCFA', decimals: 0 },
      { code: 'EUR', symbol: '€', decimals: 2 },
    );
    expect(buf.subarray(0, 5).toString('ascii')).toBe('%PDF-');
    expect(buf.length).toBeGreaterThan(4000);
  });

  it('génère un reçu de paiement PDF valide (PAID)', async () => {
    const buf = await buildTransferReceiptPdf(
      {
        ...sampleTransfer,
        status: TransferStatus.PAID,
        payout: {
          reference: 'PAY-261213-XYZ987',
          paidAt: new Date('2026-12-13T01:45:00Z'),
          paymentMethod: { name: 'Espèces EUR' },
          agency: { name: 'Agence Paris Nord', city: 'Paris' },
          operator: { firstName: 'Amara', lastName: 'Diallo' },
        },
      },
      { code: 'XOF', symbol: 'FCFA', decimals: 0 },
      { code: 'EUR', symbol: '€', decimals: 2 },
    );
    expect(buf.subarray(0, 5).toString('ascii')).toBe('%PDF-');
    expect(buf.length).toBeGreaterThan(4000);
  });

  it('génère un Ticket de Retrait QR PDF valide', async () => {
    const buf = await buildWithdrawalTicketPdf(
      {
        code: 'TKT-9XRN-ANUE-SVZY',
        status: 'VALID',
        createdAt: new Date('2026-12-13T01:31:00Z'),
        expiresAt: new Date('2026-12-14T01:31:00Z'),
        qrPayload: JSON.stringify({ type: 'UNITRANSFER_TICKET', code: 'TKT-9XRN-ANUE-SVZY' }),
        issuerName: 'Amara Diallo',
        transfer: sampleTransfer,
      },
      { code: 'EUR', symbol: '€', decimals: 2 },
    );
    expect(buf.subarray(0, 5).toString('ascii')).toBe('%PDF-');
    expect(buf.length).toBeGreaterThan(4000);
  });
});
