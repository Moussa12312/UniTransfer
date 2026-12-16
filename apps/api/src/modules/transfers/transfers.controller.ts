import {
  Body,
  Controller,
  Get,
  Headers,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Res,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { TransferStatus, UserRole } from '@prisma/client';
import { Response } from 'express';
import {
  AuthenticatedUser,
  CurrentUser,
} from '../../common/decorators/current-user.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { RolesGuard } from '../../common/guards/roles.guard';
import { parseLimit } from '../../common/utils/pagination.util';
import { TransfersService } from './transfers.service';

@ApiTags('Transferts, Tickets & Paiements')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(UserRole.OWNER, UserRole.OPERATOR)
@Controller('transfers')
export class TransfersController {
  constructor(private readonly service: TransfersService) {}

  @Post('quote')
  quote(
    @Body() body: { corridorId: string; principalOriginMinor: string },
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.service.quote(body.corridorId, body.principalOriginMinor, user);
  }

  @Post()
  create(
    @Body() body: unknown,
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
      limit: parseLimit(limit, 50, 200),
    });
  }

  @Get(':id')
  getOne(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.service.getTransferById(id, user);
  }

  @Roles(UserRole.OWNER)
  @Post(':id/mark-available')
  markAvailable(
    @Param('id', ParseUUIDPipe) id: string,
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
    @Param('id', ParseUUIDPipe) id: string,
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
    @Param('id', ParseUUIDPipe) id: string,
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
  issueTicket(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.service.issueTicket(id, user);
  }

  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @Post('tickets/validate')
  validateTicket(
    @Body('code') code: string,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.service.validateTicket(code, user);
  }

  @Post(':id/payout')
  payout(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: unknown,
    @CurrentUser() user: AuthenticatedUser,
    @Headers('idempotency-key') idempotencyKey?: string,
  ) {
    return this.service.executePayout(id, body, user, idempotencyKey);
  }

  @Get(':id/receipt.pdf')
  async receiptPdf(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthenticatedUser,
    @Res() res: Response,
  ) {
    const { buffer, filename } = await this.service.generateReceiptPdf(id, user);
    res.set({
      'Content-Type': 'application/pdf',
      'Content-Disposition': `inline; filename="${filename}"`,
      'Content-Length': buffer.length,
    });
    res.end(buffer);
  }

  @Get(':id/ticket.pdf')
  async ticketPdf(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthenticatedUser,
    @Res() res: Response,
  ) {
    const { buffer, filename } = await this.service.generateTicketPdf(id, user);
    res.set({
      'Content-Type': 'application/pdf',
      'Content-Disposition': `inline; filename="${filename}"`,
      'Content-Length': buffer.length,
    });
    res.end(buffer);
  }
}
