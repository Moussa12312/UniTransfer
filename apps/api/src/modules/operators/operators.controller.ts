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
import { AccountStatus, UserRole } from '@prisma/client';
import { createOperatorSchema } from '@unitransfer/shared';
import {
  AuthenticatedUser,
  CurrentUser,
} from '../../common/decorators/current-user.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { RolesGuard } from '../../common/guards/roles.guard';
import { validateWithZod } from '../../common/utils/zod.util';
import { parseLimit } from '../../common/utils/pagination.util';
import { OperatorsService } from './operators.service';

@ApiTags('Opérateurs & Activités')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(UserRole.OWNER, UserRole.OPERATOR)
@Controller('operators')
export class OperatorsController {
  constructor(private readonly service: OperatorsService) {}

  @Roles(UserRole.OWNER)
  @Get()
  list(
    @Query('countryId') countryId?: string,
    @Query('agencyId') agencyId?: string,
    @Query('status') status?: AccountStatus,
  ) {
    return this.service.listOperators({ countryId, agencyId, status });
  }

  @Roles(UserRole.OPERATOR)
  @Get('peers')
  peers(@CurrentUser() user: AuthenticatedUser) {
    return this.service.listSameCountryPeers(user);
  }

  @Roles(UserRole.OWNER)
  @Post()
  create(@Body() body: unknown, @CurrentUser() user: AuthenticatedUser) {
    return this.service.createOperator(validateWithZod(createOperatorSchema, body), user);
  }

  @Roles(UserRole.OWNER)
  @Patch(':id/status')
  updateStatus(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: unknown,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.service.updateStatus(id, body, user);
  }

  @Roles(UserRole.OWNER)
  @Post(':id/reset-password')
  resetPassword(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: unknown,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.service.resetOperatorPassword(id, body, user);
  }

  @Roles(UserRole.OWNER)
  @Post(':id/unlock')
  unlock(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: unknown,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.service.unlockOperator(id, body, user);
  }

  @Roles(UserRole.OWNER)
  @Post(':id/reset-mfa')
  resetMfa(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: unknown,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.service.resetOperatorMfa(id, body, user);
  }

  @Roles(UserRole.OWNER)
  @Patch(':id/assignments')
  updateAssignments(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: unknown,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.service.updateAssignments(id, body, user);
  }

  @Roles(UserRole.OWNER)
  @Patch(':id/liquidity-block')
  toggleLiquidityBlock(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: { blocked: boolean; reason: string },
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.service.toggleLiquidityBlock(id, Boolean(body.blocked), body.reason, user);
  }

  @Roles(UserRole.OWNER)
  @Get('activities')
  activities(
    @Query('operatorId') operatorId?: string,
    @Query('countryId') countryId?: string,
    @Query('agencyId') agencyId?: string,
    @Query('limit') limit?: string,
  ) {
    return this.service.listActivities({
      operatorId,
      countryId,
      agencyId,
      limit: parseLimit(limit, 50, 200),
    });
  }
}
