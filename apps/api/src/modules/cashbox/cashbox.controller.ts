import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import {
  CashMovementType,
  DeclarationStatus,
  DepositRequestStatus,
  UserRole,
} from '@prisma/client';
import {
  AuthenticatedUser,
  CurrentUser,
} from '../../common/decorators/current-user.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { RolesGuard } from '../../common/guards/roles.guard';
import { CashboxService } from './cashbox.service';

@ApiTags('Ma Caisse & Liquidités')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(UserRole.OWNER, UserRole.OPERATOR)
@Controller('cashbox')
export class CashboxController {
  constructor(private readonly service: CashboxService) {}

  @Get('accounts')
  accounts(
    @CurrentUser() user: AuthenticatedUser,
    @Query('countryId') countryId?: string,
    @Query('agencyId') agencyId?: string,
    @Query('operatorId') operatorId?: string,
    @Query('currencyCode') currencyCode?: string,
  ) {
    return this.service.listAccounts(user, {
      countryId,
      agencyId,
      operatorId,
      currencyCode,
    });
  }

  @Get('movements')
  movements(
    @CurrentUser() user: AuthenticatedUser,
    @Query('liquidityAccountId') liquidityAccountId?: string,
    @Query('type') type?: CashMovementType,
    @Query('limit') limit?: string,
  ) {
    return this.service.listMovements(user, {
      liquidityAccountId,
      type,
      limit: limit ? Number(limit) : undefined,
    });
  }

  @Get('deposit-requests')
  depositRequests(
    @CurrentUser() user: AuthenticatedUser,
    @Query('status') status?: DepositRequestStatus,
  ) {
    return this.service.listDepositRequests(user, status);
  }

  @Get('declarations')
  declarations(
    @CurrentUser() user: AuthenticatedUser,
    @Query('status') status?: DeclarationStatus,
  ) {
    return this.service.listDeclarations(user, status);
  }

  @Post('opening-declaration')
  opening(@Body() body: unknown, @CurrentUser() user: AuthenticatedUser) {
    return this.service.declareOpening(body, user);
  }

  @Post('deposits')
  deposit(@Body() body: unknown, @CurrentUser() user: AuthenticatedUser) {
    return this.service.recordDeposit(body, user);
  }

  @Roles(UserRole.OWNER)
  @Post('deposits/:id/approve')
  approveDeposit(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: unknown,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.service.approveDepositRequest(id, body, user);
  }

  @Roles(UserRole.OWNER)
  @Post('deposits/:id/reject')
  rejectDeposit(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: unknown,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.service.rejectDepositRequest(id, body, user);
  }

  @Post('outflows')
  outflow(@Body() body: unknown, @CurrentUser() user: AuthenticatedUser) {
    return this.service.recordOutflow(body, user);
  }

  @Post('reconciliations')
  reconciliation(@Body() body: unknown, @CurrentUser() user: AuthenticatedUser) {
    return this.service.declareReconciliation(body, user);
  }

  @Roles(UserRole.OWNER)
  @Post('declarations/:id/review')
  reviewDeclaration(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: unknown,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.service.reviewDeclaration(id, body, user);
  }
}
