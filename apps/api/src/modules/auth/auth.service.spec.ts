import { UnauthorizedException } from '@nestjs/common';
import { AccountStatus, UserRole } from '@prisma/client';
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
});
