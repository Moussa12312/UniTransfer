import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { AccountStatus, UserRole } from '@prisma/client';
import {
  AuthenticatedUser,
  CurrentUser,
} from '../../common/decorators/current-user.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { RolesGuard } from '../../common/guards/roles.guard';
import { parseLimit } from '../../common/utils/pagination.util';
import { SuperAdminService } from './superadmin.service';

@ApiTags('Super Admin (Espace Développeur)')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(UserRole.SUPER_ADMIN)
@Controller('superadmin')
export class SuperAdminController {
  constructor(private readonly service: SuperAdminService) {}

  @Get('overview')
  overview() {
    return this.service.getPlatformOverview();
  }

  // ---- Gestion stricte des comptes Proprietaires (OWNER uniquement) ----
  @Get('owners')
  listOwners(
    @Query('status') status?: AccountStatus,
    @Query('search') search?: string,
  ) {
    return this.service.listOwners({ status, search });
  }

  @Post('owners')
  createOwner(@Body() body: unknown, @CurrentUser() user: AuthenticatedUser) {
    return this.service.createOwner(body, user);
  }

  @Patch('owners/:id')
  updateOwner(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: unknown,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.service.updateOwner(id, body, user);
  }

  @Patch('owners/:id/status')
  updateOwnerStatus(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: unknown,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.service.updateOwnerStatus(id, body, user);
  }

  @Post('owners/:id/unlock')
  unlockOwner(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: unknown,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.service.unlockOwner(id, body, user);
  }

  @Post('owners/:id/reset-password')
  resetOwnerPassword(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: unknown,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.service.resetOwnerPassword(id, body, user);
  }

  @Post('owners/:id/revoke-sessions')
  revokeOwnerSessions(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.service.revokeOwnerSessions(id, user);
  }

  // ---- Sessions Administrateurs & Journal Super Admin uniquement ----
  @Get('sessions')
  listSessions(@Query('limit') limit?: string) {
    return this.service.listAdminSessions(parseLimit(limit, 50, 150));
  }

  @Delete('sessions/:id')
  revokeSingleSession(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.service.revokeSingleSession(id, user);
  }

  @Get('audit-logs')
  auditLogs(
    @Query('search') search?: string,
    @Query('limit') limit?: string,
  ) {
    return this.service.listSuperAdminAuditLogs({
      search,
      limit: parseLimit(limit, 50, 150),
    });
  }

  @Post('maintenance/run-expiry')
  runExpiry(@CurrentUser() user: AuthenticatedUser) {
    return this.service.triggerMaintenanceExpiry(user);
  }
}
