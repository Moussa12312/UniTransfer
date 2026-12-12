import {
  BadRequestException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { AccountStatus } from '@prisma/client';
import * as argon2 from 'argon2';
import { createHash, randomBytes } from 'crypto';
import * as QRCode from 'qrcode';
import { z } from 'zod';
import { PrismaService } from '../../common/prisma/prisma.service';
import {
  buildOtpAuthUri,
  decryptAesGcm,
  encryptAesGcm,
  generateTotpSecret,
  verifyTotpCode,
} from '../../common/utils/crypto.util';
import { validateWithZod } from '../../common/utils/zod.util';
import { AuditService } from '../audit/audit.service';

const MAX_FAILED_ATTEMPTS = 5;
const LOCK_MINUTES = 15;
const MAX_ABSOLUTE_SESSION_DAYS = 30;

// Hash factice pre-calcule pour temps constant contre l'enumeration d'e-mails (H4)
const DUMMY_ARGON2_HASH =
  '$argon2id$v=19$m=65536,t=3,p=4$c2FsdHNhbHRzYWx0c2FsdA$K7F9w2h3t8x5y1z0a4b6c8d2e4f6g8h0i2j4k6l8m0n';

const updateProfileSchema = z.object({
  firstName: z.string().trim().min(2).max(80).optional(),
  lastName: z.string().trim().min(2).max(80).optional(),
  phone: z.string().trim().min(6).max(30).optional(),
});

const changePasswordSchema = z.object({
  currentPassword: z.string().min(1, 'Mot de passe actuel requis'),
  newPassword: z
    .string()
    .min(10, 'Le nouveau mot de passe doit contenir au moins 10 caractères')
    .max(128),
});

function hashToken(raw: string): string {
  return createHash('sha256').update(raw).digest('hex');
}

@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly jwtService: JwtService,
    private readonly config: ConfigService,
    private readonly audit: AuditService,
  ) {}

  async login(
    email: string,
    password: string,
    mfaCode: string | undefined,
    meta: { ipAddress?: string; userAgent?: string },
  ) {
    const normalizedEmail = email.trim().toLowerCase();
    const user = await this.prisma.user.findUnique({
      where: { email: normalizedEmail },
      include: {
        country: true,
        agency: true,
        operatorPaymentMethods: {
          where: { isActive: true },
          include: { paymentMethod: true },
        },
      },
    });

    // Anti-enumeration : temps constant et message unique (H4)
    if (!user) {
      await argon2.verify(DUMMY_ARGON2_HASH, password).catch(() => false);
      throw new UnauthorizedException('Identifiants invalides');
    }

    const now = new Date();
    const isCurrentlyLocked = Boolean(user.lockedUntil && user.lockedUntil > now);

    if (isCurrentlyLocked || user.status !== AccountStatus.ACTIVE) {
      await argon2.verify(DUMMY_ARGON2_HASH, password).catch(() => false);
      throw new UnauthorizedException('Identifiants invalides');
    }

    // Si un verrou precedent a expire, reinitialiser le compteur avant verification (H4)
    const expiredLockReset = Boolean(user.lockedUntil && user.lockedUntil <= now);

    const valid = await argon2.verify(user.passwordHash, password);
    if (!valid) {
      // Mise a jour atomique du compteur d'echecs (H4)
      const updatedUser = expiredLockReset
        ? await this.prisma.user.update({
            where: { id: user.id },
            data: { failedLoginAttempts: 1, lockedUntil: null },
            select: { failedLoginAttempts: true },
          })
        : await this.prisma.user.update({
            where: { id: user.id },
            data: { failedLoginAttempts: { increment: 1 } },
            select: { failedLoginAttempts: true },
          });

      if (updatedUser.failedLoginAttempts >= MAX_FAILED_ATTEMPTS) {
        await this.prisma.user.update({
          where: { id: user.id },
          data: { lockedUntil: new Date(Date.now() + LOCK_MINUTES * 60_000) },
        });
      }

      await this.prisma.securityEvent.create({
        data: {
          userId: user.id,
          eventType: 'LOGIN_FAILED_BAD_PASSWORD',
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          details: { attempts: updatedUser.failedLoginAttempts },
        },
      });

      throw new UnauthorizedException('Identifiants invalides');
    }

    // Verification MFA TOTP si activee sur le compte (H4)
    if (user.mfaEnabled && user.mfaSecretEncrypted) {
      if (!mfaCode) {
        throw new UnauthorizedException({
          code: 'MFA_REQUIRED',
          message: 'Code MFA à 6 chiffres requis',
        });
      }
      const secret = decryptAesGcm(user.mfaSecretEncrypted);
      if (!verifyTotpCode(secret, mfaCode)) {
        throw new UnauthorizedException({
          code: 'MFA_INVALID',
          message: 'Code MFA invalide ou expiré',
        });
      }
    }

    const rawRefresh = randomBytes(48).toString('hex');
    const refreshDays = Number(this.config.get('JWT_REFRESH_TTL_DAYS') || 7);
    const expiresAt = new Date(Date.now() + refreshDays * 86_400_000);

    const session = await this.prisma.userSession.create({
      data: {
        userId: user.id,
        refreshTokenHash: hashToken(rawRefresh),
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
        deviceLabel: this.detectDeviceLabel(meta.userAgent),
        expiresAt,
      },
    });

    await this.prisma.user.update({
      where: { id: user.id },
      data: {
        failedLoginAttempts: 0,
        lockedUntil: null,
        lastLoginAt: now,
      },
    });

    const accessToken = await this.signAccessToken(user.id, session.id, user.role);

    await this.audit.log({
      actorId: user.id,
      actorRole: user.role,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      action: 'AUTH_LOGIN',
      entityType: 'UserSession',
      entityId: session.id,
    });

    return {
      accessToken,
      refreshToken: rawRefresh,
      sessionId: session.id,
      user: this.formatSafeUser(user),
    };
  }

  async refresh(
    rawRefreshToken: string,
    meta: { ipAddress?: string; userAgent?: string },
  ) {
    if (!rawRefreshToken) {
      throw new UnauthorizedException('Session invalide');
    }

    const tokenHash = hashToken(rawRefreshToken);
    const session = await this.prisma.userSession.findUnique({
      where: { refreshTokenHash: tokenHash },
      include: {
        user: {
          include: {
            country: true,
            agency: true,
            operatorPaymentMethods: {
              where: { isActive: true },
              include: { paymentMethod: true },
            },
          },
        },
      },
    });

    const now = new Date();
    const absoluteDeadline = session
      ? new Date(session.createdAt.getTime() + MAX_ABSOLUTE_SESSION_DAYS * 86_400_000)
      : null;

    if (
      !session ||
      session.revokedAt !== null ||
      session.expiresAt < now ||
      (absoluteDeadline && now > absoluteDeadline) ||
      session.user.status !== AccountStatus.ACTIVE ||
      (session.user.lockedUntil && session.user.lockedUntil > now)
    ) {
      throw new UnauthorizedException('Session expirée ou invalide');
    }

    const nextRefresh = randomBytes(48).toString('hex');
    const refreshDays = Number(this.config.get('JWT_REFRESH_TTL_DAYS') || 7);
    const nextExpiry = new Date(
      Math.min(
        Date.now() + refreshDays * 86_400_000,
        absoluteDeadline!.getTime(),
      ),
    );

    await this.prisma.userSession.update({
      where: { id: session.id },
      data: {
        refreshTokenHash: hashToken(nextRefresh),
        lastActivityAt: now,
        ipAddress: meta.ipAddress ?? session.ipAddress,
        expiresAt: nextExpiry,
      },
    });

    const accessToken = await this.signAccessToken(
      session.user.id,
      session.id,
      session.user.role,
    );

    return {
      accessToken,
      refreshToken: nextRefresh,
      sessionId: session.id,
      user: this.formatSafeUser(session.user),
    };
  }

  // ---------------- MFA TOTP (H4) ----------------
  async setupMfa(userId: string) {
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: userId } });
    const secret = generateTotpSecret();
    const encrypted = encryptAesGcm(secret);
    await this.prisma.user.update({
      where: { id: userId },
      data: { mfaSecretEncrypted: encrypted },
    });
    const otpauthUri = buildOtpAuthUri(user.email, secret);
    const qrDataUrl = await QRCode.toDataURL(otpauthUri);
    return { secret, otpauthUri, qrDataUrl };
  }

  async enableMfa(userId: string, code: string) {
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: userId } });
    if (!user.mfaSecretEncrypted) {
      throw new BadRequestException('Initialisez d’abord la configuration MFA');
    }
    const secret = decryptAesGcm(user.mfaSecretEncrypted);
    if (!verifyTotpCode(secret, code)) {
      throw new BadRequestException('Code MFA à 6 chiffres invalide');
    }
    await this.prisma.user.update({
      where: { id: userId },
      data: { mfaEnabled: true },
    });
    await this.audit.log({
      actorId: userId,
      actorRole: user.role,
      action: 'MFA_ENABLED',
      entityType: 'User',
      entityId: userId,
    });
    return { mfaEnabled: true };
  }

  async disableMfa(userId: string, password: string, code: string) {
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: userId } });
    const okPwd = await argon2.verify(user.passwordHash, String(password ?? ''));
    if (!okPwd) throw new BadRequestException('Mot de passe invalide');
    if (user.mfaSecretEncrypted) {
      const secret = decryptAesGcm(user.mfaSecretEncrypted);
      if (!verifyTotpCode(secret, code)) {
        throw new BadRequestException('Code MFA invalide');
      }
    }
    await this.prisma.user.update({
      where: { id: userId },
      data: { mfaEnabled: false, mfaSecretEncrypted: null },
    });
    await this.audit.log({
      actorId: userId,
      actorRole: user.role,
      action: 'MFA_DISABLED',
      entityType: 'User',
      entityId: userId,
    });
    return { mfaEnabled: false };
  }

  async logout(userId: string, sessionId: string) {
    await this.prisma.userSession.updateMany({
      where: { id: sessionId, userId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    await this.audit.log({
      actorId: userId,
      action: 'AUTH_LOGOUT',
      entityType: 'UserSession',
      entityId: sessionId,
    });
    return { success: true };
  }

  async getProfile(userId: string) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      include: {
        country: { include: { currencies: { include: { currency: true } } } },
        agency: true,
        operatorPaymentMethods: {
          where: { isActive: true },
          include: { paymentMethod: true },
        },
      },
    });
    if (!user) throw new UnauthorizedException('Utilisateur introuvable');
    return this.formatSafeUser(user);
  }

  async updatePersonalProfile(userId: string, rawData: unknown) {
    const data = validateWithZod(updateProfileSchema, rawData);
    const before = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { firstName: true, lastName: true, phone: true, role: true },
    });
    const updated = await this.prisma.user.update({
      where: { id: userId },
      data: {
        ...(data.firstName ? { firstName: data.firstName } : {}),
        ...(data.lastName ? { lastName: data.lastName } : {}),
        ...(data.phone !== undefined ? { phone: data.phone } : {}),
      },
      include: { country: true, agency: true },
    });
    await this.audit.log({
      actorId: userId,
      actorRole: before?.role,
      action: 'PROFILE_UPDATED',
      entityType: 'User',
      entityId: userId,
      beforeJson: before,
      afterJson: {
        firstName: updated.firstName,
        lastName: updated.lastName,
        phone: updated.phone,
      },
    });
    return this.formatSafeUser(updated);
  }

  async changePassword(
    userId: string,
    currentSessionId: string,
    rawBody: unknown,
  ) {
    const dto = validateWithZod(changePasswordSchema, rawBody);
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user) throw new UnauthorizedException();

    const ok = await argon2.verify(user.passwordHash, dto.currentPassword);
    if (!ok) {
      throw new BadRequestException('Mot de passe actuel incorrect');
    }

    const newHash = await argon2.hash(dto.newPassword, { type: argon2.argon2id });
    await this.prisma.$transaction([
      this.prisma.user.update({
        where: { id: userId },
        data: { passwordHash: newHash },
      }),
      this.prisma.userSession.updateMany({
        where: { userId, id: { not: currentSessionId }, revokedAt: null },
        data: { revokedAt: new Date() },
      }),
    ]);

    await this.audit.log({
      actorId: userId,
      actorRole: user.role,
      action: 'PASSWORD_CHANGED',
      entityType: 'User',
      entityId: userId,
    });
    return { success: true };
  }

  async listSessions(userId: string, currentSessionId: string) {
    const sessions = await this.prisma.userSession.findMany({
      where: { userId, revokedAt: null, expiresAt: { gt: new Date() } },
      orderBy: { lastActivityAt: 'desc' },
      select: {
        id: true,
        ipAddress: true,
        userAgent: true,
        deviceLabel: true,
        lastActivityAt: true,
        createdAt: true,
        expiresAt: true,
      },
    });
    return sessions.map((s) => ({
      ...s,
      isCurrent: s.id === currentSessionId,
    }));
  }

  async revokeSession(userId: string, sessionId: string) {
    await this.prisma.userSession.updateMany({
      where: { id: sessionId, userId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    await this.audit.log({
      actorId: userId,
      action: 'SESSION_REVOKED',
      entityType: 'UserSession',
      entityId: sessionId,
    });
    return { success: true };
  }

  async revokeOtherSessions(userId: string, currentSessionId: string) {
    const res = await this.prisma.userSession.updateMany({
      where: { userId, id: { not: currentSessionId }, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    await this.audit.log({
      actorId: userId,
      action: 'OTHER_SESSIONS_REVOKED',
      entityType: 'User',
      entityId: userId,
      afterJson: { revokedCount: res.count },
    });
    return { success: true, revokedCount: res.count };
  }

  private async signAccessToken(userId: string, sessionId: string, role: string) {
    const ttl = (this.config.get<string>('JWT_ACCESS_TTL') || '15m') as
      | `${number}m`
      | `${number}h`
      | `${number}s`;
    return this.jwtService.signAsync(
      { sub: userId, sid: sessionId, role },
      {
        secret: this.config.get<string>('JWT_ACCESS_SECRET'),
        expiresIn: ttl,
      },
    );
  }

  private detectDeviceLabel(ua?: string): string {
    if (!ua) return 'Appareil inconnu';
    if (/Mobile|Android|iPhone/i.test(ua)) return 'Téléphone mobile';
    if (/iPad|Tablet/i.test(ua)) return 'Tablette';
    return 'Ordinateur';
  }

  private formatSafeUser(user: Record<string, unknown>) {
    const {
      passwordHash: _p,
      mfaSecretEncrypted: _m,
      ...safe
    } = user;
    return safe;
  }
}
