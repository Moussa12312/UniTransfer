import {
  Body,
  Controller,
  Get,
  Headers,
  Param,
  Post,
  Query,
  Res,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { TransferStatus, UserRole, WithdrawalMode } from '@prisma/client';
import { Response } from 'express';
import {
  AuthenticatedUser,
  CurrentUser,
} from '../../common/decorators/current-user.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { RolesGuard } from '../../common/guards/roles.guard';
import { TransfersService } from './transfers.service';

@ApiTags('Transferts, Tickets & Paiements')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@Controller('transfers')
export class TransfersController {
  constructor(private readonly service: TransfersService) {}

  @Post('quote')
  quote(
    @Body() body: { corridorId: string; principalOriginMinor: string },
  ) {
    return this.service.quote(body.corridorId, body.principalOriginMinor);
  }

  @Post()
  create(
    @Body()
    body: {
      corridorId: string;
      principalOriginMinor: string;
      originPaymentMethodId: string;
      plannedDestPaymentMethodId?: string;
      withdrawalMode: WithdrawalMode;
      sender: {
        firstName: string;
        lastName: string;
        phone: string;
        idType?: string;
        idNumber?: string;
      };
      beneficiary: {
        firstName: string;
        lastName: string;
        phone: string;
        idType?: string;
        idNumber?: string;
      };
      confirmFundsReceived: boolean;
      notes?: string;
    },
    @CurrentUser() user: AuthenticatedUser,
    @Headers('idempotency-key') idempotencyKey?: string,
  ) {
    return this.service.createTransfer(body, user, idempotencyKey);
  }

  @Get()
  list(
    @CurrentUser() user: AuthenticatedUser,
    @Query('search') search?: string,
    @Query('status') status?: TransferStatus,
    @Query('corridorId') corridorId?: string,
    @Query('countryId') countryId?: string,
    @Query('limit') limit?: string,
  ) {
    return this.service.listTransfers(user, {
      search,
      status,
      corridorId,
      countryId,
      limit: limit ? Number(limit) : undefined,
    });
  }

  @Get(':id')
  getOne(@Param('id') id: string, @CurrentUser() user: AuthenticatedUser) {
    return this.service.getTransferById(id, user);
  }

  @Roles(UserRole.OWNER)
  @Post(':id/mark-available')
  markAvailable(
    @Param('id') id: string,
    @Body('reason') reason: string,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.service.transitionStatus(
      id,
      TransferStatus.AVAILABLE_FOR_PAYOUT,
      reason || 'Mise à disposition confirmée par le propriétaire',
      user,
    );
  }

  @Roles(UserRole.OWNER)
  @Post(':id/review')
  putUnderReview(
    @Param('id') id: string,
    @Body('reason') reason: string,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.service.transitionStatus(
      id,
      TransferStatus.UNDER_REVIEW,
      reason || 'Mis en revue par le propriétaire',
      user,
    );
  }

  @Roles(UserRole.OWNER)
  @Post(':id/cancel')
  cancel(
    @Param('id') id: string,
    @Body('reason') reason: string,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.service.transitionStatus(
      id,
      TransferStatus.CANCELLED,
      reason || 'Annulé par le propriétaire',
      user,
    );
  }

  @Post(':id/tickets')
  issueTicket(@Param('id') id: string, @CurrentUser() user: AuthenticatedUser) {
    return this.service.issueTicket(id, user);
  }

  @Post('tickets/validate')
  validateTicket(
    @Body('code') code: string,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.service.validateTicket(code, user);
  }

  @Post(':id/payout')
  payout(
    @Param('id') id: string,
    @Body()
    body: {
      paymentMethodId: string;
      beneficiaryIdVerified: boolean;
      beneficiaryIdType?: string;
      beneficiaryIdNumber?: string;
      proofReference?: string;
      switchReason?: string;
      beneficiaryConsentToSwitch?: boolean;
      ticketCode?: string;
    },
    @CurrentUser() user: AuthenticatedUser,
    @Headers('idempotency-key') idempotencyKey?: string,
  ) {
    return this.service.executePayout(id, body, user, idempotencyKey);
  }

  @Get(':id/receipt.pdf')
  async receiptPdf(
    @Param('id') id: string,
    @CurrentUser() user: AuthenticatedUser,
    @Res() res: Response,
  ) {
    const buffer = await this.service.generateReceiptPdf(id, user);
    res.set({
      'Content-Type': 'application/pdf',
      'Content-Disposition': `inline; filename="receipt-${id}.pdf"`,
      'Content-Length': buffer.length,
    });
    res.end(buffer);
  }
}
