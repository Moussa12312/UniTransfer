import { ConflictException, UnprocessableEntityException } from '@nestjs/common';
import {
  CashMovementType,
  TicketStatus,
  TransferStatus,
  UserRole,
  WithdrawalMode,
} from '@prisma/client';
import { describe, expect, it, vi } from 'vitest';
import { TransfersService } from './transfers.service';

describe('TransfersService — Non-régression C2, H1, H3 & anti-double paiement', () => {
  const opActor = {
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

  const ownerActor = {
    ...opActor,
    id: 'owner-1',
    role: UserRole.OWNER,
    countryId: null,
    agencyId: null,
  };

  it('C2: validateTicket refuse de ressusciter un transfert CANCELLED (409)', async () => {
    const txMock = {
      withdrawalTicket: {
        findUnique: vi.fn().mockResolvedValue({ id: 'tkt-1', transferId: 'trf-1' }),
        findUniqueOrThrow: vi.fn().mockResolvedValue({
          id: 'tkt-1',
          code: 'TKT-ABCD-2345-EFGH',
          transferId: 'trf-1',
          status: TicketStatus.VALID,
          expiresAt: new Date(Date.now() + 3600_000),
          transfer: {
            id: 'trf-1',
            status: TransferStatus.CANCELLED,
            destinationCountryId: 'country-ml',
          },
        }),
      },
      $queryRaw: vi.fn().mockResolvedValue([{ id: 'trf-1' }]),
    };

    const service = new TransfersService(
      { $transaction: vi.fn((cb: (tx: unknown) => Promise<unknown>) => cb(txMock)) } as never,
      { log: vi.fn() } as never,
      {} as never,
    );

    await expect(
      service.validateTicket('TKT-ABCD-2345-EFGH', opActor),
    ).rejects.toThrow(ConflictException);
  });

  it('C2: validateTicket refuse un transfert UNDER_REVIEW (409)', async () => {
    const txMock = {
      withdrawalTicket: {
        findUnique: vi.fn().mockResolvedValue({ id: 'tkt-1', transferId: 'trf-1' }),
        findUniqueOrThrow: vi.fn().mockResolvedValue({
          id: 'tkt-1',
          code: 'TKT-ABCD-2345-EFGH',
          transferId: 'trf-1',
          status: TicketStatus.VALID,
          expiresAt: new Date(Date.now() + 3600_000),
          transfer: {
            id: 'trf-1',
            status: TransferStatus.UNDER_REVIEW,
            destinationCountryId: 'country-ml',
          },
        }),
      },
      $queryRaw: vi.fn().mockResolvedValue([{ id: 'trf-1' }]),
    };

    const service = new TransfersService(
      { $transaction: vi.fn((cb: (tx: unknown) => Promise<unknown>) => cb(txMock)) } as never,
      { log: vi.fn() } as never,
      {} as never,
    );

    await expect(
      service.validateTicket('TKT-ABCD-2345-EFGH', opActor),
    ).rejects.toThrow(ConflictException);
  });

  it('C2: validateTicket sur TICKET_ISSUED valide le ticket sans JAMAIS payer ni débiter', async () => {
    const updateTransfer = vi
      .fn()
      .mockResolvedValue({ status: TransferStatus.TICKET_VALIDATED });
    const updateTicket = vi.fn().mockResolvedValue({
      id: 'tkt-1',
      code: 'TKT-ABCD-2345-EFGH',
      status: TicketStatus.PRESENTED_VALIDATED,
    });
    const liquidityUpdate = vi.fn();

    const txMock = {
      withdrawalTicket: {
        findUnique: vi.fn().mockResolvedValue({ id: 'tkt-1', transferId: 'trf-1' }),
        findUniqueOrThrow: vi.fn().mockResolvedValue({
          id: 'tkt-1',
          code: 'TKT-ABCD-2345-EFGH',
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
        update: updateTicket,
      },
      $queryRaw: vi.fn().mockResolvedValue([{ id: 'trf-1' }]),
      transfer: { update: updateTransfer },
      transferEvent: { create: vi.fn() },
      liquidityAccount: { update: liquidityUpdate },
    };

    const service = new TransfersService(
      { $transaction: vi.fn((cb: (tx: unknown) => Promise<unknown>) => cb(txMock)) } as never,
      { log: vi.fn() } as never,
      {} as never,
    );

    const res = await service.validateTicket('TKT-ABCD-2345-EFGH', opActor);

    expect(res.ticket.status).toBe(TicketStatus.PRESENTED_VALIDATED);
    expect(updateTransfer).toHaveBeenCalledWith({
      where: { id: 'trf-1' },
      data: { status: TransferStatus.TICKET_VALIDATED },
    });
    expect(liquidityUpdate).not.toHaveBeenCalled();
  });

  it('H1 + C2: annulation révoque les tickets et contre-passe la caisse origine (TRANSFER_REFUND_OUT)', async () => {
    const revokeTickets = vi.fn().mockResolvedValue({ count: 1 });
    const updateAccount = vi
      .fn()
      .mockResolvedValue({ id: 'acc-1', calculatedBalanceMinor: 900_000n });
    const createMovement = vi.fn().mockResolvedValue({ id: 'mov-ref-1' });

    const txMock = {
      $queryRaw: vi.fn().mockResolvedValue([{ id: 'trf-1' }]),
      transfer: {
        findUniqueOrThrow: vi.fn().mockResolvedValue({
          id: 'trf-1',
          reference: 'UT-261212-1111',
          status: TransferStatus.AVAILABLE_FOR_PAYOUT,
          originCountryId: 'country-ml',
          originAgencyId: 'agency-bko',
          originOperatorId: 'op-1',
          originPaymentMethodId: 'pm-cash',
          destinationCountryId: 'country-fr',
          payout: null,
          financialSnapshot: {
            originCurrencyCode: 'XOF',
            totalPaidOriginMinor: 100_000n,
          },
        }),
        update: vi.fn().mockResolvedValue({ id: 'trf-1', status: TransferStatus.CANCELLED }),
      },
      withdrawalTicket: { updateMany: revokeTickets },
      liquidityAccount: {
        findUnique: vi.fn().mockResolvedValue({
          id: 'acc-1',
          currency: { decimals: 0, symbol: 'FCFA' },
        }),
        update: updateAccount,
      },
      cashMovement: { create: createMovement },
      transferEvent: { create: vi.fn() },
    };

    const service = new TransfersService(
      { $transaction: vi.fn((cb: (tx: unknown) => Promise<unknown>) => cb(txMock)) } as never,
      { log: vi.fn() } as never,
      { notifyUser: vi.fn(), notifyCountryOperators: vi.fn() } as never,
    );

    await service.transitionStatus(
      'trf-1',
      TransferStatus.CANCELLED,
      'Demande expéditeur vérifiée en agence',
      ownerActor,
    );

    expect(revokeTickets).toHaveBeenCalled();
    expect(updateAccount).toHaveBeenCalledWith({
      where: { id: 'acc-1' },
      data: { calculatedBalanceMinor: { decrement: 100_000n } },
    });
    expect(createMovement).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          type: CashMovementType.TRANSFER_REFUND_OUT,
          amountDeltaMinor: -100_000n,
        }),
      }),
    );
  });

  const PM_UUID = '11111111-1111-4111-8111-111111111111';
  const CORRIDOR_UUID = '22222222-2222-4222-8222-222222222222';

  it('H3: executePayout refuse un paiement sans ticket validé lorsque withdrawalMode === TICKET', async () => {
    const txMock = {
      $queryRaw: vi.fn().mockResolvedValue([{ id: 'trf-tkt' }]),
      transfer: {
        findUniqueOrThrow: vi.fn().mockResolvedValue({
          id: 'trf-tkt',
          status: TransferStatus.AVAILABLE_FOR_PAYOUT,
          withdrawalMode: WithdrawalMode.TICKET,
          payout: null,
          destinationCountryId: 'country-ml',
          beneficiary: { idNumber: null },
        }),
      },
    };

    const service = new TransfersService(
      {
        idempotencyKey: { findUnique: vi.fn().mockResolvedValue(null) },
        $transaction: vi.fn((cb: (tx: unknown) => Promise<unknown>) => cb(txMock)),
      } as never,
      { log: vi.fn() } as never,
      {} as never,
    );

    await expect(
      service.executePayout(
        'trf-tkt',
        { paymentMethodId: PM_UUID, beneficiaryIdVerified: true },
        opActor,
      ),
    ).rejects.toThrow(ConflictException);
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
          beneficiary: { idNumber: null },
        }),
      },
    };

    const service = new TransfersService(
      {
        idempotencyKey: { findUnique: vi.fn().mockResolvedValue(null) },
        $transaction: vi.fn((cb: (tx: unknown) => Promise<unknown>) => cb(txMock)),
      } as never,
      { log: vi.fn() } as never,
      {} as never,
    );

    await expect(
      service.executePayout(
        'trf-paid',
        { paymentMethodId: PM_UUID, beneficiaryIdVerified: true },
        opActor,
      ),
    ).rejects.toThrow(ConflictException);
  });

  it('H3: executePayout bloque en 409 BENEFICIARY_ID_MISMATCH si le N° de pièce ne correspond pas', async () => {
    const notifyOwners = vi.fn().mockResolvedValue(undefined);
    const txMock = {
      $queryRaw: vi.fn().mockResolvedValue([{ id: 'trf-id' }]),
      transfer: {
        findUniqueOrThrow: vi.fn().mockResolvedValue({
          id: 'trf-id',
          reference: 'UT-261212-ID01',
          status: TransferStatus.AVAILABLE_FOR_PAYOUT,
          withdrawalMode: WithdrawalMode.DIRECT,
          payout: null,
          destinationCountryId: 'country-ml',
          beneficiary: { idNumber: 'CNI-998877' },
        }),
      },
    };

    const service = new TransfersService(
      {
        idempotencyKey: { findUnique: vi.fn().mockResolvedValue(null) },
        $transaction: vi.fn((cb: (tx: unknown) => Promise<unknown>) => cb(txMock)),
      } as never,
      { log: vi.fn() } as never,
      { notifyAllOwners: notifyOwners } as never,
    );

    await expect(
      service.executePayout(
        'trf-id',
        {
          paymentMethodId: PM_UUID,
          beneficiaryIdVerified: true,
          beneficiaryIdNumber: 'CNI-WRONG-11',
        },
        opActor,
      ),
    ).rejects.toThrow(ConflictException);
    expect(notifyOwners).toHaveBeenCalled();
  });

  it('H7: rejette en 422 si une même clé idempotency est réutilisée avec un payload différent', async () => {
    const service = new TransfersService(
      {
        idempotencyKey: {
          findUnique: vi.fn().mockResolvedValue({
            key: 'idem-123',
            actorId: opActor.id,
            endpoint: 'POST /transfers',
            requestHash: 'different-sha256-hash',
            responseBody: { id: 'old-trf' },
            expiresAt: new Date(Date.now() + 3600_000),
          }),
        },
      } as never,
      { log: vi.fn() } as never,
      {} as never,
    );

    await expect(
      service.createTransfer(
        {
          corridorId: CORRIDOR_UUID,
          principalOriginMinor: '10000',
          originPaymentMethodId: PM_UUID,
          withdrawalMode: WithdrawalMode.DIRECT,
          sender: { firstName: 'Jean', lastName: 'Dupont', phone: '+33600000001' },
          beneficiary: { firstName: 'Moussa', lastName: 'Keita', phone: '+22370000001' },
          confirmFundsReceived: true,
        },
        opActor,
        'idem-123',
      ),
    ).rejects.toThrow(UnprocessableEntityException);
  });
});
