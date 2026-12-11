import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { AccountStatus } from '@prisma/client';
import * as argon2 from 'argon2';
import { createHash, randomBytes } from 'crypto';
import { PrismaService } from '../../common/prisma/prisma.service';
import { AuditService } from '../audit/audit.service';

const MAX_FAILED_ATTEMPTS = 5;
const LOCK_MINUTES = 15;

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

    if (!user) {
      await this.prisma.securityEvent.create({
        data: {
          eventType: 'LOGIN_FAILED_UNKNOWN_EMAIL',
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          details: { email: normalizedEmail },
        },
      });
      throw new UnauthorizedException('Identifiants invalides');
    }

    if (user.lockedUntil && user.lockedUntil > new Date()) {
      throw new ForbiddenException(
        'Compte temporairement verrouillé suite à plusieurs tentatives échouées. Réessayez plus tard.',
      );
    }

    if (user.status !== AccountStatus.ACTIVE) {
      throw new ForbiddenException('Ce compte est suspendu, bloqué ou inactif.');
    }

    const valid = await argon2.verify(user.passwordHash, password);
    if (!valid) {
      const nextAttempts = user.failedLoginAttempts + 1;
      const lockedUntil =
        nextAttempts >= MAX_FAILED_ATTEMPTS
          ? new Date(Date.now() + LOCK_MINUTES * 60_000)
          : null;

      await this.prisma.user.update({
        where: { id: user.id },
        data: {
          failedLoginAttempts: nextAttempts,
          lockedUntil,
        },
      });

      await this.prisma.securityEvent.create({
        data: {
          userId: user.id,
          eventType: 'LOGIN_FAILED_BAD_PASSWORD',
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          details: { attempts: nextAttempts, locked: Boolean(lockedUntil) },
        },
      });

      throw new UnauthorizedException('Identifiants invalides');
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
        lastLoginAt: new Date(),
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
      throw new UnauthorizedException('Refresh token manquant');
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

    if (
      !session ||
      session.revokedAt !== null ||
      session.expiresAt < new Date() ||
      session.user.status !== AccountStatus.ACTIVE
    ) {
      throw new UnauthorizedException('Session invalide ou expirée');
    }

    const nextRefresh = randomBytes(48).toString('hex');
    const refreshDays = Number(this.config.get('JWT_REFRESH_TTL_DAYS') || 7);
    const expiresAt = new Date(Date.now() + refreshDays * 86_400_000);

    await this.prisma.userSession.update({
      where: { id: session.id },
      data: {
        refreshTokenHash: hashToken(nextRefresh),
        lastActivityAt: new Date(),
        ipAddress: meta.ipAddress ?? session.ipAddress,
        expiresAt,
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

  async updatePersonalProfile(
    userId: string,
    data: { firstName?: string; lastName?: string; phone?: string },
  ) {
    // L'operateur ne peut jamais modifier son role, pays, agence ou statut (Section 4.2 & 12.7)
    const before = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { firstName: true, lastName: true, phone: true, role: true },
    });
    const updated = await this.prisma.user.update({
      where: { id: userId },
      data: {
        ...(data.firstName ? { firstName: data.firstName.trim() } : {}),
        ...(data.lastName ? { lastName: data.lastName.trim() } : {}),
        ...(data.phone !== undefined ? { phone: data.phone.trim() } : {}),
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
    currentPassword: string,
    newPassword: string,
  ) {
    if (newPassword.length < 10) {
      throw new BadRequestException(
        'Le nouveau mot de passe doit contenir au moins 10 caractères',
      );
    }
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user) throw new UnauthorizedException();

    const ok = await argon2.verify(user.passwordHash, currentPassword);
    if (!ok) {
      throw new BadRequestException('Mot de passe actuel incorrect');
    }

    const newHash = await argon2.hash(newPassword, { type: argon2.argon2id });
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
