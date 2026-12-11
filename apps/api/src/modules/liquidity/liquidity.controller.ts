import {
  Body,
  Controller,
  Get,
  Param,
  Post,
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
import { LiquidityService } from './liquidity.service';

@ApiTags('Transferts de Liquidités & Litiges')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@Controller('liquidity')
export class LiquidityController {
  constructor(private readonly service: LiquidityService) {}

  @Get('requests')
  list(@CurrentUser() user: AuthenticatedUser) {
    return this.service.listRequests(user);
  }

  @Roles(UserRole.OPERATOR)
  @Post('requests')
  create(
    @Body()
    body: {
      targetOperatorId: string;
      paymentMethodId: string;
      requestedAmountMinor: string;
      reason: string;
    },
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.service.createRequest(body, user);
  }

  @Roles(UserRole.OPERATOR)
  @Post('requests/:id/respond')
  respond(
    @Param('id') id: string,
    @Body()
    body: {
      decision: 'ACCEPT_FULL' | 'PROPOSE_PARTIAL' | 'REJECT' | 'ACCEPT_PROPOSAL';
      proposedAmountMinor?: string;
      rejectionReason?: string;
    },
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.service.respondToRequest(id, body, user);
  }

  @Roles(UserRole.OPERATOR)
  @Post('requests/:id/declare-handover')
  declareHandover(
    @Param('id') id: string,
    @Body() body: { proofReference?: string; externalFeeMinor?: string },
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.service.declareHandover(id, body, user);
  }

  @Roles(UserRole.OPERATOR)
  @Post('requests/:id/confirm-receipt')
  confirmReceipt(@Param('id') id: string, @CurrentUser() user: AuthenticatedUser) {
    return this.service.confirmReceipt(id, user);
  }

  @Roles(UserRole.OPERATOR)
  @Post('requests/:id/dispute')
  openDispute(
    @Param('id') id: string,
    @Body('reason') reason: string,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.service.openDispute(id, reason, user);
  }

  @Roles(UserRole.OWNER)
  @Post('disputes/:id/resolve')
  resolveDispute(
    @Param('id') id: string,
    @Body() body: { decision: 'CONFIRM' | 'CANCEL'; resolutionNote: string },
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.service.resolveDispute(id, body, user);
  }
}
