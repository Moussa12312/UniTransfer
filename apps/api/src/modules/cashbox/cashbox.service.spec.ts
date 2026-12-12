import { BadRequestException } from '@nestjs/common';
import { DepositRequestStatus, UserRole } from '@prisma/client';
import { describe, expect, it, vi } from 'vitest';
import { CashboxService } from './cashbox.service';

describe('CashboxService — Non-régression C4 (sorties strictes & dépôts à seuil)', () => {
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

  it('C4: rejette une sortie de caisse avec un type falsifié (TRANSFER_PAYOUT_OUT -> 400)', async () => {
    const service = new CashboxService(
      {} as never,
      { log: vi.fn() } as never,
      {} as never,
    );

    await expect(
      service.recordOutflow(
        {
          liquidityAccountId: '10000000-0000-4000-8000-000000000001',
          type: 'TRANSFER_PAYOUT_OUT',
          amountMinor: '50000',
          destination: 'Test',
          reason: 'Tentative falsification type',
        },
        opActor,
      ),
    ).rejects.toThrow(BadRequestException);
  });

  it('C4: un dépôt opérateur >= seuil reste PENDING et ne crédite PAS la caisse avant approbation', async () => {
    const updateAcc = vi.fn();
    const createDepositReq = vi.fn().mockResolvedValue({
      id: 'dep-req-1',
      reference: 'DEPREQ-123',
      status: DepositRequestStatus.PENDING,
    });

    const txMock = {
      $queryRaw: vi.fn().mockResolvedValue([{ id: '10000000-0000-4000-8000-000000000001' }]),
      liquidityAccount: {
        findUniqueOrThrow: vi.fn().mockResolvedValue({
          id: '10000000-0000-4000-8000-000000000001',
          operatorId: 'op-1',
          isActive: true,
          calculatedBalanceMinor: 1_000_000n,
          currency: { decimals: 0, symbol: 'FCFA' },
          paymentMethod: {
            name: 'Espèces',
            isActive: true,
            alwaysRequireProof: false,
            depositApprovalThresholdMinor: 500_000n,
          },
        }),
        update: updateAcc,
      },
      cashDepositRequest: { create: createDepositReq },
    };

    const service = new CashboxService(
      { $transaction: vi.fn((cb: (tx: unknown) => Promise<unknown>) => cb(txMock)) } as never,
      { log: vi.fn() } as never,
      { notifyAllOwners: vi.fn() } as never,
    );

    const res = await service.recordDeposit(
      {
        liquidityAccountId: '10000000-0000-4000-8000-000000000001',
        amountMinor: '600000',
        source: 'Partenaire',
      },
      opActor,
    );

    expect(res.status).toBe(DepositRequestStatus.PENDING);
    expect(res.requiresApproval).toBe(true);
    expect(updateAcc).not.toHaveBeenCalled();
  });

  it('C4: un dépôt opérateur strictement sous le seuil crédite immédiatement via increment', async () => {
    const updateAcc = vi
      .fn()
      .mockResolvedValue({ id: '10000000-0000-4000-8000-000000000001', calculatedBalanceMinor: 1_100_000n });

    const txMock = {
      $queryRaw: vi.fn().mockResolvedValue([{ id: '10000000-0000-4000-8000-000000000001' }]),
      liquidityAccount: {
        findUniqueOrThrow: vi.fn().mockResolvedValue({
          id: '10000000-0000-4000-8000-000000000001',
          operatorId: 'op-1',
          isActive: true,
          calculatedBalanceMinor: 1_000_000n,
          currency: { decimals: 0, symbol: 'FCFA' },
          paymentMethod: {
            name: 'Espèces',
            isActive: true,
            alwaysRequireProof: false,
            depositApprovalThresholdMinor: 500_000n,
          },
        }),
        update: updateAcc,
      },
      cashMovement: { create: vi.fn().mockResolvedValue({ id: 'mov-1' }) },
      cashDepositRequest: { create: vi.fn().mockResolvedValue({ id: 'dep-req-2' }) },
    };

    const service = new CashboxService(
      { $transaction: vi.fn((cb: (tx: unknown) => Promise<unknown>) => cb(txMock)) } as never,
      { log: vi.fn() } as never,
      { notifyAllOwners: vi.fn() } as never,
    );

    const res = await service.recordDeposit(
      {
        liquidityAccountId: '10000000-0000-4000-8000-000000000001',
        amountMinor: '100000',
        source: 'Propriétaire',
      },
      opActor,
    );

    expect(res.status).toBe(DepositRequestStatus.APPROVED);
    expect(updateAcc).toHaveBeenCalledWith({
      where: { id: '10000000-0000-4000-8000-000000000001' },
      data: { calculatedBalanceMinor: { increment: 100_000n } },
    });
  });
});
