import { ConflictException } from '@nestjs/common';
import {
  DisputeStatus,
  LiquidityRequestStatus,
  ReservationStatus,
  UserRole,
} from '@prisma/client';
import { describe, expect, it, vi } from 'vitest';
import { LiquidityService } from './liquidity.service';

describe('LiquidityService — Non-régression C3 (machine d’états & verrous)', () => {
  const opActor = {
    id: 'op-target',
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
  };

  it('C3: interdit REJECT sur une demande ACCEPTED_RESERVED (évite gel de réservation)', async () => {
    const txMock = {
      $queryRaw: vi.fn().mockResolvedValue([{ id: 'req-1' }]),
      liquidityRequest: {
        findUniqueOrThrow: vi.fn().mockResolvedValue({
          id: 'req-1',
          requesterOperatorId: 'op-req',
          targetOperatorId: 'op-target',
          status: LiquidityRequestStatus.ACCEPTED_RESERVED,
          agreedAmountMinor: 200_000n,
          paymentMethod: { currency: { decimals: 0, symbol: 'FCFA' } },
        }),
      },
    };

    const service = new LiquidityService(
      { $transaction: vi.fn((cb: (tx: unknown) => Promise<unknown>) => cb(txMock)) } as never,
      { log: vi.fn() } as never,
      {} as never,
    );

    await expect(
      service.respondToRequest('req-1', { decision: 'REJECT' }, opActor),
    ).rejects.toThrow(ConflictException);
  });

  it('C3: CANCEL_RESERVED libère atomiquement la réservation (decrement + RELEASED)', async () => {
    const updateAcc = vi.fn().mockResolvedValue({ id: 'acc-sender' });
    const updateRes = vi.fn().mockResolvedValue({ count: 1 });
    const updateReq = vi
      .fn()
      .mockResolvedValue({ id: 'req-1', status: LiquidityRequestStatus.CANCELLED });

    const txMock = {
      $queryRaw: vi.fn().mockResolvedValue([{ id: 'req-1' }]),
      liquidityRequest: {
        findUniqueOrThrow: vi.fn().mockResolvedValue({
          id: 'req-1',
          requesterOperatorId: 'op-req',
          targetOperatorId: 'op-target',
          countryId: 'country-ml',
          currencyCode: 'XOF',
          paymentMethodId: 'pm-cash',
          status: LiquidityRequestStatus.ACCEPTED_RESERVED,
          agreedAmountMinor: 200_000n,
          paymentMethod: { currency: { decimals: 0, symbol: 'FCFA' } },
        }),
        update: updateReq,
      },
      user: { findUniqueOrThrow: vi.fn().mockResolvedValue({ id: 'op-target', agencyId: 'agency-bko' }) },
      liquidityAccount: {
        findUniqueOrThrow: vi.fn().mockResolvedValue({ id: 'acc-sender' }),
        update: updateAcc,
      },
      fundReservation: { updateMany: updateRes },
    };

    const service = new LiquidityService(
      { $transaction: vi.fn((cb: (tx: unknown) => Promise<unknown>) => cb(txMock)) } as never,
      { log: vi.fn() } as never,
      {} as never,
    );

    await service.respondToRequest('req-1', { decision: 'CANCEL_RESERVED' }, opActor);

    expect(updateAcc).toHaveBeenCalledWith({
      where: { id: 'acc-sender' },
      data: { reservedBalanceMinor: { decrement: 200_000n } },
    });
    expect(updateRes).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ status: ReservationStatus.RELEASED }),
      }),
    );
  });

  it('C3: interdit openDispute sur une demande déjà FINALIZED (409)', async () => {
    const txMock = {
      $queryRaw: vi.fn().mockResolvedValue([{ id: 'req-fin' }]),
      liquidityRequest: {
        findUniqueOrThrow: vi.fn().mockResolvedValue({
          id: 'req-fin',
          requesterOperatorId: 'op-req',
          targetOperatorId: 'op-target',
          status: LiquidityRequestStatus.FINALIZED,
        }),
      },
    };

    const service = new LiquidityService(
      { $transaction: vi.fn((cb: (tx: unknown) => Promise<unknown>) => cb(txMock)) } as never,
      { log: vi.fn() } as never,
      {} as never,
    );

    await expect(
      service.openDispute('req-fin', 'Tentative contestation tardive', opActor),
    ).rejects.toThrow(ConflictException);
  });

  it('C3: interdit resolveDispute de rejouer une demande non DISPUTED (409)', async () => {
    const txMock = {
      $queryRaw: vi.fn().mockResolvedValue([{ id: 'dsp-1' }]),
      dispute: {
        findUniqueOrThrow: vi.fn().mockResolvedValue({
          id: 'dsp-1',
          status: DisputeStatus.OPEN,
          liquidityRequestId: 'req-fin',
        }),
      },
      liquidityRequest: {
        findUniqueOrThrow: vi.fn().mockResolvedValue({
          id: 'req-fin',
          status: LiquidityRequestStatus.FINALIZED,
        }),
      },
    };

    const service = new LiquidityService(
      { $transaction: vi.fn((cb: (tx: unknown) => Promise<unknown>) => cb(txMock)) } as never,
      { log: vi.fn() } as never,
      {} as never,
    );

    await expect(
      service.resolveDispute(
        'dsp-1',
        { decision: 'CONFIRM', resolutionNote: 'Double tentative' },
        ownerActor,
      ),
    ).rejects.toThrow(ConflictException);
  });
});
