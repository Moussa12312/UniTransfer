import 'reflect-metadata';
import { ForbiddenException } from '@nestjs/common';
import { UserRole } from '@prisma/client';
import { describe, expect, it, vi } from 'vitest';
import { ROLES_KEY } from '../../common/decorators/roles.decorator';
import { AuditController } from '../audit/audit.controller';
import { CashboxController } from '../cashbox/cashbox.controller';
import { CashboxService } from '../cashbox/cashbox.service';
import { ConfigGeoController } from '../config-geo/config-geo.controller';
import { ConfigGeoService } from '../config-geo/config-geo.service';
import { LiquidityController } from '../liquidity/liquidity.controller';
import { LiquidityService } from '../liquidity/liquidity.service';
import { NotificationsController } from '../notifications/notifications.controller';
import { OperatorsController } from '../operators/operators.controller';
import { ReportingController } from '../reporting/reporting.controller';
import { TransfersController } from '../transfers/transfers.controller';
import { TransfersService } from '../transfers/transfers.service';
import { sanitizeWhatsAppField } from '../notifications/whatsapp-cloud.service';

describe('Re-Audit N1 & N11 — Cloisonnement strict SUPER_ADMIN sur tous les contrôleurs et services métier', () => {
  const superAdmin = {
    id: 'sa-1',
    email: 'dev@unitransfer.local',
    firstName: 'Dev',
    lastName: 'Admin',
    role: UserRole.SUPER_ADMIN,
    countryId: null,
    agencyId: null,
    operatorCode: null,
    sessionId: 'sess-sa',
  };

  it('N1: chaque contrôleur métier porte @Roles au niveau classe excluant SUPER_ADMIN', () => {
    const businessControllers = [
      TransfersController,
      CashboxController,
      LiquidityController,
      ConfigGeoController,
      OperatorsController,
      ReportingController,
      AuditController,
      NotificationsController,
    ];

    for (const Ctrl of businessControllers) {
      const classRoles = Reflect.getMetadata(ROLES_KEY, Ctrl) as UserRole[] | undefined;
      expect(classRoles, `${Ctrl.name} doit déclarer @Roles(...)`).toBeDefined();
      expect(classRoles?.length).toBeGreaterThan(0);
      expect(
        classRoles?.includes(UserRole.SUPER_ADMIN),
        `${Ctrl.name} ne doit PAS autoriser SUPER_ADMIN par défaut`,
      ).toBe(false);
    }
  });

  it('N1: les services métier rejettent SUPER_ADMIN en 403 ForbiddenException (défense en profondeur)', async () => {
    const transfers = new TransfersService({} as never, { log: vi.fn() } as never, {} as never);
    const cashbox = new CashboxService({} as never, { log: vi.fn() } as never, {} as never);
    const liquidity = new LiquidityService({} as never, { log: vi.fn() } as never, {} as never);
    const configGeo = new ConfigGeoService({} as never, { log: vi.fn() } as never);

    await expect(transfers.listTransfers(superAdmin)).rejects.toThrow(ForbiddenException);
    await expect(transfers.getTransferById('trf-1', superAdmin)).rejects.toThrow(
      ForbiddenException,
    );
    await expect(cashbox.listAccounts(superAdmin)).rejects.toThrow(ForbiddenException);
    await expect(cashbox.listMovements(superAdmin)).rejects.toThrow(ForbiddenException);
    await expect(cashbox.listDepositRequests(superAdmin)).rejects.toThrow(ForbiddenException);
    await expect(cashbox.listDeclarations(superAdmin)).rejects.toThrow(ForbiddenException);
    await expect(liquidity.listRequests(superAdmin)).rejects.toThrow(ForbiddenException);
    await expect(configGeo.listCorridors(superAdmin)).rejects.toThrow(ForbiddenException);
    await expect(configGeo.listPaymentMethods(superAdmin)).rejects.toThrow(ForbiddenException);
  });

  it('N11: sanitizeWhatsAppField supprime les URLs et retours à la ligne (anti-phishing)', () => {
    expect(
      sanitizeWhatsAppField('Moussa\nCliquez ici https://evil.example/steal www.phish.test'),
    ).toBe('Moussa Cliquez ici');
  });
});
