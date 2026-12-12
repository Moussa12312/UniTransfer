import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { UserRole } from '@prisma/client';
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

  @Get('security-events')
  securityEvents(@Query('limit') limit?: string) {
    return this.service.listSecurityEvents(parseLimit(limit, 50, 200));
  }

  @Post('maintenance/run-expiry')
  runExpiry(@CurrentUser() user: AuthenticatedUser) {
    return this.service.triggerMaintenanceExpiry(user);
  }
}
