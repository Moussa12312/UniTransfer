import {
  Body,
  Controller,
  Get,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { CashMovementType } from '@prisma/client';
import {
  AuthenticatedUser,
  CurrentUser,
} from '../../common/decorators/current-user.decorator';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { CashboxService } from './cashbox.service';

@ApiTags('Ma Caisse & Liquidités')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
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

  @Post('opening-declaration')
  opening(
    @Body()
    body: {
      liquidityAccountId: string;
      declaredMinor: string;
      source: string;
      note?: string;
    },
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.service.declareOpening(body, user);
  }

  @Post('deposits')
  deposit(
    @Body()
    body: {
      liquidityAccountId: string;
      amountMinor: string;
      source: string;
      referenceExternal?: string;
      note?: string;
    },
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.service.recordDeposit(body, user);
  }

  @Post('outflows')
  outflow(
    @Body()
    body: {
      liquidityAccountId: string;
      type: 'OWNER_REMITTANCE' | 'PARTNER_RETURN' | 'AUTHORIZED_EXPENSE';
      amountMinor: string;
      destination: string;
      reason: string;
    },
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.service.recordOutflow(body, user);
  }

  @Post('reconciliations')
  reconciliation(
    @Body()
    body: {
      liquidityAccountId: string;
      declaredMinor: string;
      note: string;
    },
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.service.declareReconciliation(body, user);
  }
}
