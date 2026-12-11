import { ConflictException } from '@nestjs/common';
import { TicketStatus, TransferStatus, UserRole } from '@prisma/client';
import { describe, expect, it, vi } from 'vitest';
import { TransfersService } from './transfers.service';

describe('TransfersService — Règles critiques anti-double paiement & tickets', () => {
  const actor = {
    id: 'op-1',
    email: 'ousmane@unitransfer.local',
    firstName: 'Ousmane',
    lastName: 'Traoré',
    role: UserRole.OPERATOR,
    countryId: 'country-ml',
    agencyId: 'agency-bko',
    operatorCode: 'OP-ML-001',
    sessionId: 'sess-1',
  };

  it('validateTicket ne marque JAMAIS le transfert comme PAID et ne touche pas la caisse', async () => {
    const updateTransfer = vi.fn().mockResolvedValue({ status: TransferStatus.TICKET_VALIDATED });
    const updateTicket = vi.fn().mockResolvedValue({
      id: 'tkt-1',
      code: 'TKT-ABCD-1234-EFGH',
      status: TicketStatus.PRESENTED_VALIDATED,
    });
    const liquidityUpdate = vi.fn();

    const txMock = {
      withdrawalTicket: { update: updateTicket },
      transfer: { update: updateTransfer },
      transferEvent: { create: vi.fn() },
      liquidityAccount: { update: liquidityUpdate },
    };

    const prismaMock = {
      withdrawalTicket: {
        findUnique: vi.fn().mockResolvedValue({
          id: 'tkt-1',
          code: 'TKT-ABCD-1234-EFGH',
          transferId: 'trf-1',
          status: TicketStatus.VALID,
          expiresAt: new Date(Date.now() + 3600_000),
          transfer: {
            id: 'trf-1',
            reference: 'UT-261211-AAAA',
            status: TransferStatus.TICKET_ISSUED,
            destinationCountryId: 'country-ml',
          },
        }),
      },
      $transaction: vi.fn((cb: (tx: unknown) => Promise<unknown>) => cb(txMock)),
    };

    const auditMock = { log: vi.fn() };
    const notifMock = {};

    const service = new TransfersService(
      prismaMock as never,
      auditMock as never,
      notifMock as never,
    );

    const res = await service.validateTicket('TKT-ABCD-1234-EFGH', actor);

    expect(res.ticket.status).toBe(TicketStatus.PRESENTED_VALIDATED);
    expect(updateTransfer).toHaveBeenCalledWith({
      where: { id: 'trf-1' },
      data: { status: TransferStatus.TICKET_VALIDATED },
    });
    expect(liquidityUpdate).not.toHaveBeenCalled();
  });

  it('executePayout refuse catégoriquement un second paiement (TRANSFER_ALREADY_PAID)', async () => {
    const txMock = {
      $queryRaw: vi.fn().mockResolvedValue([{ id: 'trf-paid' }]),
      transfer: {
        findUniqueOrThrow: vi.fn().mockResolvedValue({
          id: 'trf-paid',
          status: TransferStatus.PAID,
          payout: { id: 'pay-existing' },
          destinationCountryId: 'country-ml',
        }),
      },
    };

    const prismaMock = {
      idempotencyKey: { findUnique: vi.fn().mockResolvedValue(null) },
      $transaction: vi.fn((cb: (tx: unknown) => Promise<unknown>) => cb(txMock)),
    };

    const service = new TransfersService(
      prismaMock as never,
      { log: vi.fn() } as never,
      {} as never,
    );

    await expect(
      service.executePayout(
        'trf-paid',
        { paymentMethodId: 'pm-cash', beneficiaryIdVerified: true },
        actor,
      ),
    ).rejects.toThrow(ConflictException);
  });
});
