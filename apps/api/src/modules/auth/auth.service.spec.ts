import { ConflictException, UnauthorizedException } from '@nestjs/common';
import { AccountStatus, UserRole } from '@prisma/client';
import * as argon2 from 'argon2';
import { describe, expect, it, vi } from 'vitest';
import {
  computeTotpAt,
  decryptAesGcm,
  encryptAesGcm,
  generateTotpSecret,
  signQuoteToken,
  verifyQuoteToken,
  verifyTotpCode,
} from '../../common/utils/crypto.util';
import { AuthService } from './auth.service';

describe('AuthService & Crypto — Non-régression H2 & H4 (MFA TOTP, Anti-énumération)', () => {
  it('H4: chiffre et déchiffre fidèlement en AES-256-GCM', () => {
    const secret = generateTotpSecret();
    const cipher = encryptAesGcm(secret);
    expect(cipher).not.toContain(secret);
    expect(decryptAesGcm(cipher)).toBe(secret);
  });

  it('H4: génère et valide un code TOTP RFC 6238 (fenêtre ±30s)', () => {
    const secret = generateTotpSecret();
    const now = Date.now();
    const code = computeTotpAt(secret, now);
    expect(code).toMatch(/^\d{6}$/);
    expect(verifyTotpCode(secret, code, now)).toBe(true);
    expect(verifyTotpCode(secret, '000000', now)).toBe(code === '000000');
  });

  it('H2: signe et vérifie un quoteToken HMAC-SHA256 et rejette toute altération ou expiration', () => {
    const token = signQuoteToken({
      corridorId: '11111111-1111-4111-8111-111111111111',
      principalOriginMinor: '10000',
      rateVersionId: 'rate-1',
      feeRuleVersionId: 'fee-1',
      netPayoutDestinationMinor: '65596',
      exp: Date.now() + 60_000,
    });
    const verified = verifyQuoteToken(token);
    expect(verified?.netPayoutDestinationMinor).toBe('65596');
    expect(verifyQuoteToken(`${token}tampered`)).toBeNull();

    const expired = signQuoteToken({
      corridorId: '11111111-1111-4111-8111-111111111111',
      principalOriginMinor: '10000',
      rateVersionId: 'rate-1',
      feeRuleVersionId: 'fee-1',
      netPayoutDestinationMinor: '65596',
      exp: Date.now() - 1_000,
    });
    expect(verifyQuoteToken(expired)).toBeNull();
  });

  it('H4: login renvoie un message uniforme "Identifiants invalides" pour inconnu, verrouillé ou suspendu', async () => {
    const prismaUnknown = {
      user: { findUnique: vi.fn().mockResolvedValue(null) },
    };
    const serviceUnknown = new AuthService(
      prismaUnknown as never,
      {} as never,
      {} as never,
      { log: vi.fn() } as never,
    );

    await expect(
      serviceUnknown.login('ghost@unitransfer.local', 'WrongPassword123!', undefined, {}),
    ).rejects.toThrow(new UnauthorizedException('Identifiants invalides'));

    const prismaSuspended = {
      user: {
        findUnique: vi.fn().mockResolvedValue({
          id: 'u-1',
          email: 'op@unitransfer.local',
          passwordHash:
            '$argon2id$v=19$m=65536,t=3,p=4$c2FsdHNhbHRzYWx0$aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
          status: AccountStatus.SUSPENDED,
          role: UserRole.OPERATOR,
          failedLoginAttempts: 0,
          lockedUntil: null,
        }),
      },
    };
    const serviceSuspended = new AuthService(
      prismaSuspended as never,
      {} as never,
      {} as never,
      { log: vi.fn() } as never,
    );

    await expect(
      serviceSuspended.login('op@unitransfer.local', 'WrongPassword123!', undefined, {}),
    ).rejects.toThrow(new UnauthorizedException('Identifiants invalides'));
  });

  it('N5: setupMfa refuse en 409 si la MFA est déjà active sur le compte', async () => {
    const service = new AuthService(
      {
        user: {
          findUniqueOrThrow: vi.fn().mockResolvedValue({
            id: 'u-mfa',
            email: 'owner@unitransfer.local',
            mfaEnabled: true,
          }),
        },
      } as never,
      {} as never,
      {} as never,
      { log: vi.fn() } as never,
    );

    await expect(service.setupMfa('u-mfa')).rejects.toThrow(ConflictException);
  });

  it('N5: un mauvais code MFA incrémente failedLoginAttempts et verrouille après 5 tentatives', async () => {
    const pwdHash = await argon2.hash('ValidPassword123!', { type: argon2.argon2id });
    const secret = generateTotpSecret();
    const encSecret = encryptAesGcm(secret);
    const updateUser = vi
      .fn()
      .mockResolvedValueOnce({ failedLoginAttempts: 5 })
      .mockResolvedValueOnce({});
    const logSecurity = vi.fn().mockResolvedValue({});

    const service = new AuthService(
      {
        user: {
          findUnique: vi.fn().mockResolvedValue({
            id: 'u-mfa',
            email: 'owner@unitransfer.local',
            passwordHash: pwdHash,
            status: AccountStatus.ACTIVE,
            role: UserRole.OWNER,
            mfaEnabled: true,
            mfaSecretEncrypted: encSecret,
            failedLoginAttempts: 4,
            lockedUntil: null,
          }),
          update: updateUser,
        },
        securityEvent: { create: logSecurity },
      } as never,
      {} as never,
      {} as never,
      { log: vi.fn() } as never,
    );

    await expect(
      service.login('owner@unitransfer.local', 'ValidPassword123!', '000001', {}),
    ).rejects.toThrow(UnauthorizedException);

    // 1er update = increment failedLoginAttempts, 2e update = lockedUntil
    expect(updateUser).toHaveBeenCalledTimes(2);
    expect(logSecurity).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ eventType: 'LOGIN_FAILED_BAD_MFA' }),
      }),
    );
  });

  it('N6: refresh concurrent dans la fenêtre de grâce 30s réussit ; rejeu hors grâce révoque la session', async () => {
    const baseUser = {
      id: 'u-1',
      email: 'op@unitransfer.local',
      role: UserRole.OPERATOR,
      status: AccountStatus.ACTIVE,
      lockedUntil: null,
      passwordHash: 'h',
      mfaSecretEncrypted: null,
    };

    const jwtMock = { signAsync: vi.fn().mockResolvedValue('new-access-jwt') };
    const cfgMock = { get: vi.fn().mockReturnValue('15m') };

    // Cas 1 : dans la fenetre de grace (20s restantes)
    const graceService = new AuthService(
      {
        userSession: {
          findUnique: vi.fn().mockResolvedValue(null),
          findFirst: vi.fn().mockResolvedValue({
            id: 'sess-1',
            createdAt: new Date(),
            expiresAt: new Date(Date.now() + 86_400_000),
            revokedAt: null,
            previousTokenGraceUntil: new Date(Date.now() + 20_000),
            user: baseUser,
          }),
        },
      } as never,
      jwtMock as never,
      cfgMock as never,
      { log: vi.fn() } as never,
    );

    const graceRes = await graceService.refresh('old-refresh-token', {});
    expect(graceRes.accessToken).toBe('new-access-jwt');

    // Cas 2 : hors fenetre de grace -> revocation immediate + SecurityEvent
    const revokeUpdate = vi.fn().mockResolvedValue({});
    const securityCreate = vi.fn().mockResolvedValue({});
    const reuseService = new AuthService(
      {
        userSession: {
          findUnique: vi.fn().mockResolvedValue(null),
          findFirst: vi.fn().mockResolvedValue({
            id: 'sess-1',
            createdAt: new Date(),
            expiresAt: new Date(Date.now() + 86_400_000),
            revokedAt: null,
            previousTokenGraceUntil: new Date(Date.now() - 5_000),
            user: baseUser,
          }),
          update: revokeUpdate,
        },
        securityEvent: { create: securityCreate },
      } as never,
      jwtMock as never,
      cfgMock as never,
      { log: vi.fn() } as never,
    );

    await expect(reuseService.refresh('stolen-old-token', {})).rejects.toThrow(
      UnauthorizedException,
    );
    expect(revokeUpdate).toHaveBeenCalled();
    expect(securityCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ eventType: 'REFRESH_TOKEN_REUSE_DETECTED' }),
      }),
    );
  });
});
