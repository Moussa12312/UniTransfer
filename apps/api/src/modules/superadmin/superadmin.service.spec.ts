import { ConflictException, NotFoundException } from '@nestjs/common';
import { AccountStatus, UserRole } from '@prisma/client';
import { describe, expect, it, vi } from 'vitest';
import { SuperAdminService } from './superadmin.service';

describe('SuperAdminService — Espace Développeur & Gestion des Propriétaires', () => {
  const superAdmin = {
    id: 'sa-1',
    email: 'chakirunisphereai@gmail.com',
    firstName: 'Moussa',
    lastName: 'Coulibaly',
    role: UserRole.SUPER_ADMIN,
    countryId: null,
    agencyId: null,
    operatorCode: null,
    sessionId: 'sess-sa',
  };

  it('crée un nouveau Propriétaire (OWNER) avec mot de passe Argon2id et audit', async () => {
    const createUser = vi.fn().mockResolvedValue({
      id: 'owner-new',
      email: 'nouveau.owner@unitransfer.com',
      firstName: 'Ibrahim',
      lastName: 'Diarra',
      phone: '+22370001122',
      role: UserRole.OWNER,
      status: AccountStatus.ACTIVE,
      passwordHash: '$argon2id$hash',
      mfaSecretEncrypted: null,
    });
    const auditLog = vi.fn().mockResolvedValue(undefined);

    const txMock = { user: { create: createUser } };
    const service = new SuperAdminService(
      {
        user: { findUnique: vi.fn().mockResolvedValue(null) },
        $transaction: vi.fn((cb: (tx: unknown) => Promise<unknown>) => cb(txMock)),
      } as never,
      { log: auditLog } as never,
      {} as never,
    );

    const res = await service.createOwner(
      {
        firstName: 'Ibrahim',
        lastName: 'Diarra',
        email: 'Nouveau.Owner@UniTransfer.com',
        phone: '+22370001122',
        password: 'StrongPassword2026!',
      },
      superAdmin,
    );

    expect(res.role).toBe(UserRole.OWNER);
    expect(res).not.toHaveProperty('passwordHash');
    expect(auditLog).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'OWNER_CREATED_BY_SUPERADMIN' }),
      txMock,
    );
  });

  it('refuse en 409 si l’e-mail du Propriétaire existe déjà', async () => {
    const service = new SuperAdminService(
      {
        user: { findUnique: vi.fn().mockResolvedValue({ id: 'existing-1' }) },
      } as never,
      { log: vi.fn() } as never,
      {} as never,
    );

    await expect(
      service.createOwner(
        {
          firstName: 'Ibrahim',
          lastName: 'Diarra',
          email: 'owner@unitransfer.local',
          phone: '+22370001122',
          password: 'StrongPassword2026!',
        },
        superAdmin,
      ),
    ).rejects.toThrow(ConflictException);
  });

  it('suspend un Propriétaire et révoque immédiatement toutes ses sessions actives', async () => {
    const revokeSessions = vi.fn().mockResolvedValue({ count: 2 });
    const txMock = {
      user: {
        update: vi.fn().mockResolvedValue({
          id: 'owner-1',
          status: AccountStatus.SUSPENDED,
          passwordHash: 'x',
          mfaSecretEncrypted: null,
        }),
      },
      userSession: { updateMany: revokeSessions },
    };

    const service = new SuperAdminService(
      {
        user: {
          findUnique: vi.fn().mockResolvedValue({
            id: 'owner-1',
            role: UserRole.OWNER,
            status: AccountStatus.ACTIVE,
          }),
        },
        $transaction: vi.fn((cb: (tx: unknown) => Promise<unknown>) => cb(txMock)),
      } as never,
      { log: vi.fn() } as never,
      {} as never,
    );

    const res = await service.updateOwnerStatus(
      'owner-1',
      { status: AccountStatus.SUSPENDED, reason: 'Contrôle conformité' },
      superAdmin,
    );
    expect(res.status).toBe(AccountStatus.SUSPENDED);
    expect(revokeSessions).toHaveBeenCalled();
  });

  it('interdit de modifier un utilisateur qui n’est pas OWNER via les routes owners', async () => {
    const service = new SuperAdminService(
      {
        user: {
          findUnique: vi.fn().mockResolvedValue({
            id: 'op-1',
            role: UserRole.OPERATOR,
          }),
        },
      } as never,
      { log: vi.fn() } as never,
      {} as never,
    );

    await expect(
      service.updateOwnerStatus('op-1', { status: AccountStatus.SUSPENDED }, superAdmin),
    ).rejects.toThrow(NotFoundException);
  });
});
