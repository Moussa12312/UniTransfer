import { BadRequestException } from '@nestjs/common';
import { CorridorStatus, UserRole, WithdrawalMode } from '@prisma/client';
import { describe, expect, it, vi } from 'vitest';
import { ConfigGeoService } from './config-geo.service';

describe('ConfigGeoService — Non-régression M2 & M3 (Cohérence & masquage rôle)', () => {
  const owner = {
    id: 'owner-1',
    email: 'superadmin@unitransfer.local',
    firstName: 'Super Admin',
    lastName: 'Moussa Coulibaly',
    role: UserRole.OWNER,
    countryId: null,
    agencyId: null,
    operatorCode: null,
    sessionId: 'sess-1',
  };

  const operator = {
    ...owner,
    id: 'op-1',
    role: UserRole.OPERATOR,
    countryId: 'country-ml',
    agencyId: 'agency-bko',
  };

  it('M2: refuse de créer un corridor avec pays origine == pays destination', async () => {
    const service = new ConfigGeoService({} as never, { log: vi.fn() } as never);
    await expect(
      service.createCorridor(
        {
          name: 'Mali -> Mali',
          originCountryId: 'c-1',
          destinationCountryId: 'c-1',
          originCurrencyCode: 'XOF',
          destinationCurrencyCode: 'XOF',
          exchangeRate: '1',
          feeFixedOriginMinor: '100',
          feePercentBps: 100,
          commissionFixedOriginMinor: '0',
          commissionPercentBps: 50,
          minAmountOriginMinor: '100',
          maxAmountOriginMinor: '100000',
          allowedWithdrawalModes: [WithdrawalMode.DIRECT],
          autoAvailableOnOriginReceipt: true,
          allowDestinationMethodSwitch: true,
          ticketValidityMinutes: 1440,
          status: CorridorStatus.ACTIVE,
        },
        owner,
      ),
    ).rejects.toThrow(BadRequestException);
  });

  it('M2: refuse de créer un corridor avec un taux nul ou négatif', async () => {
    const service = new ConfigGeoService({} as never, { log: vi.fn() } as never);
    await expect(
      service.createCorridor(
        {
          name: 'France -> Mali',
          originCountryId: 'c-fr',
          destinationCountryId: 'c-ml',
          originCurrencyCode: 'EUR',
          destinationCurrencyCode: 'XOF',
          exchangeRate: '0',
          feeFixedOriginMinor: '100',
          feePercentBps: 100,
          commissionFixedOriginMinor: '0',
          commissionPercentBps: 50,
          minAmountOriginMinor: '100',
          maxAmountOriginMinor: '100000',
          allowedWithdrawalModes: [WithdrawalMode.DIRECT],
          autoAvailableOnOriginReceipt: true,
          allowDestinationMethodSwitch: true,
          ticketValidityMinutes: 1440,
          status: CorridorStatus.ACTIVE,
        },
        owner,
      ),
    ).rejects.toThrow(BadRequestException);
  });

  it('M3: masque commissionFixedOriginMinor & commissionPercentBps pour les opérateurs', async () => {
    const service = new ConfigGeoService(
      {
        corridor: {
          findMany: vi.fn().mockResolvedValue([
            {
              id: 'cor-1',
              name: 'France -> Mali',
              feeRules: [
                {
                  id: 'fee-1',
                  corridorId: 'cor-1',
                  feeFixedOriginMinor: 250n,
                  feePercentBps: 150,
                  commissionFixedOriginMinor: 100n,
                  commissionPercentBps: 50,
                  effectiveFrom: new Date(),
                  isActive: true,
                },
              ],
            },
          ]),
        },
      } as never,
      { log: vi.fn() } as never,
    );

    const list = await service.listCorridors(operator);
    expect(list[0].feeRules[0]).not.toHaveProperty('commissionFixedOriginMinor');
    expect(list[0].feeRules[0]).not.toHaveProperty('commissionPercentBps');
    expect(list[0].feeRules[0].feePercentBps).toBe(150);
  });
});
