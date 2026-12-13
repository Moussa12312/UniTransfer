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

  @Get('geo-options')
  geoOptions() {
    return this.service.listGeoOptions();
  }

  // ---- Gestion globale des comptes (OWNER, OPERATOR, SUPER_ADMIN) ----
  @Get('users')
  listUsers(
    @Query('role') role?: UserRole,
    @Query('status') status?: AccountStatus,
    @Query('search') search?: string,
  ) {
    return this.service.listUsers({ role, status, search });
  }

  @Patch('users/:id')
  updateUser(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: unknown,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.service.updateUserAccount(id, body, user);
  }

  @Patch('users/:id/status')
  updateUserStatus(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: unknown,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.service.updateOwnerStatus(id, body, user, false);
  }

  @Post('users/:id/unlock')
  unlockUser(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: unknown,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.service.unlockAccount(id, body, user, false);
  }

  @Post('users/:id/reset-password')
  resetUserPassword(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: unknown,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.service.resetAccountPassword(id, body, user, false);
  }

  @Post('users/:id/revoke-sessions')
  revokeUserSessions(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.service.revokeAccountSessions(id, user, false);
  }

  // ---- Routes dediees Proprietaires (retrocompatibles) ----
  @Get('owners')
  listOwners() {
    return this.service.listOwners();
  }

  @Post('owners')
  createOwner(@Body() body: unknown, @CurrentUser() user: AuthenticatedUser) {
    return this.service.createOwner(body, user);
  }

  @Patch('owners/:id/status')
  updateOwnerStatus(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: unknown,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.service.updateOwnerStatus(id, body, user, true);
  }

  @Post('owners/:id/unlock')
  unlockOwner(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: unknown,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.service.unlockAccount(id, body, user, true);
  }

  @Post('owners/:id/reset-password')
  resetOwnerPassword(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: unknown,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.service.resetAccountPassword(id, body, user, true);
  }

  @Post('owners/:id/revoke-sessions')
  revokeOwnerSessions(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.service.revokeAccountSessions(id, user, true);
  }

  // ---- Sessions actives & Journaux ----
  @Get('sessions')
  listSessions(@Query('limit') limit?: string) {
    return this.service.listActiveSessions(parseLimit(limit, 60, 200));
  }

  @Delete('sessions/:id')
  revokeSingleSession(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.service.revokeSingleSession(id, user);
  }

  @Get('security-events')
  securityEvents(@Query('limit') limit?: string) {
    return this.service.listSecurityEvents(parseLimit(limit, 50, 200));
  }

  @Get('audit-logs')
  auditLogs(
    @Query('search') search?: string,
    @Query('limit') limit?: string,
  ) {
    return this.service.listAuditLogs({
      search,
      limit: parseLimit(limit, 60, 200),
    });
  }

  @Post('maintenance/run-expiry')
  runExpiry(@CurrentUser() user: AuthenticatedUser) {
    return this.service.triggerMaintenanceExpiry(user);
  }
}
