import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { UserRole } from '@prisma/client';
import { ROLES_KEY } from '../decorators/roles.decorator';
import { AuthenticatedUser } from '../decorators/current-user.decorator';
import { PrismaService } from '../prisma/prisma.service';

const SECURITY_EVENT_THROTTLE_MS = 60_000;

@Injectable()
export class RolesGuard implements CanActivate {
  // Limitation d'ecriture en base contre l'amplification de SecurityEvent (Audit L1)
  private readonly recentEvents = new Map<string, number>();

  constructor(
    private readonly reflector: Reflector,
    private readonly prisma: PrismaService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const requiredRoles = this.reflector.getAllAndOverride<UserRole[]>(
      ROLES_KEY,
      [context.getHandler(), context.getClass()],
    );
    if (!requiredRoles || requiredRoles.length === 0) {
      return true;
    }

    const req = context.switchToHttp().getRequest();
    const user = req.user as AuthenticatedUser | undefined;
    if (!user || !requiredRoles.includes(user.role)) {
      const throttleKey = `${user?.id ?? req.ip ?? 'anon'}:${req.method}:${req.originalUrl}`;
      const now = Date.now();
      const lastLogged = this.recentEvents.get(throttleKey) ?? 0;

      if (now - lastLogged > SECURITY_EVENT_THROTTLE_MS) {
        this.recentEvents.set(throttleKey, now);
        if (this.recentEvents.size > 2000) {
          for (const [k, ts] of this.recentEvents.entries()) {
            if (now - ts > SECURITY_EVENT_THROTTLE_MS) this.recentEvents.delete(k);
          }
        }
        // Journalisation des refus d'acces significatifs (Section 17.2)
        await this.prisma.securityEvent.create({
          data: {
            userId: user?.id ?? null,
            eventType: 'ACCESS_DENIED_ROLE',
            ipAddress: req.ip,
            userAgent: req.headers['user-agent'] ?? null,
            details: {
              path: req.originalUrl,
              method: req.method,
              requiredRoles,
              actualRole: user?.role ?? 'ANONYMOUS',
            },
          },
        });
      }
      throw new ForbiddenException('Droits insuffisants pour cette action');
    }
    return true;
  }
}
