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

@Injectable()
export class RolesGuard implements CanActivate {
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
      throw new ForbiddenException('Droits insuffisants pour cette action');
    }
    return true;
  }
}
