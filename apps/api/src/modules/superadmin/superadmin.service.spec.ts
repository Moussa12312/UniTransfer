import { ConflictException, NotFoundException } from '@nestjs/common';
import { AccountStatus, UserRole } from '@prisma/client';
import { describe, expect, it, vi } from 'vitest';
import { SuperAdminService } from './superadmin.service';

describe('SuperAdminService — Cloisonnement strict & Gestion des Propriétaires', () => {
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

  it('refuse strictement de modifier un compte OPERATOR (cloisonnement confidentialité)', async () => {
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
      service.updateOwner('op-1', { firstName: 'Test' }, superAdmin),
    ).rejects.toThrow(NotFoundException);
    await expect(
      service.updateOwnerStatus('op-1', { status: AccountStatus.SUSPENDED }, superAdmin),
    ).rejects.toThrow(NotFoundException);
  });

  it('modifie un compte Propriétaire (nom, e-mail, téléphone, statut, resetMfa) et révoque ses sessions si e-mail changé', async () => {
    const revokeSessions = vi.fn().mockResolvedValue({ count: 1 });
    const updateUser = vi.fn().mockResolvedValue({
      id: 'owner-1',
      firstName: 'Modibo',
      lastName: 'Keita',
      email: 'modibo@unitransfer.com',
      phone: '+22370009999',
      role: UserRole.OWNER,
      status: AccountStatus.ACTIVE,
      mfaEnabled: false,
      passwordHash: 'hidden',
      mfaSecretEncrypted: null,
    });
    const txMock = {
      user: { update: updateUser },
      userSession: { updateMany: revokeSessions },
    };

    const service = new SuperAdminService(
      {
        user: {
          findUnique: vi
            .fn()
            .mockResolvedValueOnce({
              id: 'owner-1',
              firstName: 'Moussa',
              lastName: 'Coulibaly',
              email: 'owner@unitransfer.local',
              phone: '+22370000001',
              role: UserRole.OWNER,
              status: AccountStatus.ACTIVE,
              mfaEnabled: true,
            })
            .mockResolvedValueOnce(null),
        },
        $transaction: vi.fn((cb: (tx: unknown) => Promise<unknown>) => cb(txMock)),
      } as never,
      { log: vi.fn() } as never,
      {} as never,
    );

    const res = await service.updateOwner(
      'owner-1',
      {
        firstName: 'Modibo',
        lastName: 'Keita',
        email: 'Modibo@UniTransfer.com',
        phone: '+22370009999',
        resetMfa: true,
      },
      superAdmin,
    );

    expect(res.email).toBe('modibo@unitransfer.com');
    expect(res.mfaEnabled).toBe(false);
    expect(revokeSessions).toHaveBeenCalled();
  });

  it('N2 + N12: resetOwnerPassword force mustChangePassword et notifie le propriétaire ; unlockOwner ne réactive pas un compte suspendu', async () => {
    const notifyUser = vi.fn().mockResolvedValue({});
    const updateUserReset = vi.fn().mockResolvedValue({
      id: 'owner-1',
      email: 'owner@unitransfer.local',
      role: UserRole.OWNER,
      status: AccountStatus.ACTIVE,
      mustChangePassword: true,
      passwordHash: 'h',
      mfaSecretEncrypted: null,
    });
    const txReset = {
      user: { update: updateUserReset },
      userSession: { updateMany: vi.fn().mockResolvedValue({ count: 1 }) },
    };

    const serviceReset = new SuperAdminService(
      {
        user: {
          findUnique: vi.fn().mockResolvedValue({
            id: 'owner-1',
            role: UserRole.OWNER,
            status: AccountStatus.ACTIVE,
          }),
        },
        $transaction: vi.fn((cb: (tx: unknown) => Promise<unknown>) => cb(txReset)),
      } as never,
      { log: vi.fn() } as never,
      {} as never,
      undefined,
      { notifyUser } as never,
    );

    const resetRes = await serviceReset.resetOwnerPassword(
      'owner-1',
      { newPassword: 'TempPassword2026!' },
      superAdmin,
    );
    expect(resetRes.mustChangePassword).toBe(true);
    expect(updateUserReset).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ mustChangePassword: true }),
      }),
    );
    expect(notifyUser).toHaveBeenCalledWith(
      expect.objectContaining({ userId: 'owner-1' }),
    );

    // N12 : unlockOwner ne doit PAS modifier status sur un compte SUSPENDED
    const updateUserUnlock = vi.fn().mockResolvedValue({
      id: 'owner-2',
      role: UserRole.OWNER,
      status: AccountStatus.SUSPENDED,
      failedLoginAttempts: 0,
      lockedUntil: null,
      passwordHash: 'h',
      mfaSecretEncrypted: null,
    });
    const serviceUnlock = new SuperAdminService(
      {
        user: {
          findUnique: vi.fn().mockResolvedValue({
            id: 'owner-2',
            role: UserRole.OWNER,
            status: AccountStatus.SUSPENDED,
            failedLoginAttempts: 5,
            lockedUntil: new Date(Date.now() + 60_000),
          }),
        },
        $transaction: vi.fn((cb: (tx: unknown) => Promise<unknown>) =>
          cb({ user: { update: updateUserUnlock } }),
        ),
      } as never,
      { log: vi.fn() } as never,
      {} as never,
      undefined,
      { notifyUser } as never,
    );

    const unlocked = await serviceUnlock.unlockOwner(
      'owner-2',
      { reason: 'Levée verrouillage tentatives' },
      superAdmin,
    );
    expect(unlocked.status).toBe(AccountStatus.SUSPENDED);
    expect(updateUserUnlock).toHaveBeenCalledWith({
      where: { id: 'owner-2' },
      data: { failedLoginAttempts: 0, lockedUntil: null },
    });
  });
});
